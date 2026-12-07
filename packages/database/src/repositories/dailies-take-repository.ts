import type Database from 'better-sqlite3';
import { DB_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { nowIso } from './timestamp';
import { generateUuid } from './uuid';

export type DailiesTakeScope = 'SETUP' | 'SEGMENT' | 'RANGE' | 'SCENE';
export type DailiesTakeSourceKind = 'GENERATED' | 'IMPORTED' | 'COMPOSED';
export type DailiesIssueMarkerSeverity = 'NOTE' | 'ARTIFACT' | 'BLOCKER';
export type DailiesIssueMarkerCategory =
  | 'HAND'
  | 'FACE'
  | 'PHYSICS'
  | 'CONTINUITY'
  | 'AUDIO'
  | 'OTHER';

export interface DailiesIssueMarker {
  readonly id: string;
  readonly timeMs: number;
  readonly endMs?: number;
  readonly severity: DailiesIssueMarkerSeverity;
  readonly category: DailiesIssueMarkerCategory;
  readonly note: string;
}

export interface DailiesTakeRow {
  readonly id: string;
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly segmentId: string | null;
  readonly segmentIds: readonly string[];
  readonly shotId: string | null;
  readonly scope: DailiesTakeScope;
  readonly resultId: string | null;
  readonly assetId: string;
  readonly assetVersionId: string | null;
  readonly takeNumber: number;
  readonly label: string;
  readonly sourceKind: DailiesTakeSourceKind;
  readonly modelId: string | null;
  readonly mimeType: string;
  readonly durationMs: number | null;
  readonly fps: number | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly hasAudio: boolean | null;
  readonly isCircleTake: boolean;
  readonly rating: number;
  readonly slateNote: string;
  readonly issueMarkers: readonly DailiesIssueMarker[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
}

export interface CreateDailiesTakeInput {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly segmentId?: string | null;
  readonly segmentIds?: readonly string[];
  readonly shotId?: string | null;
  readonly scope: DailiesTakeScope;
  readonly resultId?: string | null;
  readonly assetId: string;
  readonly assetVersionId?: string | null;
  readonly takeNumber?: number;
  readonly label: string;
  readonly sourceKind: DailiesTakeSourceKind;
  readonly modelId?: string | null;
  readonly mimeType?: string;
  readonly durationMs?: number | null;
  readonly fps?: number | null;
  readonly width?: number | null;
  readonly height?: number | null;
  readonly hasAudio?: boolean | null;
  readonly isCircleTake?: boolean;
  readonly rating?: number;
  readonly slateNote?: string;
  readonly issueMarkers?: readonly DailiesIssueMarker[];
  readonly createdAt?: string;
}

export interface UpdateDailiesReviewInput {
  readonly rating?: number;
  readonly slateNote?: string;
  readonly issueMarkers?: readonly DailiesIssueMarker[];
  readonly label?: string;
}

export interface LegacyVideoClipInput {
  readonly id?: string;
  readonly scope: 'SEGMENT' | 'RANGE' | 'SCENE';
  readonly segmentIds: readonly string[];
  readonly shotId?: string | null;
  readonly label: string;
  readonly assetId: string;
  readonly assetVersionId?: string;
  readonly mimeType: string;
  readonly source: 'IMPORTED' | 'GENERATED' | 'COMPOSED';
  readonly isCircleTake?: boolean;
  readonly createdAt: string;
}

export interface ImportLegacyClipsResult {
  readonly importedCount: number;
  readonly skippedInvalidAssets: number;
  readonly takes: readonly DailiesTakeRow[];
}

function parseStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

function parseIssueMarkers(raw: unknown): DailiesIssueMarker[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DailiesIssueMarker =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as DailiesIssueMarker).id === 'string' &&
        typeof (item as DailiesIssueMarker).timeMs === 'number',
    );
  } catch {
    return [];
  }
}

