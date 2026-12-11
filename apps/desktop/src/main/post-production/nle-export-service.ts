import { randomUUID } from 'node:crypto';
import { copyFile, link, lstat, mkdir, realpath, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type Database from 'better-sqlite3';
import { DailiesTakeRepository, SceneDpLockRepository, type DailiesTakeRow } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  NleExportFormat,
  NleExportFrameRate,
  NleExportPreviewRequest,
  NleExportPreviewResponse,
  NleExportRunRequest,
  NleExportRunResponse,
  NleExportScope,
  NleMediaTransferMode,
} from '@hairuibo/ipc-contracts';
import {
  buildFcpxml,
  buildOtio,
  resolveAspectRatioDimensions,
  sanitizeExportSegmentName,
  type NleClip,
  type NleExportProject,
  type NleMediaRef,
  type NleSceneMarker,
} from '@hairuibo/nle-export';
import type { PortfolioSegment, PortfolioWork } from '@hairuibo/portfolio-domain';
import { PortfolioStructureSync } from '@hairuibo/portfolio-production';
import { probeMediaFile, type ProbedMediaInfo } from './media-probe';
export interface NleExportFsOps {
  readonly mkdir: (dirPath: string) => Promise<void>;
  readonly copyFile: (srcPath: string, destPath: string) => Promise<void>;
  readonly link: (srcPath: string, destPath: string) => Promise<void>;
  readonly writeFile: (filePath: string, content: string) => Promise<void>;
}
const DEFAULT_FS_OPS: NleExportFsOps = {
  mkdir: async (dirPath) => {
    await mkdir(dirPath, { recursive: true });
  },
  copyFile: async (srcPath, destPath) => {
    await copyFile(srcPath, destPath);
  },
  link: async (srcPath, destPath) => {
    await link(srcPath, destPath);
  },
  writeFile: async (filePath, content) => {
    await writeFile(filePath, content, 'utf8');
  },
};
export interface NleExportServiceDeps {
  readonly fsOps?: Partial<NleExportFsOps>;
  readonly probeMedia?: (absPath: string) => Promise<ProbedMediaInfo>;
  readonly now?: () => Date;
}
interface ResolvedAssetLocation {
  readonly absPath: string;
  readonly ext: string;
  readonly valid: boolean;
  readonly reason?: string;
}
interface PlannedTakeEntry {
  readonly take: DailiesTakeRow;
  readonly assetLoc: ResolvedAssetLocation;
  readonly probed: ProbedMediaInfo | null;
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly sceneOrder: number;
  readonly segmentId: string;
  readonly segmentOrder: number;
  readonly lane: number;
  readonly timelineOffsetMs: number;
  readonly durationMs: number;
  readonly clipName: string;
  readonly coverageRole: string | null;
  readonly cameraSlot: string | null;
  readonly lensMm: number | null;
  readonly exportSubdirSegments: readonly string[];
  readonly exportFileBase: string;
}
interface AssemblyPlan {
  readonly work: PortfolioWork;
  readonly workTitle: string;
  readonly sequenceName: string;
  readonly fps: NleExportFrameRate;
  readonly aspectRatio: ReturnType<typeof resolveAspectRatioDimensions>['aspectRatio'];
  readonly width: number;
  readonly height: number;
  readonly sceneCount: number;
  readonly segmentCount: number;
  readonly primaryClipCount: number;
  readonly overlayClipCount: number;
  readonly missingSegmentCount: number;
  readonly totalMarkerCount: number;
  readonly estimatedDurationMs: number;
  readonly missingMediaCount: number;
  readonly warnings: readonly string[];
  readonly sceneMarkers: readonly NleSceneMarker[];
  readonly plannedTakes: readonly PlannedTakeEntry[];
}
function isInsideRoot(root: string, candidate: string): boolean {
  const normalizedRoot = process.platform === 'win32' ? root.toLowerCase() : root;
  const normalizedCandidate =
    process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  const rel = relative(normalizedRoot, normalizedCandidate);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}
