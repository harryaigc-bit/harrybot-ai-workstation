import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { app, BrowserWindow, dialog, shell } from 'electron';
import { initCutFromDailies } from '@hairuibo/assembly-domain';
import { AssetRepository } from '@hairuibo/asset-core';
import {
  AssemblyCutRepository,
  DailiesTakeRepository,
  SceneDpLockRepository,
  type AssemblyDiPreset,
  type DailiesIssueMarker,
  type LegacyVideoClipInput,
} from '@hairuibo/database';
import {
  DB_ERROR_CODES,
  HairuiboError,
  PORTFOLIO_ERROR_CODES,
  PROJECT_ERROR_CODES,
  STORY_ERROR_CODES,
} from '@hairuibo/error-codes';
import {
  FILM_PRODUCTION_CHANNELS as C,
  FILM_PRODUCTION_EVENTS,
  FILM_PRODUCTION_WRITE_CHANNELS,
  type ArchiveAssemblyCutRequest,
  type ArchiveDailiesTakeRequest,
  type AudioFirstSynthesizeIpcRequest,
  type CancelAssemblyRenderRequest,
  type ComposeSceneVideoIpcRequest,
  type ConcatScenesExportRequest,
  type ConcatScenesPreviewRequest,
  type CopySceneDpLockRequest,
  type CreateAssemblyCutRequest,
  type CreateDailiesTakeRequest,
  type FilmRenderProgressEvent,
  type GetAssemblyCutRequest,
  type GetFfmpegStatusRequest,
  type GetSceneDpLockRequest,
  type InitAssemblyCutFromDailiesRequest,
  type InspectSceneDialogueRequest,
  type InstallFfmpegRequest,
  type ListAssemblyCutsRequest,
  type ListDailiesTakesRequest,
  type MigrateLegacyDailiesRequest,
  type NleExportPreviewRequest,
  type NleExportRunRequest,
  type RenderAssemblyCutRequest,
  type ReplaceAssemblyClipsRequest,
  type ReplaceDialogueLineAssetIpcRequest,
  type ResynthesizeDialogueLineIpcRequest,
  type SetCircleTakeRequest,
  type SyncSceneDpLockFromSceneRequest,
  type UpdateAssemblyCutRequest,
  type UpdateDailiesReviewRequest,
  type UpsertSceneDpLockRequest,
} from '@hairuibo/ipc-contracts';
import { sanitizeExportSegmentName } from '@hairuibo/nle-export';
import { PortfolioStructureSync } from '@hairuibo/portfolio-production';
import { getActiveVoiceEngineCredentials } from '../agent/runtime';
import type { VoiceEngineCredentials } from '../voice-engine/types';
import {
  generateAudioFirstDialogueTrack,
  inspectSceneDialogue,
  replaceDialogueLineAsset,
  resynthesizeSingleDialogueLine,
} from '../post-production/audio-first-service';
import {
  composeSceneClipsToMp4,
  concatSceneVideosToFilmMp4,
  previewConcatSceneVideos,
  renderAssemblyCutToMp4,
} from '../post-production/di-render-pipeline';
import { installPortableFfmpeg, resolveFfmpegRuntime } from '../post-production/ffmpeg-runtime';
import { listBuiltinLuts } from '../post-production/lut-catalog';
import { previewNleExport, runNleExport } from '../post-production/nle-export-service';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectDatabase,
  type ProjectScopedDeps,
} from './project-scoped-ipc';
import { bool, int, listOf, nullable, obj, oneOf, str, text, type FieldCheck } from './request-schema';
const refId: FieldCheck = {
  label: '标识',
  test: (v) => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,255}$/.test(v),
};
const num = (min: number, max: number): FieldCheck => ({
  label: '数值',
  test: (v) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max,
});
const DOF_STYLES = ['SHALLOW', 'MEDIUM', 'DEEP'] as const;
const ASPECT_RATIOS = ['21:9', '2.39:1', '1.85:1', '16:9', '9:16'] as const;
const DAILIES_SCOPES = ['SETUP', 'SEGMENT', 'RANGE', 'SCENE'] as const;
const DAILIES_SOURCES = ['GENERATED', 'IMPORTED', 'COMPOSED'] as const;
const ISSUE_SEVERITIES = ['NOTE', 'ARTIFACT', 'BLOCKER'] as const;
const ISSUE_CATEGORIES = ['HAND', 'FACE', 'PHYSICS', 'CONTINUITY', 'AUDIO', 'OTHER'] as const;
const ALLOWED_DI_PRESET_KEYS = new Set([
  'lutPresetId',
  'customLutPath',
  'lutIntensity',
  'exposure',
  'contrast',
  'saturation',
  'targetLufs',
  'letterboxTo16x9',
  'filmGrain',
  'muteSourceVideoAudio',
  'sourceVideoVolumeRatio',
  'bgmDucking',
  'bgmDuckingDb',
]);
export function sanitizeDiPreset(raw: unknown): AssemblyDiPreset | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    invalidField('diPreset 必须是对象', 'diPreset');
  }
  const rec = raw as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (!ALLOWED_DI_PRESET_KEYS.has(key)) {
      invalidField(`diPreset 包含不支持的字段：${key}`, 'diPreset');
    }
  }
  const readNum = (key: string, min: number, max: number): number | undefined => {
    const val = rec[key];
    if (val === undefined) return undefined;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      invalidField(`diPreset.${key} 必须是有效数值`, 'diPreset');
    }
    return Math.max(min, Math.min(max, val));
  };
  const readBool = (key: string): boolean | undefined => {
    const val = rec[key];
    if (val === undefined) return undefined;
    if (typeof val !== 'boolean') {
      invalidField(`diPreset.${key} 必须是布尔值`, 'diPreset');
    }
    return val;
  };
  let lutPresetId: string | null | undefined;
  if (rec['lutPresetId'] !== undefined) {
    const v = rec['lutPresetId'];
    if (v === null) {
      lutPresetId = null;
    } else if (typeof v === 'string' && v.length <= 200 && !/[\0\r\n]/.test(v)) {
      const trimmed = v.trim();
      lutPresetId = trimmed.length > 0 ? trimmed : null;
    } else {
      invalidField('diPreset.lutPresetId 格式无效', 'diPreset');
    }
  }
  let customLutPath: string | null | undefined;
  if (rec['customLutPath'] !== undefined) {
    const v = rec['customLutPath'];
    if (v === null) {
      customLutPath = null;
    } else if (typeof v === 'string' && v.length <= 1000 && !/[\0\r\n]/.test(v)) {
      const trimmed = v.trim();
      if (!trimmed) {
        customLutPath = null;
      } else {
        if (/^(?:\\\\|\/\/)/.test(trimmed) || /^\\\\\?\\unc\\/i.test(trimmed)) {
          invalidField('diPreset.customLutPath 不允许使用 UNC 网络路径', 'diPreset');
        }
        if (extname(trimmed).toLowerCase() !== '.cube') {
          invalidField('diPreset.customLutPath 仅允许 .cube 文件', 'diPreset');
        }
        customLutPath = trimmed;
      }
    } else {
      invalidField('diPreset.customLutPath 格式无效', 'diPreset');
    }
  }
  const lutIntensity = readNum('lutIntensity', 0, 1);
  const exposure = readNum('exposure', -1, 1);
  const contrast = readNum('contrast', 0.2, 3);
  const saturation = readNum('saturation', 0, 3);
  const targetLufs = readNum('targetLufs', -36, -8);
  const letterboxTo16x9 = readBool('letterboxTo16x9');
  const filmGrain = readNum('filmGrain', 0, 25);
  const muteSourceVideoAudio = readBool('muteSourceVideoAudio');
  const sourceVideoVolumeRatio = readNum('sourceVideoVolumeRatio', 0, 1);
  const bgmDucking = readBool('bgmDucking');
  const bgmDuckingDb = readNum('bgmDuckingDb', -36, 0);
  return {
    ...(lutPresetId !== undefined ? { lutPresetId } : {}),
    ...(customLutPath !== undefined ? { customLutPath } : {}),
    ...(lutIntensity !== undefined ? { lutIntensity } : {}),
    ...(exposure !== undefined ? { exposure } : {}),
    ...(contrast !== undefined ? { contrast } : {}),
    ...(saturation !== undefined ? { saturation } : {}),
    ...(targetLufs !== undefined ? { targetLufs } : {}),
    ...(letterboxTo16x9 !== undefined ? { letterboxTo16x9 } : {}),
    ...(filmGrain !== undefined ? { filmGrain } : {}),
    ...(muteSourceVideoAudio !== undefined ? { muteSourceVideoAudio } : {}),
    ...(sourceVideoVolumeRatio !== undefined ? { sourceVideoVolumeRatio } : {}),
    ...(bgmDucking !== undefined ? { bgmDucking } : {}),
    ...(bgmDuckingDb !== undefined ? { bgmDuckingDb } : {}),
  };
}
function invalidField(message: string, field?: string): never {
  throw new HairuiboError(
    PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
    message,
    field ? { field } : undefined,
  );
}
function validateIssueMarkers(raw: unknown): DailiesIssueMarker[] {
  if (!Array.isArray(raw)) invalidField('问题标记必须是数组', 'issueMarkers');
  return raw.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      invalidField(`问题标记第 ${idx + 1} 项无效`, 'issueMarkers');
    }
    const rec = item as Record<string, unknown>;
    if (!refId.test(rec['id'])) invalidField('问题标记 ID 无效', 'issueMarkers');
    if (typeof rec['timeMs'] !== 'number' || !Number.isFinite(rec['timeMs']) || rec['timeMs'] < 0) {
      invalidField('问题标记时间点无效', 'issueMarkers');
    }
    if (
      rec['endMs'] !== undefined &&
      (typeof rec['endMs'] !== 'number' || !Number.isFinite(rec['endMs']) || rec['endMs'] < rec['timeMs'])
    ) {
      invalidField('问题标记结束时间无效', 'issueMarkers');
    }
    if (
      typeof rec['severity'] !== 'string' ||
      !ISSUE_SEVERITIES.includes(rec['severity'] as (typeof ISSUE_SEVERITIES)[number])
    ) {
      invalidField('问题标记严重级别无效', 'issueMarkers');
    }
    if (
      typeof rec['category'] !== 'string' ||
      !ISSUE_CATEGORIES.includes(rec['category'] as (typeof ISSUE_CATEGORIES)[number])
    ) {
      invalidField('问题标记分类无效', 'issueMarkers');
    }
    if (typeof rec['note'] !== 'string' || rec['note'].length > 1000) {
      invalidField('问题标记说明无效', 'issueMarkers');
    }
    return {
      id: rec['id'] as string,
      timeMs: rec['timeMs'],
      ...(rec['endMs'] !== undefined ? { endMs: rec['endMs'] } : {}),
      severity: rec['severity'] as DailiesIssueMarker['severity'],
      category: rec['category'] as DailiesIssueMarker['category'],
      note: rec['note'],
    };
  });
}
function validateLegacyClips(raw: unknown): LegacyVideoClipInput[] {
  if (!Array.isArray(raw)) invalidField('待迁移视频切片列表无效', 'clips');
  return raw.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      invalidField(`第 ${idx + 1} 条旧视频切片格式无效`, 'clips');
    }
    const rec = item as Record<string, unknown>;
    if (
      typeof rec['scope'] !== 'string' ||
      !['SEGMENT', 'RANGE', 'SCENE'].includes(rec['scope'])
    ) {
      invalidField('旧切片范围无效', 'clips');
    }
    if (!Array.isArray(rec['segmentIds']) || !rec['segmentIds'].every((s) => refId.test(s))) {
      invalidField('旧切片分段 ID 列表无效', 'clips');
    }
    if (rec['shotId'] !== undefined && rec['shotId'] !== null && !refId.test(rec['shotId'])) {
      invalidField('旧切片机位 ID 无效', 'clips');
    }
    if (!refId.test(rec['assetId'])) invalidField('旧切片资产 ID 无效', 'clips');
    if (rec['assetVersionId'] !== undefined && !refId.test(rec['assetVersionId'])) {
      invalidField('旧切片资产版本 ID 无效', 'clips');
    }
    if (typeof rec['label'] !== 'string' || !rec['label'].trim() || rec['label'].length > 200) {
      invalidField('旧切片标签无效', 'clips');
    }
    if (typeof rec['mimeType'] !== 'string' || !rec['mimeType'].trim() || rec['mimeType'].length > 120) {
      invalidField('旧切片 MIME 类型无效', 'clips');
    }
    if (
      typeof rec['source'] !== 'string' ||
      !['IMPORTED', 'GENERATED', 'COMPOSED'].includes(rec['source'])
    ) {
      invalidField('旧切片来源类型无效', 'clips');
    }
    if (typeof rec['createdAt'] !== 'string' || rec['createdAt'].length > 64) {
      invalidField('旧切片创建时间无效', 'clips');
    }
    return {
      ...(typeof rec['id'] === 'string' && refId.test(rec['id']) ? { id: rec['id'] } : {}),
      scope: rec['scope'] as LegacyVideoClipInput['scope'],
      segmentIds: rec['segmentIds'] as string[],
      ...(rec['shotId'] !== undefined ? { shotId: rec['shotId'] as string | null } : {}),
      label: rec['label'],
      assetId: rec['assetId'] as string,
      ...(typeof rec['assetVersionId'] === 'string' ? { assetVersionId: rec['assetVersionId'] } : {}),
      mimeType: rec['mimeType'],
      source: rec['source'] as LegacyVideoClipInput['source'],
      ...(typeof rec['isCircleTake'] === 'boolean' ? { isCircleTake: rec['isCircleTake'] } : {}),
      createdAt: rec['createdAt'],
    };
  });
}
function assertSceneAllowsDpLock(
  db: ProjectDatabase,
  projectId: string,
  sceneId: string,
): { storyId: string; location: string | null; timeOfDay: string | null } {
  const row = db
    .prepare(
      `SELECT a.story_id AS storyId, sc.location AS location, sc.time_of_day AS timeOfDay, wl.category AS workCategory
       FROM t_story_scene sc
       JOIN t_story_sequence sq ON sq.id = sc.sequence_id AND sq.project_id = sc.project_id AND sq.deleted_at IS NULL
       JOIN t_story_act a ON a.id = sq.act_id AND a.project_id = sc.project_id AND a.deleted_at IS NULL
       LEFT JOIN t_work_link wl ON wl.story_id = a.story_id AND wl.project_id = sc.project_id
       WHERE sc.id = ? AND sc.project_id = ? AND sc.deleted_at IS NULL`,
    )
    .get(sceneId, projectId) as
    | { storyId: string; location: string | null; timeOfDay: string | null; workCategory: string | null }
    | undefined;
  if (!row) {
    throw new HairuiboError(
      STORY_ERROR_CODES.STORY_SCENE_NOT_FOUND,
      `未找到对应分场：${sceneId}`,
    );
  }
  if (row.workCategory === 'SHORT_DRAMA') {
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_CONFLICT,
      '仅电影台作品支持摄影锁（DP Lock），短剧台固定为线性生产模式。',
    );
  }
  return { storyId: row.storyId, location: row.location, timeOfDay: row.timeOfDay };
}
function isShortDramaWork(db: ProjectDatabase, projectId: string, workId: string): boolean {
  const row = db
    .prepare('SELECT category FROM t_work_link WHERE project_id = ? AND story_id = ?')
    .get(projectId, workId) as { category: string | null } | undefined;
  return row?.category === 'SHORT_DRAMA';
}
function isShortDramaDivision(db: ProjectDatabase, projectId: string, divisionId: string): boolean {
  const actRow = db
    .prepare(
      `SELECT wl.category FROM t_story_act a
       JOIN t_work_link wl ON wl.story_id = a.story_id AND wl.project_id = a.project_id
       WHERE a.id = ? AND a.project_id = ? AND a.deleted_at IS NULL`,
    )
    .get(divisionId, projectId) as { category: string | null } | undefined;
  if (actRow?.category === 'SHORT_DRAMA') return true;
  const sceneRow = db
    .prepare(
      `SELECT wl.category FROM t_story_scene sc
       JOIN t_story_sequence sq ON sq.id = sc.sequence_id AND sq.project_id = sc.project_id AND sq.deleted_at IS NULL
       JOIN t_story_act a ON a.id = sq.act_id AND a.project_id = sc.project_id AND a.deleted_at IS NULL
       JOIN t_work_link wl ON wl.story_id = a.story_id AND wl.project_id = sc.project_id
       WHERE sc.id = ? AND sc.project_id = ? AND sc.deleted_at IS NULL`,
    )
    .get(divisionId, projectId) as { category: string | null } | undefined;
  return sceneRow?.category === 'SHORT_DRAMA';
}
function assertMovieWork(
  db: ProjectDatabase,
  projectId: string,
  workId: string,
  featureLabel: string,
): void {
  if (isShortDramaWork(db, projectId, workId)) {
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_CONFLICT,
      `仅电影台作品支持${featureLabel}，短剧台保持原有线性生产模式。`,
    );
  }
}
function assertDpLockRefsInProject(
  db: ProjectDatabase,
  projectId: string,
  blockingPresetId: string | null | undefined,
  spatialAnchorAssetIds: readonly string[] | undefined,
): void {
  if (blockingPresetId) {
    const preset = db
      .prepare(
        'SELECT id FROM t_blocking_preset WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
      )
      .get(blockingPresetId, projectId);
    if (!preset) {
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_OWNERSHIP_MISMATCH,
        `调度预设不在当前项目作用域内或已删除：${blockingPresetId}`,
      );
    }
  }
  if (spatialAnchorAssetIds?.length) {
    const assetStmt = db.prepare(
      `SELECT id FROM t_asset WHERE id = ? AND project_id = ? AND deleted_at IS NULL AND lifecycle_state != 'PURGED'`,
    );
    for (const assetId of spatialAnchorAssetIds) {
      if (!assetStmt.get(assetId, projectId)) {
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_OWNERSHIP_MISMATCH,
          `空间参考资产不在当前项目作用域内或不可用：${assetId}`,
        );
      }
    }
  }
}
function inferKelvinFromTimeOfDay(timeOfDay: string | null): number | null {
  if (!timeOfDay) return null;
  const normalized = timeOfDay.trim().toUpperCase();
  if (!normalized) return null;
  if (/(NIGHT|MIDNIGHT|夜)/.test(normalized)) return 4200;
  if (/(DUSK|DAWN|SUNSET|SUNRISE|GOLDEN|黄昏|黎明|日落|日出)/.test(normalized)) return 3800;
  if (/(DAY|NOON|MORNING|AFTERNOON|日|昼|白天|上午|正午|下午)/.test(normalized)) return 5600;
  if (/(INDOOR|INTERIOR|内景)/.test(normalized)) return 4500;
  return null;
}
function parseLeadingFocalMm(lensRef: string | null | undefined): number | null {
  if (!lensRef) return null;
  const match = /(\d{2,3})\s*mm/i.exec(lensRef) ?? /^(\d{2,3})$/.exec(lensRef.trim());
  if (!match?.[1]) return null;
  const focal = Number(match[1]);
  return Number.isInteger(focal) && focal >= 12 && focal <= 300 ? focal : null;
}
const NLE_SCOPES = ['WORK', 'SCENE'] as const;
const NLE_FORMATS = ['FCPXML', 'OTIO'] as const;
const NLE_TRANSFER_MODES = ['copy', 'hardlink', 'reference'] as const;
const nleFpsCheck: FieldCheck = {
  label: '帧率',
  test: (v) => v === 24 || v === 23.976 || v === 25 || v === 30,
};
export interface FilmProductionHandlerOptions {
  readonly chooseExportDirectory?: () => Promise<string | null>;
  readonly chooseSaveVideoFile?: (suggestedName: string) => Promise<string | null>;
  readonly chooseLutFile?: () => Promise<string | null>;
  readonly openPath?: (dirPath: string) => Promise<string>;
  readonly getVoiceCredentials?: () => VoiceEngineCredentials | undefined;
}
function broadcastRenderProgress(payload: FilmRenderProgressEvent): void {
  try {
    const windows = BrowserWindow.getAllWindows();
    for (const win of windows) {
      if (!win.isDestroyed()) {
        win.webContents.send(FILM_PRODUCTION_EVENTS.RENDER_PROGRESS, payload);
      }
    }
  } catch {
    /* headless unit test environment without BrowserWindow */
  }
}
export function registerFilmProductionHandlers(
  deps: ProjectScopedDeps = defaultProjectScopedDeps(),
  options: FilmProductionHandlerOptions = {},
): () => void {
  const registrar = createProjectScopedRegistrar(deps);
  const write = (channel: string): boolean => FILM_PRODUCTION_WRITE_CHANNELS.includes(channel);
  const activeRenders = new Map<string, AbortController>();
  registrar.handle(
    C.DP_LOCK_GET,
    { required: { sceneId: refId } },
    { write: write(C.DP_LOCK_GET) },
    ({ request, db }) => {
      const r = request as unknown as GetSceneDpLockRequest;
      return { dpLock: new SceneDpLockRepository(db).findBySceneId(r.projectId, r.sceneId) };
    },
  );
  registrar.handle(
    C.DP_LOCK_UPSERT,
    {
      required: { sceneId: refId },
      optional: {
        enabled: bool,
        keyLightDirection: nullable(text(200)),
        contrastRatio: nullable(text(100)),
        colorTempKelvin: nullable(int(1500, 15000)),
        lutPresetId: nullable(text(120)),
        colorPaletteNotes: nullable(text(2000)),
        defaultFocalMm: nullable(int(12, 300)),
        dofStyle: nullable(oneOf(DOF_STYLES)),
        aspectRatio: nullable(oneOf(ASPECT_RATIOS)),
        blockingPresetId: nullable(refId),
        axisRuleNote: nullable(text(500)),
        spatialAnchorAssetIds: listOf(refId, 64),
      },
    },
    { write: write(C.DP_LOCK_UPSERT) },
    ({ request, db }) => {
      const r = request as unknown as UpsertSceneDpLockRequest;
      assertSceneAllowsDpLock(db, r.projectId, r.sceneId);
      assertDpLockRefsInProject(db, r.projectId, r.blockingPresetId, r.spatialAnchorAssetIds);
      const dpLock = new SceneDpLockRepository(db).upsert({
        projectId: r.projectId,
        sceneId: r.sceneId,
        ...(r.enabled !== undefined ? { enabled: r.enabled } : {}),
        ...(r.keyLightDirection !== undefined ? { keyLightDirection: r.keyLightDirection } : {}),
        ...(r.contrastRatio !== undefined ? { contrastRatio: r.contrastRatio } : {}),
        ...(r.colorTempKelvin !== undefined ? { colorTempKelvin: r.colorTempKelvin } : {}),
        ...(r.lutPresetId !== undefined ? { lutPresetId: r.lutPresetId } : {}),
        ...(r.colorPaletteNotes !== undefined ? { colorPaletteNotes: r.colorPaletteNotes } : {}),
        ...(r.defaultFocalMm !== undefined ? { defaultFocalMm: r.defaultFocalMm } : {}),
        ...(r.dofStyle !== undefined ? { dofStyle: r.dofStyle } : {}),
        ...(r.aspectRatio !== undefined ? { aspectRatio: r.aspectRatio } : {}),
        ...(r.blockingPresetId !== undefined ? { blockingPresetId: r.blockingPresetId } : {}),
        ...(r.axisRuleNote !== undefined ? { axisRuleNote: r.axisRuleNote } : {}),
        ...(r.spatialAnchorAssetIds !== undefined
          ? { spatialAnchorAssetIds: r.spatialAnchorAssetIds }
          : {}),
      });
      return { dpLock };
    },
  );
  registrar.handle(
    C.DP_LOCK_COPY,
    {
      required: { fromSceneId: refId, toSceneId: refId },
      optional: { includeSpatialAnchors: bool },
    },
    { write: write(C.DP_LOCK_COPY) },
    ({ request, db }) => {
      const r = request as unknown as CopySceneDpLockRequest;
      assertSceneAllowsDpLock(db, r.projectId, r.toSceneId);
      const dpLock = new SceneDpLockRepository(db).copyFromScene(
        r.projectId,
        r.fromSceneId,
        r.toSceneId,
        { includeSpatialAnchors: r.includeSpatialAnchors === true },
      );
      if (!dpLock) {
        throw new HairuiboError(
          DB_ERROR_CODES.INVALID_QUERY_PARAMS,
          `来源分场尚未配置摄影锁：${r.fromSceneId}`,
        );
      }
      return { dpLock };
    },
  );
  registrar.handle(
    C.DP_LOCK_SYNC_FROM_SCENE,
    { required: { sceneId: refId } },
    { write: write(C.DP_LOCK_SYNC_FROM_SCENE) },
    ({ request, db }) => {
      const r = request as unknown as SyncSceneDpLockFromSceneRequest;
      const sceneMeta = assertSceneAllowsDpLock(db, r.projectId, r.sceneId);
      const repo = new SceneDpLockRepository(db);
      const existing = repo.findBySceneId(r.projectId, r.sceneId);
      const locationRow = sceneMeta.location?.trim()
        ? (db
            .prepare(
              `SELECT id FROM t_location
               WHERE project_id = ? AND deleted_at IS NULL AND lower(trim(name)) = lower(trim(?))
               LIMIT 1`,
            )
            .get(r.projectId, sceneMeta.location) as { id: string } | undefined)
        : undefined;
      const blockingRow = locationRow
        ? (db
            .prepare(
              `SELECT id FROM t_blocking_preset
               WHERE project_id = ? AND location_id = ? AND deleted_at IS NULL
               ORDER BY is_default DESC, sort_order ASC, created_at ASC
               LIMIT 1`,
            )
            .get(r.projectId, locationRow.id) as { id: string } | undefined)
        : undefined;
      const cameraRow = blockingRow
        ? (db
            .prepare(
              `SELECT lens_ref AS lensRef FROM t_blocking_camera_setup
               WHERE preset_id = ?
               ORDER BY rowid ASC
               LIMIT 1`,
            )
            .get(blockingRow.id) as { lensRef: string | null } | undefined)
        : undefined;
      const anchorAssetIds = new Set<string>();
      if (locationRow) {
        const locAssets = db
          .prepare(
            `SELECT r.asset_id AS assetId
             FROM t_asset_reference r
             JOIN t_asset a ON a.id = r.asset_id AND a.project_id = r.project_id
             WHERE r.project_id = ? AND r.target_type = 'LOCATION' AND r.target_id = ?
               AND a.deleted_at IS NULL AND a.lifecycle_state = 'ACTIVE' AND a.type = 'IMAGE'`,
          )
          .all(r.projectId, locationRow.id) as Array<{ assetId: string }>;
        for (const item of locAssets) anchorAssetIds.add(item.assetId);
      }
      if (sceneMeta.location?.trim()) {
        const workEntryAssets = db
          .prepare(
            `SELECT r.asset_id AS assetId
             FROM t_work_entry w
             JOIN t_asset_reference r
               ON r.target_type = 'WORK_ENTRY' AND r.target_id = w.id AND r.project_id = w.project_id
             JOIN t_asset a ON a.id = r.asset_id AND a.project_id = r.project_id
             WHERE w.project_id = ? AND w.work_id = ? AND w.library_key = 'SCENE'
               AND lower(trim(w.name)) = lower(trim(?))
               AND a.deleted_at IS NULL AND a.lifecycle_state = 'ACTIVE' AND a.type = 'IMAGE'`,
          )
          .all(r.projectId, sceneMeta.storyId, sceneMeta.location) as Array<{ assetId: string }>;
        for (const item of workEntryAssets) anchorAssetIds.add(item.assetId);
      }
      const inferredKelvin = inferKelvinFromTimeOfDay(sceneMeta.timeOfDay);
      const inferredFocal = parseLeadingFocalMm(cameraRow?.lensRef);
      const dpLock = repo.upsert({
        projectId: r.projectId,
        sceneId: r.sceneId,
        enabled: existing?.enabled ?? true,
        ...(existing?.colorTempKelvin === null || existing === null
          ? inferredKelvin !== null
            ? { colorTempKelvin: inferredKelvin }
            : {}
          : {}),
        ...(existing?.defaultFocalMm === null || existing === null
          ? inferredFocal !== null
            ? { defaultFocalMm: inferredFocal }
            : {}
          : {}),
        ...(existing?.blockingPresetId === null || existing === null
          ? blockingRow?.id
            ? { blockingPresetId: blockingRow.id }
            : {}
          : {}),
        ...(existing === null || existing.spatialAnchorAssetIds.length === 0
          ? anchorAssetIds.size > 0
            ? { spatialAnchorAssetIds: [...anchorAssetIds] }
            : {}
          : {}),
      });
      return { dpLock };
    },
  );
  registrar.handle(
    C.DAILIES_LIST,
    {
      optional: {
        workId: refId,
        divisionId: refId,
        segmentId: refId,
        shotId: nullable(refId),
        includeArchived: bool,
      },
    },
    { write: write(C.DAILIES_LIST) },
    ({ request, db }) => {
      const r = request as unknown as ListDailiesTakesRequest;
      if (r.workId && isShortDramaWork(db, r.projectId, r.workId)) {
        return { takes: [] };
      }
      if (r.divisionId && isShortDramaDivision(db, r.projectId, r.divisionId)) {
        return { takes: [] };
      }
      const repo = new DailiesTakeRepository(db);
      const opts = { includeArchived: r.includeArchived === true };
      if (r.segmentId) {
        return {
          takes: repo
            .listBySetup(r.projectId, r.segmentId, r.shotId ?? null, opts)
            .filter((t) => !isShortDramaWork(db, r.projectId, t.workId)),
        };
      }
      if (r.divisionId) {
        return {
          takes: repo
            .listByDivision(r.projectId, r.divisionId, opts)
            .filter((t) => !isShortDramaWork(db, r.projectId, t.workId)),
        };
      }
      if (r.workId) {
        return { takes: repo.listByWorkId(r.projectId, r.workId, opts) };
      }
      throw new HairuiboError(
        DB_ERROR_CODES.INVALID_QUERY_PARAMS,
        '查询场记选片列表至少需要 workId、divisionId 或 segmentId 之一。',
      );
    },
  );
  registrar.handle(
    C.DAILIES_CREATE,
    {
      required: {
        workId: refId,
        divisionId: refId,
        scope: oneOf(DAILIES_SCOPES),
        assetId: refId,
        label: str(200),
        sourceKind: oneOf(DAILIES_SOURCES),
      },
      optional: {
        segmentId: nullable(refId),
        segmentIds: listOf(refId, 256),
        shotId: nullable(refId),
        resultId: nullable(refId),
        assetVersionId: nullable(refId),
        takeNumber: int(1, 10000),
        modelId: nullable(text(120)),
        mimeType: text(120),
        durationMs: nullable(int(0, 86_400_000)),
        fps: nullable(num(1, 240)),
        width: nullable(int(1, 16384)),
        height: nullable(int(1, 16384)),
        hasAudio: nullable(bool),
        isCircleTake: bool,
        autoCircleIfFirst: bool,
        rating: int(0, 5),
        slateNote: text(2000),
        issueMarkers: listOf(obj, 256),
      },
    },
    { write: write(C.DAILIES_CREATE) },
    ({ request, db }) => {
      const r = request as unknown as CreateDailiesTakeRequest;
      assertMovieWork(db, r.projectId, r.workId, '场记选片室（Dailies）');
      const assetRow = db
        .prepare('SELECT id FROM t_asset WHERE id = ? AND project_id = ? AND deleted_at IS NULL')
        .get(r.assetId, r.projectId);
      if (!assetRow) {
        throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到有效素材记录：${r.assetId}`);
      }
      if (r.assetVersionId != null && !db.prepare(
        'SELECT 1 FROM t_asset_version WHERE id = ? AND asset_id = ?',
      ).get(r.assetVersionId, r.assetId)) {
        throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, '找不到属于此素材的版本。');
      }
      const markers = r.issueMarkers !== undefined ? validateIssueMarkers(r.issueMarkers) : undefined;
      const dailiesRepo = new DailiesTakeRepository(db);
      const shouldCircle =
        r.isCircleTake === true ||
        (r.autoCircleIfFirst === true &&
          Boolean(r.segmentId) &&
          !dailiesRepo
            .listBySetup(r.projectId, r.segmentId!, r.shotId ?? null)
            .some((item) => item.isCircleTake));
      const take = dailiesRepo.create({
        projectId: r.projectId,
        workId: r.workId,
        divisionId: r.divisionId,
        ...(r.segmentId !== undefined ? { segmentId: r.segmentId } : {}),
        ...(r.segmentIds !== undefined ? { segmentIds: r.segmentIds } : {}),
        ...(r.shotId !== undefined ? { shotId: r.shotId } : {}),
        scope: r.scope,
        ...(r.resultId !== undefined ? { resultId: r.resultId } : {}),
        assetId: r.assetId,
        ...(r.assetVersionId !== undefined ? { assetVersionId: r.assetVersionId } : {}),
        ...(r.takeNumber !== undefined ? { takeNumber: r.takeNumber } : {}),
        label: r.label,
        sourceKind: r.sourceKind,
        ...(r.modelId !== undefined ? { modelId: r.modelId } : {}),
        ...(r.mimeType !== undefined ? { mimeType: r.mimeType } : {}),
        ...(r.durationMs !== undefined ? { durationMs: r.durationMs } : {}),
        ...(r.fps !== undefined ? { fps: r.fps } : {}),
        ...(r.width !== undefined ? { width: r.width } : {}),
        ...(r.height !== undefined ? { height: r.height } : {}),
        ...(r.hasAudio !== undefined ? { hasAudio: r.hasAudio } : {}),
        ...(shouldCircle ? { isCircleTake: true } : r.isCircleTake !== undefined ? { isCircleTake: r.isCircleTake } : {}),
        ...(r.rating !== undefined ? { rating: r.rating } : {}),
        ...(r.slateNote !== undefined ? { slateNote: r.slateNote } : {}),
        ...(markers !== undefined ? { issueMarkers: markers } : {}),
      });
      return { take };
    },
  );
  registrar.handle(
    C.DAILIES_SET_CIRCLE,
    { required: { takeId: refId } },
    { write: write(C.DAILIES_SET_CIRCLE) },
    ({ request, db }) => {
      const r = request as unknown as SetCircleTakeRequest;
      const repo = new DailiesTakeRepository(db);
      const existing = repo.findById(r.projectId, r.takeId);
      if (existing) {
        assertMovieWork(db, r.projectId, existing.workId, '场记选片室（Dailies）');
      }
      return { take: repo.setCircleTake(r.projectId, r.takeId) };
    },
  );
  registrar.handle(
    C.DAILIES_UPDATE_REVIEW,
    {
      required: { takeId: refId },
      optional: {
        rating: int(0, 5),
        slateNote: text(2000),
        issueMarkers: listOf(obj, 256),
        label: str(200),
      },
    },
    { write: write(C.DAILIES_UPDATE_REVIEW) },
    ({ request, db }) => {
      const r = request as unknown as UpdateDailiesReviewRequest;
      const repo = new DailiesTakeRepository(db);
      const existing = repo.findById(r.projectId, r.takeId);
      if (existing) {
        assertMovieWork(db, r.projectId, existing.workId, '场记选片室（Dailies）');
      }
      const markers = r.issueMarkers !== undefined ? validateIssueMarkers(r.issueMarkers) : undefined;
      return {
        take: repo.updateReview(r.projectId, r.takeId, {
          ...(r.rating !== undefined ? { rating: r.rating } : {}),
          ...(r.slateNote !== undefined ? { slateNote: r.slateNote } : {}),
          ...(markers !== undefined ? { issueMarkers: markers } : {}),
          ...(r.label !== undefined ? { label: r.label } : {}),
        }),
      };
    },
  );
  registrar.handle(
    C.DAILIES_ARCHIVE,
    { required: { takeId: refId } },
    { write: write(C.DAILIES_ARCHIVE) },
    ({ request, db }) => {
      const r = request as unknown as ArchiveDailiesTakeRequest;
      const repo = new DailiesTakeRepository(db);
      const existing = repo.findById(r.projectId, r.takeId);
      if (existing) {
        assertMovieWork(db, r.projectId, existing.workId, '场记选片室（Dailies）');
      }
      return { take: repo.archive(r.projectId, r.takeId) };
    },
  );
  registrar.handle(
    C.DAILIES_MIGRATE_LEGACY,
    {
      required: {
        workId: refId,
        divisionId: refId,
        clips: listOf(obj, 500),
      },
    },
    { write: write(C.DAILIES_MIGRATE_LEGACY) },
    ({ request, db }) => {
      const r = request as unknown as MigrateLegacyDailiesRequest;
      assertMovieWork(db, r.projectId, r.workId, '场记选片室（Dailies）');
      const clips = validateLegacyClips(r.clips);
      return new DailiesTakeRepository(db).importLegacyClipsIfEmpty(
        r.projectId,
        r.workId,
        r.divisionId,
        clips,
      );
    },
  );
  registrar.handle(
    C.NLE_EXPORT_PREVIEW,
    {
      required: { workId: refId },
      optional: {
        scope: oneOf(NLE_SCOPES),
        divisionId: refId,
        fps: nleFpsCheck,
        aspectRatio: oneOf(ASPECT_RATIOS),
        includeAllCoverageSetups: bool,
        includeAlternateTakes: bool,
        fallbackToLatestTake: bool,
      },
    },
    { write: write(C.NLE_EXPORT_PREVIEW) },
    ({ request, db, project }) => {
      const r = request as unknown as NleExportPreviewRequest;
      assertMovieWork(db, r.projectId, r.workId, '专业非编工程导出（FCPXML / OTIO）');
      return previewNleExport(db, project.projectRoot, r);
    },
  );
  registrar.handle(
    C.NLE_EXPORT_RUN,
    {
      required: {
        workId: refId,
        formats: listOf(oneOf(NLE_FORMATS), 4),
        mediaTransferMode: oneOf(NLE_TRANSFER_MODES),
      },
      optional: {
        scope: oneOf(NLE_SCOPES),
        divisionId: refId,
        fps: nleFpsCheck,
        aspectRatio: oneOf(ASPECT_RATIOS),
        includeAllCoverageSetups: bool,
        includeAlternateTakes: bool,
        fallbackToLatestTake: bool,
        openFolderAfterExport: bool,
      },
    },
    { write: write(C.NLE_EXPORT_RUN) },
    async ({ request, db, project }) => {
      const r = request as unknown as NleExportRunRequest;
      assertMovieWork(db, r.projectId, r.workId, '专业非编工程导出（FCPXML / OTIO）');
      if (r.formats.length === 0) {
        invalidField('请至少选择一种 NLE 工程格式（FCPXML 或 OTIO）', 'formats');
      }
      const chooseDir =
        options.chooseExportDirectory ??
        (async () => {
          const result = await dialog.showOpenDialog({
            title: '选择 NLE 工程导出目录',
            defaultPath: app.getPath('documents'),
            properties: ['openDirectory', 'createDirectory'],
          });
          return result.canceled ? null : (result.filePaths[0] ?? null);
        });
      const exportParentDir = await chooseDir();
      if (!exportParentDir) {
        return {
          cancelled: true,
          primaryClipCount: 0,
          overlayClipCount: 0,
          copiedCount: 0,
          hardlinkedCount: 0,
          fallbackCopiedCount: 0,
          referencedCount: 0,
          missingMediaCount: 0,
          warnings: [],
        };
      }
      const result = await runNleExport(db, project.projectRoot, exportParentDir, r);
      if (r.openFolderAfterExport !== false) {
        const openFolder = options.openPath ?? ((dir: string) => shell.openPath(dir));
        await openFolder(result.exportRoot).catch(() => '');
      }
      return result.response;
    },
  );
  registrar.handle(
    C.ASSEMBLY_CUT_LIST,
    { required: { workId: refId }, optional: { includeArchived: bool } },
    { write: write(C.ASSEMBLY_CUT_LIST) },
    ({ request, db }) => {
      const r = request as unknown as ListAssemblyCutsRequest;
      if (isShortDramaWork(db, r.projectId, r.workId)) {
        return { cuts: [] };
      }
      return {
        cuts: new AssemblyCutRepository(db).listCutsByWork(r.projectId, r.workId, {
          ...(r.includeArchived !== undefined ? { includeArchived: r.includeArchived } : {}),
        }),
      };
    },
  );
  registrar.handle(
    C.ASSEMBLY_CUT_GET,
    { required: { cutId: refId } },
    { write: write(C.ASSEMBLY_CUT_GET) },
    ({ request, db }) => {
      const r = request as unknown as GetAssemblyCutRequest;
      const data = new AssemblyCutRepository(db).getCutWithClips(r.projectId, r.cutId);
      return data ? { cut: data.cut, clips: data.clips } : { cut: null, clips: [] };
    },
  );
  registrar.handle(
    C.ASSEMBLY_CUT_CREATE,
    {
      required: { workId: refId, name: str(200) },
      optional: {
        divisionId: nullable(refId),
        fps: nleFpsCheck,
        aspectRatio: oneOf(ASPECT_RATIOS),
        highRes2K: bool,
        diPreset: obj,
      },
    },
    { write: write(C.ASSEMBLY_CUT_CREATE) },
    ({ request, db }) => {
      const r = request as unknown as CreateAssemblyCutRequest;
      assertMovieWork(db, r.projectId, r.workId, '站内四轨粗剪台');
      const state = new PortfolioStructureSync(db).view(r.projectId)?.state;
      const work = state?.works.find((w) => w.id === r.workId);
      const sanitizedDi = sanitizeDiPreset(r.diPreset);
      const cut = new AssemblyCutRepository(db).createCut({
        projectId: r.projectId,
        workId: r.workId,
        ...(r.divisionId !== undefined ? { divisionId: r.divisionId } : {}),
        name: r.name,
        platform: work?.kind === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE',
        ...(r.fps !== undefined ? { fps: r.fps } : {}),
        ...(r.aspectRatio !== undefined ? { aspectRatio: r.aspectRatio } : {}),
        ...(r.highRes2K !== undefined ? { highRes2K: r.highRes2K } : {}),
        ...(sanitizedDi !== undefined ? { diPreset: sanitizedDi } : {}),
      });
      return { cut };
    },
  );
  registrar.handle(
    C.ASSEMBLY_CUT_INIT_FROM_DAILIES,
    {
      required: { cutId: refId },
      optional: { divisionId: nullable(refId), fallbackToLatest: bool },
    },
    { write: write(C.ASSEMBLY_CUT_INIT_FROM_DAILIES) },
    ({ request, db }) => {
      const r = request as unknown as InitAssemblyCutFromDailiesRequest;
      const repo = new AssemblyCutRepository(db);
      const cut = repo.findCutById(r.projectId, r.cutId);
      if (!cut) {
        throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到粗剪序列：${r.cutId}`);
      }
      assertMovieWork(db, r.projectId, cut.workId, '站内四轨粗剪台');
      const targetDiv = r.divisionId !== undefined ? r.divisionId : cut.divisionId;
      const state = new PortfolioStructureSync(db).view(r.projectId)?.state;
      const segments = (state?.segments ?? [])
        .filter(
          (s) =>
            s.workId === cut.workId &&
            s.state === 'ACTIVE' &&
            (targetDiv ? s.actOrEpisodeId === targetDiv : true),
        )
        .slice()
        .sort((a, b) => a.order - b.order);
      const takes = new DailiesTakeRepository(db).listByWorkId(r.projectId, cut.workId);
      const shotById = new Map((state?.shots ?? []).map((sh) => [sh.shotId, sh]));
      const v1Clips = initCutFromDailies({
        segments: segments.map((s) => {
          const masterShot = (state?.shots ?? []).find(
            (sh) => sh.segmentId === s.id && sh.state === 'ACTIVE' && sh.coverageRole === 'MASTER',
          );
          return {
            segmentId: s.id,
            divisionId: s.actOrEpisodeId,
            order: s.order,
            defaultDurationMs: Math.max(1000, Math.round(s.durationSeconds * 1000)),
            preferredMasterShotId: masterShot?.shotId ?? null,
          };
        }),
        takes: takes.map((t) => {
          const shot = t.shotId ? shotById.get(t.shotId) : undefined;
          return {
            takeId: t.id,
            assetId: t.assetId,
            assetVersionId: t.assetVersionId,
            divisionId: t.divisionId,
            segmentId: t.segmentId,
            segmentIds: t.segmentIds,
            shotId: t.shotId,
            coverageRole: shot?.coverageRole ?? null,
            cameraSlot: shot?.cameraSlot ?? null,
            label: t.label,
            takeNumber: t.takeNumber,
            isCircleTake: t.isCircleTake,
            durationMs: Math.max(1000, t.durationMs ?? 5000),
            hasAudio: t.hasAudio === true,
            issueMarkers: t.issueMarkers,
          };
        }),
        idFactory: () => randomUUID(),
        ...(r.fallbackToLatest !== undefined ? { fallbackToLatest: r.fallbackToLatest } : {}),
      });
      const existingClips = repo.getCutWithClips(r.projectId, r.cutId)?.clips ?? [];
      const preservedNonV1 = existingClips
        .filter((c) => c.trackId !== 'V1')
        .map((c) => ({
          id: c.id,
          trackId: c.trackId,
          clipOrder: c.clipOrder,
          sourceTakeId: c.sourceTakeId,
          assetId: c.assetId,
          assetVersionId: c.assetVersionId,
          divisionId: c.divisionId,
          segmentId: c.segmentId,
          shotId: c.shotId,
          label: c.label,
          timelineStartMs: c.timelineStartMs,
          sourceInMs: c.sourceInMs,
          sourceOutMs: c.sourceOutMs,
          audioInMs: c.audioInMs,
          audioOutMs: c.audioOutMs,
          audioUnlinked: c.audioUnlinked,
          muted: c.muted,
          volumeDb: c.volumeDb,
          fadeInMs: c.fadeInMs,
          fadeOutMs: c.fadeOutMs,
          transitionIn: c.transitionIn,
          transitionMs: c.transitionMs,
          hasAudio: c.hasAudio,
          metadata: c.metadata,
        }));
      return repo.replaceClips(r.projectId, r.cutId, [
        ...preservedNonV1,
        ...v1Clips.map((c) => ({
          id: c.id,
          trackId: c.trackId,
          clipOrder: c.clipOrder,
          sourceTakeId: c.sourceTakeId,
          assetId: c.assetId,
          assetVersionId: c.assetVersionId,
          divisionId: c.divisionId,
          segmentId: c.segmentId,
          shotId: c.shotId,
          label: c.label,
          timelineStartMs: c.timelineStartMs,
          sourceInMs: c.sourceInMs,
          sourceOutMs: c.sourceOutMs,
          audioInMs: c.audioInMs,
          audioOutMs: c.audioOutMs,
          audioUnlinked: c.audioUnlinked,
          muted: c.muted,
          volumeDb: c.volumeDb,
          fadeInMs: c.fadeInMs,
          fadeOutMs: c.fadeOutMs,
          transitionIn: c.transitionIn,
          transitionMs: c.transitionMs,
          hasAudio: c.hasAudio,
        })),
      ]);
    },
  );
  registrar.handle(
    C.ASSEMBLY_CUT_UPDATE,
    {
      required: { cutId: refId },
      optional: {
        name: str(200),
        fps: nleFpsCheck,
        aspectRatio: oneOf(ASPECT_RATIOS),
        diPreset: obj,
      },
    },
    { write: write(C.ASSEMBLY_CUT_UPDATE) },
    ({ request, db }) => {
      const r = request as unknown as UpdateAssemblyCutRequest;
      const repo = new AssemblyCutRepository(db);
      const existingCut = repo.findCutById(r.projectId, r.cutId);
      if (existingCut) {
        assertMovieWork(db, r.projectId, existingCut.workId, '站内四轨粗剪台');
      }
      const sanitizedDi = sanitizeDiPreset(r.diPreset);
      const cut = repo.updateCutSettings(r.projectId, r.cutId, {
        ...(r.name !== undefined ? { name: r.name } : {}),
        ...(r.fps !== undefined ? { fps: r.fps } : {}),
        ...(r.aspectRatio !== undefined ? { aspectRatio: r.aspectRatio } : {}),
        ...(sanitizedDi !== undefined ? { diPreset: sanitizedDi } : {}),
      });
      return { cut };
    },
  );
  registrar.handle(
    C.ASSEMBLY_CUT_REPLACE_CLIPS,
    {
      required: { cutId: refId, clips: listOf(obj, 2000) },
    },
    { write: write(C.ASSEMBLY_CUT_REPLACE_CLIPS) },
    ({ request, db }) => {
      const r = request as unknown as ReplaceAssemblyClipsRequest;
      const repo = new AssemblyCutRepository(db);
      const existingCut = repo.findCutById(r.projectId, r.cutId);
      if (existingCut) {
        assertMovieWork(db, r.projectId, existingCut.workId, '站内四轨粗剪台');
      }
      return repo.replaceClips(r.projectId, r.cutId, r.clips);
    },
  );
  registrar.handle(
    C.ASSEMBLY_CUT_ARCHIVE,
    { required: { cutId: refId } },
    { write: write(C.ASSEMBLY_CUT_ARCHIVE) },
    ({ request, db }) => {
      const r = request as unknown as ArchiveAssemblyCutRequest;
      const repo = new AssemblyCutRepository(db);
      const existingCut = repo.findCutById(r.projectId, r.cutId);
      if (existingCut) {
        assertMovieWork(db, r.projectId, existingCut.workId, '站内四轨粗剪台');
      }
      return { cut: repo.archiveCut(r.projectId, r.cutId) };
    },
  );
  registrar.handle(
    C.LUT_LIST,
    {},
    { write: write(C.LUT_LIST) },
    ({ project }) => {
      const builtin = listBuiltinLuts().map((l) => ({
        id: l.id,
        name: l.name,
        description: l.description,
        isBuiltin: true,
      }));
      const customDir = join(project.projectRoot, 'assets', 'luts');
      const custom: Array<{ id: string; name: string; description: string; isBuiltin: boolean }> = [];
      if (existsSync(customDir)) {
        for (const f of readdirSync(customDir)) {
          if (extname(f).toLowerCase() === '.cube') {
            custom.push({
              id: `custom:${f}`,
              name: basename(f, '.cube'),
              description: '项目自定义导入 .cube LUT',
              isBuiltin: false,
            });
          }
        }
      }
      return { luts: [...builtin, ...custom] };
    },
  );
  registrar.handle(
    C.LUT_IMPORT_CUSTOM,
    {},
    { write: write(C.LUT_IMPORT_CUSTOM) },
    async ({ project }) => {
      const chooseFile =
        options.chooseLutFile ??
        (async () => {
          const result = await dialog.showOpenDialog({
            title: '选择 3D LUT (.cube) 文件',
            properties: ['openFile'],
            filters: [{ name: 'Adobe Cube LUT', extensions: ['cube'] }],
          });
          return result.canceled ? null : (result.filePaths[0] ?? null);
        });
      const srcPath = await chooseFile();
      if (!srcPath) return { cancelled: true };
      const lutSize = statSync(srcPath).size;
      if (lutSize > 16 * 1024 * 1024) {
        invalidField('自定义 .cube LUT 文件体积不能超过 16MB', 'lutFile');
      }
      const textBody = readFileSync(srcPath, 'utf8');
      if (!/LUT_3D_SIZE\s+\d+/i.test(textBody)) {
        invalidField('所选文件缺少有效 LUT_3D_SIZE 头，非标准 .cube LUT', 'lutFile');
      }
      const cleanBase = sanitizeExportSegmentName(basename(srcPath, extname(srcPath)), 'Custom_LUT');
      const destFileName = `${cleanBase}.cube`;
      const destDir = join(project.projectRoot, 'assets', 'luts');
      mkdirSync(destDir, { recursive: true });
      copyFileSync(srcPath, join(destDir, destFileName));
      return {
        cancelled: false,
        lut: {
          id: `custom:${destFileName}`,
          name: cleanBase,
          description: '项目自定义导入 .cube LUT',
          isBuiltin: false,
        },
      };
    },
  );
  registrar.handle(
    C.FFMPEG_STATUS,
    { optional: { customPath: nullable(str(1000)) } },
    { write: write(C.FFMPEG_STATUS) },
    ({ request }) => {
      const r = request as unknown as GetFfmpegStatusRequest;
      const runtime = resolveFfmpegRuntime({
        userDataPath: app.getPath('userData'),
        ...(r.customPath !== undefined ? { customPath: r.customPath } : {}),
      });
      return { found: runtime.found, source: runtime.source };
    },
  );
  registrar.handle(
    C.ASSEMBLY_CUT_RENDER,
    {
      required: { cutId: refId },
      optional: {
        renderKey: refId,
        customFfmpegPath: nullable(str(1000)),
        openFolderAfterRender: bool,
      },
    },
    { write: write(C.ASSEMBLY_CUT_RENDER) },
    async ({ request, db, project }) => {
      const r = request as unknown as RenderAssemblyCutRequest;
      const cut = new AssemblyCutRepository(db).findCutById(r.projectId, r.cutId);
      if (!cut) {
        throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到粗剪序列：${r.cutId}`);
      }
      assertMovieWork(db, r.projectId, cut.workId, '站内四轨粗剪台');
      const suggested = `${sanitizeExportSegmentName(cut.name, 'Assembly_Cut')}.mp4`;
      const chooseSave =
        options.chooseSaveVideoFile ??
        (async (name: string) => {
          const res = await dialog.showSaveDialog({
            title: '导出 DI 粗剪成片',
            defaultPath: join(app.getPath('documents'), name),
            filters: [{ name: 'MP4 视频', extensions: ['mp4'] }],
          });
          return res.canceled || res.filePath.length === 0 ? null : res.filePath;
        });
      const outPath = await chooseSave(suggested);
      if (!outPath) {
        return {
          cancelled: true,
          durationMs: 0,
          width: cut.width,
          height: cut.height,
          activeAudioStreamCount: 0,
        };
      }
      const renderKey = r.renderKey ?? r.cutId;
      const existingRender = activeRenders.get(renderKey);
      if (existingRender) {
        existingRender.abort();
      }
      const abort = new AbortController();
      activeRenders.set(renderKey, abort);
      try {
        const res = await renderAssemblyCutToMp4(
          db,
          r.projectId,
          project.projectRoot,
          r.cutId,
          outPath,
          {
            userDataPath: app.getPath('userData'),
            ...(r.customFfmpegPath !== undefined ? { customFfmpegPath: r.customFfmpegPath } : {}),
            signal: abort.signal,
            waitForExitOnAbort: true,
            onProgress: (p) => broadcastRenderProgress({ ...p, renderKey }),
          },
        );
        if (cut.divisionId && existsSync(outPath)) {
          try {
            const composedDir = join(project.projectRoot, 'assets', 'composed');
            mkdirSync(composedDir, { recursive: true });
            const copyName = `cut_${cut.divisionId.slice(0, 8)}_${randomUUID().slice(0, 8)}.mp4`;
            const copyRel = `assets/composed/${copyName}`;
            const copyAbs = join(project.projectRoot, copyRel);
            copyFileSync(outPath, copyAbs);
            const sha = await new Promise<string>((resolveHash, rejectHash) => {
              const hash = createHash('sha256');
              const rs = createReadStream(copyAbs);
              rs.on('data', (chunk) => hash.update(chunk));
              rs.on('end', () => resolveHash(hash.digest('hex')));
              rs.on('error', rejectHash);
            });
            const asset = new AssetRepository(db).create({
              projectId: r.projectId,
              type: 'VIDEO',
              name: `${cut.name}.mp4`,
              mimeType: 'video/mp4',
              storagePath: copyRel,
              sizeBytes: statSync(copyAbs).size,
              hashSha256: sha,
              width: res.width,
              height: res.height,
              durationMs: res.durationMs,
              metadata: JSON.stringify({
                role: 'ASSEMBLY_CUT_RENDER',
                cutId: cut.id,
                divisionId: cut.divisionId,
                workId: cut.workId,
              }),
            });
            const dailiesRepo = new DailiesTakeRepository(db);
            const created = dailiesRepo.create({
              projectId: r.projectId,
              workId: cut.workId,
              divisionId: cut.divisionId,
              scope: 'SCENE',
              assetId: asset.id,
              assetVersionId: asset.currentVersionId,
              label: `${cut.name}（剪辑成片）`,
              sourceKind: 'COMPOSED',
              mimeType: 'video/mp4',
              durationMs: res.durationMs,
              width: res.width,
              height: res.height,
            });
            dailiesRepo.setCircleTake(r.projectId, created.id);
          } catch {
            /* Do not fail export if scene take cataloging fails. */
          }
        }
        if (r.openFolderAfterRender !== false) {
          const openFolder = options.openPath ?? ((dir: string) => shell.openPath(dir));
          await openFolder(dirname(outPath)).catch(() => '');
        }
        return {
          cancelled: false,
          fileName: basename(outPath),
          durationMs: res.durationMs,
          width: res.width,
          height: res.height,
          activeAudioStreamCount: res.activeAudioStreamCount,
        };
      } finally {
        if (activeRenders.get(renderKey) === abort) {
          activeRenders.delete(renderKey);
        }
      }
    },
  );
  registrar.handle(
    C.ASSEMBLY_CUT_CANCEL_RENDER,
    { required: { renderKey: refId } },
    { write: write(C.ASSEMBLY_CUT_CANCEL_RENDER) },
    ({ request }) => {
      const r = request as unknown as CancelAssemblyRenderRequest;
      const controller = activeRenders.get(r.renderKey);
      if (!controller) return { cancelled: false };
      controller.abort();
      activeRenders.delete(r.renderKey);
      return { cancelled: true };
    },
  );
  registrar.handle(
    C.AUDIO_FIRST_SYNTHESIZE,
    {
      required: { workId: refId, divisionId: refId },
      optional: {
        cutId: refId,
        pauseMs: int(0, 5000),
        speechRate: oneOf(['slow', 'medium', 'fast']),
        syncBeatDurations: bool,
      },
    },
    { write: write(C.AUDIO_FIRST_SYNTHESIZE) },
    async ({ request, db, project }) => {
      const r = request as unknown as AudioFirstSynthesizeIpcRequest;
      assertMovieWork(db, r.projectId, r.workId, '声音先行配音轨道');
      const voiceCredentials =
        options.getVoiceCredentials?.() ?? getActiveVoiceEngineCredentials();
      return generateAudioFirstDialogueTrack(db, project.projectRoot, r, {
        ttsRoot: join(app.getPath('userData'), 'voiceprint-tts'),
        ...(voiceCredentials ? { voiceCredentials } : {}),
      });
    },
  );
  registrar.handle(
    C.AUDIO_SCENE_INSPECT,
    { required: { workId: refId, divisionId: refId } },
    { write: write(C.AUDIO_SCENE_INSPECT) },
    ({ request, db, project }) => {
      const r = request as unknown as InspectSceneDialogueRequest;
      assertMovieWork(db, r.projectId, r.workId, '声音先行配音轨道');
      return inspectSceneDialogue(db, r.projectId, r.workId, r.divisionId, project.projectRoot);
    },
  );
  registrar.handle(
    C.AUDIO_RESYNTHESIZE_LINE,
    {
      required: { workId: refId, divisionId: refId, cutId: refId, clipId: refId },
      optional: {
        text: text(2000),
        emotionInstruction: nullable(text(200)),
        speedRatio: num(0.7, 1.4),
        pitchShiftSemitones: num(-6, 6),
        pauseMs: int(0, 5000),
      },
    },
    { write: write(C.AUDIO_RESYNTHESIZE_LINE) },
    async ({ request, db, project }) => {
      const r = request as unknown as ResynthesizeDialogueLineIpcRequest;
      assertMovieWork(db, r.projectId, r.workId, '声音先行配音轨道');
      const voiceCredentials =
        options.getVoiceCredentials?.() ?? getActiveVoiceEngineCredentials();
      return resynthesizeSingleDialogueLine(db, project.projectRoot, r, {
        ttsRoot: join(app.getPath('userData'), 'voiceprint-tts'),
        ...(voiceCredentials ? { voiceCredentials } : {}),
      });
    },
  );
  registrar.handle(
    C.AUDIO_REPLACE_LINE_ASSET,
    {
      required: {
        workId: refId,
        divisionId: refId,
        cutId: refId,
        clipId: refId,
        audioAssetId: refId,
      },
      optional: { pauseMs: int(0, 5000) },
    },
    { write: write(C.AUDIO_REPLACE_LINE_ASSET) },
    async ({ request, db, project }) => {
      const r = request as unknown as ReplaceDialogueLineAssetIpcRequest;
      assertMovieWork(db, r.projectId, r.workId, '声音先行配音轨道');
      return replaceDialogueLineAsset(db, project.projectRoot, r);
    },
  );
  registrar.handle(
    C.FFMPEG_INSTALL,
    {},
    { write: write(C.FFMPEG_INSTALL) },
    async ({ request }) => {
      const r = request as unknown as InstallFfmpegRequest;
      if (r.downloadUrl) {
        throw new HairuiboError(DB_ERROR_CODES.INVALID_QUERY_PARAMS, '不允许通过渲染层指定 FFmpeg 下载地址。');
      }
      return installPortableFfmpeg({
        userDataPath: app.getPath('userData'),
      });
    },
  );
  registrar.handle(
    C.CONCAT_SCENES_PREVIEW,
    { required: { workId: refId } },
    { write: write(C.CONCAT_SCENES_PREVIEW) },
    ({ request, db }) => {
      const r = request as unknown as ConcatScenesPreviewRequest;
      assertMovieWork(db, r.projectId, r.workId, '全片场景无缝拼接');
      return previewConcatSceneVideos(db, r.projectId, r.workId);
    },
  );
  registrar.handle(
    C.CONCAT_SCENES_EXPORT,
    {
      required: { workId: refId },
      optional: {
        title: str(200),
        sceneIds: listOf(refId, 500),
        openFolderAfterExport: bool,
      },
    },
    { write: write(C.CONCAT_SCENES_EXPORT) },
    async ({ request, db, project }) => {
      const r = request as unknown as ConcatScenesExportRequest;
      assertMovieWork(db, r.projectId, r.workId, '全片场景无缝拼接');
      const result = await concatSceneVideosToFilmMp4(
        db,
        r.projectId,
        project.projectRoot,
        r.workId,
        {
          ...(r.title ? { title: r.title } : {}),
          ...(r.sceneIds ? { sceneIds: r.sceneIds } : {}),
        },
        { userDataPath: app.getPath('userData') },
      );
      if (r.openFolderAfterExport !== false) {
        const openFolder = options.openPath ?? ((dir: string) => shell.openPath(dir));
        await openFolder(dirname(join(project.projectRoot, result.storagePath))).catch(() => '');
      }
      return result;
    },
  );
  registrar.handle(
    C.SCENE_COMPOSE_VIDEO,
    {
      required: {
        workId: refId,
        divisionId: refId,
        transition: oneOf(['cut', 'fade', 'black']),
        quality: oneOf(['source', '1080p']),
        clips: listOf(obj, 500),
      },
      optional: {
        renderKey: refId,
        name: str(200),
        diPreset: obj,
        autoCoverageRoughCut: bool,
      },
    },
    { write: write(C.SCENE_COMPOSE_VIDEO) },
    async ({ request, db, project }) => {
      const r = request as unknown as ComposeSceneVideoIpcRequest;
      assertMovieWork(db, r.projectId, r.workId, '电影台 FFmpeg DI 一键合成');
      if (r.clips.length === 0 && r.autoCoverageRoughCut !== true) {
        invalidField('请至少提供 1 个已就绪片段进行合成', 'clips');
      }
      const sanitizedDi = sanitizeDiPreset(r.diPreset);
      const composeReq = {
        ...r,
        ...(sanitizedDi !== undefined ? { diPreset: sanitizedDi } : {}),
      };
      if (sanitizedDi === undefined) {
        delete (composeReq as { diPreset?: AssemblyDiPreset }).diPreset;
      }
      const composedDir = join(project.projectRoot, 'assets', 'composed');
      mkdirSync(composedDir, { recursive: true });
      const outFileName = `composed_${r.divisionId.slice(0, 8)}_${randomUUID().slice(0, 8)}.mp4`;
      const relStorage = `assets/composed/${outFileName}`;
      const absOutPath = join(project.projectRoot, relStorage);
      const renderKey = r.renderKey ?? `compose:${r.divisionId}`;
      activeRenders.get(renderKey)?.abort();
      const abort = new AbortController();
      activeRenders.set(renderKey, abort);
      let published = false;
      try {
        const res = await composeSceneClipsToMp4(
          db,
          r.projectId,
          project.projectRoot,
          composeReq,
          absOutPath,
          {
            userDataPath: app.getPath('userData'),
            signal: abort.signal,
            onProgress: (p) => {
              if (activeRenders.get(renderKey) === abort) broadcastRenderProgress({ ...p, renderKey });
            },
          },
        );
        abort.signal.throwIfAborted();
        const hash = createHash('sha256');
        await pipeline(createReadStream(absOutPath), hash, { signal: abort.signal });
        abort.signal.throwIfAborted();
        const sha = hash.digest('hex');
        const saved = db.transaction(() => {
          const asset = new AssetRepository(db).create({
            projectId: r.projectId,
            type: 'VIDEO',
            name: outFileName,
            mimeType: 'video/mp4',
            storagePath: relStorage,
            sizeBytes: statSync(absOutPath).size,
            hashSha256: sha,
            width: res.width,
            height: res.height,
            durationMs: res.durationMs,
          });
          const dailiesRepo = new DailiesTakeRepository(db);
          const created = dailiesRepo.create({
            projectId: r.projectId,
            workId: r.workId,
            divisionId: r.divisionId,
            scope: 'SCENE',
            assetId: asset.id,
            assetVersionId: asset.currentVersionId,
            label: r.name?.trim() || '整场一键合成成片',
            sourceKind: 'COMPOSED',
            mimeType: 'video/mp4',
            durationMs: res.durationMs,
            width: res.width,
            height: res.height,
          });
          const circled = dailiesRepo.setCircleTake(r.projectId, created.id);
          return {
            cutId: res.cutId,
            assetId: asset.id,
            assetVersionId: asset.currentVersionId,
            takeId: circled.id,
            durationMs: res.durationMs,
            width: res.width,
            height: res.height,
          };
        })();
        published = true;
        return saved;
      } finally {
        if (!published) rmSync(absOutPath, { force: true });
        if (activeRenders.get(renderKey) === abort) {
          activeRenders.delete(renderKey);
        }
      }
    },
  );
  return () => {
    for (const ctrl of activeRenders.values()) {
      ctrl.abort();
    }
    activeRenders.clear();
    registrar.dispose();
  };
}
