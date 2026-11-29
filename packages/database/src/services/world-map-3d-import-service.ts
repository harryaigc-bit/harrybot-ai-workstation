/**
 * WorldMap 3D Import Service — M08-B06
 *
 * Binds 3D model / heightmap source Assets to a WorldMap and produces the
 * normalized source descriptor that B07 Terrain Normalization will consume.
 *
 * Flow:
 *   file → Asset Engine import (M04) → assetId
 *   → loadAsset(assetId) → content via Asset storage record → SHA-256 verified
 *   → adapter registry (content-signature dispatch, MIME/extension conflict checks)
 *   → validation → normalized descriptor → AssetReference binding (B07 handoff)
 *
 * Operations:
 * - inspectSource: validate + describe a source Asset (no persistence)
 * - bindSource: bind a source Asset to a WorldMap (MODEL_3D_SOURCE / HEIGHTMAP_SOURCE)
 * - getSourceBinding / listSourceBindings: read bindings with their descriptors
 * - unbindSource: remove a binding (the original Asset is never deleted)
 * - getB07Handoff: descriptors + read-only B04 scale for B07
 *
 * Design:
 * - Persistence reuses t_asset_reference (no migration, no new table):
 *   domainType = targetType = 'WORLD_MAP', targetId = worldMapId, B06 role,
 *   context = { map3dSource: <descriptor without IDs> }.
 *   IDs live only in columns, so Clone/Import-as-copy remapping (B05 lifecycle)
 *   stays correct and no source-project ID can leak through context JSON.
 * - The original Asset is read-only provenance: B06 only reads its bytes and
 *   verifies them against the Asset Engine hash; it never writes or copies them.
 * - Project-scoped; cross-project WorldMap/Asset rejected without leaking the
 *   other project's identifiers.
 *
 * BOUNDARY: no Terrain normalization, no terrain mesh, no editing, no LOD,
 * no passability, no MapScale mutation, no IPC/UI/renderer.
 */

import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { MapScale } from '@hairuibo/shared-types';
import {
  ASSET_REFERENCE_CONTEXT_MAP_3D_SOURCE,
  MAP_3D_HANDOFF_TARGET,
  WORLD_MAP_3D_SOURCE_ROLES,
  WORLD_MAP_DOMAIN_TYPE,
  WORLD_MAP_TARGET_TYPE,
  createDefaultMap3DImportAdapterRegistry,
  fromMap3DPersistedSourceRecord,
  isMap3DPersistedSourceRecord,
  isWorldMap3DSourceRole,
  roleForMap3DSourceType,
  toMap3DPersistedSourceRecord,
  type Map3DImportAdapterRegistry,
  type Map3DNormalizedSourceDescriptor,
  type Map3DSourceType,
  type WorldMap3DSourceRole,
} from '@hairuibo/world-map-core';
import { WorldMapRepository, type WorldMapRow } from '../repositories/world-map-repository';
import { generateUuid } from '../repositories/uuid';
import { nowIso } from '../repositories/timestamp';
import {
  StoragePathAssetContentReader,
  type AssetContentReader,
} from './map-3d-asset-content-reader';

// ---- Types ----

/** A WorldMap ↔ source Asset binding with its normalized descriptor */
export interface WorldMap3DSourceBinding {
  readonly referenceId: string;
  readonly worldMapId: string;
  readonly assetId: string;
  readonly role: WorldMap3DSourceRole;
  readonly descriptor: Map3DNormalizedSourceDescriptor;
  readonly createdAt: string;
}

export interface InspectMap3DSourceOptions {
  readonly projectId: string;
  readonly assetId: string;
}

export interface BindMap3DSourceOptions {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly assetId: string;
  /** Optional caller intent; a mismatch with the detected type is rejected */
  readonly expectedSourceType?: Map3DSourceType;
}

/** Everything B07 needs to start normalization for one WorldMap */
export interface Map3DB07HandoffPackage {
  readonly worldMapId: string;
  readonly target: typeof MAP_3D_HANDOFF_TARGET;
  /** B04 WorldMap scale, passed through read-only; B06 never modifies it */
  readonly worldMapScale: MapScale | null;
  readonly sources: readonly WorldMap3DSourceBinding[];
}