async function resolveProjectAssetPath(
  db: Database.Database,
  projectId: string,
  projectRoot: string,
  take: DailiesTakeRow,
): Promise<ResolvedAssetLocation> {
  let storagePath: string | null = null;
  let mimeType: string = take.mimeType;
  if (take.assetVersionId) {
    const row = db
      .prepare(
        `SELECT av.storage_path, COALESCE(av.mime_type, a.mime_type) AS mime_type, a.deleted_at
         FROM t_asset_version av
         JOIN t_asset a ON a.id = av.asset_id
         WHERE av.id = ? AND av.asset_id = ? AND a.project_id = ?`,
      )
      .get(take.assetVersionId, take.assetId, projectId) as
      | { storage_path: string; mime_type: string; deleted_at: string | null }
      | undefined;
    if (row && !row.deleted_at) {
      storagePath = row.storage_path;
      mimeType = row.mime_type || mimeType;
    }
  } else {
    const row = db
      .prepare(
        `SELECT COALESCE(av.storage_path, a.storage_path) AS storage_path,
                COALESCE(av.mime_type, a.mime_type) AS mime_type,
                a.deleted_at
         FROM t_asset a
         LEFT JOIN t_asset_version av ON av.id = a.current_version_id
         WHERE a.id = ? AND a.project_id = ?`,
      )
      .get(take.assetId, projectId) as
      | { storage_path: string; mime_type: string; deleted_at: string | null }
      | undefined;
    if (row && !row.deleted_at) {
      storagePath = row.storage_path;
      mimeType = row.mime_type || mimeType;
    }
  }
  const fallbackExt = mimeType.includes('webm')
    ? '.webm'
    : mimeType.includes('quicktime')
      ? '.mov'
      : '.mp4';
  if (!storagePath || storagePath.includes('\0') || storagePath.split(/[/\\]/).includes('..')) {
    return { absPath: '', ext: fallbackExt, valid: false, reason: '无效或已删除的资产路径' };
  }
  const resolvedRoot = resolve(projectRoot);
  const resolvedCandidate = isAbsolute(storagePath)
    ? resolve(storagePath)
    : resolve(resolvedRoot, storagePath);
  if (!isInsideRoot(resolvedRoot, resolvedCandidate)) {
    return { absPath: resolvedCandidate, ext: fallbackExt, valid: false, reason: '资产路径越界' };
  }
  try {
    let current = resolvedRoot;
    const segments = relative(resolvedRoot, resolvedCandidate).split(sep).filter(Boolean);
    for (let i = 0; i < segments.length; i++) {
      current = join(current, segments[i]!);
      const st = await lstat(current);
      if (st.isSymbolicLink()) {
        return { absPath: resolvedCandidate, ext: fallbackExt, valid: false, reason: '禁止符号链接资产' };
      }
      if (i === segments.length - 1 && !st.isFile()) {
        return { absPath: resolvedCandidate, ext: fallbackExt, valid: false, reason: '资产文件不存在' };
      }
    }
    const realRoot = await realpath(resolvedRoot);
    const realFile = await realpath(resolvedCandidate);
    if (!isInsideRoot(realRoot, realFile)) {
      return { absPath: resolvedCandidate, ext: fallbackExt, valid: false, reason: '真实路径越界' };
    }
    return {
      absPath: realFile,
      ext: extname(realFile) || fallbackExt,
      valid: true,
    };
  } catch {
    return { absPath: resolvedCandidate, ext: fallbackExt, valid: false, reason: '物理文件缺失' };
  }
}
function chooseLatestTake(takes: readonly DailiesTakeRow[]): DailiesTakeRow | undefined {
  if (takes.length === 0) return undefined;
  return takes
    .slice()
    .sort((a, b) => b.takeNumber - a.takeNumber || b.createdAt.localeCompare(a.createdAt))[0];
}
function normalizeScope(scope?: NleExportScope): NleExportScope {
  return scope === 'SCENE' ? 'SCENE' : 'WORK';
}
function normalizeFps(fps?: NleExportFrameRate): NleExportFrameRate {
  if (fps === 23.976 || fps === 25 || fps === 30) return fps;
  return 24;
}
async function buildAssemblyPlan(
  db: Database.Database,
  projectRoot: string,
  input: NleExportPreviewRequest,
  deps: NleExportServiceDeps = {},
): Promise<AssemblyPlan> {
  const storyRow = db
    .prepare('SELECT id, title FROM t_story WHERE id = ? AND project_id = ? AND deleted_at IS NULL')
    .get(input.workId, input.projectId) as { id: string; title: string } | undefined;
  if (!storyRow) {
    throw new HairuiboError(STORY_ERROR_CODES.STORY_NOT_FOUND, '找不到对应的作品记录');
  }
  const production = new PortfolioStructureSync(db).view(input.projectId)?.state;
  const work = production?.works.find((w) => w.id === input.workId);
  if (!production || !work) {
    throw new HairuiboError(PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_CONTRACT, '作品尚未初始化作品集结构');
  }
  const scope = normalizeScope(input.scope);
  const fps = normalizeFps(input.fps);
  const includeAllCoverage = input.includeAllCoverageSetups !== false;
  const includeAlternateTakes = input.includeAlternateTakes === true;
  const fallbackToLatest = input.fallbackToLatestTake !== false;
  const divisionMeta = new Map<string, { readonly title: string; readonly order: number }>();
  const sceneMetaRows = db
    .prepare(
      `SELECT s.id, COALESCE(s.title, '未命名分场') AS title
       FROM t_story_scene s
       JOIN t_story_sequence q ON q.id = s.sequence_id AND q.deleted_at IS NULL
       JOIN t_story_act a ON a.id = q.act_id AND a.deleted_at IS NULL
       WHERE a.story_id = ? AND a.project_id = ? AND s.deleted_at IS NULL
       ORDER BY a.sort_order ASC, q.sort_order ASC, s.sort_order ASC, s.created_at ASC, s.id ASC`,
    )
    .all(input.workId, input.projectId) as Array<{ id: string; title: string }>;
  sceneMetaRows.forEach((row, idx) => {
    divisionMeta.set(row.id, { title: row.title, order: idx });
  });
  const actMetaRows = db
    .prepare(
      `SELECT id, COALESCE(title, '未命名分幕') AS title
       FROM t_story_act
       WHERE story_id = ? AND project_id = ? AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC, id ASC`,
    )
    .all(input.workId, input.projectId) as Array<{ id: string; title: string }>;
  actMetaRows.forEach((row, idx) => {
    if (!divisionMeta.has(row.id)) {
      divisionMeta.set(row.id, { title: row.title, order: sceneMetaRows.length + idx });
    }
  });
  const activeDivisions = production.divisions
    .filter((d) => d.workId === input.workId && !d.detachedAt)
    .filter((d) => (scope === 'SCENE' && input.divisionId ? d.id === input.divisionId : true))
    .slice()
    .sort((a, b) => {
      const ordA = divisionMeta.get(a.id)?.order ?? Number.MAX_SAFE_INTEGER;
      const ordB = divisionMeta.get(b.id)?.order ?? Number.MAX_SAFE_INTEGER;
      return ordA - ordB;
    });
  if (scope === 'SCENE' && activeDivisions.length === 0) {
    throw new HairuiboError(PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_CONTRACT, '找不到指定场次');
  }
  const dpLockRepo = new SceneDpLockRepository(db);
  const dailiesRepo = new DailiesTakeRepository(db);
  const allTakes =
    scope === 'SCENE' && input.divisionId
      ? dailiesRepo.listByDivision(input.projectId, input.divisionId, { includeArchived: false })
      : dailiesRepo.listByWorkId(input.projectId, input.workId, { includeArchived: false });
  let detectedRatio = input.aspectRatio ?? null;
  if (!detectedRatio) {
    for (const div of activeDivisions) {
      const lock = dpLockRepo.findBySceneId(input.projectId, div.id);
      if (lock?.enabled) {
        detectedRatio = lock.aspectRatio;
        break;
      }
    }
  }
  if (!detectedRatio) {
    detectedRatio = work.kind === 'SHORT_DRAMA' ? '9:16' : '16:9';
  }
  const { aspectRatio, width, height } = resolveAspectRatioDimensions(detectedRatio);
  const probe = deps.probeMedia ?? ((p: string) => probeMediaFile(p));
  const warnings: string[] = [];
  const plannedTakes: PlannedTakeEntry[] = [];
  const sceneMarkers: NleSceneMarker[] = [];
  const assetLocationCache = new Map<string, ResolvedAssetLocation>();
  const probedCache = new Map<string, ProbedMediaInfo>();
  const inspectTakeAsset = async (
    take: DailiesTakeRow,
  ): Promise<{ assetLoc: ResolvedAssetLocation; probed: ProbedMediaInfo | null }> => {
    const cacheKey = `${take.assetId}:${take.assetVersionId ?? ''}`;
    let assetLoc = assetLocationCache.get(cacheKey);
    if (!assetLoc) {
      assetLoc = await resolveProjectAssetPath(db, input.projectId, projectRoot, take);
      assetLocationCache.set(cacheKey, assetLoc);
    }
    if (!assetLoc.valid) {
      return { assetLoc, probed: null };
    }
    let probed = probedCache.get(assetLoc.absPath);
    if (!probed) {
      probed = await probe(assetLoc.absPath);
      probedCache.set(assetLoc.absPath, probed);
    }
    return { assetLoc, probed };
  };
  let cursorMs = 0;
  let segmentCount = 0;
  let missingSegmentCount = 0;
  let missingMediaCount = 0;
  let totalMarkerCount = 0;
  for (const [sceneIndex, division] of activeDivisions.entries()) {
    const sceneTitle =
      divisionMeta.get(division.id)?.title ?? division.detachedTitle ?? `第${sceneIndex + 1}场`;
    sceneMarkers.push({ timeMs: cursorMs, name: sceneTitle });
    const segments: readonly PortfolioSegment[] = production.segments
      .filter((s) => s.actOrEpisodeId === division.id && s.state === 'ACTIVE')
      .slice()
      .sort((a, b) => a.order - b.order);
    const divisionTakes = allTakes.filter((t) => t.divisionId === division.id);
    for (const [segIdx, seg] of segments.entries()) {
      segmentCount += 1;
      const segStartMs = cursorMs;
      const segShots = production.shots
        .filter((sh) => sh.segmentId === seg.id && sh.state === 'ACTIVE')
        .slice()
        .sort((a, b) => a.order - b.order);
      const segTakes = divisionTakes.filter(
        (t) => t.segmentId === seg.id || t.segmentIds.includes(seg.id),
      );
      let chosenDurationMs = Math.max(1000, Math.round(seg.durationSeconds * 1000));
      let hasPrimaryClip = false;
      const sceneFolder = `${String(sceneIndex + 1).padStart(2, '0')}_${sanitizeExportSegmentName(sceneTitle, 'Scene')}`;
      const beatFolder = `Beat_${String(segIdx + 1).padStart(2, '0')}`;
function preferredCoverageLane(role: string | undefined): number {
  switch (role) {
    case 'OTS':
    case 'MCU':
      return 1;
    case 'CU':
    case 'REACTION':
      return 2;
    case 'INSERT':
    case 'CUSTOM':
    case 'WIDE':
    default:
      return 3;
  }
}

      if (segShots.length > 0) {
        const isCoverageBeat = seg.productionMode === 'COVERAGE' || segShots.length > 1;
        const shotPickById = new Map<string, DailiesTakeRow>();
        const shotTakesById = new Map<string, DailiesTakeRow[]>();
        for (const shot of segShots) {
          const matching = segTakes.filter((t) => t.shotId === shot.shotId);
          shotTakesById.set(shot.shotId, matching);
          const circled = matching.find((t) => t.isCircleTake);
          if (circled) shotPickById.set(shot.shotId, circled);
          else if (fallbackToLatest) {
            const latest = chooseLatestTake(matching);
            if (latest) shotPickById.set(shot.shotId, latest);
          }
        }
        const primaryShot =
          segShots.find((sh) => {
            const matching = shotTakesById.get(sh.shotId) ?? [];
            return (
              (sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') &&
              matching.some((t) => t.isCircleTake)
            );
          }) ??
          segShots.find((sh) => (shotTakesById.get(sh.shotId) ?? []).some((t) => t.isCircleTake)) ??
          segShots.find(
            (sh) =>
              (sh.coverageRole === 'MASTER' || sh.coverageRole === 'WIDE') &&
              shotPickById.has(sh.shotId),
          ) ??
          segShots.find((sh) => shotPickById.has(sh.shotId));
        if (primaryShot && shotPickById.has(primaryShot.shotId)) {
          const primaryTake = shotPickById.get(primaryShot.shotId)!;
          const { assetLoc, probed } = await inspectTakeAsset(primaryTake);
          const resolvedDur =
            probed?.durationMs ?? primaryTake.durationMs ?? chosenDurationMs;
          chosenDurationMs = isCoverageBeat
            ? Math.max(1000, Math.round(seg.durationSeconds * 1000))
            : Math.max(1000, resolvedDur);
          if (!assetLoc.valid) {
            missingMediaCount += 1;
            warnings.push(`「${sceneTitle}」第${segIdx + 1}段主机位媒体不可用：${assetLoc.reason ?? '缺失'}`);
          } else {
            hasPrimaryClip = true;
            totalMarkerCount += primaryTake.issueMarkers.length;
            plannedTakes.push({
              take: primaryTake,
              assetLoc,
              probed,
              sceneId: division.id,
              sceneTitle,
              sceneOrder: sceneIndex,
              segmentId: seg.id,
              segmentOrder: segIdx,
              lane: 0,
              timelineOffsetMs: segStartMs,
              durationMs: chosenDurationMs,
              clipName: `${sanitizeExportSegmentName(sceneTitle)}_${beatFolder}_${sanitizeExportSegmentName(primaryShot.label || primaryShot.coverageRole || 'Master')}_T${primaryTake.takeNumber}`,
              coverageRole: primaryShot.coverageRole ?? null,
              cameraSlot: primaryShot.cameraSlot ?? null,
              lensMm: primaryShot.lensMm ?? null,
              exportSubdirSegments: ['Media', sceneFolder, beatFolder],
              exportFileBase: sanitizeExportSegmentName(
                `${primaryShot.cameraSlot ?? 'CamA'}_${primaryShot.coverageRole ?? 'MASTER'}_T${primaryTake.takeNumber}`,
              ),
            });
          }
          const laneIntervals = new Map<number, Array<readonly [number, number]>>();
          const reserveLane = (desiredLane: number, startMs: number, endMs: number): number => {
            let candidate = Math.max(1, desiredLane);
            while (candidate < 64) {
              const occupied = laneIntervals.get(candidate) ?? [];
              if (!occupied.some(([s, e]) => startMs < e && endMs > s)) {
                occupied.push([startMs, endMs]);
                laneIntervals.set(candidate, occupied);
                return candidate;
              }
              candidate = candidate < 3 ? 4 : candidate + 1;
            }
            return candidate;
          };
          let sequentialFallbackLane = 1;
          if (includeAllCoverage) {
            for (const shot of segShots) {
              if (shot.shotId === primaryShot.shotId) continue;
              const picked = shotPickById.get(shot.shotId);
              if (!picked) continue;
              const { assetLoc: altLoc, probed: altProbed } = await inspectTakeAsset(picked);
              if (!altLoc.valid) {
                missingMediaCount += 1;
                warnings.push(`「${sceneTitle}」第${segIdx + 1}段机位 ${shot.label} 媒体缺失`);
                continue;
              }
              const plannedSetupMs = Math.max(
                1000,
                Math.round((shot.coverageDurationSec ?? seg.durationSeconds) * 1000),
              );
              const startOffsetMs = isCoverageBeat
                ? Math.max(0, Math.round((shot.coverageStartOffsetSec ?? 0) * 1000))
                : 0;
              const remainingMs = chosenDurationMs - startOffsetMs;
              if (isCoverageBeat && remainingMs <= 0) continue;
              const plannedAltMs = Math.max(500, altProbed?.durationMs ?? picked.durationMs ?? plannedSetupMs);
              const altDur = isCoverageBeat ? Math.min(remainingMs, plannedAltMs) : Math.max(1000, plannedAltMs);
              const clipOffsetMs = segStartMs + startOffsetMs;
              const lane = isCoverageBeat
                ? reserveLane(
                    preferredCoverageLane(shot.coverageRole),
                    clipOffsetMs,
                    clipOffsetMs + altDur,
                  )
                : sequentialFallbackLane++;
              totalMarkerCount += picked.issueMarkers.length;
              plannedTakes.push({
                take: picked,
                assetLoc: altLoc,
                probed: altProbed,
                sceneId: division.id,
                sceneTitle,
                sceneOrder: sceneIndex,
                segmentId: seg.id,
                segmentOrder: segIdx,
                lane,
                timelineOffsetMs: clipOffsetMs,
                durationMs: altDur,
                clipName: `${sanitizeExportSegmentName(sceneTitle)}_${beatFolder}_${sanitizeExportSegmentName(shot.label || shot.coverageRole || 'Setup')}_T${picked.takeNumber}`,
                coverageRole: shot.coverageRole ?? null,
                cameraSlot: shot.cameraSlot ?? null,
                lensMm: shot.lensMm ?? null,
                exportSubdirSegments: ['Media', sceneFolder, beatFolder],
                exportFileBase: sanitizeExportSegmentName(
                  `${shot.cameraSlot ?? `Lane${lane}`}_${shot.coverageRole ?? 'SETUP'}_T${picked.takeNumber}`,
                ),
              });
            }
          }
          let altOverflowLane = isCoverageBeat ? 4 : sequentialFallbackLane;
          if (includeAlternateTakes) {
            for (const shot of segShots) {
              const selectedId = shotPickById.get(shot.shotId)?.id;
              for (const alt of shotTakesById.get(shot.shotId) ?? []) {
                if (alt.id === selectedId) continue;
                const { assetLoc: altLoc, probed: altProbed } = await inspectTakeAsset(alt);
                if (!altLoc.valid) continue;
                totalMarkerCount += alt.issueMarkers.length;
                const altStartMs =
                  segStartMs +
                  (isCoverageBeat
                    ? Math.max(0, Math.round((shot.coverageStartOffsetSec ?? 0) * 1000))
                    : 0);
                const altDurationMs = Math.max(
                  1000,
                  altProbed?.durationMs ??
                    alt.durationMs ??
                    Math.round((shot.coverageDurationSec ?? seg.durationSeconds) * 1000),
                );
                const altLane = isCoverageBeat
                  ? reserveLane(altOverflowLane++, altStartMs, altStartMs + altDurationMs)
                  : altOverflowLane++;
                plannedTakes.push({
                  take: alt,
                  assetLoc: altLoc,
                  probed: altProbed,
                  sceneId: division.id,
                  sceneTitle,
                  sceneOrder: sceneIndex,
                  segmentId: seg.id,
                  segmentOrder: segIdx,
                  lane: altLane,
                  timelineOffsetMs: altStartMs,
                  durationMs: altDurationMs,
                  clipName: `${sanitizeExportSegmentName(sceneTitle)}_${beatFolder}_${sanitizeExportSegmentName(shot.label)}_Alt_T${alt.takeNumber}`,
                  coverageRole: shot.coverageRole ?? null,
                  cameraSlot: shot.cameraSlot ?? null,
                  lensMm: shot.lensMm ?? null,
                  exportSubdirSegments: ['Media', sceneFolder, beatFolder],
                  exportFileBase: sanitizeExportSegmentName(
                    `${shot.cameraSlot ?? 'Alt'}_${shot.coverageRole ?? 'ALT'}_T${alt.takeNumber}`,
                  ),
                });
              }
            }
          }
        }
      }
      if (!hasPrimaryClip && segTakes.length > 0) {
        const linearPool = segTakes.filter((t) => !t.shotId);
        const candidates = linearPool.length > 0 ? linearPool : segTakes;
        const primaryTake =
          candidates.find((t) => t.isCircleTake) ??
          (fallbackToLatest ? chooseLatestTake(candidates) : undefined);
        if (primaryTake) {
          const { assetLoc, probed } = await inspectTakeAsset(primaryTake);
          if (!assetLoc.valid) {
            missingMediaCount += 1;
            warnings.push(`「${sceneTitle}」第${segIdx + 1}段媒体不可用：${assetLoc.reason ?? '缺失'}`);
          } else {
            hasPrimaryClip = true;
            chosenDurationMs = Math.max(
              1000,
              probed?.durationMs ?? primaryTake.durationMs ?? chosenDurationMs,
            );
            totalMarkerCount += primaryTake.issueMarkers.length;
            plannedTakes.push({
              take: primaryTake,
              assetLoc,
              probed,
              sceneId: division.id,
              sceneTitle,
              sceneOrder: sceneIndex,
              segmentId: seg.id,
              segmentOrder: segIdx,
              lane: 0,
              timelineOffsetMs: segStartMs,
              durationMs: chosenDurationMs,
              clipName: `${sanitizeExportSegmentName(sceneTitle)}_${beatFolder}_T${primaryTake.takeNumber}`,
              coverageRole: null,
              cameraSlot: null,
              lensMm: null,
              exportSubdirSegments: ['Media', sceneFolder, beatFolder],
              exportFileBase: sanitizeExportSegmentName(`Linear_T${primaryTake.takeNumber}`),
            });
            if (includeAlternateTakes) {
              let lane = 1;
              for (const alt of candidates) {
                if (alt.id === primaryTake.id) continue;
                const { assetLoc: altLoc, probed: altProbed } = await inspectTakeAsset(alt);
                if (!altLoc.valid) continue;
                totalMarkerCount += alt.issueMarkers.length;
                plannedTakes.push({
                  take: alt,
                  assetLoc: altLoc,
                  probed: altProbed,
                  sceneId: division.id,
                  sceneTitle,
                  sceneOrder: sceneIndex,
                  segmentId: seg.id,
                  segmentOrder: segIdx,
                  lane: lane++,
                  timelineOffsetMs: segStartMs,
                  durationMs: Math.max(1000, altProbed?.durationMs ?? alt.durationMs ?? chosenDurationMs),
                  clipName: `${sanitizeExportSegmentName(sceneTitle)}_${beatFolder}_Alt_T${alt.takeNumber}`,
                  coverageRole: null,
                  cameraSlot: null,
                  lensMm: null,
                  exportSubdirSegments: ['Media', sceneFolder, beatFolder],
                  exportFileBase: sanitizeExportSegmentName(`Linear_Alt_T${alt.takeNumber}`),
                });
              }
            }
          }
        }
      }
      if (!hasPrimaryClip) {
        missingSegmentCount += 1;
      }
      cursorMs += chosenDurationMs;
    }
  }
  const primaryClipCount = plannedTakes.filter((p) => p.lane === 0).length;
  const overlayClipCount = plannedTakes.filter((p) => p.lane > 0).length;
  const baseTitle = sanitizeExportSegmentName(storyRow.title, 'Untitled_Work');
  const sequenceName =
    scope === 'SCENE' && activeDivisions[0]
      ? `${baseTitle}_${sanitizeExportSegmentName(
          divisionMeta.get(activeDivisions[0].id)?.title ??
            activeDivisions[0].detachedTitle ??
            activeDivisions[0].id,
          'Scene',
        )}`
      : baseTitle;
  if (missingSegmentCount > 0) {
    warnings.push(`有 ${missingSegmentCount} 个分镜段尚无可用成片，导出序列将以 Gap 占位保持节奏对齐`);
  }
  return {
    work,
    workTitle: storyRow.title,
    sequenceName,
    fps,
    aspectRatio,
    width,
    height,
    sceneCount: activeDivisions.length,
    segmentCount,
    primaryClipCount,
    overlayClipCount,
    missingSegmentCount,
    totalMarkerCount,
    estimatedDurationMs: cursorMs,
    missingMediaCount,
    warnings,
    sceneMarkers,
    plannedTakes,
  };
}
export async function previewNleExport(
  db: Database.Database,
  projectRoot: string,
  request: NleExportPreviewRequest,
  deps: NleExportServiceDeps = {},
): Promise<NleExportPreviewResponse> {
  const plan = await buildAssemblyPlan(db, projectRoot, request, deps);
  return {
    workTitle: plan.workTitle,
    sequenceName: plan.sequenceName,
    fps: plan.fps,
    aspectRatio: plan.aspectRatio,
    width: plan.width,
    height: plan.height,
    sceneCount: plan.sceneCount,
    segmentCount: plan.segmentCount,
    primaryClipCount: plan.primaryClipCount,
    overlayClipCount: plan.overlayClipCount,
    missingSegmentCount: plan.missingSegmentCount,
    totalMarkerCount: plan.totalMarkerCount,
    estimatedDurationMs: plan.estimatedDurationMs,
    missingMediaCount: plan.missingMediaCount,
    warnings: plan.warnings,
  };
}
export interface NleExportRunResult {
  readonly response: NleExportRunResponse;
  readonly exportRoot: string;
}
function formatCompactTimestamp(date: Date): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}_${pad(date.getMilliseconds(), 3)}`;
}
export async function runNleExport(
  db: Database.Database,
  projectRoot: string,
  exportParentDir: string,
  request: NleExportRunRequest,
  deps: NleExportServiceDeps = {},
): Promise<NleExportRunResult> {
  const formats: readonly NleExportFormat[] =
    request.formats.length > 0 ? request.formats : ['FCPXML', 'OTIO'];
  const fsOps: NleExportFsOps = {
    mkdir: deps.fsOps?.mkdir ?? DEFAULT_FS_OPS.mkdir,
    copyFile: deps.fsOps?.copyFile ?? DEFAULT_FS_OPS.copyFile,
    link: deps.fsOps?.link ?? DEFAULT_FS_OPS.link,
    writeFile: deps.fsOps?.writeFile ?? DEFAULT_FS_OPS.writeFile,
  };
  const now = (deps.now ?? (() => new Date()))();
  const plan = await buildAssemblyPlan(db, projectRoot, request, deps);
  const uniqueSuffix = randomUUID().slice(0, 6);
  const outputDirName = `${sanitizeExportSegmentName(plan.sequenceName, 'Harrybot')}_${formatCompactTimestamp(now)}_${uniqueSuffix}_NLE`;
  const exportRoot = join(exportParentDir, outputDirName);
  await fsOps.mkdir(exportRoot);
  const transferMode: NleMediaTransferMode = request.mediaTransferMode;
  const warnings = [...plan.warnings];
  let copiedCount = 0;
  let hardlinkedCount = 0;
  let fallbackCopiedCount = 0;
  let referencedCount = 0;
  const usedDestPaths = new Set<string>();
  const exportedDestBySrcKey = new Map<
    string,
    { readonly destAbsPath: string; readonly relPath: string; readonly actualMode: string }
  >();
  const mediaRefs: NleMediaRef[] = [];
  const clips: NleClip[] = [];
  const manifestEntries: Record<string, unknown>[] = [];
  for (const item of plan.plannedTakes) {
    const srcAbsPath = item.assetLoc.absPath;
    const srcKey = `${srcAbsPath}::${item.exportSubdirSegments.join('/')}`;
    let transferred = exportedDestBySrcKey.get(srcKey);
    if (!transferred) {
      if (transferMode === 'reference') {
        referencedCount += 1;
        transferred = {
          destAbsPath: srcAbsPath,
          relPath: basename(srcAbsPath),
          actualMode: 'reference',
        };
      } else {
        const destDir = join(exportRoot, ...item.exportSubdirSegments);
        await fsOps.mkdir(destDir);
        let suffix = 1;
        let destFileName = `${item.exportFileBase}${item.assetLoc.ext}`;
        let destAbsPath = join(destDir, destFileName);
        const pathKey = (p: string): string =>
          process.platform === 'win32' ? p.toLowerCase() : p;
        while (usedDestPaths.has(pathKey(destAbsPath))) {
          suffix += 1;
          destFileName = `${item.exportFileBase}_${suffix}${item.assetLoc.ext}`;
          destAbsPath = join(destDir, destFileName);
        }
        usedDestPaths.add(pathKey(destAbsPath));
        let actualMode: 'copy' | 'hardlink' | 'copy-fallback';
        if (transferMode === 'hardlink') {
          try {
            await fsOps.link(srcAbsPath, destAbsPath);
            hardlinkedCount += 1;
            actualMode = 'hardlink';
          } catch (err) {
            const code = (err as { code?: unknown } | null)?.code;
            if (code === 'EXDEV' || code === 'EPERM' || code === 'ENOTSUP' || code === 'EACCES') {
              await fsOps.copyFile(srcAbsPath, destAbsPath);
              fallbackCopiedCount += 1;
              actualMode = 'copy-fallback';
            } else {
              throw err;
            }
          }
        } else {
          await fsOps.copyFile(srcAbsPath, destAbsPath);
          copiedCount += 1;
          actualMode = 'copy';
        }
        transferred = {
          destAbsPath,
          relPath: [...item.exportSubdirSegments, destFileName].join('/'),
          actualMode,
        };
      }
      exportedDestBySrcKey.set(srcKey, transferred);
    }
    const mediaId = `media_${item.take.id}`;
    mediaRefs.push({
      id: mediaId,
      name: item.clipName,
      absPath: transferred.destAbsPath,
      durationMs: item.durationMs,
      hasVideo: true,
      hasAudio: item.probed?.hasAudio ?? item.take.hasAudio ?? false,
      width: item.probed?.width ?? item.take.width ?? plan.width,
      height: item.probed?.height ?? item.take.height ?? plan.height,
      audioChannels: item.probed?.audioChannels ?? null,
      audioSampleRate: item.probed?.audioSampleRate ?? null,
    });
    clips.push({
      id: `clip_${item.take.id}`,
      mediaId,
      name: item.clipName,
      lane: item.lane,
      timelineOffsetMs: item.timelineOffsetMs,
      sourceStartMs: 0,
      durationMs: item.durationMs,
      sceneId: item.sceneId,
      segmentId: item.segmentId,
      shotId: item.take.shotId,
      takeId: item.take.id,
      coverageRole: item.coverageRole,
      cameraSlot: item.cameraSlot,
      lensMm: item.lensMm,
      takeNumber: item.take.takeNumber,
      isCircleTake: item.take.isCircleTake,
      ...(item.take.slateNote ? { slateNote: item.take.slateNote } : {}),
      ...(item.take.issueMarkers.length > 0 ? { markers: item.take.issueMarkers } : {}),
    });
    manifestEntries.push({
      takeId: item.take.id,
      sceneTitle: item.sceneTitle,
      segmentId: item.segmentId,
      shotId: item.take.shotId,
      lane: item.lane,
      relPath: transferred.relPath,
      actualMode: transferred.actualMode,
      probeSource: item.probed?.probeSource ?? 'database',
    });
  }
  if (fallbackCopiedCount > 0) {
    warnings.push(
      `硬链接因跨盘符或文件系统权限限制（EXDEV/EPERM），已自动降级为完整拷贝 ${fallbackCopiedCount} 个媒体文件`,
    );
  }
  const projectModel: NleExportProject = {
    projectId: request.projectId,
    projectName: plan.workTitle,
    sequenceName: plan.sequenceName,
    fps: plan.fps,
    aspectRatio: plan.aspectRatio,
    width: plan.width,
    height: plan.height,
    audioSampleRate: 48000,
    audioChannels: 2,
    media: mediaRefs,
    clips,
    sceneMarkers: plan.sceneMarkers,
  };
  let fcpxmlFileName: string | null = null;
  let otioFileName: string | null = null;
  const manifestFileName = 'nle-export-manifest.json';
  if (formats.includes('FCPXML')) {
    fcpxmlFileName = `${sanitizeExportSegmentName(plan.sequenceName, 'sequence')}.fcpxml`;
    await fsOps.writeFile(join(exportRoot, fcpxmlFileName), buildFcpxml(projectModel));
  }
  if (formats.includes('OTIO')) {
    otioFileName = `${sanitizeExportSegmentName(plan.sequenceName, 'sequence')}.otio`;
    await fsOps.writeFile(join(exportRoot, otioFileName), buildOtio(projectModel));
  }
  await fsOps.writeFile(
    join(exportRoot, manifestFileName),
    `${JSON.stringify(
      {
        schemaVersion: 'hairuibo-nle-export/1',
        exportedAt: now.toISOString(),
        workId: request.workId,
        workTitle: plan.workTitle,
        sequenceName: plan.sequenceName,
        fps: plan.fps,
        aspectRatio: plan.aspectRatio,
        width: plan.width,
        height: plan.height,
        requestedTransferMode: transferMode,
        counts: {
          primaryClipCount: plan.primaryClipCount,
          overlayClipCount: plan.overlayClipCount,
          copiedCount,
          hardlinkedCount,
          fallbackCopiedCount,
          referencedCount,
          missingMediaCount: plan.missingMediaCount,
        },
        warnings,
        files: manifestEntries,
      },
      null,
      2,
    )}\n`,
  );
  return {
    exportRoot,
    response: {
      cancelled: false,
      outputDirName,
      fcpxmlFileName,
      otioFileName,
      manifestFileName,
      primaryClipCount: plan.primaryClipCount,
      overlayClipCount: plan.overlayClipCount,
      copiedCount,
      hardlinkedCount,
      fallbackCopiedCount,
      referencedCount,
      missingMediaCount: plan.missingMediaCount,
      warnings,
    },
  };
}
