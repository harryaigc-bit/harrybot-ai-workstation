import { createHash, randomUUID } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type Database from 'better-sqlite3';
import { AssetRepository } from '@hairuibo/asset-core';
import {
  AssemblyCutRepository,
  DailiesTakeRepository,
  SceneDpLockRepository,
  resolveAspectRatioDimensions,
  type AssemblyClipRow,
  type AssemblyDiPreset,
  type AssemblyFrameRate,
  type DailiesTakeRow,
  type ReplaceAssemblyClipInput,
} from '@hairuibo/database';
import {
  HairuiboError,
  DB_ERROR_CODES,
  PORTFOLIO_ERROR_CODES,
  PROJECT_ERROR_CODES,
} from '@hairuibo/error-codes';
import type { PortfolioSegment, SegmentShotBinding } from '@hairuibo/portfolio-domain';
import { PortfolioStructureSync } from '@hairuibo/portfolio-production';
import { resolveLutFilePath } from './lut-catalog';
import { probeMediaFile, type ProbedMediaInfo } from './media-probe';
import {
  resolveFfmpegRuntime,
  runFfmpegWithProgress,
  type FfmpegRenderProgress,
  type SpawnFfmpegLike,
} from './ffmpeg-runtime';
export interface ResolvedRenderClip {
  readonly clip: AssemblyClipRow;
  readonly absPath: string;
  readonly hasAudioStream: boolean;
}
export interface DiFilterGraphSpec {
  readonly width: number;
  readonly height: number;
  readonly fps: AssemblyFrameRate;
  readonly diPreset: AssemblyDiPreset;
  readonly lutAbsPath: string | null;
  readonly v1Clips: readonly ResolvedRenderClip[];
  readonly v2Clips: readonly ResolvedRenderClip[];
  readonly audioClips: readonly ResolvedRenderClip[];
  readonly outputMp4Path: string;
}
export interface BuiltFfmpegRenderPlan {
  readonly args: readonly string[];
  readonly filterComplex: string;
  readonly inputFiles: readonly string[];
  readonly totalDurationMs: number;
  readonly activeAudioStreamCount: number;
}
export function escapeFfmpegFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/([,;[\]])/g, '\\$1')
    .replace(/'/g, "'\\''");
}
function sec(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(3);
}
export function buildDiFilterGraph(spec: DiFilterGraphSpec): BuiltFfmpegRenderPlan {
  const { width, height, fps, diPreset } = spec;
  const v1 = spec.v1Clips
    .slice()
    .sort((a, b) => a.clip.timelineStartMs - b.clip.timelineStartMs || a.clip.clipOrder - b.clip.clipOrder);
  if (v1.length === 0) {
    throw new Error('粗剪序列 V1 主轨至少需要 1 个有效视频片段才可渲染出片');
  }
  const inputIndexByPath = new Map<string, number>();
  const inputFiles: string[] = [];
  const registerInput = (absPath: string): number => {
    const existing = inputIndexByPath.get(absPath);
    if (existing !== undefined) return existing;
    const idx = inputFiles.length;
    inputFiles.push(absPath);
    inputIndexByPath.set(absPath, idx);
    return idx;
  };
  for (const item of v1) registerInput(item.absPath);
  for (const item of spec.v2Clips) registerInput(item.absPath);
  for (const item of spec.audioClips) registerInput(item.absPath);
  const filters: string[] = [];
  const v1SegLabels: string[] = [];
  let cursorMs = 0;
  let segCounter = 0;
  for (const item of v1) {
    const { clip } = item;
    if (clip.timelineStartMs > cursorMs) {
      const gapDurSec = sec(clip.timelineStartMs - cursorMs);
      const gapLabel = `[vg${segCounter++}]`;
      filters.push(
        `color=c=black:s=${width}x${height}:r=${fps}:d=${gapDurSec},settb=AVTB,setpts=PTS-STARTPTS${gapLabel}`,
      );
      v1SegLabels.push(gapLabel);
      cursorMs = clip.timelineStartMs;
    }
    const inIdx = registerInput(item.absPath);
    const durMs = Math.max(100, clip.sourceOutMs - clip.sourceInMs);
    const rawLabel = `[v1_${segCounter++}]`;
    const baseFilter =
      `[${inIdx}:v]trim=start=${sec(clip.sourceInMs)}:end=${sec(clip.sourceOutMs)},` +
      `fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p,` +
      `settb=AVTB,setpts=PTS-STARTPTS`;
    if (clip.transitionIn === 'fade' || clip.transitionIn === 'black') {
      const transSec = sec(Math.min(Math.floor(durMs / 2), clip.transitionMs > 0 ? clip.transitionMs : 400));
      filters.push(`${baseFilter},fade=t=in:st=0:d=${transSec}${rawLabel}`);
    } else {
      filters.push(`${baseFilter}${rawLabel}`);
    }
    v1SegLabels.push(rawLabel);
    cursorMs += durMs;
  }
  let currentVideoLabel = v1SegLabels[0]!;
  if (v1SegLabels.length > 1) {
    filters.push(`${v1SegLabels.join('')}concat=n=${v1SegLabels.length}:v=1:a=0[v_base]`);
    currentVideoLabel = '[v_base]';
  }
  spec.v2Clips.forEach((item, idx) => {
    const { clip } = item;
    const inIdx = registerInput(item.absPath);
    const durMs = Math.max(100, clip.sourceOutMs - clip.sourceInMs);
    const startMs = clip.timelineStartMs;
    const endMs = startMs + durMs;
    cursorMs = Math.max(cursorMs, endMs);
    const v2Label = `[v2_${idx}]`;
    const outLabel = `[vc_${idx}]`;
    filters.push(
      `[${inIdx}:v]trim=start=${sec(clip.sourceInMs)}:end=${sec(clip.sourceOutMs)},` +
        `fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p,` +
        `settb=AVTB,setpts=PTS-STARTPTS+${sec(startMs)}/TB${v2Label}`,
    );
    filters.push(
      `${currentVideoLabel}${v2Label}overlay=x=0:y=0:enable='between(t,${sec(startMs)},${sec(endMs)})':eof_action=pass:shortest=0${outLabel}`,
    );
    currentVideoLabel = outLabel;
  });
  const diOps: string[] = [];
  const brightness = diPreset.exposure ?? 0;
  const contrast = diPreset.contrast ?? 1;
  const saturation = diPreset.saturation ?? 1;
  if (
    Math.abs(brightness) > 0.001 ||
    Math.abs(contrast - 1) > 0.001 ||
    Math.abs(saturation - 1) > 0.001
  ) {
    diOps.push(`eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}`);
  }
  if (spec.lutAbsPath) {
    const escapedLut = escapeFfmpegFilterPath(spec.lutAbsPath);
    diOps.push(`lut3d=file='${escapedLut}'`);
  }
  if (diPreset.filmGrain !== undefined && diPreset.filmGrain > 0) {
    const strength = Math.max(1, Math.min(25, Math.round(diPreset.filmGrain)));
    diOps.push(`noise=alls=${strength}:allf=t`);
  }
  if (diPreset.letterboxTo16x9 === true && width / height > 16 / 9) {
    const targetH = Math.max(height, Math.round((width * 9) / 16));
    const evenH = targetH % 2 === 0 ? targetH : targetH + 1;
    diOps.push(`pad=${width}:${evenH}:0:(oh-ih)/2:black`, 'setsar=1');
  }
  diOps.push('format=yuv420p');
  filters.push(`${currentVideoLabel}${diOps.join(',')}[v_out]`);
  interface AudioSegmentSpec {
    readonly inputIndex: number;
    readonly trackId: 'V1' | 'A1' | 'A2';
    readonly inMs: number;
    readonly outMs: number;
    readonly timelineStartMs: number;
    readonly fadeInMs: number;
    readonly fadeOutMs: number;
    readonly volumeDb: number;
    readonly volumeRatio?: number;
  }
  const audioSpecs: AudioSegmentSpec[] = [];
  const muteV1 = diPreset.muteSourceVideoAudio === true;
  const v1VolumeRatio =
    typeof diPreset.sourceVideoVolumeRatio === 'number' && Number.isFinite(diPreset.sourceVideoVolumeRatio)
      ? Math.max(0, Math.min(1, diPreset.sourceVideoVolumeRatio))
      : 1;
  for (const item of v1) {
    const { clip } = item;
    if (muteV1 || v1VolumeRatio <= 0.001) continue;
    if (clip.muted || (!clip.hasAudio && !item.hasAudioStream)) continue;
    const aIn = clip.audioUnlinked && clip.audioInMs !== null ? clip.audioInMs : clip.sourceInMs;
    const aOut = clip.audioUnlinked && clip.audioOutMs !== null ? clip.audioOutMs : clip.sourceOutMs;
    if (aOut <= aIn) continue;
    const jCutLeadMs = clip.audioUnlinked && clip.audioInMs !== null ? clip.audioInMs - clip.sourceInMs : 0;
    const rawAudioStart = clip.timelineStartMs + jCutLeadMs;
    const clippedLeadMs = Math.max(0, -rawAudioStart);
    const effectiveInMs = aIn + clippedLeadMs;
    if (aOut <= effectiveInMs) continue;
    const audioStart = Math.max(0, rawAudioStart);
    audioSpecs.push({
      inputIndex: registerInput(item.absPath),
      trackId: 'V1',
      inMs: effectiveInMs,
      outMs: aOut,
      timelineStartMs: audioStart,
      fadeInMs: clip.fadeInMs,
      fadeOutMs: clip.fadeOutMs,
      volumeDb: clip.volumeDb,
      ...(v1VolumeRatio < 0.999 ? { volumeRatio: v1VolumeRatio } : {}),
    });
    cursorMs = Math.max(cursorMs, audioStart + (aOut - effectiveInMs));
  }
  for (const item of spec.audioClips) {
    const { clip } = item;
    if (clip.muted || !item.hasAudioStream) continue;
    const aIn = clip.sourceInMs;
    const aOut = clip.sourceOutMs;
    if (aOut <= aIn) continue;
    audioSpecs.push({
      inputIndex: registerInput(item.absPath),
      trackId: clip.trackId === 'A2' ? 'A2' : 'A1',
      inMs: aIn,
      outMs: aOut,
      timelineStartMs: clip.timelineStartMs,
      fadeInMs: clip.fadeInMs,
      fadeOutMs: clip.fadeOutMs,
      volumeDb: clip.volumeDb,
    });
    cursorMs = Math.max(cursorMs, clip.timelineStartMs + (aOut - aIn));
  }
  const rawLufs =
    typeof diPreset.targetLufs === 'number' && Number.isFinite(diPreset.targetLufs)
      ? diPreset.targetLufs
      : -16;
  const targetLufs = Math.max(-36, Math.min(-8, rawLufs)).toFixed(1);
  const totalDurationMs = Math.max(500, cursorMs);
  if (audioSpecs.length === 0) {
    filters.push(
      `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:${sec(totalDurationMs)},asetpts=PTS-STARTPTS[a_out]`,
    );
  } else {
    const aLabels: string[] = [];
    const v1AudioLabels: string[] = [];
    const a1AudioLabels: string[] = [];
    const a2AudioLabels: string[] = [];
    audioSpecs.forEach((a, idx) => {
      const aDurMs = Math.max(50, a.outMs - a.inMs);
      const chain: string[] = [
        `atrim=start=${sec(a.inMs)}:end=${sec(a.outMs)}`,
        'asetpts=PTS-STARTPTS',
        'aformat=sample_rates=48000:channel_layouts=stereo',
      ];
      if (a.fadeInMs > 0) {
        chain.push(`afade=t=in:st=0:d=${sec(Math.min(aDurMs, a.fadeInMs))}`);
      }
      if (a.fadeOutMs > 0) {
        const stMs = Math.max(0, aDurMs - a.fadeOutMs);
        chain.push(`afade=t=out:st=${sec(stMs)}:d=${sec(Math.min(aDurMs, a.fadeOutMs))}`);
      }
      if (Math.abs(a.volumeDb) > 0.05) {
        chain.push(`volume=${a.volumeDb.toFixed(1)}dB`);
      }
      if (a.volumeRatio !== undefined && a.volumeRatio < 0.999) {
        chain.push(`volume=${a.volumeRatio.toFixed(2)}`);
      }
      if (a.timelineStartMs > 0) {
        const delayMs = Math.round(a.timelineStartMs);
        chain.push(`adelay=${delayMs}|${delayMs}`);
      }
      const label = `[a_${idx}]`;
      filters.push(`[${a.inputIndex}:a]${chain.join(',')}${label}`);
      aLabels.push(label);
      if (a.trackId === 'A1') a1AudioLabels.push(label);
      else if (a.trackId === 'A2') a2AudioLabels.push(label);
      else v1AudioLabels.push(label);
    });
    if (diPreset.bgmDucking && a1AudioLabels.length > 0 && a2AudioLabels.length > 0) {
      let a1Group = a1AudioLabels[0]!;
      if (a1AudioLabels.length > 1) {
        a1Group = '[a1_group]';
        filters.push(
          `${a1AudioLabels.join('')}amix=inputs=${a1AudioLabels.length}:duration=longest:dropout_transition=0:normalize=0${a1Group}`,
        );
      }
      let a2Group = a2AudioLabels[0]!;
      if (a2AudioLabels.length > 1) {
        a2Group = '[a2_group]';
        filters.push(
          `${a2AudioLabels.join('')}amix=inputs=${a2AudioLabels.length}:duration=longest:dropout_transition=0:normalize=0${a2Group}`,
        );
      }
      filters.push(`${a1Group}asplit=2[a1_main][a1_sc]`);
      const threshold = diPreset.bgmDuckingDb !== undefined && diPreset.bgmDuckingDb <= -12 ? '0.03' : '0.05';
      const ratio = diPreset.bgmDuckingDb !== undefined && diPreset.bgmDuckingDb <= -12 ? '8' : '6';
      filters.push(
        `${a2Group}[a1_sc]sidechaincompress=threshold=${threshold}:ratio=${ratio}:attack=20:release=250:makeup=1[a2_ducked]`,
      );
      const mixLabels = [...v1AudioLabels, '[a1_main]', '[a2_ducked]'];
      filters.push(
        `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:dropout_transition=0:normalize=0,loudnorm=I=${targetLufs}:TP=-1.5:LRA=11,aresample=48000[a_out]`,
      );
    } else if (aLabels.length === 1) {
      filters.push(
        `${aLabels[0]}loudnorm=I=${targetLufs}:TP=-1.5:LRA=11,aresample=48000[a_out]`,
      );
    } else {
      filters.push(
        `${aLabels.join('')}amix=inputs=${aLabels.length}:duration=longest:dropout_transition=0:normalize=0,loudnorm=I=${targetLufs}:TP=-1.5:LRA=11,aresample=48000[a_out]`,
      );
    }
  }
  const filterComplex = filters.join('; ');
  const args: string[] = [
    '-y',
    '-progress',
    'pipe:1',
    ...inputFiles.flatMap((file) => ['-i', file]),
    '-filter_complex',
    filterComplex,
    '-map',
    '[v_out]',
    '-map',
    '[a_out]',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    spec.outputMp4Path,
  ];
  return {
    args,
    filterComplex,
    inputFiles,
    totalDurationMs,
    activeAudioStreamCount: audioSpecs.length,
  };
}
export function resolveProjectAssetFile(
  db: Database.Database,
  projectId: string,
  projectRoot: string,
  assetId: string,
  assetVersionId: string | null,
): string {
  const row = assetVersionId
    ? (db
        .prepare(
          `SELECT av.storage_path, a.deleted_at
           FROM t_asset_version av
           JOIN t_asset a ON a.id = av.asset_id
           WHERE av.id = ? AND av.asset_id = ? AND a.project_id = ?`,
        )
        .get(assetVersionId, assetId, projectId) as
        | { storage_path: string; deleted_at: string | null }
        | undefined)
    : (db
        .prepare(
          `SELECT COALESCE(av.storage_path, a.storage_path) AS storage_path, a.deleted_at
           FROM t_asset a
           LEFT JOIN t_asset_version av ON av.id = a.current_version_id
           WHERE a.id = ? AND a.project_id = ?`,
        )
        .get(assetId, projectId) as
        | { storage_path: string; deleted_at: string | null }
        | undefined);
  if (!row || row.deleted_at) {
    throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到有效素材记录：${assetId}`);
  }
  const resolvedRoot = resolve(projectRoot);
  const candidate = isAbsolute(row.storage_path)
    ? resolve(row.storage_path)
    : resolve(resolvedRoot, row.storage_path);
  const rel = relative(resolvedRoot, candidate);
  if (
    !rel ||
    rel === '..' ||
    rel.startsWith(`..${sep}`) ||
    isAbsolute(rel) ||
    rel.split(sep).includes('..')
  ) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_INVALID, '素材路径超出项目根目录');
  }
  if (existsSync(candidate)) {
    const lstat = lstatSync(candidate);
    if (lstat.isSymbolicLink()) {
      throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_INVALID, '不允许引用符号链接素材');
    }
    const realRoot = realpathSync(resolvedRoot);
    const realFile = realpathSync(candidate);
    const realRel = relative(realRoot, realFile);
    if (!realRel || realRel === '..' || realRel.startsWith(`..${sep}`) || isAbsolute(realRel)) {
      throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_INVALID, '真实素材路径超出项目根目录');
    }
  }
  return candidate;
}
export interface RenderCutDeps {
  readonly waitForExitOnAbort?: boolean;
  readonly customFfmpegPath?: string | null;
  readonly userDataPath?: string | null;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: FfmpegRenderProgress) => void;
  readonly probeMedia?: (absPath: string) => Promise<ProbedMediaInfo>;
  readonly spawnFn?: SpawnFfmpegLike;
}
export async function renderAssemblyCutToMp4(
  db: Database.Database,
  projectId: string,
  projectRoot: string,
  cutId: string,
  outputMp4Path: string,
  deps: RenderCutDeps = {},
): Promise<{
  readonly outputMp4Path: string;
  readonly durationMs: number;
  readonly width: number;
  readonly height: number;
  readonly activeAudioStreamCount: number;
}> {
  const repo = new AssemblyCutRepository(db);
  const data = repo.getCutWithClips(projectId, cutId);
  if (!data) {
    throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到粗剪序列：${cutId}`);
  }
  const runtime = resolveFfmpegRuntime({
    ...(deps.customFfmpegPath !== undefined ? { customPath: deps.customFfmpegPath } : {}),
    ...(deps.userDataPath !== undefined ? { userDataPath: deps.userDataPath } : {}),
  });
  if (!runtime.found || !runtime.path) {
    throw new Error('未检测到可用的 FFmpeg 可执行文件，请在「总设置」配置路径或先安装本地媒体组件');
  }
  const probe = deps.probeMedia ?? ((p: string) => probeMediaFile(p));
  const probeInFlight = new Map<string, Promise<ProbedMediaInfo>>();
  const mapWithConcurrency = async <T, R>(
    items: readonly T[],
    concurrency: number,
    fn: (item: T) => Promise<R>,
  ): Promise<R[]> => {
    const results = new Array<R>(items.length);
    let cursor = 0;
    const worker = async (): Promise<void> => {
      while (cursor < items.length) {
        const idx = cursor++;
        results[idx] = await fn(items[idx]!);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
    return results;
  };
  const resolveAndProbe = async (clip: AssemblyClipRow): Promise<ResolvedRenderClip> => {
    const absPath = resolveProjectAssetFile(
      db,
      projectId,
      projectRoot,
      clip.assetId,
      clip.assetVersionId,
    );
    let pending = probeInFlight.get(absPath);
    if (!pending) {
      pending = probe(absPath);
      probeInFlight.set(absPath, pending);
    }
    const probed = await pending;
    return {
      clip,
      absPath,
      hasAudioStream: probed.hasAudio || clip.hasAudio || clip.trackId === 'A1' || clip.trackId === 'A2',
    };
  };
  const resolvedAll = await mapWithConcurrency(data.clips, 4, resolveAndProbe);
  const lutAbsPath = resolveLutFilePath(
    data.cut.diPreset.lutPresetId,
    data.cut.diPreset.customLutPath,
  );
  const plan = buildDiFilterGraph({
    width: data.cut.width,
    height: data.cut.height,
    fps: data.cut.fps,
    diPreset: data.cut.diPreset,
    lutAbsPath,
    v1Clips: resolvedAll.filter((r) => r.clip.trackId === 'V1'),
    v2Clips: resolvedAll.filter((r) => r.clip.trackId === 'V2'),
    audioClips: resolvedAll.filter((r) => r.clip.trackId === 'A1' || r.clip.trackId === 'A2'),
    outputMp4Path,
  });
  mkdirSync(dirname(outputMp4Path), { recursive: true });
  deps.onProgress?.({
    pct: 0,
    outTimeMs: 0,
    totalDurationMs: plan.totalDurationMs,
    speed: null,
    phase: 'preparing',
    message: '准备启动 FFmpeg DI 渲染管线…',
  });
  await runFfmpegWithProgress({
    binPath: runtime.path,
    args: plan.args,
    totalDurationMs: plan.totalDurationMs,
    ...(deps.signal ? { signal: deps.signal } : {}),
    ...(deps.waitForExitOnAbort ? { waitForExitOnAbort: true } : {}),
    ...(deps.onProgress ? { onProgress: deps.onProgress } : {}),
    ...(deps.spawnFn ? { spawnFn: deps.spawnFn } : {}),
  });
  return {
    outputMp4Path: join(dirname(outputMp4Path), outputMp4Path.split(/[\\/]/).pop()!),
    durationMs: plan.totalDurationMs,
    width: data.cut.width,
    height: data.cut.height,
    activeAudioStreamCount: plan.activeAudioStreamCount,
  };
}
export interface ComposeSceneClipInput {
  readonly assetId: string;
  readonly assetVersionId?: string | null;
  readonly label: string;
  readonly durationMs?: number;
}
export interface ComposeSceneClipsRequest {
  readonly workId: string;
  readonly divisionId: string;
  readonly name?: string;
  readonly transition: 'cut' | 'fade' | 'black';
  readonly quality: 'source' | '1080p';
  readonly clips: readonly ComposeSceneClipInput[];
  readonly diPreset?: AssemblyDiPreset;
  readonly autoCoverageRoughCut?: boolean;
}

export interface CoverageAutoRoughCutResult {
  readonly isCoverage: boolean;
  readonly editDurationMs: number;
  readonly beatCount: number;
  readonly clipInputs: readonly ReplaceAssemblyClipInput[];
}

type CoverageShotRef = Pick<
  SegmentShotBinding,
  'shotId' | 'order' | 'label' | 'coverageRole' | 'coverageStartOffsetSec' | 'coverageDurationSec'
>;

function coverageRolePriority(role: CoverageShotRef['coverageRole'] | undefined): number {
  switch (role) {
    case 'INSERT':
      return 3;
    case 'CU':
    case 'REACTION':
      return 2;
    case 'OTS':
    case 'MCU':
      return 1;
    default:
      return 0;
  }
}

function pickBestTakeForShot(
  shot: CoverageShotRef,
  divisionTakes: readonly DailiesTakeRow[],
): DailiesTakeRow | null {
  const shotTakes = divisionTakes.filter((t) => t.shotId === shot.shotId);
  return (
    shotTakes.find((t) => t.isCircleTake) ??
    shotTakes[shotTakes.length - 1] ??
    null
  );
}

function pickMasterShot(
  shots: readonly SegmentShotBinding[],
  divisionTakes: readonly DailiesTakeRow[],
): { readonly shot: CoverageShotRef; readonly take: DailiesTakeRow } | null {
  const candidates = shots
    .slice()
    .sort((a, b) => {
      const rankRole = (r: CoverageShotRef['coverageRole'] | undefined): number =>
        r === 'MASTER' ? 0 : r === 'WIDE' ? 1 : 2;
      return rankRole(a.coverageRole) - rankRole(b.coverageRole) || a.order - b.order;
    });
  for (const shot of candidates) {
    const take = pickBestTakeForShot(shot, divisionTakes);
    if (take) return { shot, take };
  }
  return null;
}

interface BeatIntervalAssignment {
  readonly startMs: number;
  readonly endMs: number;
  readonly shotStartMs: number;
  readonly priority: number;
  readonly shotId: string | null;
  readonly take: DailiesTakeRow;
  readonly label: string;
}

function assignBeatIntervals(
  beatDurationMs: number,
  master: { readonly shot: CoverageShotRef; readonly take: DailiesTakeRow } | null,
  subSetups: ReadonlyArray<{
    readonly shot: CoverageShotRef;
    readonly take: DailiesTakeRow;
    readonly relStartMs: number;
    readonly relEndMs: number;
    readonly priority: number;
  }>,
  beatLabelPrefix: string,
): BeatIntervalAssignment[] {
  const MIN_DWELL_MS = 1800;
  let slices: BeatIntervalAssignment[] = master
    ? [
        {
          startMs: 0,
          endMs: beatDurationMs,
          shotStartMs: 0,
          priority: -1,
          shotId: master.shot.shotId,
          take: master.take,
          label: `${beatLabelPrefix} · ${master.shot.label}`,
        },
      ]
    : [];

  // Paint sub-setups in ascending priority so INSERT > CU/REACTION > OTS/MCU win overlaps.
  const sortedSubs = subSetups
    .filter((sub) => sub.relEndMs - sub.relStartMs >= MIN_DWELL_MS || !master)
    .slice()
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.relStartMs - b.relStartMs ||
        a.shot.order - b.shot.order,
    );

  for (const sub of sortedSubs) {
    const next: BeatIntervalAssignment[] = [];
    const subItem: BeatIntervalAssignment = {
      startMs: sub.relStartMs,
      endMs: sub.relEndMs,
      shotStartMs: sub.relStartMs,
      priority: sub.priority,
      shotId: sub.shot.shotId,
      take: sub.take,
      label: `${beatLabelPrefix} · ${sub.shot.label}`,
    };

    let inserted = false;
    if (slices.length === 0) {
      slices = [subItem];
      continue;
    }

    for (const seg of slices) {
      if (seg.endMs <= sub.relStartMs || seg.startMs >= sub.relEndMs) {
        if (!inserted && seg.startMs >= sub.relEndMs) {
          next.push(subItem);
          inserted = true;
        }
        next.push(seg);
        continue;
      }
      if (seg.startMs < sub.relStartMs) {
        next.push({ ...seg, endMs: sub.relStartMs });
      }
      if (!inserted) {
        next.push(subItem);
        inserted = true;
      }
      if (seg.endMs > sub.relEndMs) {
        next.push({ ...seg, startMs: sub.relEndMs });
      }
    }
    if (!inserted) {
      next.push(subItem);
    }
    slices = next;
  }

  // Collapse sub-1800ms flicker slivers back to master (if available) or drop tiny edge slivers when multiple slices exist.
  if (slices.length > 1) {
    if (master) {
      const merged: BeatIntervalAssignment[] = [];
      for (const seg of slices) {
        const dur = seg.endMs - seg.startMs;
        if (dur >= MIN_DWELL_MS) {
          const prev = merged[merged.length - 1];
          if (prev && prev.shotId === seg.shotId && prev.endMs === seg.startMs) {
            merged[merged.length - 1] = { ...prev, endMs: seg.endMs };
          } else {
            merged.push(seg);
          }
          continue;
        }
        const masterPiece: BeatIntervalAssignment = {
          startMs: seg.startMs,
          endMs: seg.endMs,
          shotStartMs: 0,
          priority: -1,
          shotId: master.shot.shotId,
          take: master.take,
          label: `${beatLabelPrefix} · ${master.shot.label}`,
        };
        const prev = merged[merged.length - 1];
        if (prev && prev.shotId === master.shot.shotId && prev.endMs === masterPiece.startMs) {
          merged[merged.length - 1] = { ...prev, endMs: masterPiece.endMs };
        } else {
          merged.push(masterPiece);
        }
      }
      // If a trailing/leading master sliver itself is still < 1800ms adjacent to another master, already coalesced above;
      // otherwise coalesce any residual short trailing piece back onto preceding master or leave master-adjacent merged.
      slices = merged;
    } else {
      const stabilized: BeatIntervalAssignment[] = [];
      for (const seg of slices) {
        const dur = seg.endMs - seg.startMs;
        if (dur >= MIN_DWELL_MS || stabilized.length === 0) {
          stabilized.push(seg);
        } else {
          const prev = stabilized[stabilized.length - 1]!;
          stabilized[stabilized.length - 1] = {
            ...prev,
            endMs: seg.endMs,
          };
        }
      }
      slices = stabilized;
    }
  }

  return slices;
}

