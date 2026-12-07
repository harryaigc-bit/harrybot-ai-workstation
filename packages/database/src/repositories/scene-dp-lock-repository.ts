import type Database from 'better-sqlite3';
import { DB_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { nowIso } from './timestamp';
import { generateUuid } from './uuid';

export type SceneDpLockDofStyle = 'SHALLOW' | 'MEDIUM' | 'DEEP';

export const SCENE_DP_LOCK_ASPECT_RATIOS = [
  '21:9',
  '2.39:1',
  '1.85:1',
  '16:9',
  '9:16',
] as const;

export type SceneDpLockAspectRatio = (typeof SCENE_DP_LOCK_ASPECT_RATIOS)[number];

export interface SceneDpLockRow {
  readonly id: string;
  readonly projectId: string;
  readonly sceneId: string;
  readonly enabled: boolean;
  readonly keyLightDirection: string | null;
  readonly contrastRatio: string | null;
  readonly colorTempKelvin: number | null;
  readonly lutPresetId: string | null;
  readonly colorPaletteNotes: string | null;
  readonly defaultFocalMm: number | null;
  readonly dofStyle: SceneDpLockDofStyle | null;
  readonly aspectRatio: SceneDpLockAspectRatio;
  readonly blockingPresetId: string | null;
  readonly axisRuleNote: string | null;
  readonly spatialAnchorAssetIds: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UpsertSceneDpLockInput {
  readonly projectId: string;
  readonly sceneId: string;
  readonly enabled?: boolean;
  readonly keyLightDirection?: string | null;
  readonly contrastRatio?: string | null;
  readonly colorTempKelvin?: number | null;
  readonly lutPresetId?: string | null;
  readonly colorPaletteNotes?: string | null;
  readonly defaultFocalMm?: number | null;
  readonly dofStyle?: SceneDpLockDofStyle | null;
  readonly aspectRatio?: SceneDpLockAspectRatio | null;
  readonly blockingPresetId?: string | null;
  readonly axisRuleNote?: string | null;
  readonly spatialAnchorAssetIds?: readonly string[];
}

export interface CopySceneDpLockOptions {
  /**
   * Default `false`: only copy lighting/color/lens/aspect/axis rules across scenes.
   * Set `true` only when the target scene shares the exact same physical location.
   */
  readonly includeSpatialAnchors?: boolean;
}

export function resolveAspectRatioDimensions(
  aspectRatio?: SceneDpLockAspectRatio | string | null,
  options?: { readonly highRes2K?: boolean; readonly platform?: 'MOVIE' | 'SHORT_DRAMA' },
): { readonly width: number; readonly height: number } {
  switch (aspectRatio) {
    case '21:9':
      return options?.highRes2K ? { width: 2560, height: 1080 } : { width: 1920, height: 822 };
    case '2.39:1':
      return { width: 1920, height: 804 };
    case '1.85:1':
      return { width: 1920, height: 1038 };
    case '16:9':
      return { width: 1920, height: 1080 };
    case '9:16':
      return { width: 1080, height: 1920 };
    default:
      return options?.platform === 'SHORT_DRAMA'
        ? { width: 1920, height: 1080 }
        : { width: 1920, height: 822 };
  }
}

function parseJsonStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}

function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isAspectRatio(value: unknown): value is SceneDpLockAspectRatio {
  return (
    typeof value === 'string' &&
    (SCENE_DP_LOCK_ASPECT_RATIOS as readonly string[]).includes(value)
  );
}

function isDofStyle(value: unknown): value is SceneDpLockDofStyle {
  return value === 'SHALLOW' || value === 'MEDIUM' || value === 'DEEP';
}

function mapDpLockRow(row: Record<string, unknown>): SceneDpLockRow {
  const aspectRaw = row['aspect_ratio'];
  const dofRaw = row['dof_style'];
  return {
    id: row['id'] as string,
    projectId: row['project_id'] as string,
    sceneId: row['scene_id'] as string,
    enabled: Number(row['enabled']) === 1,
    keyLightDirection: (row['key_light_direction'] as string | null) ?? null,
    contrastRatio: (row['contrast_ratio'] as string | null) ?? null,
    colorTempKelvin:
      row['color_temp_kelvin'] !== null && row['color_temp_kelvin'] !== undefined
        ? Number(row['color_temp_kelvin'])
        : null,
    lutPresetId: (row['lut_preset_id'] as string | null) ?? null,
    colorPaletteNotes: (row['color_palette_notes'] as string | null) ?? null,
    defaultFocalMm:
      row['default_focal_mm'] !== null && row['default_focal_mm'] !== undefined
        ? Number(row['default_focal_mm'])
        : null,
    dofStyle: isDofStyle(dofRaw) ? dofRaw : null,
    aspectRatio: isAspectRatio(aspectRaw) ? aspectRaw : '21:9',
    blockingPresetId: (row['blocking_preset_id'] as string | null) ?? null,
    axisRuleNote: (row['axis_rule_note'] as string | null) ?? null,
    spatialAnchorAssetIds: parseJsonStringArray(row['spatial_anchor_asset_ids_json']),
    createdAt: row['created_at'] as string,
    updatedAt: row['updated_at'] as string,
  };
}

function validateInput(input: UpsertSceneDpLockInput): void {
  if (input.colorTempKelvin !== undefined && input.colorTempKelvin !== null) {
    if (
      !Number.isInteger(input.colorTempKelvin) ||
      input.colorTempKelvin < 1500 ||
      input.colorTempKelvin > 15000
    ) {
      throw new HairuiboError(
        DB_ERROR_CODES.INVALID_QUERY_PARAMS,
        `DP Lock color temperature must be an integer between 1500 and 15000K (received ${String(input.colorTempKelvin)}).`,
      );
    }
  }
  if (input.defaultFocalMm !== undefined && input.defaultFocalMm !== null) {
    if (
      !Number.isInteger(input.defaultFocalMm) ||
      input.defaultFocalMm < 12 ||
      input.defaultFocalMm > 300
    ) {
      throw new HairuiboError(
        DB_ERROR_CODES.INVALID_QUERY_PARAMS,
        `DP Lock focal length must be an integer between 12 and 300mm (received ${String(input.defaultFocalMm)}).`,
      );
    }
  }
  if (input.dofStyle !== undefined && input.dofStyle !== null && !isDofStyle(input.dofStyle)) {
    throw new HairuiboError(
      DB_ERROR_CODES.INVALID_QUERY_PARAMS,
      `Invalid DP Lock DOF style: ${String(input.dofStyle)}.`,
    );
  }
  if (
    input.aspectRatio !== undefined &&
    input.aspectRatio !== null &&
    !isAspectRatio(input.aspectRatio)
  ) {
    throw new HairuiboError(
      DB_ERROR_CODES.INVALID_QUERY_PARAMS,
      `Invalid DP Lock aspect ratio: ${String(input.aspectRatio)}.`,
    );
  }
}

export class SceneDpLockRepository {
  constructor(private readonly db: Database.Database) {}

  findBySceneId(projectId: string, sceneId: string): SceneDpLockRow | null {
    const row = this.db
      .prepare('SELECT * FROM t_scene_dp_lock WHERE project_id = ? AND scene_id = ?')
      .get(projectId, sceneId) as Record<string, unknown> | undefined;
    return row ? mapDpLockRow(row) : null;
  }

  listByWorkId(projectId: string, workId: string): SceneDpLockRow[] {
    const rows = this.db
      .prepare(
        `SELECT l.*
         FROM t_scene_dp_lock l
         JOIN t_story_scene sc
           ON sc.id = l.scene_id AND sc.project_id = l.project_id AND sc.deleted_at IS NULL
         JOIN t_story_sequence sq
           ON sq.id = sc.sequence_id AND sq.deleted_at IS NULL
         JOIN t_story_act a
           ON a.id = sq.act_id AND a.deleted_at IS NULL
         WHERE l.project_id = ? AND a.story_id = ?
         ORDER BY a.sort_order ASC, sq.sort_order ASC, sc.sort_order ASC`,
      )
      .all(projectId, workId) as Array<Record<string, unknown>>;
    return rows.map(mapDpLockRow);
  }

  upsert(input: UpsertSceneDpLockInput): SceneDpLockRow {
    validateInput(input);
    const now = nowIso();
    return this.db.transaction(() => {
      const existing = this.findBySceneId(input.projectId, input.sceneId);
      if (existing) {
        const nextEnabled = input.enabled !== undefined ? input.enabled : existing.enabled;
        const nextKeyLight =
          input.keyLightDirection !== undefined
            ? normalizeOptionalText(input.keyLightDirection)
            : existing.keyLightDirection;
        const nextContrast =
          input.contrastRatio !== undefined
            ? normalizeOptionalText(input.contrastRatio)
            : existing.contrastRatio;
        const nextKelvin =
          input.colorTempKelvin !== undefined ? input.colorTempKelvin : existing.colorTempKelvin;
        const nextLut =
          input.lutPresetId !== undefined
            ? normalizeOptionalText(input.lutPresetId)
            : existing.lutPresetId;
        const nextPalette =
          input.colorPaletteNotes !== undefined
            ? normalizeOptionalText(input.colorPaletteNotes)
            : existing.colorPaletteNotes;
        const nextFocal =
          input.defaultFocalMm !== undefined ? input.defaultFocalMm : existing.defaultFocalMm;
        const nextDof = input.dofStyle !== undefined ? input.dofStyle : existing.dofStyle;
        const nextAspect =
          input.aspectRatio !== undefined
            ? (input.aspectRatio ?? '21:9')
            : existing.aspectRatio;
        const nextBlocking =
          input.blockingPresetId !== undefined
            ? normalizeOptionalText(input.blockingPresetId)
            : existing.blockingPresetId;
        const nextAxis =
          input.axisRuleNote !== undefined
            ? normalizeOptionalText(input.axisRuleNote)
            : existing.axisRuleNote;
        const nextAnchors =
          input.spatialAnchorAssetIds !== undefined
            ? [...new Set(input.spatialAnchorAssetIds)]
            : [...existing.spatialAnchorAssetIds];

        this.db
          .prepare(
            `UPDATE t_scene_dp_lock
             SET enabled = ?,
                 key_light_direction = ?,
                 contrast_ratio = ?,
                 color_temp_kelvin = ?,
                 lut_preset_id = ?,
                 color_palette_notes = ?,
                 default_focal_mm = ?,
                 dof_style = ?,
                 aspect_ratio = ?,
                 blocking_preset_id = ?,
                 axis_rule_note = ?,
                 spatial_anchor_asset_ids_json = ?,
                 updated_at = ?
             WHERE id = ? AND project_id = ?`,
          )
          .run(
            nextEnabled ? 1 : 0,
            nextKeyLight,
            nextContrast,
            nextKelvin,
            nextLut,
            nextPalette,
            nextFocal,
            nextDof,
            nextAspect,
            nextBlocking,
            nextAxis,
            JSON.stringify(nextAnchors),
            now,
            existing.id,
            input.projectId,
          );
      } else {
        const id = generateUuid();
        this.db
          .prepare(
            `INSERT INTO t_scene_dp_lock (
              id, project_id, scene_id, enabled,
              key_light_direction, contrast_ratio, color_temp_kelvin, lut_preset_id,
              color_palette_notes, default_focal_mm, dof_style, aspect_ratio,
              blocking_preset_id, axis_rule_note, spatial_anchor_asset_ids_json,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            id,
            input.projectId,
            input.sceneId,
            input.enabled === false ? 0 : 1,
            normalizeOptionalText(input.keyLightDirection),
            normalizeOptionalText(input.contrastRatio),
            input.colorTempKelvin ?? null,
            normalizeOptionalText(input.lutPresetId),
            normalizeOptionalText(input.colorPaletteNotes),
            input.defaultFocalMm ?? null,
            input.dofStyle ?? null,
            input.aspectRatio ?? '21:9',
            normalizeOptionalText(input.blockingPresetId),
            normalizeOptionalText(input.axisRuleNote),
            JSON.stringify([...new Set(input.spatialAnchorAssetIds ?? [])]),
            now,
            now,
          );
      }

      const saved = this.findBySceneId(input.projectId, input.sceneId);
      if (!saved) {
        throw new HairuiboError(
          DB_ERROR_CODES.TRANSACTION_FAILED,
          'Failed to reload saved Scene DP Lock row.',
        );
      }
      return saved;
    })();
  }

  deleteBySceneId(projectId: string, sceneId: string): boolean {
    const result = this.db
      .prepare('DELETE FROM t_scene_dp_lock WHERE project_id = ? AND scene_id = ?')
      .run(projectId, sceneId);
    return result.changes > 0;
  }

  /**
   * [FIX-5] Copies optical/color/lens/aspect/axis parameters from `fromSceneId` to `toSceneId`.
   * Spatial anchors and blocking preset are ONLY copied when `options.includeSpatialAnchors` is `true`
   * to prevent leaking one location's blocking/reference frames into a different location.
   */
  copyFromScene(
    projectId: string,
    fromSceneId: string,
    toSceneId: string,
    options?: CopySceneDpLockOptions,
  ): SceneDpLockRow | null {
    const source = this.findBySceneId(projectId, fromSceneId);
    if (!source) return null;
    const includeSpatial = options?.includeSpatialAnchors === true;
    return this.upsert({
      projectId,
      sceneId: toSceneId,
      enabled: source.enabled,
      keyLightDirection: source.keyLightDirection,
      contrastRatio: source.contrastRatio,
      colorTempKelvin: source.colorTempKelvin,
      lutPresetId: source.lutPresetId,
      colorPaletteNotes: source.colorPaletteNotes,
      defaultFocalMm: source.defaultFocalMm,
      dofStyle: source.dofStyle,
      aspectRatio: source.aspectRatio,
      axisRuleNote: source.axisRuleNote,
      ...(includeSpatial
        ? {
            blockingPresetId: source.blockingPresetId,
            spatialAnchorAssetIds: [...source.spatialAnchorAssetIds],
          }
        : {}),
    });
  }
}