function mapDailiesTakeRow(row: Record<string, unknown>): DailiesTakeRow {
  return {
    id: row['id'] as string,
    projectId: row['project_id'] as string,
    workId: row['work_id'] as string,
    divisionId: row['division_id'] as string,
    segmentId: (row['segment_id'] as string | null) ?? null,
    segmentIds: parseStringArray(row['segment_ids_json']),
    shotId: (row['shot_id'] as string | null) ?? null,
    scope: row['scope'] as DailiesTakeScope,
    resultId: (row['result_id'] as string | null) ?? null,
    assetId: row['asset_id'] as string,
    assetVersionId: (row['asset_version_id'] as string | null) ?? null,
    takeNumber: Number(row['take_number']),
    label: row['label'] as string,
    sourceKind: row['source_kind'] as DailiesTakeSourceKind,
    modelId: (row['model_id'] as string | null) ?? null,
    mimeType: (row['mime_type'] as string) || 'video/mp4',
    durationMs:
      row['duration_ms'] !== null && row['duration_ms'] !== undefined
        ? Number(row['duration_ms'])
        : null,
    fps: row['fps'] !== null && row['fps'] !== undefined ? Number(row['fps']) : null,
    width: row['width'] !== null && row['width'] !== undefined ? Number(row['width']) : null,
    height: row['height'] !== null && row['height'] !== undefined ? Number(row['height']) : null,
    hasAudio:
      row['has_audio'] === null || row['has_audio'] === undefined
        ? null
        : Number(row['has_audio']) === 1,
    isCircleTake: Number(row['is_circle_take']) === 1,
    rating: Number(row['rating']),
    slateNote: (row['slate_note'] as string | null) ?? '',
    issueMarkers: parseIssueMarkers(row['issue_markers_json']),
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
    archivedAt: (row['archived_at'] as string | null) ?? null,
  };
}

function assertValidRating(rating: number | undefined): void {
  if (rating === undefined) return;
  if (!Number.isInteger(rating) || rating < 0 || rating > 5) {
    throw new HairuiboError(
      DB_ERROR_CODES.INVALID_QUERY_PARAMS,
      `Dailies take rating must be an integer between 0 and 5 (received ${String(rating)}).`,
    );
  }
}

export class DailiesTakeRepository {
  constructor(private readonly db: Database.Database) {}

  findById(projectId: string, takeId: string): DailiesTakeRow | null {
    const row = this.db
      .prepare('SELECT * FROM t_dailies_take WHERE project_id = ? AND id = ?')
      .get(projectId, takeId) as Record<string, unknown> | undefined;
    return row ? mapDailiesTakeRow(row) : null;
  }

  listByDivision(
    projectId: string,
    divisionId: string,
    options?: { readonly includeArchived?: boolean },
  ): DailiesTakeRow[] {
    const filter = options?.includeArchived ? '' : 'AND archived_at IS NULL';
    const rows = this.db
      .prepare(
        `SELECT * FROM t_dailies_take
         WHERE project_id = ? AND division_id = ? ${filter}
         ORDER BY take_number ASC, created_at ASC`,
      )
      .all(projectId, divisionId) as Array<Record<string, unknown>>;
    return rows.map(mapDailiesTakeRow);
  }

  listByWorkId(
    projectId: string,
    workId: string,
    options?: { readonly includeArchived?: boolean },
  ): DailiesTakeRow[] {
    const filter = options?.includeArchived ? '' : 'AND archived_at IS NULL';
    const rows = this.db
      .prepare(
        `SELECT * FROM t_dailies_take
         WHERE project_id = ? AND work_id = ? ${filter}
         ORDER BY division_id ASC, take_number ASC, created_at ASC`,
      )
      .all(projectId, workId) as Array<Record<string, unknown>>;
    return rows.map(mapDailiesTakeRow);
  }

  listBySetup(
    projectId: string,
    segmentId: string,
    shotId: string | null,
    options?: { readonly includeArchived?: boolean },
  ): DailiesTakeRow[] {
    const filter = options?.includeArchived ? '' : 'AND archived_at IS NULL';
    const rows = this.db
      .prepare(
        `SELECT * FROM t_dailies_take
         WHERE project_id = ? AND segment_id = ? AND shot_id IS ? ${filter}
         ORDER BY take_number ASC, created_at ASC`,
      )
      .all(projectId, segmentId, shotId) as Array<Record<string, unknown>>;
    return rows.map(mapDailiesTakeRow);
  }

