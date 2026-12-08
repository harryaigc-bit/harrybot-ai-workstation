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
export interface TerrainValidationAssetFacts {
  readonly exists: boolean;
  readonly currentVersionId: string | null;
  readonly hashSha256: string | null;
}
export interface TerrainValidationAssetVersionFacts {
  readonly exists: boolean;
  readonly hashSha256: string | null;
}
export type TerrainSourceContentCheck = 'OK' | 'MISSING' | 'MISMATCH';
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
  readonly placementValid: boolean;
  readonly sources: readonly TerrainSourceProvenance[];
  readonly assets: ReadonlyMap<string, TerrainValidationAssetFacts>;
  readonly assetVersions: ReadonlyMap<string, TerrainValidationAssetVersionFacts>;
  readonly bindings: readonly TerrainValidationBinding[];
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
export function terrainSourceProtection(
  sources: readonly TerrainSourceProvenance[],
): TerrainSourceProtection {
  if (sources.length === 0) return 'NO_SOURCES';
  return sources.every((s) => s.assetVersionId !== null) ? 'PINNED' : 'LEGACY_UNPINNED';
}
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