export interface WorldMap3DImportServiceOptions {
  /** Content reader (default: StoragePathAssetContentReader) */
  readonly contentReader?: AssetContentReader;
  /**
   * Project root (default reader only). Required to read content: every Asset
   * storage path must resolve inside it.
   */
  readonly projectRoot?: string;
  /** Adapter registry (default: all B06 adapters) */
  readonly registry?: Map3DImportAdapterRegistry;
}

// ---- Internal row types ----

interface AssetRow {
  readonly id: string;
  readonly projectId: string;
  readonly type: string;
  readonly name: string;
  readonly mimeType: string;
  readonly storagePath: string;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly lifecycleState: string;
  readonly deletedAt: string | null;
}

interface ReferenceRow {
  readonly id: string;
  readonly assetId: string;
  readonly targetId: string;
  readonly role: string;
  readonly context: string | null;
  readonly createdAt: string;
}

/** Asset lifecycle states that mean "gone" (treated as not found) */
const DELETED_LIFECYCLE_STATES = new Set(['PURGED', 'FORCE_DELETED']);

// ---- Service ----

export class WorldMap3DImportService {
  private readonly db: Database.Database;
  private readonly worldMapRepo: WorldMapRepository;
  private readonly contentReader: AssetContentReader;
  private readonly registry: Map3DImportAdapterRegistry;

  constructor(db: Database.Database, options: WorldMap3DImportServiceOptions = {}) {
    this.db = db;
    this.worldMapRepo = new WorldMapRepository(db);
    this.contentReader =
      options.contentReader ??
      new StoragePathAssetContentReader(
        options.projectRoot !== undefined ? { projectRoot: options.projectRoot } : {},
      );
    this.registry = options.registry ?? createDefaultMap3DImportAdapterRegistry();
  }

  // ---- Inspection ----

  /**
   * Validate a source Asset and return its normalized descriptor.
   * Read-only: writes nothing to the database or the file system.
   */
  inspectSource(options: InspectMap3DSourceOptions): Map3DNormalizedSourceDescriptor {
    const asset = this.loadAsset(options.assetId, options.projectId);
    return this.describe(asset);
  }

  // ---- Binding ----

