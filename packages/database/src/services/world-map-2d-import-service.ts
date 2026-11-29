/**
 * WorldMap 2D Import Service — M08-B05
 *
 * Service layer for 2D map image import and WorldMap↔Asset binding.
 * Bridges the WorldMap domain (B01) and Asset domain (M04) via AssetReference.
 *
 * Operations:
 * - bindExistingAssetAsBackground: bind an existing Asset as the WorldMap's background image
 * - addReferenceAsset: add a reference Asset to a WorldMap
 * - removeReferenceAsset: remove a reference Asset binding from a WorldMap
 * - unbindBackground: remove the background binding from a WorldMap
 * - getBackgroundAsset: get the background AssetReference for a WorldMap
 * - listReferenceAssets: list all reference AssetReferences for a WorldMap
 * - listAllAssets: list all AssetReferences (background + reference) for a WorldMap
 *
 * Design:
 * - Uses AssetReference (t_asset_reference) for binding — no new migration/table
 * - domainType = 'WORLD_MAP', targetType = 'WORLD_MAP', targetId = worldMapId
 * - role = 'BACKGROUND' (at most 1) or 'REFERENCE' (0 or more)
 * - Project-scoped: cross-project binding rejected
 * - Supported MIME types: image/png, image/jpeg, image/webp only
 *
 * BOUNDARY: 2D images only. No 3D/GIS/Terrain/Route/IPC/UI.
 */

import type Database from 'better-sqlite3';
import { WorldMapRepository, type WorldMapRow } from '../repositories/world-map-repository';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  SUPPORTED_2D_IMAGE_MIME_TYPES,
  WORLD_MAP_ASSET_ROLES,
  WORLD_MAP_DOMAIN_TYPE,
  WORLD_MAP_TARGET_TYPE,
  isSupported2DImageMimeType,
  type WorldMapAssetRole,
} from '@hairuibo/world-map-core';
import type { MapImportSource } from '@hairuibo/shared-types';
import { generateUuid } from '../repositories/uuid';
import { nowIso } from '../repositories/timestamp';

/**
 * SQL placeholders for the B05 roles (BACKGROUND, REFERENCE).
 * Every B05 query/delete is limited to these roles so other WORLD_MAP
 * reference roles (B06 MODEL_3D_SOURCE / HEIGHTMAP_SOURCE) never leak in.
 */
const B05_ROLE_PLACEHOLDERS = WORLD_MAP_ASSET_ROLES.map(() => '?').join(', ');

// ---- Types ----

/** Result of a bind operation */
export interface WorldMapAssetBinding {
  readonly referenceId: string;
  readonly assetId: string;
  readonly worldMapId: string;
  readonly role: WorldMapAssetRole;
  readonly context: Record<string, unknown> | null;
  readonly createdAt: string;
}

/** Options for binding an asset as background */
export interface BindBackgroundOptions {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly assetId: string;
  readonly importSource?: MapImportSource;
}

/** Options for adding a reference asset */
export interface AddReferenceOptions {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly assetId: string;
  readonly importSource?: MapImportSource;
}

// ---- Internal helpers ----

/** Asset row from t_asset (minimal fields needed for validation) */
interface AssetRow {
  readonly id: string;
  readonly project_id: string;
  readonly type: string;
  readonly mime_type: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly lifecycle_state: string;
  readonly deleted_at: string | null;
}

/** AssetReference row from t_asset_reference */
interface AssetReferenceRow {
  readonly id: string;
  readonly project_id: string;
  readonly asset_id: string;
  readonly domain_type: string;
  readonly target_type: string;
  readonly target_id: string;
  readonly role: string;
  readonly context: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

// ---- Service ----

/**
 * WorldMap 2D Import Service
 *
 * Provides 2D map image binding operations for WorldMap entities.
 * Uses AssetReference for binding and WorldMapRepository for WorldMap validation.
 */
export class WorldMap2DImportService {
  private readonly worldMapRepo: WorldMapRepository;
  private readonly db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
    this.worldMapRepo = new WorldMapRepository(db);
  }

  // ---- Background Operations ----