  listActiveByAssetId(projectId: string, assetId: string): DailiesTakeRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM t_dailies_take
         WHERE project_id = ? AND asset_id = ? AND archived_at IS NULL
         ORDER BY created_at ASC`,
      )
      .all(projectId, assetId) as Array<Record<string, unknown>>;
    return rows.map(mapDailiesTakeRow);
  }

  purgeArchivedByAssetId(projectId: string, assetId: string): number {
    const result = this.db
      .prepare(
        `DELETE FROM t_dailies_take
         WHERE project_id = ? AND asset_id = ? AND archived_at IS NOT NULL`,
      )
      .run(projectId, assetId);
    return result.changes;
  }

  nextTakeNumber(
    projectId: string,
    divisionId: string,
    scope: DailiesTakeScope,
    segmentId: string | null,
    shotId: string | null,
  ): number {
    let row: { readonly maxTake: number | null } | undefined;
    if (scope === 'SETUP' && shotId !== null) {
      row = this.db
        .prepare(
          `SELECT MAX(take_number) AS maxTake FROM t_dailies_take
           WHERE project_id = ? AND division_id = ? AND scope = 'SETUP' AND segment_id IS ? AND shot_id = ?`,
        )
        .get(projectId, divisionId, segmentId, shotId) as { maxTake: number | null } | undefined;
    } else if (scope === 'SEGMENT' && segmentId !== null) {
      row = this.db
        .prepare(
          `SELECT MAX(take_number) AS maxTake FROM t_dailies_take
           WHERE project_id = ? AND division_id = ? AND scope = 'SEGMENT' AND segment_id = ? AND shot_id IS NULL`,
        )
        .get(projectId, divisionId, segmentId) as { maxTake: number | null } | undefined;
    } else {
      row = this.db
        .prepare(
          `SELECT MAX(take_number) AS maxTake FROM t_dailies_take
           WHERE project_id = ? AND division_id = ? AND scope = ?`,
        )
        .get(projectId, divisionId, scope) as { maxTake: number | null } | undefined;
    }
    return (row?.maxTake ?? 0) + 1;
  }

  private clearSlotCircleTake(
    projectId: string,
    slot: {
      readonly scope: DailiesTakeScope;
      readonly divisionId: string;
      readonly segmentId: string | null;
      readonly shotId: string | null;
      readonly segmentIdsJson: string;
    },
    now: string,
  ): void {
    if (slot.scope === 'SETUP' && slot.shotId !== null) {
      this.db
        .prepare(
          `UPDATE t_dailies_take
           SET is_circle_take = 0, updated_at = ?
           WHERE project_id = ? AND scope = 'SETUP' AND archived_at IS NULL
             AND is_circle_take = 1 AND segment_id IS ? AND shot_id = ?`,
        )
        .run(now, projectId, slot.segmentId, slot.shotId);
      return;
    }
    if (slot.scope === 'SEGMENT' && slot.segmentId !== null) {
      this.db
        .prepare(
          `UPDATE t_dailies_take
           SET is_circle_take = 0, updated_at = ?
           WHERE project_id = ? AND scope = 'SEGMENT' AND archived_at IS NULL
             AND is_circle_take = 1 AND shot_id IS NULL AND segment_id = ?`,
        )
        .run(now, projectId, slot.segmentId);
      return;
    }
    if (slot.scope === 'SCENE') {
      this.db
        .prepare(
          `UPDATE t_dailies_take
           SET is_circle_take = 0, updated_at = ?
           WHERE project_id = ? AND scope = 'SCENE' AND archived_at IS NULL
             AND is_circle_take = 1 AND division_id = ?`,
        )
        .run(now, projectId, slot.divisionId);
      return;
    }
    if (slot.scope === 'RANGE') {
      this.db
        .prepare(
          `UPDATE t_dailies_take
           SET is_circle_take = 0, updated_at = ?
           WHERE project_id = ? AND scope = 'RANGE' AND archived_at IS NULL
             AND is_circle_take = 1 AND division_id = ? AND segment_ids_json = ?`,
        )
        .run(now, projectId, slot.divisionId, slot.segmentIdsJson);
    }
  }

  create(input: CreateDailiesTakeInput): DailiesTakeRow {
    assertValidRating(input.rating);
    const createdAt = input.createdAt ?? nowIso();
    const updatedAt = nowIso();
    const id = generateUuid();
    const segmentId = input.segmentId ?? null;
    const shotId = input.shotId ?? null;
    const segmentIds = input.segmentIds ?? (segmentId ? [segmentId] : []);
    const segmentIdsJson = JSON.stringify(segmentIds);

    return this.db.transaction(() => {
      if (input.isCircleTake) {
        this.clearSlotCircleTake(
          input.projectId,
          {
            scope: input.scope,
            divisionId: input.divisionId,
            segmentId,
            shotId,
            segmentIdsJson,
          },
          updatedAt,
        );
      }

      const takeNumber =
        input.takeNumber ??
        this.nextTakeNumber(input.projectId, input.divisionId, input.scope, segmentId, shotId);

      this.db
        .prepare(
          `INSERT INTO t_dailies_take (
            id, project_id, work_id, division_id, segment_id, segment_ids_json,
            shot_id, scope, result_id, asset_id, asset_version_id,
            take_number, label, source_kind, model_id, mime_type,
            duration_ms, fps, width, height, has_audio,
            is_circle_take, rating, slate_note, issue_markers_json,
            created_at, updated_at, archived_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        )
        .run(
          id,
          input.projectId,
          input.workId,
          input.divisionId,
          segmentId,
          segmentIdsJson,
          shotId,
          input.scope,
          input.resultId ?? null,
          input.assetId,
          input.assetVersionId ?? null,
          takeNumber,
          input.label,
          input.sourceKind,
          input.modelId ?? null,
          input.mimeType ?? 'video/mp4',
          input.durationMs ?? null,
          input.fps ?? null,
          input.width ?? null,
          input.height ?? null,
          input.hasAudio === null || input.hasAudio === undefined ? null : input.hasAudio ? 1 : 0,
          input.isCircleTake ? 1 : 0,
          input.rating ?? 0,
          input.slateNote ?? '',
          JSON.stringify(input.issueMarkers ?? []),
          createdAt,
          updatedAt,
        );