  /**
   * Bind a source Asset to a WorldMap.
   *
   * Validates:
   * - WorldMap exists in the project
   * - Asset exists in the project, is ACTIVE, content matches its hash
   * - content passes format validation
   * - expectedSourceType (if given) matches the detected source type
   * - the WorldMap has no existing binding for the same role
   */
  bindSource(options: BindMap3DSourceOptions): WorldMap3DSourceBinding {
    const { projectId, worldMapId, assetId, expectedSourceType } = options;

    this.requireWorldMap(worldMapId, projectId);
    const asset = this.loadAsset(assetId, projectId);
    const descriptor = this.describe(asset);

    if (expectedSourceType !== undefined && expectedSourceType !== descriptor.sourceType) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_VALIDATION_FAILED,
        `Asset ${assetId} is a ${descriptor.sourceType} source, expected ${expectedSourceType}`,
        { assetId, detected: descriptor.sourceType, expected: expectedSourceType },
      );
    }

    const role = roleForMap3DSourceType(descriptor.sourceType);
    const context = JSON.stringify({
      [ASSET_REFERENCE_CONTEXT_MAP_3D_SOURCE]: toMap3DPersistedSourceRecord(descriptor),
    });

    const row = this.db.transaction((): ReferenceRow => {
      const existing = this.findReferencesForWorldMap(worldMapId, projectId, role);
      if (existing.length > 0) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_ALREADY_BOUND,
          `WorldMap ${worldMapId} already has a ${role} binding`,
          { worldMapId, role, existingReferenceId: existing[0]?.id },
        );
      }
      const id = generateUuid();
      const now = nowIso();
      this.db
        .prepare(
          `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role, context, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          projectId,
          assetId,
          WORLD_MAP_DOMAIN_TYPE,
          WORLD_MAP_TARGET_TYPE,
          worldMapId,
          role,
          context,
          now,
          now,
        );
      return { id, assetId, targetId: worldMapId, role, context, createdAt: now };
    })();

    return this.toBinding(row);
  }

  /**
   * Remove a B06 source binding.
   * The original Asset is untouched (no delete, no recycle, no file access).
   */
  unbindSource(referenceId: string, projectId: string): void {
    const ref = this.requireSourceReference(referenceId, projectId);
    // Role guard: a B06 unbind can never remove B05 BACKGROUND/REFERENCE rows
    const placeholders = WORLD_MAP_3D_SOURCE_ROLES.map(() => '?').join(', ');
    this.db
      .prepare(
        `DELETE FROM t_asset_reference WHERE id = ? AND project_id = ? AND domain_type = ? AND target_type = ? AND role IN (${placeholders})`,
      )
      .run(
        ref.id,
        projectId,
        WORLD_MAP_DOMAIN_TYPE,
        WORLD_MAP_TARGET_TYPE,
        ...WORLD_MAP_3D_SOURCE_ROLES,
      );
  }

  // ---- Queries ----

  getSourceBinding(referenceId: string, projectId: string): WorldMap3DSourceBinding {
    return this.toBinding(this.requireSourceReference(referenceId, projectId));
  }

  /** All B06 source bindings of a WorldMap (B05 BACKGROUND/REFERENCE excluded) */
  listSourceBindings(worldMapId: string, projectId: string): WorldMap3DSourceBinding[] {
    this.requireWorldMap(worldMapId, projectId);
    return this.findReferencesForWorldMap(worldMapId, projectId).map((r) => this.toBinding(r));
  }

  /**
   * B07 handoff package: every source descriptor bound to the WorldMap plus the
   * current B04 scale (read-only). B06 performs no normalization.
   */
  getB07Handoff(worldMapId: string, projectId: string): Map3DB07HandoffPackage {
    const worldMap = this.requireWorldMap(worldMapId, projectId);
    return {
      worldMapId,
      target: MAP_3D_HANDOFF_TARGET,
      worldMapScale: worldMap.scale,
      sources: this.findReferencesForWorldMap(worldMapId, projectId).map((r) => this.toBinding(r)),
    };
  }

  // ---- Validation helpers ----

  private requireWorldMap(worldMapId: string, projectId: string): WorldMapRow {
    const worldMap = this.worldMapRepo.findByIdAndProject(worldMapId, projectId);
    if (worldMap === null) {
      // Same error for missing and cross-project maps: no existence leak
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }
    return worldMap;
  }

  /** Load an Asset by stable ID and enforce project scope + lifecycle */
  private loadAsset(assetId: string, projectId: string): AssetRow {
    const row = this.db
      .prepare(
        `SELECT id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, width, height, lifecycle_state, deleted_at FROM t_asset WHERE id = ?`,
      )
      .get(assetId) as Record<string, unknown> | undefined;

    if (!row) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_NOT_FOUND,
        `Asset not found: ${assetId}`,
        { assetId, projectId },
      );
    }

    const asset: AssetRow = {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      type: row['type'] as string,
      name: row['name'] as string,
      mimeType: row['mime_type'] as string,
      storagePath: row['storage_path'] as string,
      sizeBytes: row['size_bytes'] as number,
      hashSha256: row['hash_sha256'] as string,
      width: (row['width'] as number | null) ?? null,
      height: (row['height'] as number | null) ?? null,
      lifecycleState: row['lifecycle_state'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };

    if (asset.projectId !== projectId) {
      // Do not reveal the owning project
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_PROJECT_MISMATCH,
        `Asset ${assetId} does not belong to project ${projectId}`,
        { assetId, projectId },
      );
    }
    if (asset.deletedAt !== null || DELETED_LIFECYCLE_STATES.has(asset.lifecycleState)) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_NOT_FOUND,
        `Asset is deleted: ${assetId}`,
        { assetId, projectId, lifecycleState: asset.lifecycleState },
      );
    }
    if (asset.lifecycleState !== 'ACTIVE') {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_NOT_ACTIVE,
        `Asset ${assetId} is ${asset.lifecycleState}; only ACTIVE Assets can be used as sources`,
        { assetId, projectId, lifecycleState: asset.lifecycleState },
      );
    }
    return asset;
  }

  /** Read content through the Asset record, verify its hash, run the adapter */
  private describe(asset: AssetRow): Map3DNormalizedSourceDescriptor {
    const bytes = this.contentReader.read({
      assetId: asset.id,
      storagePath: asset.storagePath,
      sizeBytes: asset.sizeBytes,
    });

    const actualHash = createHash('sha256').update(bytes).digest('hex');
    if (actualHash !== asset.hashSha256.toLowerCase()) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_INTEGRITY_MISMATCH,
        `Asset ${asset.id} content does not match its recorded SHA-256`,
        { assetId: asset.id },
      );
    }

    return this.registry.adapt({
      assetId: asset.id,
      assetType: asset.type,
      mimeType: asset.mimeType,
      nameHint: asset.name,
      sizeBytes: asset.sizeBytes,
      hashSha256: asset.hashSha256,
      declaredWidth: asset.width,
      declaredHeight: asset.height,
      bytes,
    });
  }

  // ---- Reference helpers (t_asset_reference, B06 roles only) ----

  private findReferencesForWorldMap(
    worldMapId: string,
    projectId: string,
    role?: WorldMap3DSourceRole,
  ): ReferenceRow[] {
    const roles = role !== undefined ? [role] : [...WORLD_MAP_3D_SOURCE_ROLES];
    const placeholders = roles.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT id, asset_id, target_id, role, context, created_at FROM t_asset_reference WHERE project_id = ? AND domain_type = ? AND target_type = ? AND target_id = ? AND role IN (${placeholders}) ORDER BY created_at ASC, id ASC`,
      )
      .all(projectId, WORLD_MAP_DOMAIN_TYPE, WORLD_MAP_TARGET_TYPE, worldMapId, ...roles) as Record<
      string,
      unknown
    >[];
    return rows.map((r) => this.mapReferenceRow(r));
  }

  private requireSourceReference(referenceId: string, projectId: string): ReferenceRow {
    const row = this.db
      .prepare(
        `SELECT id, asset_id, target_id, role, context, created_at FROM t_asset_reference WHERE id = ? AND project_id = ? AND domain_type = ? AND target_type = ?`,
      )
      .get(referenceId, projectId, WORLD_MAP_DOMAIN_TYPE, WORLD_MAP_TARGET_TYPE) as
      Record<string, unknown> | undefined;
    const ref = row ? this.mapReferenceRow(row) : null;
    if (ref === null || !isWorldMap3DSourceRole(ref.role)) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_BINDING_NOT_FOUND,
        `3D/heightmap source binding not found: ${referenceId}`,
        { referenceId, projectId },
      );
    }
    return ref;
  }

  private mapReferenceRow(row: Record<string, unknown>): ReferenceRow {
    return {
      id: row['id'] as string,
      assetId: row['asset_id'] as string,
      targetId: row['target_id'] as string,
      role: row['role'] as string,
      context: (row['context'] as string | null) ?? null,
      createdAt: row['created_at'] as string,
    };
  }

  private toBinding(ref: ReferenceRow): WorldMap3DSourceBinding {
    let record: unknown = undefined;
    try {
      const context = ref.context !== null ? (JSON.parse(ref.context) as unknown) : null;
      if (typeof context === 'object' && context !== null) {
        record = (context as Record<string, unknown>)[ASSET_REFERENCE_CONTEXT_MAP_3D_SOURCE];
      }
    } catch {
      record = undefined;
    }
    if (!isMap3DPersistedSourceRecord(record) || !isWorldMap3DSourceRole(ref.role)) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_INVALID,
        `Persisted 3D source descriptor is missing or corrupt for binding ${ref.id}`,
        { referenceId: ref.id },
      );
    }
    return {
      referenceId: ref.id,
      worldMapId: ref.targetId,
      assetId: ref.assetId,
      role: ref.role,
      descriptor: fromMap3DPersistedSourceRecord(record, ref.assetId),
      createdAt: ref.createdAt,
    };
  }
}