  /**
   * Bind an existing Asset as the background image of a WorldMap.
   *
   * Validates:
   * - WorldMap exists and belongs to the specified project
   * - Asset exists and belongs to the same project
   * - Asset has a supported 2D image MIME type (PNG/JPEG/WEBP)
   * - No existing background binding for this WorldMap (at most 1)
   *
   * @returns The created WorldMapAssetBinding
   */
  bindExistingAssetAsBackground(options: BindBackgroundOptions): WorldMapAssetBinding {
    const { projectId, worldMapId, assetId, importSource } = options;

    // Validate WorldMap exists and belongs to project
    this.validateWorldMap(worldMapId, projectId);

    // Validate Asset exists, belongs to project, and is a supported 2D image
    const asset = this.validateAssetFor2DImport(assetId, projectId);

    // Check no existing background binding
    const existingBg = this.findBackgroundReference(worldMapId, projectId);
    if (existingBg !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_BACKGROUND_EXISTS,
        `WorldMap ${worldMapId} already has a background image bound (reference: ${existingBg.id})`,
        { worldMapId, existingReferenceId: existingBg.id },
      );
    }

    // Create AssetReference binding
    const context = this.buildContext(importSource, asset);
    const ref = this.createReference(
      projectId,
      assetId,
      WORLD_MAP_DOMAIN_TYPE,
      WORLD_MAP_TARGET_TYPE,
      worldMapId,
      'BACKGROUND',
      context,
    );

