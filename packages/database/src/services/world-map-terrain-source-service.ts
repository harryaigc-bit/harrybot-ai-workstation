/**
 * World Map Terrain Source Service — Pre-M14 terrain binding bridge
 *
 * The renderer-facing path from an imported project Asset to a TerrainVersion:
 *
 *   project Asset (G-05 verified copy) → exact AssetVersion → B06 source binding
 *   → B07 metadata normalization → TerrainVersion pinned to that AssetVersion → WorldMap
 *
 * It composes the existing services (WorldMap3DImportService, TerrainNormalizationService,
 * WorldMapIntegrationService); it does not import files (that is the Asset Engine's job) and
 * never accepts a file path: sources are named by Asset id only.
 *
 * Rules:
 * - Every bound / normalized source is re-read from the project and its SHA-256 and size are
 *   checked against the Asset record first (MISSING / CORRUPTED are refused, never pinned).
 * - A pinned source is never moved to a newer Asset version implicitly: re-normalization is
 *   explicit and needs the current TerrainVersion id the caller saw.
 * - Multi-file formats report their recorded dependency status; nothing claims a GLTF / OBJ is
 *   a complete package unless every reference was found embedded or present.
 * - Errors are HairuiboError with Simplified Chinese messages (the original detail is kept in
 *   the context).
 */

import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  HairuiboError,
  WORLD_MAP_ERROR_CODES,
  type HairuiboErrorCode,
} from '@hairuibo/error-codes';
import type {
  SamplingRecipeAuthoring,
  TerrainNormalizeResult,
  TerrainSourceAssetVersionRef,
  TerrainSourceBindingView,
  TerrainSourceContentState,
  TerrainSourceInspection,
  TerrainSourcePackageReport,
  WorldMapTerrainSourcesView,
} from '@hairuibo/shared-types';
import type { Map3DNormalizedSourceDescriptor } from '@hairuibo/world-map-core';
import { TerrainRepository } from '../repositories/terrain-repository';
import { TerrainSourceRepository } from '../repositories/terrain-source-repository';
import { TerrainVersionRepository } from '../repositories/terrain-version-repository';
import { WorldMapRepository } from '../repositories/world-map-repository';
import {
  StoragePathAssetContentReader,
  type AssetContentReader,
} from './map-3d-asset-content-reader';
import { TerrainNormalizationService } from './terrain-normalization-service';
import {
  WorldMap3DImportService,
  type WorldMap3DSourceBinding,
} from './world-map-3d-import-service';
import { WorldMapIntegrationService } from './world-map-integration-service';

export interface WorldMapTerrainSourceServiceOptions {
  /** Root of the open project (required: every source is re-read from it). */
  readonly projectRoot: string;
  /** Content reader (tests); default: StoragePathAssetContentReader bounded to projectRoot. */
  readonly contentReader?: AssetContentReader;
}

const E = WORLD_MAP_ERROR_CODES;