export function buildCoverageAutoRoughCutClips(
  db: Database.Database,
  projectId: string,
  workId: string,
  divisionId: string,
  options: {
    readonly transition?: 'cut' | 'fade' | 'black';
    readonly durationOf?: (assetId: string, versionId: string | null) => number | null | undefined;
    readonly onTake?: (assetId: string, versionId: string | null) => void;
  } = {},
): CoverageAutoRoughCutResult {
  const production = new PortfolioStructureSync(db).view(projectId)?.state;
  if (!production) {
    return { isCoverage: false, editDurationMs: 0, beatCount: 0, clipInputs: [] };
  }
  const segments: readonly PortfolioSegment[] = production.segments
    .filter((s) => s.workId === workId && s.actOrEpisodeId === divisionId && s.state === 'ACTIVE')
    .slice()
    .sort((a, b) => a.order - b.order);

  if (segments.length === 0) {
    return { isCoverage: false, editDurationMs: 0, beatCount: 0, clipInputs: [] };
  }

  const shotsBySeg = new Map<string, SegmentShotBinding[]>();
  for (const sh of production.shots) {
    if (sh.state !== 'ACTIVE') continue;
    const arr = shotsBySeg.get(sh.segmentId);
    if (arr) arr.push(sh);
    else shotsBySeg.set(sh.segmentId, [sh]);
  }
  for (const arr of shotsBySeg.values()) {
    arr.sort((a, b) => a.order - b.order);
  }

  const isCoverage = segments.some(
    (seg) => seg.productionMode === 'COVERAGE' || (shotsBySeg.get(seg.id)?.length ?? 0) > 1,
  );
  if (!isCoverage) {
    return { isCoverage: false, editDurationMs: 0, beatCount: 0, clipInputs: [] };
  }

  const dailiesRepo = new DailiesTakeRepository(db);
  const divisionTakes = dailiesRepo.listByDivision(projectId, divisionId, { includeArchived: false });
  const assemblyRepo = new AssemblyCutRepository(db);
  const existingVoiceFirstA1Clips = assemblyRepo
    .listCutsByWork(projectId, workId)
    .filter((cut) => cut.divisionId === divisionId)
    .map((cut) => assemblyRepo.getCutWithClips(projectId, cut.id))
    .find((bundle) => bundle?.clips.some((c) => c.trackId === 'A1' && !c.sourceTakeId))
    ?.clips.filter((c) => c.trackId === 'A1');

  const transition = options.transition ?? 'cut';
  const v1Inputs: ReplaceAssemblyClipInput[] = [];
  const a1Inputs: ReplaceAssemblyClipInput[] = [];
  let cursorMs = 0;
  let v1Order = 0;
  let previousEnd: { index: number; availableMs: number } | null = null;
  const takeDuration = (take: DailiesTakeRow): number | null | undefined => {
    const versionId = take.assetVersionId ?? null;
    options.onTake?.(take.assetId, versionId);
    return options.durationOf?.(take.assetId, versionId);
  };

  for (let beatIdx = 0; beatIdx < segments.length; beatIdx++) {
    const seg = segments[beatIdx]!;
    const plannedDurationMs = Math.max(500, Math.round(seg.durationSeconds * 1000));
    const beatStartMs = cursorMs;
    const beatLabelPrefix = `节拍${String(beatIdx + 1).padStart(2, '0')}`;
    const segShots = shotsBySeg.get(seg.id) ?? [];

    let master = pickMasterShot(segShots, divisionTakes);
    if (!master) {
      const segTake =
        divisionTakes.find((t) => (t.segmentId === seg.id || t.segmentIds.includes(seg.id)) && t.isCircleTake) ??
        divisionTakes.find((t) => t.segmentId === seg.id || t.segmentIds.includes(seg.id)) ??
        null;
      if (segTake) {
        master = {
          shot: {
            shotId: segShots[0]?.shotId ?? `${seg.id}:master`,
            order: 0,
            label: segShots[0]?.label ?? 'A机·主镜',
            coverageRole: 'MASTER',
            coverageStartOffsetSec: 0,
            coverageDurationSec: seg.durationSeconds,
          },
          take: segTake,
        };
      }
    }

    const masterAvailableMs = master ? takeDuration(master.take) : null;
    const beatDurationMs = masterAvailableMs && masterAvailableMs < plannedDurationMs
      ? Math.round(masterAvailableMs) : plannedDurationMs;

    const subSetups = segShots
      .filter((sh) => sh.shotId !== master?.shot.shotId)
      .map((sh) => {
        const take = pickBestTakeForShot(sh, divisionTakes);
        if (!take) return null;
        const relStartMs = Math.max(
          0,
          Math.min(beatDurationMs, Math.round((sh.coverageStartOffsetSec ?? 0) * 1000)),
        );
        const rawDurMs = Math.max(
          500,
          Math.round((sh.coverageDurationSec ?? seg.durationSeconds) * 1000),
        );
        const available = takeDuration(take);
        const relEndMs = Math.min(beatDurationMs, relStartMs + Math.min(rawDurMs, available ?? rawDurMs));
        return {
          shot: sh,
          take,
          relStartMs,
          relEndMs,
          priority: coverageRolePriority(sh.coverageRole),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null && x.relEndMs > x.relStartMs);

    const assignments = assignBeatIntervals(beatDurationMs, master, subSetups, beatLabelPrefix);
    if (assignments.length === 0) {
      continue;
    }

    const first = assignments[0];
    const previous = previousEnd && v1Inputs[previousEnd.index];
    const jCutMs = first && first.startMs === 0 && first.endMs > 280 &&
      previous && previousEnd && previous.timelineStartMs + previous.sourceOutMs - previous.sourceInMs === beatStartMs &&
      previousEnd.availableMs >= previous.sourceOutMs + 180 ? 180 : 0;
    if (jCutMs && previous && previousEnd) {
      v1Inputs[previousEnd.index] = { ...previous, sourceOutMs: previous.sourceOutMs + jCutMs };
    }
    previousEnd = null;
    for (let idx = 0; idx < assignments.length; idx++) {
      const piece = assignments[idx]!;
      const startMs = piece.startMs + (idx === 0 ? jCutMs : 0);
      const durMs = piece.endMs - startMs;
      if (durMs <= 0) continue;
      const sourceInMs = Math.max(0, startMs - piece.shotStartMs);
      const isBeatEntry = beatIdx > 0 && idx === 0;
      v1Inputs.push({
        trackId: 'V1',
        clipOrder: v1Order++,
        sourceTakeId: piece.take.id,
        assetId: piece.take.assetId,
        assetVersionId: piece.take.assetVersionId ?? null,
        divisionId,
        segmentId: seg.id,
        shotId: piece.shotId,
        label: piece.label,
        timelineStartMs: beatStartMs + startMs,
        sourceInMs,
        sourceOutMs: sourceInMs + durMs,
        muted: true,
        transitionIn: isBeatEntry ? transition : 'cut',
        transitionMs: isBeatEntry && transition !== 'cut' ? 400 : 0,
        hasAudio: false,
      });
      if (piece.endMs === beatDurationMs) {
        const available = options.durationOf?.(piece.take.assetId, piece.take.assetVersionId ?? null);
        if (available) previousEnd = { index: v1Inputs.length - 1, availableMs: available };
      }
    }

    if (!existingVoiceFirstA1Clips && master) {
      a1Inputs.push({
        trackId: 'A1',
        clipOrder: beatIdx,
        sourceTakeId: master.take.id,
        assetId: master.take.assetId,
        assetVersionId: master.take.assetVersionId ?? null,
        divisionId,
        segmentId: seg.id,
        shotId: master.shot.shotId,
        label: `${beatLabelPrefix} · 主镜同期声`,
        timelineStartMs: beatStartMs,
        sourceInMs: 0,
        sourceOutMs: beatDurationMs,
        fadeInMs: beatIdx > 0 ? 80 : 0,
        fadeOutMs: 80,
        hasAudio: true,
      });
    }

    cursorMs += beatDurationMs;
  }

  if (existingVoiceFirstA1Clips && existingVoiceFirstA1Clips.length > 0) {
    existingVoiceFirstA1Clips.forEach((clip, idx) => {
      a1Inputs.push({
        trackId: 'A1',
        clipOrder: idx,
        sourceTakeId: clip.sourceTakeId,
        assetId: clip.assetId,
        assetVersionId: clip.assetVersionId,
        divisionId: clip.divisionId ?? divisionId,
        segmentId: clip.segmentId,
        shotId: clip.shotId,
        label: clip.label || `对白轨 #${idx + 1}`,
        timelineStartMs: clip.timelineStartMs,
        sourceInMs: clip.sourceInMs,
        sourceOutMs: clip.sourceOutMs,
        volumeDb: clip.volumeDb,
        fadeInMs: clip.fadeInMs,
        fadeOutMs: clip.fadeOutMs,
        hasAudio: true,
        ...(clip.metadata ? { metadata: clip.metadata } : {}),
      });
    });
  }

  return {
    isCoverage: true,
    editDurationMs: cursorMs,
    beatCount: segments.length,
    clipInputs: [...v1Inputs, ...a1Inputs],
  };
}

export async function composeSceneClipsToMp4(
  db: Database.Database,
  projectId: string,
  projectRoot: string,
  request: ComposeSceneClipsRequest,
  outputMp4Path: string,
  deps: RenderCutDeps = {},
): Promise<{
  readonly cutId: string;
  readonly outputMp4Path: string;
  readonly durationMs: number;
  readonly width: number;
  readonly height: number;
}> {
  const repo = new AssemblyCutRepository(db);
  const probe = deps.probeMedia ?? ((p: string) => probeMediaFile(p));
  let sourceDims: { readonly width: number; readonly height: number } | null = null;
  const clipInputs: ReplaceAssemblyClipInput[] = [];

  const assetKey = (assetId: string, versionId: string | null): string => JSON.stringify([assetId, versionId]);
  const candidates = new Map<string, readonly [string, string | null]>();
  const coveragePlan =
    request.autoCoverageRoughCut !== false
      ? buildCoverageAutoRoughCutClips(db, projectId, request.workId, request.divisionId, {
          transition: request.transition,
          onTake: (assetId, versionId) => candidates.set(assetKey(assetId, versionId), [assetId, versionId]),
        })
      : { isCoverage: false, editDurationMs: 0, beatCount: 0, clipInputs: [] };

  if (coveragePlan.isCoverage) {
    const probeByAsset = new Map<string, ProbedMediaInfo>();
    for (const clip of coveragePlan.clipInputs) {
      const versionId = clip.assetVersionId ?? null;
      candidates.set(assetKey(clip.assetId, versionId), [clip.assetId, versionId]);
    }
    for (const [key, [assetId, versionId]] of candidates) {
      const absPath = resolveProjectAssetFile(db, projectId, projectRoot, assetId, versionId);
      probeByAsset.set(key, await probe(absPath));
    }
    const { clipInputs: rawClips } = buildCoverageAutoRoughCutClips(db, projectId, request.workId, request.divisionId, {
      transition: request.transition,
      durationOf: (assetId, versionId) => {
        const duration = probeByAsset.get(assetKey(assetId, versionId))?.durationMs;
        return duration && duration > 0 ? duration : null;
      },
    });
    if (rawClips.filter((c) => c.trackId === 'V1').length === 0) {
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_CONTRACT,
        '请至少先为当前多角度场次生成或导入 1 个可用机位视频再合成',
      );
    }
    for (const c of rawClips) {
      const versionId = c.assetVersionId ?? null;
      const probed = probeByAsset.get(assetKey(c.assetId, versionId)) ??
        await probe(resolveProjectAssetFile(db, projectId, projectRoot, c.assetId, versionId));
      if (
        !sourceDims &&
        c.trackId === 'V1' &&
        typeof probed.width === 'number' &&
        probed.width >= 2 &&
        typeof probed.height === 'number' &&
        probed.height >= 2
      ) {
        sourceDims = {
          width: probed.width % 2 === 0 ? probed.width : probed.width + 1,
          height: probed.height % 2 === 0 ? probed.height : probed.height + 1,
        };
      }
      if (c.trackId === 'A1' && !probed.hasAudio) {
        continue;
      }
      const available = probed.durationMs && probed.durationMs > 0 ? probed.durationMs : c.sourceOutMs;
      const sourceOutMs = Math.min(c.sourceOutMs, available);
      if (sourceOutMs <= c.sourceInMs) continue;
      clipInputs.push({ ...c, sourceOutMs });
    }
  } else {
    let cursorMs = 0;
    for (let i = 0; i < request.clips.length; i++) {
      const item = request.clips[i]!;
      const absPath = resolveProjectAssetFile(
        db,
        projectId,
        projectRoot,
        item.assetId,
        item.assetVersionId ?? null,
      );
      const probed = await probe(absPath);
      if (
        !sourceDims &&
        typeof probed.width === 'number' &&
        probed.width >= 2 &&
        typeof probed.height === 'number' &&
        probed.height >= 2
      ) {
        sourceDims = {
          width: probed.width % 2 === 0 ? probed.width : probed.width + 1,
          height: probed.height % 2 === 0 ? probed.height : probed.height + 1,
        };
      }
      const plannedMs = item.durationMs ?? probed.durationMs ?? 5000;
      const durMs = probed.durationMs && probed.durationMs > 0
        ? Math.min(Math.max(500, plannedMs), probed.durationMs) : Math.max(500, plannedMs);
      clipInputs.push({
        trackId: 'V1' as const,
        clipOrder: i,
        assetId: item.assetId,
        assetVersionId: item.assetVersionId ?? null,
        divisionId: request.divisionId,
        label: item.label,
        timelineStartMs: cursorMs,
        sourceInMs: 0,
        sourceOutMs: durMs,
        transitionIn: i === 0 ? 'cut' : request.transition,
        transitionMs: i === 0 || request.transition === 'cut' ? 0 : 400,
        hasAudio: probed.hasAudio,
      });
      cursorMs += durMs;
    }
  }
  const workLink = db
    .prepare('SELECT category FROM t_work_link WHERE project_id = ? AND story_id = ?')
    .get(projectId, request.workId) as { category: 'MOVIE' | 'SHORT_DRAMA' } | undefined;
  const platform = workLink?.category ?? 'MOVIE';
  let targetDims: { readonly width: number; readonly height: number };
  if (request.quality === 'source' && sourceDims) {
    targetDims = sourceDims;
  } else {
    const dpRepo = new SceneDpLockRepository(db);
    const sceneLock = dpRepo.findBySceneId(projectId, request.divisionId);
    const workLock =
      sceneLock?.enabled
        ? sceneLock
        : dpRepo.listByWorkId(projectId, request.workId).find((l) => l.enabled);
    const aspectRatio =
      workLock?.aspectRatio ?? (platform === 'SHORT_DRAMA' ? '16:9' : '21:9');
    targetDims = resolveAspectRatioDimensions(aspectRatio, { highRes2K: false, platform });
  }
  const cut = repo.createCut({
    projectId,
    workId: request.workId,
    divisionId: request.divisionId,
    platform,
    name: request.name ?? '场景一键合成',
    width: targetDims.width,
    height: targetDims.height,
    ...(request.diPreset ? { diPreset: request.diPreset } : {}),
  });
  try {
    repo.replaceClips(projectId, cut.id, clipInputs);
    const rendered = await renderAssemblyCutToMp4(
      db,
      projectId,
      projectRoot,
      cut.id,
      outputMp4Path,
      { ...deps, waitForExitOnAbort: true },
    );
    return { cutId: cut.id, ...rendered };
  } finally {
    try {
      db.prepare('DELETE FROM t_assembly_clip WHERE project_id = ? AND cut_id = ?').run(
        projectId,
        cut.id,
      );
      db.prepare('DELETE FROM t_assembly_cut WHERE project_id = ? AND id = ?').run(
        projectId,
        cut.id,
      );
    } catch {
      /* best-effort cleanup of transient compose cut */
    }
  }
}
export interface SceneConcatEntryStatus {
  readonly sceneId: string;
  readonly title: string;
  readonly orderIndex: number;
  readonly ready: boolean;
  readonly assetId: string | null;
  readonly assetVersionId: string | null;
  readonly durationMs: number | null;
}
export interface ConcatScenesPreviewResult {
  readonly workId: string;
  readonly totalScenes: number;
  readonly readyScenes: number;
  readonly missingSceneIds: readonly string[];
  readonly totalDurationMs: number;
  readonly scenes: readonly SceneConcatEntryStatus[];
}
export function previewConcatSceneVideos(
  db: Database.Database,
  projectId: string,
  workId: string,
): ConcatScenesPreviewResult {
  const scenes = db
    .prepare(
      `SELECT sc.id, sc.title,
              ROW_NUMBER() OVER (ORDER BY a.sort_order ASC, sq.sort_order ASC, sc.sort_order ASC) - 1 AS orderIndex
       FROM t_story_scene sc
       JOIN t_story_sequence sq ON sq.id = sc.sequence_id AND sq.deleted_at IS NULL
       JOIN t_story_act a ON a.id = sq.act_id AND a.deleted_at IS NULL
       WHERE a.project_id = ? AND a.story_id = ? AND sc.deleted_at IS NULL
       ORDER BY a.sort_order ASC, sq.sort_order ASC, sc.sort_order ASC`,
    )
    .all(projectId, workId) as Array<{ id: string; title: string | null; orderIndex: number }>;
  const entries: SceneConcatEntryStatus[] = [];
  const missingSceneIds: string[] = [];
  let readyScenes = 0;
  let totalDurationMs = 0;
  for (const scene of scenes) {
    const composedTake = db
      .prepare(
        `SELECT d.asset_id AS assetId, d.asset_version_id AS assetVersionId,
                COALESCE(d.duration_ms, a.duration_ms) AS durationMs
         FROM t_dailies_take d
         JOIN t_asset a ON a.id = d.asset_id AND a.deleted_at IS NULL
         WHERE d.project_id = ? AND d.work_id = ? AND d.division_id = ?
           AND d.scope = 'SCENE' AND d.source_kind = 'COMPOSED' AND d.archived_at IS NULL
         ORDER BY d.is_circle_take DESC, d.created_at DESC
         LIMIT 1`,
      )
      .get(projectId, workId, scene.id) as
      | { assetId: string; assetVersionId: string | null; durationMs: number | null }
      | undefined;
    const fallbackAsset = composedTake
      ? undefined
      : (db
          .prepare(
            `SELECT id AS assetId, current_version_id AS assetVersionId, duration_ms AS durationMs
             FROM t_asset
             WHERE project_id = ? AND type = 'VIDEO' AND deleted_at IS NULL
               AND json_valid(metadata) AND json_extract(metadata, '$.divisionId') = ?
             ORDER BY created_at DESC
             LIMIT 1`,
          )
          .get(projectId, scene.id) as
          | { assetId: string; assetVersionId: string | null; durationMs: number | null }
          | undefined);
    const chosen = composedTake ?? fallbackAsset;
    const ready = Boolean(chosen?.assetId);
    if (ready) {
      readyScenes += 1;
      totalDurationMs += Math.max(0, chosen?.durationMs ?? 0);
    } else {
      missingSceneIds.push(scene.id);
    }
    entries.push({
      sceneId: scene.id,
      title: scene.title?.trim() || `第 ${scene.orderIndex + 1} 场`,
      orderIndex: scene.orderIndex,
      ready,
      assetId: chosen?.assetId ?? null,
      assetVersionId: chosen?.assetVersionId ?? null,
      durationMs: chosen?.durationMs ?? null,
    });
  }
  return {
    workId,
    totalScenes: scenes.length,
    readyScenes,
    missingSceneIds,
    totalDurationMs,
    scenes: entries,
  };
}
export interface ConcatScenesExportResult {
  readonly assetId: string;
  readonly storagePath: string;
  readonly durationMs: number;
  readonly sceneCount: number;
}
export async function concatSceneVideosToFilmMp4(
  db: Database.Database,
  projectId: string,
  projectRoot: string,
  workId: string,
  options: {
    readonly title?: string;
    readonly sceneIds?: readonly string[];
  } = {},
  deps: RenderCutDeps = {},
): Promise<ConcatScenesExportResult> {
  const runtime = resolveFfmpegRuntime({
    ...(deps.customFfmpegPath !== undefined ? { customPath: deps.customFfmpegPath } : {}),
    ...(deps.userDataPath !== undefined ? { userDataPath: deps.userDataPath } : {}),
  });
  if (!runtime.found || !runtime.path) {
    throw new HairuiboError(
      DB_ERROR_CODES.RECORD_NOT_FOUND,
      '未检测到可用 FFmpeg 运行时，请先点击“一键安装 FFmpeg”或到设置页指定路径。',
    );
  }
  const preview = previewConcatSceneVideos(db, projectId, workId);
  const selected = options.sceneIds?.length
    ? preview.scenes.filter((s) => options.sceneIds!.includes(s.sceneId) && s.ready && s.assetId)
    : preview.scenes.filter((s) => s.ready && s.assetId);
  if (selected.length === 0) {
    throw new HairuiboError(
      DB_ERROR_CODES.RECORD_NOT_FOUND,
      '尚未检测到已成片的场次视频，请先完成至少一场“剪辑合片”渲染后再拼接全片。',
    );
  }
  const inputPaths = selected.map((s) =>
    resolveProjectAssetFile(db, projectId, projectRoot, s.assetId!, s.assetVersionId),
  );
  const exportsDir = join(projectRoot, 'assets', 'exports');
  mkdirSync(exportsDir, { recursive: true });
  const stamp = `${Date.now()}_${randomUUID().slice(0, 8)}`;
  const listPath = join(exportsDir, `film_concat_${stamp}.txt`);
  const listContent = inputPaths
    .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
    .join('\n');
  writeFileSync(listPath, listContent, 'utf8');
  const safeTitle = (options.title?.trim() || '全片成片')
    .replace(/[\\/:*?"<>|]/g, '_')
    .slice(0, 48);
  const outputRel = `assets/exports/${safeTitle}_${stamp}.mp4`;
  const outputAbs = join(projectRoot, outputRel);
  const totalDurationMs = Math.max(
    1000,
    selected.reduce((sum, s) => sum + (s.durationMs ?? 5000), 0),
  );
  try {
    try {
      await runFfmpegWithProgress({
        binPath: runtime.path,
        args: [
          '-y',
          '-progress',
          'pipe:1',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listPath,
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          outputAbs,
        ],
        totalDurationMs,
        waitForExitOnAbort: true,
        ...(deps.signal ? { signal: deps.signal } : {}),
        ...(deps.onProgress ? { onProgress: deps.onProgress } : {}),
        ...(deps.spawnFn ? { spawnFn: deps.spawnFn } : {}),
      });
    } catch (err) {
      if (deps.signal?.aborted) throw err;
      rmSync(outputAbs, { force: true });
      await runFfmpegWithProgress({
        binPath: runtime.path,
        args: [
          '-y',
          '-progress',
          'pipe:1',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listPath,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '18',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-movflags',
          '+faststart',
          outputAbs,
        ],
        totalDurationMs,
        waitForExitOnAbort: true,
        ...(deps.signal ? { signal: deps.signal } : {}),
        ...(deps.onProgress ? { onProgress: deps.onProgress } : {}),
        ...(deps.spawnFn ? { spawnFn: deps.spawnFn } : {}),
      });
    }
  } catch (err) {
    rmSync(outputAbs, { force: true });
    throw err;
  } finally {
    rmSync(listPath, { force: true });
  }
  const outputStat = statSync(outputAbs);
  if (!outputStat.isFile() || outputStat.size <= 0) {
    rmSync(outputAbs, { force: true });
    throw new Error('全片拼接输出文件缺失或为空。');
  }
  const probedOut = await (deps.probeMedia ?? probeMediaFile)(outputAbs);
  const actualDurationMs =
    typeof probedOut.durationMs === 'number' && probedOut.durationMs > 0
      ? probedOut.durationMs
      : totalDurationMs;
  const sizeBytes = outputStat.size;
  const sha256 = await new Promise<string>((resolveHash, rejectHash) => {
    const hash = createHash('sha256');
    const rs = createReadStream(outputAbs);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolveHash(hash.digest('hex')));
    rs.on('error', rejectHash);
  });
  const assetRepo = new AssetRepository(db);
  const created = assetRepo.create({
    projectId,
    type: 'VIDEO',
    name: `${safeTitle}.mp4`,
    mimeType: 'video/mp4',
    storagePath: outputRel,
    sizeBytes,
    hashSha256: sha256,
    durationMs: actualDurationMs,
    metadata: JSON.stringify({
      role: 'FILM_CONCAT_MASTER',
      workId,
      sceneIds: selected.map((s) => s.sceneId),
    }),
  });
  return {
    assetId: created.id,
    storagePath: outputRel,
    durationMs: actualDurationMs,
    sceneCount: selected.length,
  };
}
