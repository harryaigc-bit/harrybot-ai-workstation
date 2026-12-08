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
  type AssemblyClipRow,
  type AssemblyDiPreset,
  type AssemblyFrameRate,
} from '@hairuibo/database';
import { HairuiboError, DB_ERROR_CODES, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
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
    const audioStart = Math.max(0, clip.timelineStartMs + jCutLeadMs);
    audioSpecs.push({
      inputIndex: registerInput(item.absPath),
      trackId: 'V1',
      inMs: aIn,
      outMs: aOut,
      timelineStartMs: audioStart,
      fadeInMs: clip.fadeInMs,
      fadeOutMs: clip.fadeOutMs,
      volumeDb: clip.volumeDb,
      ...(v1VolumeRatio < 0.999 ? { volumeRatio: v1VolumeRatio } : {}),
    });
    cursorMs = Math.max(cursorMs, audioStart + (aOut - aIn));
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
  const targetLufs = diPreset.targetLufs ?? -16;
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
function resolveProjectAssetFile(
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
  const cut = repo.createCut({
    projectId,
    workId: request.workId,
    divisionId: request.divisionId,
    name: request.name ?? '场景一键合成',
    ...(request.diPreset ? { diPreset: request.diPreset } : {}),
  });
  const probe = deps.probeMedia ?? ((p: string) => probeMediaFile(p));
  let cursorMs = 0;
  const clipInputs = [];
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
    const durMs = Math.max(500, item.durationMs ?? probed.durationMs ?? 5000);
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
      `SELECT id, title, order_index AS orderIndex
       FROM t_story_scene
       WHERE project_id = ? AND story_id = ? AND deleted_at IS NULL
       ORDER BY order_index ASC`,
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
           AND d.scope_kind = 'SCENE' AND d.source = 'COMPOSED'
         ORDER BY d.is_circled DESC, d.created_at DESC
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
        ...(deps.signal ? { signal: deps.signal } : {}),
        ...(deps.onProgress ? { onProgress: deps.onProgress } : {}),
        ...(deps.spawnFn ? { spawnFn: deps.spawnFn } : {}),
      });
    } catch (err) {
      if (deps.signal?.aborted) throw err;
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
        ...(deps.signal ? { signal: deps.signal } : {}),
        ...(deps.onProgress ? { onProgress: deps.onProgress } : {}),
        ...(deps.spawnFn ? { spawnFn: deps.spawnFn } : {}),
      });
    }
  } finally {
    rmSync(listPath, { force: true });
  }
  const outputStat = statSync(outputAbs);
  if (!outputStat.isFile() || outputStat.size <= 0) {
    throw new Error('全片拼接输出文件缺失或为空。');
  }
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
    durationMs: totalDurationMs,
    metadata: JSON.stringify({
      role: 'FILM_CONCAT_MASTER',
      workId,
      sceneIds: selected.map((s) => s.sceneId),
    }),
  });
  return {
    assetId: created.id,
    storagePath: outputRel,
    durationMs: totalDurationMs,
    sceneCount: selected.length,
  };
}