/** Simplified Chinese messages for the B06 / B07 errors this bridge can surface. */
const CHINESE_MESSAGES: Partial<Record<string, string>> = {
  [E.WORLD_MAP_NOT_FOUND]: '世界地图不存在',
  [E.WORLD_MAP_3D_SOURCE_UNSUPPORTED]:
    '该素材不是受支持的地形源文件（GLB、GLTF、OBJ、FBX、STL 或高度图 PNG）',
  [E.WORLD_MAP_3D_SOURCE_INVALID]: '地形源文件内容无效',
  [E.WORLD_MAP_3D_VALIDATION_FAILED]: '地形源文件校验未通过',
  [E.WORLD_MAP_3D_HEIGHTMAP_INVALID]: '高度图无效：必须是 8 或 16 位灰度 PNG',
  [E.WORLD_MAP_3D_ADAPTER_NOT_FOUND]: '没有可处理该格式的地形源适配器',
  [E.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED]:
    '地形源文件引用了素材边界之外的资源（网址或绝对路径），已拒绝',
  [E.WORLD_MAP_3D_ASSET_NOT_FOUND]: '素材不存在',
  [E.WORLD_MAP_3D_ASSET_PROJECT_MISMATCH]: '素材不存在',
  [E.WORLD_MAP_3D_ASSET_NOT_ACTIVE]: '素材不处于可用状态，不能作为地形源',
  [E.WORLD_MAP_3D_ASSET_CONTENT_UNAVAILABLE]: '源文件缺失或无法读取',
  [E.WORLD_MAP_3D_ASSET_INTEGRITY_MISMATCH]: '源文件内容与素材记录不一致（可能已损坏）',
  [E.WORLD_MAP_3D_SOURCE_ALREADY_BOUND]: '该地图已绑定同类地形源（模型或高度图），请先解除绑定',
  [E.WORLD_MAP_3D_SOURCE_BINDING_NOT_FOUND]: '地形源绑定不存在',
  [E.TERRAIN_NO_SOURCES]: '该地图尚未绑定任何地形源',
  [E.TERRAIN_SOURCE_VERSION_CONFLICT]: '源素材在绑定之后已被替换，请重新绑定后再标准化',
  [E.TERRAIN_SOURCE_NOT_PINNABLE]: '源素材无法锁定到素材版本',
  [E.TERRAIN_VERSION_CONFLICT]: '地形版本已变化，请刷新后重试',
  [E.TERRAIN_NORMALIZATION_FAILED]: '地形标准化失败（仅元数据标准化，未生成几何）',
  [E.TERRAIN_NOT_FOUND]: '地形不存在',
  [E.TERRAIN_SAMPLING_RECIPE_INVALID]: '地形采样配方无效：参数不符合约定或超出支持范围',
  [E.TERRAIN_SAMPLING_RECIPE_SOURCE_MISMATCH]: '地形采样配方的来源与本次版本锁定的素材版本不一致',
  [E.TERRAIN_HISTORICAL_INTEGRITY_FAILED]: '历史地形记录校验失败（可能已被篡改或损坏），已拒绝使用',
  [E.TERRAIN_VERSION_NOT_FOUND]: '地形版本不存在',
  [E.TERRAIN_ALREADY_EXISTS]: '该地图已有地形，请使用重新标准化',
};

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function failure(
  code: HairuiboErrorCode,
  message: string,
  context: Record<string, unknown> = {},
): HairuiboError {
  return new HairuiboError(code, message, context);
}

/** Re-throw a B06 / B07 error with its Chinese message (code and context kept). */
function inChinese(error: unknown): never {
  if (error instanceof HairuiboError) {
    const message = CHINESE_MESSAGES[error.code];
    if (message !== undefined && !/[一-鿿]/.test(error.message)) {
      throw new HairuiboError(error.code, message, {
        ...(error.context ?? {}),
        detail: error.message,
      });
    }
  }
  throw error;
}

interface AssetFacts {
  readonly id: string;
  readonly name: string;
  readonly storagePath: string;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly currentVersionId: string | null;
}

export class WorldMapTerrainSourceService {
  private readonly db: Database.Database;
  private readonly binder: WorldMap3DImportService;
  private readonly normalizer: TerrainNormalizationService;
  private readonly integration: WorldMapIntegrationService;
  private readonly worldMaps: WorldMapRepository;
  private readonly terrains: TerrainRepository;
  private readonly terrainSources: TerrainSourceRepository;
  private readonly versions: TerrainVersionRepository;
  private readonly reader: AssetContentReader;

  constructor(db: Database.Database, options: WorldMapTerrainSourceServiceOptions) {
    this.db = db;
    this.reader =
      options.contentReader ??
      new StoragePathAssetContentReader({ projectRoot: options.projectRoot });
    this.binder = new WorldMap3DImportService(db, { contentReader: this.reader });
    this.normalizer = new TerrainNormalizationService(db);
    this.integration = new WorldMapIntegrationService(db, { contentReader: this.reader });
    this.worldMaps = new WorldMapRepository(db);
    this.terrains = new TerrainRepository(db);
    this.terrainSources = new TerrainSourceRepository(db);
    this.versions = new TerrainVersionRepository(db);
  }

  // ---- Inspect / bind / unbind ------------------------------------------------------