    return this.mapBinding(ref);
  }

  /**
   * Unbind the background image from a WorldMap.
   *
   * Validates:
   * - WorldMap exists and belongs to project
   * - A background binding exists
   *
   * Note: Unbinding does NOT delete the Asset. The Asset remains in the project.
   */
  unbindBackground(worldMapId: string, projectId: string): void {
    this.validateWorldMap(worldMapId, projectId);

    const existingBg = this.findBackgroundReference(worldMapId, projectId);
    if (existingBg === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_BACKGROUND_REQUIRED,
        `WorldMap ${worldMapId} has no background image to unbind`,
        { worldMapId, projectId },
      );
    }

    this.deleteReference(existingBg.id, projectId);
  }

  /**
   * Get the background AssetReference for a WorldMap.
   *
   * @returns The background binding, or null if no background is bound
   */
  getBackgroundAsset(worldMapId: string, projectId: string): WorldMapAssetBinding | null {
    this.validateWorldMap(worldMapId, projectId);
    const ref = this.findBackgroundReference(worldMapId, projectId);
    return ref ? this.mapBinding(ref) : null;
  }

  // ---- Reference Operations ----

  /**
   * Add a reference Asset to a WorldMap.
   *
   * Validates:
   * - WorldMap exists and belongs to the specified project
   * - Asset exists and belongs to the same project
   * - Asset has a supported 2D image MIME type (PNG/JPEG/WEBP)
   *
   * @returns The created WorldMapAssetBinding
   */
  addReferenceAsset(options: AddReferenceOptions): WorldMapAssetBinding {
    const { projectId, worldMapId, assetId, importSource } = options;

    // Validate WorldMap exists and belongs to project
    this.validateWorldMap(worldMapId, projectId);

    // Validate Asset exists, belongs to project, and is a supported 2D image
    const asset = this.validateAssetFor2DImport(assetId, projectId);

    // Create AssetReference binding
    const context = this.buildContext(importSource, asset);
    const ref = this.createReference(
      projectId,
      assetId,
      WORLD_MAP_DOMAIN_TYPE,
      WORLD_MAP_TARGET_TYPE,
      worldMapId,
      'REFERENCE',
      context,
    );

    return this.mapBinding(ref);
  }

  /**
   * Remove a reference Asset binding from a WorldMap.
   *
   * Validates:
   * - The reference exists and belongs to the project
   * - The reference is a REFERENCE role (cannot remove BACKGROUND this way — use unbindBackground)
   *
   * Note: Removing a reference does NOT delete the Asset.
   */
  removeReferenceAsset(referenceId: string, projectId: string): void {
    const ref = this.findReferenceById(referenceId, projectId);
    if (ref === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_REFERENCE_NOT_FOUND,
        `Reference not found: ${referenceId}`,
        { referenceId, projectId },
      );
    }

    if (ref.role !== 'REFERENCE') {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_ROLE_INVALID,
        `Cannot remove reference ${referenceId}: role is '${ref.role}', expected 'REFERENCE'. Use unbindBackground for background removal.`,
        { referenceId, role: ref.role },
      );
    }

    this.deleteReference(referenceId, projectId);
  }

  /**
   * List all reference AssetReferences for a WorldMap.
   *
   * @returns Array of REFERENCE bindings (excludes BACKGROUND)
   */
  listReferenceAssets(worldMapId: string, projectId: string): WorldMapAssetBinding[] {
    this.validateWorldMap(worldMapId, projectId);
    const refs = this.findReferencesByTargetAndRole(worldMapId, projectId, 'REFERENCE');
    return refs.map((r) => this.mapBinding(r));
  }

  /**
   * List all AssetReferences (background + reference) for a WorldMap.
   *
   * @returns Array of all bindings for the WorldMap
   */
  listAllAssets(worldMapId: string, projectId: string): WorldMapAssetBinding[] {
    this.validateWorldMap(worldMapId, projectId);
    const refs = this.findReferencesByTarget(worldMapId, projectId);
    return refs.map((r) => this.mapBinding(r));
  }

  // ---- Validation Helpers ----

  /** Validate WorldMap exists and belongs to project */
  private validateWorldMap(worldMapId: string, projectId: string): WorldMapRow {
    const worldMap = this.worldMapRepo.findByIdAndProject(worldMapId, projectId);
    if (worldMap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }
    return worldMap;
  }

  /** Validate Asset exists, belongs to project, and is a supported 2D image */
  private validateAssetFor2DImport(assetId: string, projectId: string): AssetRow {
    const asset = this.findAssetById(assetId);
    if (asset === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_ASSET_NOT_FOUND,
        `Asset not found: ${assetId}`,
        { assetId, projectId },
      );
    }

    // Cross-project guard
    if (asset.project_id !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_ASSET_CROSS_PROJECT,
        `Asset ${assetId} belongs to project ${asset.project_id}, not ${projectId}`,
        { assetId, assetProjectId: asset.project_id, projectId },
      );
    }

    // Deleted guard
    if (asset.deleted_at !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_ASSET_NOT_FOUND,
        `Asset is deleted: ${assetId}`,
        { assetId, projectId },
      );
    }

    // MIME type validation
    if (!isSupported2DImageMimeType(asset.mime_type)) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_MIME_UNSUPPORTED,
        `Unsupported 2D image MIME type: ${asset.mime_type}. Supported: ${SUPPORTED_2D_IMAGE_MIME_TYPES.join(', ')}`,
        { assetId, mimeType: asset.mime_type, supportedTypes: [...SUPPORTED_2D_IMAGE_MIME_TYPES] },
      );
    }

    return asset;
  }

  // ---- Database Helpers (direct SQL for t_asset and t_asset_reference) ----

  /** Find an Asset by ID */
  private findAssetById(assetId: string): AssetRow | null {
    const sql = `SELECT id, project_id, type, mime_type, width, height, lifecycle_state, deleted_at FROM t_asset WHERE id = ?`;
    const row = this.db.prepare(sql).get(assetId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: row['id'] as string,
      project_id: row['project_id'] as string,
      type: row['type'] as string,
      mime_type: row['mime_type'] as string,
      width: row['width'] as number | null,
      height: row['height'] as number | null,
      lifecycle_state: row['lifecycle_state'] as string,
      deleted_at: (row['deleted_at'] as string | null) ?? null,
    };
  }

  /** Find the BACKGROUND reference for a WorldMap */
  private findBackgroundReference(worldMapId: string, projectId: string): AssetReferenceRow | null {
    const sql = `SELECT * FROM t_asset_reference WHERE project_id = ? AND domain_type = ? AND target_type = ? AND target_id = ? AND role = 'BACKGROUND' LIMIT 1`;
    const row = this.db
      .prepare(sql)
      .get(projectId, WORLD_MAP_DOMAIN_TYPE, WORLD_MAP_TARGET_TYPE, worldMapId) as
      Record<string, unknown> | undefined;
    return row ? this.mapReferenceRow(row) : null;
  }

  /** Find all B05 (BACKGROUND/REFERENCE) references for a WorldMap target */
  private findReferencesByTarget(worldMapId: string, projectId: string): AssetReferenceRow[] {
    const sql = `SELECT * FROM t_asset_reference WHERE project_id = ? AND domain_type = ? AND target_type = ? AND target_id = ? AND role IN (${B05_ROLE_PLACEHOLDERS}) ORDER BY created_at ASC`;
    const rows = this.db
      .prepare(sql)
      .all(
        projectId,
        WORLD_MAP_DOMAIN_TYPE,
        WORLD_MAP_TARGET_TYPE,
        worldMapId,
        ...WORLD_MAP_ASSET_ROLES,
      ) as Record<string, unknown>[];
    return rows.map((r) => this.mapReferenceRow(r));
  }

  /** Find references by target and role */
  private findReferencesByTargetAndRole(
    worldMapId: string,
    projectId: string,
    role: string,
  ): AssetReferenceRow[] {
    const sql = `SELECT * FROM t_asset_reference WHERE project_id = ? AND domain_type = ? AND target_type = ? AND target_id = ? AND role = ? ORDER BY created_at ASC`;
    const rows = this.db
      .prepare(sql)
      .all(projectId, WORLD_MAP_DOMAIN_TYPE, WORLD_MAP_TARGET_TYPE, worldMapId, role) as Record<
      string,
      unknown
    >[];
    return rows.map((r) => this.mapReferenceRow(r));
  }

  /** Find a B05 (BACKGROUND/REFERENCE) WorldMap reference by ID within a project */
  private findReferenceById(referenceId: string, projectId: string): AssetReferenceRow | null {
    const sql = `SELECT * FROM t_asset_reference WHERE id = ? AND project_id = ? AND domain_type = ? AND target_type = ? AND role IN (${B05_ROLE_PLACEHOLDERS})`;
    const row = this.db
      .prepare(sql)
      .get(
        referenceId,
        projectId,
        WORLD_MAP_DOMAIN_TYPE,
        WORLD_MAP_TARGET_TYPE,
        ...WORLD_MAP_ASSET_ROLES,
      ) as Record<string, unknown> | undefined;
    return row ? this.mapReferenceRow(row) : null;
  }

  /** Create an AssetReference row */
  private createReference(
    projectId: string,
    assetId: string,
    domainType: string,
    targetType: string,
    targetId: string,
    role: string,
    context: Record<string, unknown> | null,
  ): AssetReferenceRow {
    const id = generateUuid();
    const now = nowIso();
    const contextJson = context ? JSON.stringify(context) : null;

    const sql = `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role, context, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    this.db
      .prepare(sql)
      .run(id, projectId, assetId, domainType, targetType, targetId, role, contextJson, now, now);

    return {
      id,
      project_id: projectId,
      asset_id: assetId,
      domain_type: domainType,
      target_type: targetType,
      target_id: targetId,
      role,
      context: contextJson,
      created_at: now,
      updated_at: now,
    };
  }

  /** Delete a B05 AssetReference by ID (never touches other roles, e.g. B06 sources) */
  private deleteReference(referenceId: string, projectId: string): boolean {
    const sql = `DELETE FROM t_asset_reference WHERE id = ? AND project_id = ? AND role IN (${B05_ROLE_PLACEHOLDERS})`;
    const result = this.db.prepare(sql).run(referenceId, projectId, ...WORLD_MAP_ASSET_ROLES);
    return result.changes > 0;
  }

  // ---- Mapping Helpers ----

  /** Map a raw DB row to AssetReferenceRow */
  private mapReferenceRow(row: Record<string, unknown>): AssetReferenceRow {
    return {
      id: row['id'] as string,
      project_id: row['project_id'] as string,
      asset_id: row['asset_id'] as string,
      domain_type: row['domain_type'] as string,
      target_type: row['target_type'] as string,
      target_id: row['target_id'] as string,
      role: row['role'] as string,
      context: (row['context'] as string | null) ?? null,
      created_at: row['created_at'] as string,
      updated_at: row['updated_at'] as string,
    };
  }

  /** Map AssetReferenceRow to WorldMapAssetBinding */
  private mapBinding(ref: AssetReferenceRow): WorldMapAssetBinding {
    return {
      referenceId: ref.id,
      assetId: ref.asset_id,
      worldMapId: ref.target_id,
      role: ref.role as WorldMapAssetRole,
      context: ref.context ? (JSON.parse(ref.context) as Record<string, unknown>) : null,
      createdAt: ref.created_at,
    };
  }

  /** Build context object for AssetReference */
  private buildContext(
    importSource: MapImportSource | undefined,
    asset: AssetRow,
  ): Record<string, unknown> | null {
    const ctx: Record<string, unknown> = {};
    let hasData = false;

    if (importSource) {
      ctx['importSource'] = importSource;
      hasData = true;
    }

    if (asset.width !== null && asset.height !== null) {
      ctx['imageDimensions'] = { width: asset.width, height: asset.height };
      hasData = true;
    }

    return hasData ? ctx : null;
  }
}
