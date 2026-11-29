/**
 * Terrain integration validation — Pre-M14 World Map integration reservation (pure).
 *
 * Decides, from facts the persistence layer reads, whether a World Map's terrain data
 * is usable by a future renderer and why not:
 *
 *   INVALID_SOURCE     the pinned content or format is not acceptable
 *   MISSING_ASSET      the source Asset, its pinned version or its file no longer exists
 *   VERSION_CONFLICT   the source changed after normalization (never silently)
 *   UNSUPPORTED_STATE  the terrain is not in a state a renderer can use
 *
 * BOUNDARY: no I/O, no geometry. File checks arrive as precomputed results. A pinned asset
 * version that still exists (with intact bytes) keeps the terrain READY even after the
 * Asset was replaced: the old reference stays valid, the replacement is reported as a
 * VERSION_CONFLICT warning. Legacy unpinned sources are never reported as PINNED.
 */

import {
  TERRAIN_SOURCE_FORMATS,
  type TerrainIntegrationStatus,
  type TerrainSourceProtection,
  type TerrainSourceProvenance,
  type TerrainValidationCode,
  type TerrainValidationIssue,
  type TerrainValidationReason,
  type TerrainValidationReport,
  type TerrainValidationSeverity,
} from '@hairuibo/shared-types';

/** What the persistence layer knows about a source Asset. */
export interface TerrainValidationAssetFacts {
  /** false when the row is missing, belongs to another project, or is deleted/purged. */
  readonly exists: boolean;
  readonly currentVersionId: string | null;
  readonly hashSha256: string | null;
}

/** What the persistence layer knows about a pinned asset version. */
export interface TerrainValidationAssetVersionFacts {
  readonly exists: boolean;
  readonly hashSha256: string | null;
}

/** Result of re-reading a source file (pinned version file, or the Asset file if legacy). */
export type TerrainSourceContentCheck = 'OK' | 'MISSING' | 'MISMATCH';

/** A current B06 binding on the World Map (t_asset_reference). */
export interface TerrainValidationBinding {
  readonly assetId: string;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
}

export interface TerrainValidationInput {
  readonly worldMapId: string;
  readonly terrain: {
    readonly terrainId: string;
    readonly status: TerrainIntegrationStatus;
  } | null;
  /** false when a stored placement no longer validates. */
  readonly placementValid: boolean;
  /** Sources of the current terrain version (or the legacy unpinned rows). */
  readonly sources: readonly TerrainSourceProvenance[];
  readonly assets: ReadonlyMap<string, TerrainValidationAssetFacts>;
  readonly assetVersions: ReadonlyMap<string, TerrainValidationAssetVersionFacts>;
  readonly bindings: readonly TerrainValidationBinding[];
  /** File checks by terrainSourceId; null = content was not verified (record-level only). */
  readonly contentChecks: ReadonlyMap<string, TerrainSourceContentCheck> | null;
}

const MISSING_ASSET: TerrainValidationAssetFacts = {
  exists: false,
  currentVersionId: null,
  hashSha256: null,
};
const MISSING_VERSION: TerrainValidationAssetVersionFacts = { exists: false, hashSha256: null };

function sameHash(a: string | null, b: string | null): boolean {
  return a !== null && b !== null && a.toLowerCase() === b.toLowerCase();
}

function bindingKey(sourceType: string, assetId: string): string {
  return `${sourceType}:${assetId}`;
}

/** PINNED only when every source carries an asset-version pin. */
export function terrainSourceProtection(
  sources: readonly TerrainSourceProvenance[],
): TerrainSourceProtection {
  if (sources.length === 0) return 'NO_SOURCES';
  return sources.every((s) => s.assetVersionId !== null) ? 'PINNED' : 'LEGACY_UNPINNED';
}