  /** Validate a project Asset as a terrain source (re-reads the file; writes nothing). */
  inspectSource(projectId: string, assetId: string): TerrainSourceInspection {
    let descriptor: Map3DNormalizedSourceDescriptor;
    try {
      descriptor = this.binder.inspectSource({ projectId, assetId });
    } catch (error) {
      inChinese(error);
    }
    const asset = this.requireAsset(projectId, assetId);
    return {
      assetId,
      assetName: asset.name,
      format: descriptor.adapterId,
      sourceType: descriptor.sourceType,
      content: {
        state: 'OK',
        sizeBytes: asset.sizeBytes,
        hashSha256: asset.hashSha256.toLowerCase(),
      },
      currentAssetVersion: this.currentVersion(asset),
      package: this.packageReport(asset),
      warnings: descriptor.validation.warnings.map((w) => w.code),
    };
  }

  /** Bind a project Asset to a World Map (B06; the file is re-read and verified). */
  bindSource(projectId: string, worldMapId: string, assetId: string): TerrainSourceBindingView {
    this.requireWorldMap(projectId, worldMapId);
    let binding: WorldMap3DSourceBinding;
    try {
      binding = this.binder.bindSource({ projectId, worldMapId, assetId });
    } catch (error) {
      inChinese(error);
    }
    return this.view(projectId, binding, this.currentTerrainContext(projectId, worldMapId));
  }

  /** Remove a binding. The Asset, the terrain and its pinned versions are untouched. */
  unbindSource(projectId: string, referenceId: string): { readonly removed: boolean } {
    try {
      this.binder.getSourceBinding(referenceId, projectId);
      this.binder.unbindSource(referenceId, projectId);
    } catch (error) {
      inChinese(error);
    }
    return { removed: true };
  }

  /** Every current binding of a map, with content state, exact versions and pin state. */
  listSources(projectId: string, worldMapId: string): WorldMapTerrainSourcesView {
    this.requireWorldMap(projectId, worldMapId);
    let bindings: WorldMap3DSourceBinding[];
    try {
      bindings = this.binder.listSourceBindings(worldMapId, projectId);
    } catch (error) {
      inChinese(error);
    }
    const context = this.currentTerrainContext(projectId, worldMapId);
    return {
      worldMapId,
      terrainId: context.terrainId,
      currentTerrainVersionId: context.versionId,
      bindings: bindings.map((b) => this.view(projectId, b, context)),
    };
  }

  // ---- Normalize ---------------------------------------------------------------------

  /**
   * Metadata normalization of the bound sources into a TerrainVersion.
   * - No terrain (or a FAILED / PENDING one): first normalization; `expectedCurrentVersionId`
   *   must be absent or null.
   * - A NORMALIZED terrain: re-normalization into version N+1; `expectedCurrentVersionId` must
   *   name the current version the caller saw (null only for a legacy terrain without versions).
   * Every bound file is re-read and verified first.
   */
  normalize(
    projectId: string,
    worldMapId: string,
    expectedCurrentVersionId: string | null | undefined,
    samplingRecipe?: SamplingRecipeAuthoring,
  ): TerrainNormalizeResult {
    this.requireWorldMap(projectId, worldMapId);
    let handoff: ReturnType<WorldMap3DImportService['getB07Handoff']>;
    try {
      handoff = this.binder.getB07Handoff(worldMapId, projectId);
    } catch (error) {
      inChinese(error);
    }
    for (const source of handoff.sources) {
      const asset = this.requireAsset(projectId, source.assetId);
      const state = this.contentState(asset);
      if (state === 'MISSING') {
        throw failure(
          E.WORLD_MAP_3D_ASSET_CONTENT_UNAVAILABLE,
          '源文件缺失或无法读取，无法标准化',
          {
            assetId: asset.id,
          },
        );
      }
      if (state === 'CORRUPTED') {
        throw failure(
          E.WORLD_MAP_3D_ASSET_INTEGRITY_MISMATCH,
          '源文件内容已损坏，与素材记录不一致，无法标准化',
          {
            assetId: asset.id,
          },
        );
      }
    }
    const existing = this.terrains.findByWorldMapId(worldMapId, projectId);
    let operation: TerrainNormalizeResult['operation'];
    try {
      if (existing === null || existing.status !== 'NORMALIZED') {
        if (expectedCurrentVersionId !== undefined && expectedCurrentVersionId !== null) {
          throw failure(E.TERRAIN_VERSION_CONFLICT, '地形版本已变化，请刷新后重试', {
            currentVersionId: null,
          });
        }
        this.normalizer.normalizeTerrain({
          projectId,
          worldMapId,
          handoff,
          ...(samplingRecipe !== undefined ? { samplingRecipe } : {}),
        });
        operation = 'NORMALIZED';
      } else {
        if (expectedCurrentVersionId === undefined) {
          throw failure(
            E.TERRAIN_VERSION_CONFLICT,
            '重新标准化必须提供当前地形版本 expectedCurrentVersionId',
            {
              terrainId: existing.id,
            },
          );
        }
        this.normalizer.renormalizeTerrain({
          projectId,
          worldMapId,
          handoff,
          expectedCurrentVersionId,
          ...(samplingRecipe !== undefined ? { samplingRecipe } : {}),
        });
        operation = 'RENORMALIZED';
      }
    } catch (error) {
      inChinese(error);
    }
    const terrain = this.terrains.findByWorldMapId(worldMapId, projectId);
    if (terrain === null) throw failure(E.TERRAIN_NOT_FOUND, '地形不存在', { worldMapId });
    return {
      operation,
      terrain: this.integration.getTerrainDescriptor(projectId, terrain.id),
      validation: this.integration.validateTerrain(projectId, worldMapId, { verifyContent: true }),
    };
  }