      const saved = this.findById(input.projectId, id);
      if (!saved) {
        throw new HairuiboError(
          DB_ERROR_CODES.TRANSACTION_FAILED,
          'Failed to reload created dailies take.',
        );
      }
      return saved;
    })();
  }

  /**
   * [FIX-1] Promotes one unarchived take to Circle Take atomically, demoting any sibling
   * active Circle Take within the matching SETUP / SEGMENT / SCENE / RANGE slot first.
   */
  setCircleTake(projectId: string, takeId: string): DailiesTakeRow {
    const now = nowIso();
    return this.db.transaction(() => {
      const target = this.findById(projectId, takeId);
      if (!target) {
        throw new HairuiboError(
          DB_ERROR_CODES.INVALID_QUERY_PARAMS,
          `Dailies take not found: ${takeId}`,
        );
      }
      if (target.archivedAt !== null) {
        throw new HairuiboError(
          DB_ERROR_CODES.INVALID_QUERY_PARAMS,
          'Cannot mark an archived dailies take as Circle Take.',
        );
      }

      this.clearSlotCircleTake(
        projectId,
        {
          scope: target.scope,
          divisionId: target.divisionId,
          segmentId: target.segmentId,
          shotId: target.shotId,
          segmentIdsJson: JSON.stringify(target.segmentIds),
        },
        now,
      );

      this.db
        .prepare(
          `UPDATE t_dailies_take
           SET is_circle_take = 1, updated_at = ?
           WHERE project_id = ? AND id = ? AND archived_at IS NULL`,
        )
        .run(now, projectId, takeId);

      const updated = this.findById(projectId, takeId);
      if (!updated) {
        throw new HairuiboError(
          DB_ERROR_CODES.TRANSACTION_FAILED,
          'Failed to reload promoted Circle Take.',
        );
      }
      return updated;
    })();
  }

  updateReview(projectId: string, takeId: string, patch: UpdateDailiesReviewInput): DailiesTakeRow {
    assertValidRating(patch.rating);
    const now = nowIso();
    return this.db.transaction(() => {
      const existing = this.findById(projectId, takeId);
      if (!existing) {
        throw new HairuiboError(
          DB_ERROR_CODES.INVALID_QUERY_PARAMS,
          `Dailies take not found: ${takeId}`,
        );
      }
      const nextRating = patch.rating !== undefined ? patch.rating : existing.rating;
      const nextNote = patch.slateNote !== undefined ? patch.slateNote : existing.slateNote;
      const nextMarkers =
        patch.issueMarkers !== undefined ? [...patch.issueMarkers] : [...existing.issueMarkers];
      const nextLabel =
        patch.label !== undefined && patch.label.trim().length > 0
          ? patch.label.trim()
          : existing.label;

      this.db
        .prepare(
          `UPDATE t_dailies_take
           SET rating = ?, slate_note = ?, issue_markers_json = ?, label = ?, updated_at = ?
           WHERE project_id = ? AND id = ?`,
        )
        .run(
          nextRating,
          nextNote,
          JSON.stringify(nextMarkers),
          nextLabel,
          now,
          projectId,
          takeId,
        );

      const updated = this.findById(projectId, takeId);
      if (!updated) {
        throw new HairuiboError(
          DB_ERROR_CODES.TRANSACTION_FAILED,
          'Failed to reload updated dailies take.',
        );
      }
      return updated;
    })();
  }

  archive(projectId: string, takeId: string): DailiesTakeRow {
    const now = nowIso();
    return this.db.transaction(() => {
      const existing = this.findById(projectId, takeId);
      if (!existing) {
        throw new HairuiboError(
          DB_ERROR_CODES.INVALID_QUERY_PARAMS,
          `Dailies take not found: ${takeId}`,
        );
      }
      this.db
        .prepare(
          `UPDATE t_dailies_take
           SET archived_at = ?, is_circle_take = 0, updated_at = ?
           WHERE project_id = ? AND id = ?`,
        )
        .run(existing.archivedAt ?? now, now, projectId, takeId);

      const updated = this.findById(projectId, takeId);
      if (!updated) {
        throw new HairuiboError(
          DB_ERROR_CODES.TRANSACTION_FAILED,
          'Failed to reload archived dailies take.',
        );
      }
      return updated;
    })();
  }

  /**
   * [FIX-2] Idempotently migrates legacy renderer `localStorage` video clips into `t_dailies_take`.
   * Filters out deleted/dangling `assetId`s and invalid `assetVersionId`s before inserting, and
   * enforces at most 1 Circle Take per slot.
   */
  importLegacyClipsIfEmpty(
    projectId: string,
    workId: string,
    divisionId: string,
    clips: readonly LegacyVideoClipInput[],
  ): ImportLegacyClipsResult {
    return this.db.transaction(() => {
      const existingCountRow = this.db
        .prepare(
          'SELECT COUNT(*) AS count FROM t_dailies_take WHERE project_id = ? AND division_id = ?',
        )
        .get(projectId, divisionId) as { count: number } | undefined;

      if ((existingCountRow?.count ?? 0) > 0) {
        return {
          importedCount: 0,
          skippedInvalidAssets: 0,
          takes: this.listByDivision(projectId, divisionId),
        };
      }

      if (clips.length === 0) {
        return { importedCount: 0, skippedInvalidAssets: 0, takes: [] };
      }

      const uniqueAssetIds = [...new Set(clips.map((c) => c.assetId).filter(Boolean))];
      const validAssetIds = new Set<string>();
      if (uniqueAssetIds.length > 0) {
        const placeholders = uniqueAssetIds.map(() => '?').join(',');
        const assetRows = this.db
          .prepare(
            `SELECT id FROM t_asset
             WHERE project_id = ? AND deleted_at IS NULL AND lifecycle_state != 'PURGED'
               AND id IN (${placeholders})`,
          )
          .all(projectId, ...uniqueAssetIds) as Array<{ id: string }>;
        for (const row of assetRows) validAssetIds.add(row.id);
      }

      const uniqueVersionIds = [
        ...new Set(clips.map((c) => c.assetVersionId).filter((id): id is string => Boolean(id))),
      ];
      const validVersionById = new Map<string, string>();
      if (uniqueVersionIds.length > 0) {
        const placeholders = uniqueVersionIds.map(() => '?').join(',');
        const versionRows = this.db
          .prepare(`SELECT id, asset_id FROM t_asset_version WHERE id IN (${placeholders})`)
          .all(...uniqueVersionIds) as Array<{ id: string; asset_id: string }>;
        for (const row of versionRows) validVersionById.set(row.id, row.asset_id);
      }

      let importedCount = 0;
      let skippedInvalidAssets = 0;
      const circleClaimedSlots = new Set<string>();

      for (const clip of clips) {
        if (!validAssetIds.has(clip.assetId)) {
          skippedInvalidAssets += 1;
          continue;
        }
        const primarySegmentId = clip.segmentIds[0] ?? null;
        const shotId = clip.shotId ?? null;
        const scope: DailiesTakeScope = shotId ? 'SETUP' : clip.scope;
        const slotKey =
          scope === 'SETUP'
            ? `SETUP:${primarySegmentId ?? ''}:${shotId ?? ''}`
            : scope === 'SEGMENT'
              ? `SEGMENT:${primarySegmentId ?? ''}`
              : scope === 'SCENE'
                ? `SCENE:${divisionId}`
                : `RANGE:${divisionId}:${JSON.stringify(clip.segmentIds)}`;

        const wantsCircle = clip.isCircleTake !== false;
        const isCircle = wantsCircle && !circleClaimedSlots.has(slotKey);
        if (isCircle) circleClaimedSlots.add(slotKey);

        const safeVersionId =
          clip.assetVersionId && validVersionById.get(clip.assetVersionId) === clip.assetId
            ? clip.assetVersionId
            : null;

        this.create({
          projectId,
          workId,
          divisionId,
          segmentId: primarySegmentId,
          segmentIds: clip.segmentIds,
          shotId,
          scope,
          assetId: clip.assetId,
          assetVersionId: safeVersionId,
          label: clip.label,
          sourceKind: clip.source,
          mimeType: clip.mimeType || 'video/mp4',
          isCircleTake: isCircle,
          createdAt: clip.createdAt,
        });
        importedCount += 1;
      }

      return {
        importedCount,
        skippedInvalidAssets,
        takes: this.listByDivision(projectId, divisionId),
      };
    })();
  }
}