/** Evaluate terrain integration state. Output order is deterministic (source order). */
export function evaluateTerrainIntegration(input: TerrainValidationInput): TerrainValidationReport {
  const issues: TerrainValidationIssue[] = [];
  const add = (
    code: TerrainValidationCode,
    reason: TerrainValidationReason,
    severity: TerrainValidationSeverity,
    message: string,
    source: TerrainSourceProvenance | null = null,
  ): void => {
    issues.push({
      code,
      reason,
      severity,
      terrainSourceId: source?.terrainSourceId ?? null,
      assetId: source?.assetId ?? null,
      message,
    });
  };
  const contentVerified = input.contentChecks !== null;
  const report = (
    terrainId: string | null,
    state: TerrainValidationReport['state'],
  ): TerrainValidationReport => ({
    worldMapId: input.worldMapId,
    terrainId,
    state,
    sourceProtection: terrainSourceProtection(input.sources),
    contentVerified,
    issues,
  });

  const { terrain } = input;
  if (terrain === null) return report(null, 'NOT_CONFIGURED');
  if (terrain.status === 'FAILED') {
    add('UNSUPPORTED_STATE', 'TERRAIN_NORMALIZATION_FAILED', 'ERROR', '地形标准化失败');
    return report(terrain.terrainId, 'ERROR');
  }
  if (terrain.status === 'PENDING') {
    add('UNSUPPORTED_STATE', 'TERRAIN_NOT_NORMALIZED', 'WARNING', '地形尚未标准化');
    return report(terrain.terrainId, 'NOT_CONFIGURED');
  }

  if (!input.placementValid) {
    add('UNSUPPORTED_STATE', 'PLACEMENT_INVALID', 'ERROR', '已保存的地形放置参数无效');
  }

  for (const source of input.sources) {
    if (!(TERRAIN_SOURCE_FORMATS as readonly string[]).includes(source.format)) {
      add(
        'INVALID_SOURCE',
        'UNSUPPORTED_FORMAT',
        'ERROR',
        `不支持的源文件格式：${String(source.format)}`,
        source,
      );
      continue;
    }
    const asset = input.assets.get(source.assetId) ?? MISSING_ASSET;
    const content = input.contentChecks?.get(source.terrainSourceId) ?? null;

    if (source.assetVersionId === null) {
      add(
        'UNSUPPORTED_STATE',
        'SOURCE_NOT_PINNED',
        'WARNING',
        '旧版地形：源文件未锁定到素材版本，不受版本保护',
        source,
      );
      if (!asset.exists) {
        add('MISSING_ASSET', 'ASSET_GONE', 'ERROR', '源素材已不存在', source);
      } else if (!sameHash(asset.hashSha256, source.fileHash) || content === 'MISMATCH') {
        add(
          'VERSION_CONFLICT',
          'BOUND_SOURCE_CHANGED',
          'ERROR',
          '未锁定的源文件在标准化后已被改变，原始内容无法找回',
          source,
        );
      } else if (content === 'MISSING') {
        add('MISSING_ASSET', 'ASSET_FILE_MISSING', 'ERROR', '源文件在磁盘上缺失', source);
      }
      continue;
    }

    // Pinned: the pinned asset version is what the terrain depends on.
    const version = input.assetVersions.get(source.assetVersionId) ?? MISSING_VERSION;
    if (!version.exists) {
      add(
        'MISSING_ASSET',
        asset.exists ? 'ASSET_VERSION_GONE' : 'ASSET_GONE',
        'ERROR',
        asset.exists ? '锁定的素材版本已不存在' : '源素材已不存在',
        source,
      );
      continue;
    }
    if (!sameHash(version.hashSha256, source.fileHash)) {
      add(
        'INVALID_SOURCE',
        'PINNED_CONTENT_MISMATCH',
        'ERROR',
        '锁定版本的记录哈希与地形来源不一致',
        source,
      );
      continue;
    }
    if (content === 'MISSING') {
      add('MISSING_ASSET', 'ASSET_FILE_MISSING', 'ERROR', '锁定版本的源文件在磁盘上缺失', source);
      continue;
    }
    if (content === 'MISMATCH') {
      add(
        'INVALID_SOURCE',
        'PINNED_CONTENT_MISMATCH',
        'ERROR',
        '锁定版本的源文件内容已损坏或被覆盖（大小或 SHA-256 不符）',
        source,
      );
      continue;
    }
    if (asset.exists && asset.currentVersionId !== source.assetVersionId) {
      add(
        'VERSION_CONFLICT',
        'ASSET_REPLACED_AFTER_PIN',
        'WARNING',
        '源素材已被替换；地形仍使用锁定的旧版本',
        source,
      );
    }
  }

  const normalized = new Set(input.sources.map((s) => bindingKey(s.sourceType, s.assetId)));
  const bound = new Set(input.bindings.map((b) => bindingKey(b.sourceType, b.assetId)));
  const bindingChanged =
    normalized.size !== bound.size || [...normalized].some((key) => !bound.has(key));
  if (bindingChanged) {
    add(
      'VERSION_CONFLICT',
      'BINDING_CHANGED_AFTER_NORMALIZATION',
      'WARNING',
      '标准化之后源文件绑定已变更',
    );
  }

  return report(
    terrain.terrainId,
    issues.some((issue) => issue.severity === 'ERROR') ? 'ERROR' : 'READY',
  );
}