  // ---- Helpers ------------------------------------------------------------------------

  private requireWorldMap(projectId: string, worldMapId: string): void {
    if (this.worldMaps.findByIdAndProject(worldMapId, projectId) === null) {
      throw failure(E.WORLD_MAP_NOT_FOUND, '世界地图不存在', { worldMapId });
    }
  }

  private requireAsset(projectId: string, assetId: string): AssetFacts {
    const row = this.db
      .prepare(
        `SELECT id, name, storage_path, size_bytes, hash_sha256, current_version_id FROM t_asset WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(assetId, projectId) as Record<string, unknown> | undefined;
    if (row === undefined) throw failure(E.WORLD_MAP_3D_ASSET_NOT_FOUND, '素材不存在', { assetId });
    return {
      id: row['id'] as string,
      name: row['name'] as string,
      storagePath: row['storage_path'] as string,
      sizeBytes: row['size_bytes'] as number,
      hashSha256: row['hash_sha256'] as string,
      currentVersionId: (row['current_version_id'] as string | null) ?? null,
    };
  }

  private currentVersion(asset: AssetFacts): TerrainSourceAssetVersionRef | null {
    if (asset.currentVersionId === null) return null;
    const row = this.db
      .prepare(
        `SELECT id, version_number, hash_sha256, size_bytes, created_by_operation FROM t_asset_version WHERE id = ? AND asset_id = ?`,
      )
      .get(asset.currentVersionId, asset.id) as Record<string, unknown> | undefined;
    if (row === undefined) return null;
    return {
      assetVersionId: row['id'] as string,
      versionNumber: row['version_number'] as number,
      hashSha256: row['hash_sha256'] as string,
      sizeBytes: row['size_bytes'] as number,
      createdByOperation: row['created_by_operation'] as string,
    };
  }

  /** Dependency status recorded by the G-05 import in the current version's snapshot. */
  private packageReport(asset: AssetFacts): TerrainSourcePackageReport {
    if (asset.currentVersionId === null) return { completeness: 'NOT_RECORDED', dependencies: [] };
    const row = this.db
      .prepare(`SELECT metadata_snapshot FROM t_asset_version WHERE id = ?`)
      .get(asset.currentVersionId) as { metadata_snapshot: string | null } | undefined;
    try {
      const source = (
        JSON.parse(row?.metadata_snapshot ?? 'null') as {
          source?: {
            completeness?: string;
            dependencies?: TerrainSourcePackageReport['dependencies'];
          };
        } | null
      )?.source;
      const completeness = source?.completeness;
      if (
        completeness === 'SELF_CONTAINED' ||
        completeness === 'HAS_EXTERNAL_DEPENDENCIES' ||
        completeness === 'NOT_INSPECTED' ||
        completeness === 'NOT_APPLICABLE'
      ) {
        return { completeness, dependencies: source?.dependencies ?? [] };
      }
    } catch {
      // fall through: no reliable record
    }
    return { completeness: 'NOT_RECORDED', dependencies: [] };
  }

  /** Re-read the Asset's current file: OK, MISSING (unreadable) or CORRUPTED (size / hash). */
  private contentState(asset: AssetFacts): TerrainSourceContentState {
    let bytes: Uint8Array;
    try {
      bytes = this.reader.read({
        assetId: asset.id,
        storagePath: asset.storagePath,
        sizeBytes: asset.sizeBytes,
      });
    } catch (error) {
      if (
        error instanceof HairuiboError &&
        error.code === E.WORLD_MAP_3D_ASSET_INTEGRITY_MISMATCH
      ) {
        return 'CORRUPTED';
      }
      return 'MISSING';
    }
    return sha256(bytes) === asset.hashSha256.toLowerCase() ? 'OK' : 'CORRUPTED';
  }

  private currentTerrainContext(
    projectId: string,
    worldMapId: string,
  ): {
    terrainId: string | null;
    versionId: string | null;
    versionNumber: number | null;
    pins: Map<string, { assetVersionId: string; versionNumber: number }>;
    legacyAssets: Set<string>;
  } {
    const terrain = this.terrains.findByWorldMapId(worldMapId, projectId);
    const pins = new Map<string, { assetVersionId: string; versionNumber: number }>();
    const legacyAssets = new Set<string>();
    if (terrain === null || terrain.status !== 'NORMALIZED') {
      return {
        terrainId: terrain?.id ?? null,
        versionId: null,
        versionNumber: null,
        pins,
        legacyAssets,
      };
    }
    const current = this.versions.findCurrent(terrain.id, projectId);
    if (current === null) {
      for (const s of this.terrainSources.findByTerrainIdAndProject(terrain.id, projectId)) {
        legacyAssets.add(s.sourceAssetId);
      }
      return { terrainId: terrain.id, versionId: null, versionNumber: null, pins, legacyAssets };
    }
    for (const s of current.sources) {
      pins.set(s.sourceAssetId, {
        assetVersionId: s.assetVersionId,
        versionNumber: s.sourceVersion,
      });
    }
    return {
      terrainId: terrain.id,
      versionId: current.id,
      versionNumber: current.versionNumber,
      pins,
      legacyAssets,
    };
  }

  private view(
    projectId: string,
    binding: WorldMap3DSourceBinding,
    context: ReturnType<WorldMapTerrainSourceService['currentTerrainContext']>,
  ): TerrainSourceBindingView {
    const asset = this.requireAsset(projectId, binding.assetId);
    const currentAssetVersion = this.currentVersion(asset);
    const boundHash = binding.descriptor.provenance.sourceHashSha256.toLowerCase();
    const pinned = context.pins.get(asset.id);
    let state: TerrainSourceBindingView['pin']['state'] = 'NOT_NORMALIZED';
    if (pinned !== undefined) {
      state = pinned.assetVersionId === asset.currentVersionId ? 'PINNED_CURRENT' : 'PINNED_OLDER';
    } else if (context.legacyAssets.has(asset.id)) {
      state = 'LEGACY_UNPINNED';
    }
    return {
      referenceId: binding.referenceId,
      worldMapId: binding.worldMapId,
      assetId: asset.id,
      assetName: asset.name,
      sourceType: binding.descriptor.sourceType,
      format: binding.descriptor.adapterId,
      boundAt: binding.createdAt,
      boundHashSha256: boundHash,
      boundContentIsCurrent: asset.hashSha256.toLowerCase() === boundHash,
      currentAssetVersion,
      content: this.contentState(asset),
      pin: {
        state,
        terrainVersionId: pinned !== undefined ? context.versionId : null,
        terrainVersionNumber: pinned !== undefined ? context.versionNumber : null,
        pinnedAssetVersionId: pinned?.assetVersionId ?? null,
        pinnedAssetVersionNumber: pinned?.versionNumber ?? null,
      },
      package: this.packageReport(asset),
    };
  }
}
