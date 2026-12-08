import type Database from 'better-sqlite3';
import { DB_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  resolveAspectRatioDimensions,
  SceneDpLockRepository,
  type SceneDpLockAspectRatio,
} from './scene-dp-lock-repository';
import { nowIso } from './timestamp';
import { generateUuid } from './uuid';
export type AssemblyTrackId = 'V1' | 'V2' | 'A1' | 'A2';
export type AssemblyTransitionKind = 'cut' | 'fade' | 'black';
export type AssemblyFrameRate = 24 | 23.976 | 25 | 30;
export interface AssemblyDiPreset {
  readonly lutPresetId?: string | null;
  readonly customLutPath?: string | null;
  readonly lutIntensity?: number;
  readonly exposure?: number;
  readonly contrast?: number;
  readonly saturation?: number;
  readonly targetLufs?: number;
  readonly letterboxTo16x9?: boolean;
  readonly filmGrain?: number;
  readonly muteSourceVideoAudio?: boolean;
  readonly sourceVideoVolumeRatio?: number;
  readonly bgmDucking?: boolean;
  readonly bgmDuckingDb?: number;
}
export interface AssemblyCutRow {
  readonly id: string;
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string | null;
  readonly name: string;
  readonly fps: AssemblyFrameRate;
  readonly aspectRatio: SceneDpLockAspectRatio;
  readonly width: number;
  readonly height: number;
  readonly diPreset: AssemblyDiPreset;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
}
export interface AssemblyClipRow {
  readonly id: string;
  readonly projectId: string;
  readonly cutId: string;
  readonly trackId: AssemblyTrackId;
  readonly clipOrder: number;
  readonly sourceTakeId: string | null;
  readonly assetId: string;
  readonly assetVersionId: string | null;
  readonly divisionId: string | null;
  readonly segmentId: string | null;
  readonly shotId: string | null;
  readonly label: string;
  readonly timelineStartMs: number;
  readonly sourceInMs: number;
  readonly sourceOutMs: number;
  readonly audioInMs: number | null;
  readonly audioOutMs: number | null;
  readonly audioUnlinked: boolean;
  readonly muted: boolean;
  readonly volumeDb: number;
  readonly fadeInMs: number;
  readonly fadeOutMs: number;
  readonly transitionIn: AssemblyTransitionKind;
  readonly transitionMs: number;
  readonly hasAudio: boolean;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface AssemblyCutWithClips {
  readonly cut: AssemblyCutRow;
  readonly clips: readonly AssemblyClipRow[];
}
export interface CreateAssemblyCutInput {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId?: string | null;
  readonly name: string;
  readonly platform?: 'MOVIE' | 'SHORT_DRAMA';
  readonly fps?: AssemblyFrameRate;
  readonly aspectRatio?: SceneDpLockAspectRatio;
  readonly highRes2K?: boolean;
  readonly width?: number;
  readonly height?: number;
  readonly diPreset?: AssemblyDiPreset;
}
export interface UpdateAssemblyCutInput {
  readonly name?: string;
  readonly fps?: AssemblyFrameRate;
  readonly aspectRatio?: SceneDpLockAspectRatio;
  readonly width?: number;
  readonly height?: number;
  readonly diPreset?: AssemblyDiPreset;
}
export interface ReplaceAssemblyClipInput {
  readonly id?: string;
  readonly trackId: AssemblyTrackId;
  readonly clipOrder?: number;
  readonly sourceTakeId?: string | null;
  readonly assetId: string;
  readonly assetVersionId?: string | null;
  readonly divisionId?: string | null;
  readonly segmentId?: string | null;
  readonly shotId?: string | null;
  readonly label?: string;
  readonly timelineStartMs: number;
  readonly sourceInMs: number;
  readonly sourceOutMs: number;
  readonly audioInMs?: number | null;
  readonly audioOutMs?: number | null;
  readonly audioUnlinked?: boolean;
  readonly muted?: boolean;
  readonly volumeDb?: number;
  readonly fadeInMs?: number;
  readonly fadeOutMs?: number;
  readonly transitionIn?: AssemblyTransitionKind;
  readonly transitionMs?: number;
  readonly hasAudio?: boolean;
  readonly metadata?: Readonly<Record<string, unknown>>;
}
function normalizeDiPreset(raw: unknown): AssemblyDiPreset {
  const obj =
    typeof raw === 'string'
      ? (() => {
          try {
            return JSON.parse(raw) as Record<string, unknown>;
          } catch {
            return {};
          }
        })()
      : raw && typeof raw === 'object'
        ? (raw as Record<string, unknown>)
        : {};
  return {
    ...(typeof obj['lutPresetId'] === 'string' || obj['lutPresetId'] === null
      ? { lutPresetId: obj['lutPresetId'] }
      : {}),
    ...(typeof obj['customLutPath'] === 'string' || obj['customLutPath'] === null
      ? { customLutPath: obj['customLutPath'] }
      : {}),
    ...(typeof obj['lutIntensity'] === 'number' ? { lutIntensity: obj['lutIntensity'] } : {}),
    ...(typeof obj['exposure'] === 'number' ? { exposure: obj['exposure'] } : {}),
    ...(typeof obj['contrast'] === 'number' ? { contrast: obj['contrast'] } : {}),
    ...(typeof obj['saturation'] === 'number' ? { saturation: obj['saturation'] } : {}),
    targetLufs: typeof obj['targetLufs'] === 'number' ? obj['targetLufs'] : -16,
    letterboxTo16x9: obj['letterboxTo16x9'] === true,
    ...(typeof obj['filmGrain'] === 'number' ? { filmGrain: obj['filmGrain'] } : {}),
  };
}
function parseMetadataJson(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}
function mapCutRow(row: Record<string, unknown>): AssemblyCutRow {
  return {
    id: row['id'] as string,
    projectId: row['project_id'] as string,
    workId: row['work_id'] as string,
    divisionId: (row['division_id'] as string | null) ?? null,
    name: row['name'] as string,
    fps: Number(row['fps']) as AssemblyFrameRate,
    aspectRatio: row['aspect_ratio'] as SceneDpLockAspectRatio,
    width: Number(row['width']),
    height: Number(row['height']),
    diPreset: normalizeDiPreset(row['di_preset_json']),
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
    archivedAt: (row['archived_at'] as string | null) ?? null,
  };
}
function mapClipRow(row: Record<string, unknown>): AssemblyClipRow {
  return {
    id: row['id'] as string,
    projectId: row['project_id'] as string,
    cutId: row['cut_id'] as string,
    trackId: row['track_id'] as AssemblyTrackId,
    clipOrder: Number(row['clip_order']),
    sourceTakeId: (row['source_take_id'] as string | null) ?? null,
    assetId: row['asset_id'] as string,
    assetVersionId: (row['asset_version_id'] as string | null) ?? null,
    divisionId: (row['division_id'] as string | null) ?? null,
    segmentId: (row['segment_id'] as string | null) ?? null,
    shotId: (row['shot_id'] as string | null) ?? null,
    label: typeof row['label'] === 'string' ? row['label'] : '',
    timelineStartMs: Number(row['timeline_start_ms']),
    sourceInMs: Number(row['source_in_ms']),
    sourceOutMs: Number(row['source_out_ms']),
    audioInMs:
      row['audio_in_ms'] !== null && row['audio_in_ms'] !== undefined
        ? Number(row['audio_in_ms'])
        : null,
    audioOutMs:
      row['audio_out_ms'] !== null && row['audio_out_ms'] !== undefined
        ? Number(row['audio_out_ms'])
        : null,
    audioUnlinked: Number(row['audio_unlinked']) === 1,
    muted: Number(row['muted']) === 1,
    volumeDb: Number(row['volume_db']),
    fadeInMs: Number(row['fade_in_ms']),
    fadeOutMs: Number(row['fade_out_ms']),
    transitionIn:
      typeof row['transition_in'] === 'string'
        ? (row['transition_in'] as AssemblyTransitionKind)
        : 'cut',
    transitionMs: Number(row['transition_ms']),
    hasAudio: Number(row['has_audio']) === 1,
    metadata: parseMetadataJson(row['metadata_json']),
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
  };
}
export class AssemblyCutRepository {
  constructor(private readonly db: Database.Database) {}
  findCutById(projectId: string, cutId: string): AssemblyCutRow | null {
    const row = this.db
      .prepare('SELECT * FROM t_assembly_cut WHERE project_id = ? AND id = ?')
      .get(projectId, cutId) as Record<string, unknown> | undefined;
    return row ? mapCutRow(row) : null;
  }
  listCutsByWork(
    projectId: string,
    workId: string,
    options?: { readonly includeArchived?: boolean },
  ): AssemblyCutRow[] {
    const filter = options?.includeArchived ? '' : 'AND archived_at IS NULL';
    const rows = this.db
      .prepare(
        `SELECT * FROM t_assembly_cut
         WHERE project_id = ? AND work_id = ? ${filter}
         ORDER BY updated_at DESC, created_at DESC`,
      )
      .all(projectId, workId) as Array<Record<string, unknown>>;
    return rows.map(mapCutRow);
  }
  getCutWithClips(projectId: string, cutId: string): AssemblyCutWithClips | null {
    const cut = this.findCutById(projectId, cutId);
    if (!cut) return null;
    const clipRows = this.db
      .prepare(
        `SELECT * FROM t_assembly_clip
         WHERE project_id = ? AND cut_id = ?
         ORDER BY track_id ASC, timeline_start_ms ASC, clip_order ASC`,
      )
      .all(projectId, cutId) as Array<Record<string, unknown>>;
    return {
      cut,
      clips: clipRows.map(mapClipRow),
    };
  }
  createCut(input: CreateAssemblyCutInput): AssemblyCutRow {
    const id = generateUuid();
    const now = nowIso();
    const platform = input.platform ?? 'MOVIE';
    let aspectRatio = input.aspectRatio ?? null;
    if (!aspectRatio && platform !== 'SHORT_DRAMA') {
      const dpRepo = new SceneDpLockRepository(this.db);
      if (input.divisionId) {
        const lock = dpRepo.findBySceneId(input.projectId, input.divisionId);
        if (lock?.enabled) aspectRatio = lock.aspectRatio;
      } else {
        const locks = dpRepo.listByWorkId(input.projectId, input.workId);
        const firstEnabled = locks.find((l) => l.enabled);
        if (firstEnabled) aspectRatio = firstEnabled.aspectRatio;
      }
    }
    if (!aspectRatio) {
      aspectRatio = platform === 'SHORT_DRAMA' ? '16:9' : '21:9';
    }
    const derivedDims = resolveAspectRatioDimensions(aspectRatio, {
      ...(input.highRes2K !== undefined ? { highRes2K: input.highRes2K } : {}),
      platform,
    });
    const width = input.width ?? derivedDims.width;
    const height = input.height ?? derivedDims.height;
    const fps: AssemblyFrameRate = input.fps ?? 24;
    const diPreset = normalizeDiPreset(input.diPreset);
    this.db
      .prepare(
        `INSERT INTO t_assembly_cut (
          id, project_id, work_id, division_id, name, fps, aspect_ratio, width, height,
          di_preset_json, created_at, updated_at, archived_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        id,
        input.projectId,
        input.workId,
        input.divisionId ?? null,
        input.name.trim() || '粗剪时间线',
        fps,
        aspectRatio,
        width,
        height,
        JSON.stringify(diPreset),
        now,
        now,
      );
    return this.findCutById(input.projectId, id)!;
  }
  updateCutSettings(
    projectId: string,
    cutId: string,
    patch: UpdateAssemblyCutInput,
  ): AssemblyCutRow {
    const existing = this.findCutById(projectId, cutId);
    if (!existing) {
      throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到粗剪序列：${cutId}`);
    }
    const nextAspect = patch.aspectRatio ?? existing.aspectRatio;
    const dims =
      patch.width !== undefined && patch.height !== undefined
        ? { width: patch.width, height: patch.height }
        : patch.aspectRatio && patch.aspectRatio !== existing.aspectRatio
          ? resolveAspectRatioDimensions(patch.aspectRatio)
          : { width: existing.width, height: existing.height };
    const nextDiPreset = patch.diPreset
      ? normalizeDiPreset({ ...existing.diPreset, ...patch.diPreset })
      : existing.diPreset;
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE t_assembly_cut
         SET name = ?, fps = ?, aspect_ratio = ?, width = ?, height = ?,
             di_preset_json = ?, updated_at = ?
         WHERE project_id = ? AND id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
        patch.fps ?? existing.fps,
        nextAspect,
        dims.width,
        dims.height,
        JSON.stringify(nextDiPreset),
        now,
        projectId,
        cutId,
      );
    return this.findCutById(projectId, cutId)!;
  }
  replaceClips(
    projectId: string,
    cutId: string,
    clips: readonly ReplaceAssemblyClipInput[],
  ): AssemblyCutWithClips {
    const existing = this.findCutById(projectId, cutId);
    if (!existing) {
      throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到粗剪序列：${cutId}`);
    }
    const now = nowIso();
    const runTx = this.db.transaction(() => {
      this.db
        .prepare('DELETE FROM t_assembly_clip WHERE project_id = ? AND cut_id = ?')
        .run(projectId, cutId);
      const insertStmt = this.db.prepare(
        `INSERT INTO t_assembly_clip (
          id, project_id, cut_id, track_id, clip_order, source_take_id,
          asset_id, asset_version_id, division_id, segment_id, shot_id, label,
          timeline_start_ms, source_in_ms, source_out_ms,
          audio_in_ms, audio_out_ms, audio_unlinked, muted, volume_db,
          fade_in_ms, fade_out_ms, transition_in, transition_ms,
          has_audio, metadata_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const ALLOWED_TRACKS = new Set(['V1', 'V2', 'A1', 'A2']);
      const ALLOWED_TRANSITIONS = new Set(['cut', 'fade', 'black']);
      clips.forEach((clip, idx) => {
        if (!ALLOWED_TRACKS.has(clip.trackId)) {
          throw new HairuiboError(
            DB_ERROR_CODES.INVALID_QUERY_PARAMS,
            `片段「${clip.label ?? clip.id ?? idx}」轨道标识无效：${String(clip.trackId)}`,
          );
        }
        const transition = clip.transitionIn ?? 'cut';
        if (!ALLOWED_TRANSITIONS.has(transition)) {
          throw new HairuiboError(
            DB_ERROR_CODES.INVALID_QUERY_PARAMS,
            `片段「${clip.label ?? clip.id ?? idx}」转场类型无效：${String(transition)}`,
          );
        }
        if (
          !Number.isFinite(clip.sourceInMs) ||
          !Number.isFinite(clip.sourceOutMs) ||
          clip.sourceOutMs <= clip.sourceInMs
        ) {
          throw new HairuiboError(
            DB_ERROR_CODES.INVALID_QUERY_PARAMS,
            `片段「${clip.label ?? clip.id ?? idx}」出点必须大于入点`,
          );
        }
        insertStmt.run(
          clip.id || generateUuid(),
          projectId,
          cutId,
          clip.trackId,
          clip.clipOrder ?? idx,
          clip.sourceTakeId ?? null,
          clip.assetId,
          clip.assetVersionId ?? null,
          clip.divisionId ?? null,
          clip.segmentId ?? null,
          clip.shotId ?? null,
          clip.label ?? '',
          Math.max(0, Math.round(clip.timelineStartMs)),
          Math.max(0, Math.round(clip.sourceInMs)),
          Math.max(1, Math.round(clip.sourceOutMs)),
          clip.audioInMs !== undefined && clip.audioInMs !== null
            ? Math.max(0, Math.round(clip.audioInMs))
            : null,
          clip.audioOutMs !== undefined && clip.audioOutMs !== null
            ? Math.max(1, Math.round(clip.audioOutMs))
            : null,
          clip.audioUnlinked ? 1 : 0,
          clip.muted ? 1 : 0,
          clip.volumeDb ?? 0,
          Math.max(0, Math.round(clip.fadeInMs ?? 0)),
          Math.max(0, Math.round(clip.fadeOutMs ?? 0)),
          clip.transitionIn ?? 'cut',
          Math.max(0, Math.round(clip.transitionMs ?? 0)),
          clip.hasAudio ? 1 : 0,
          JSON.stringify(clip.metadata ?? {}),
          now,
          now,
        );
      });
      this.db
        .prepare('UPDATE t_assembly_cut SET updated_at = ? WHERE project_id = ? AND id = ?')
        .run(now, projectId, cutId);
    });
    runTx();
    return this.getCutWithClips(projectId, cutId)!;
  }
  archiveCut(projectId: string, cutId: string): AssemblyCutRow {
    const existing = this.findCutById(projectId, cutId);
    if (!existing) {
      throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `找不到粗剪序列：${cutId}`);
    }
    const now = nowIso();
    this.db
      .prepare('UPDATE t_assembly_cut SET archived_at = ?, updated_at = ? WHERE project_id = ? AND id = ?')
      .run(now, now, projectId, cutId);
    return this.findCutById(projectId, cutId)!;
  }
}
