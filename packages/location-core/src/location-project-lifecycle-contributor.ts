/**
 * Location Project Lifecycle Contributors (M08-A34)
 *
 * Implements project-core Contributor interfaces for Location Engine data.
 * These contributors are registered in the desktop main process to
 * integrate Location data into project lifecycle operations:
 *
 * A34: LocationCloneContributor    — Clone: remap Location IDs + cross-references
 * A34: LocationBackupContributor   — Backup: snapshot Location inventory manifest
 * A34: LocationRestoreContributor  — Restore: validate Location data integrity
 * A34: LocationExportContributor   — Export: snapshot Location inventory manifest
 * A34: LocationImportContributor   — Import: remap Location IDs + cross-references
 *
 * Architecture (follows M04 Asset / M05 Character / M06 Story pattern):
 * - location-core depends on project-core (for Contributor interface types only)
 * - project-core does NOT import location-core (no circular dependency)
 * - Contributors are registered at app startup in desktop main process
 *
 * Cross-domain reference handling:
 * - t_story_scene.location_id is remapped by this contributor (not by story-engine)
 *   because Location owns the ID remap map and runs after Story contributor
 * - t_asset_link rows with external_scope='DATABASE' (WorkScope bindings) are
 *   handled by asset-core contributor (project_id remap); external_entity_id
 *   references Global DB entries and must NOT be remapped
 *
 * Clone flow:
 *   1. contributeClone: No cleanup needed (locations don't have soft-delete)
 *   2. remapProjectReferences: Remap project_id + generate new UUIDs for all
 *      location entities + update t_story_scene.location_id cross-reference
 *   3. validateClone: Verify FK integrity and data completeness
 */

import { existsSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  ProjectCloneContributor,
  ProjectBackupContributor,
  ProjectRestoreContributor,
  ProjectExportContributor,
  ProjectImportContributor,
} from '@hairuibo/project-core';

import {
  remapOwnedProjectEntities,
  remapJsonReferenceFields,
  type ProjectLifecycleRemap,
  type ProjectRemapTable,
} from '@hairuibo/project-core';

const LOCATION_REMAP_TABLES: readonly ProjectRemapTable[] = [
  {
    table: 't_location',
    references: {
      world_map_id: 't_world_map',
      place_id: 't_place',
      spatial_area_id: 't_spatial_area',
    },
    rewrite: (row, remap) => ({
      cover_asset_ref_json: remapJsonReferenceFields(row['cover_asset_ref_json'], remap, {
        assetId: 't_asset',
        assetVersionId: 't_asset_version',
      }),
    }),
  },
  { table: 't_scene_environment_state', references: { scene_id: 't_story_scene' } },
  { table: 't_spatial_anchor', references: { asset_ref: 't_asset' } },
  { table: 't_blocking_preset' },
  ...[
    't_blocking_participant_slot',
    't_blocking_actor_mark',
    't_blocking_movement_path',
    't_blocking_action_axis',
    't_blocking_camera_setup',
    't_blocking_interaction_point',
    't_blocking_impact_point',
  ].map((table) => ({ table, parent: { column: 'preset_id', table: 't_blocking_preset' } })),
];

// ---- Constants ----

/** Manifest file name for Location inventory in backup/export staging */
const LOCATION_MANIFEST_FILE = 'location-inventory.json';

/** Manifest version for forward compatibility */
const LOCATION_MANIFEST_VERSION = '1.0.0';

// ---- Location Inventory Manifest (for Backup/Export/Restore/Import) ----

/** Location inventory manifest for backup/export staging */
export interface LocationInventoryManifest {
  /** Manifest format version */
  readonly version: string;
  /** Source project ID */
  readonly projectId: string;
  /** Timestamp of manifest creation */
  readonly exportedAt: string;
  /** Purpose: BACKUP or EXPORT */
  readonly purpose: 'BACKUP' | 'EXPORT';
  /** Number of locations included */
  readonly locationCount: number;
  /** Number of environment states included */
  readonly environmentStateCount: number;
  /** Number of spatial anchors included */
  readonly spatialAnchorCount: number;
  /** Number of blocking presets included */
  readonly blockingPresetCount: number;
  /** Number of story scene location references */
  readonly sceneLocationRefCount: number;
}

// ---- ID Remap Utility ----

/** Bidirectional ID remap map (old → new) */
export type LocationIdRemapMap = Map<string, string>;

/**
 * Build an ID remap map for a set of old IDs.
 * Each old ID gets a new randomly-generated UUID.
 */
function buildIdRemap(oldIds: readonly string[]): LocationIdRemapMap {
  const remap = new Map<string, string>();
  for (const oldId of oldIds) {
    remap.set(oldId, generateUuid());
  }
  return remap;
}

/** A23 blocking child tables: their rows hang on t_blocking_preset.id through preset_id. */
const BLOCKING_CHILD_TABLES = [
  't_blocking_participant_slot',
  't_blocking_actor_mark',
  't_blocking_movement_path',
  't_blocking_action_axis',
  't_blocking_camera_setup',
  't_blocking_interaction_point',
  't_blocking_impact_point',
] as const;

function tableExists(db: Database.Database, name: string): boolean {
  return (
    db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(name) !==
    undefined
  );
}

/**
 * When a blocking preset gets a new id its children must follow — otherwise they are orphaned
 * (a foreign-key violation) — and they get new ids themselves, so a clone / import-as-copy
 * shares no id with its source. Returns the number of child rows remapped.
 */
function remapBlockingChildren(db: Database.Database, presetRemap: LocationIdRemapMap): number {
  let remapped = 0;
  for (const table of BLOCKING_CHILD_TABLES) {
    if (!tableExists(db, table)) continue;
    for (const [oldPresetId, newPresetId] of presetRemap) {
      const children = db
        .prepare(`SELECT id FROM ${table} WHERE preset_id = ?`)
        .all(oldPresetId) as Array<{ id: string }>;
      for (const child of children) {
        db.prepare(`UPDATE ${table} SET id = ?, preset_id = ? WHERE id = ?`).run(
          generateUuid(),
          newPresetId,
          child.id,
        );
        remapped++;
      }
    }
  }
  return remapped;
}

/**
 * Location → Asset bindings (domain LOCATION) name the Location by id, so they follow the
 * Location's new id. The Asset contributor owns t_asset_reference but only knows WORLD_MAP ids.
 */
function remapLocationAssetReferences(
  db: Database.Database,
  locationRemap: LocationIdRemapMap,
): number {
  if (!tableExists(db, 't_asset_reference')) return 0;
  let remapped = 0;
  for (const [oldLocationId, newLocationId] of locationRemap) {
    remapped += db
      .prepare(
        `UPDATE t_asset_reference SET target_id = ? WHERE domain_type = 'LOCATION' AND target_type = 'LOCATION' AND target_id = ?`,
      )
      .run(newLocationId, oldLocationId).changes;
  }
  return remapped;
}

/**
 * Location-domain tables that this contributor is responsible for.
 * Used to scope FK integrity checks to only location-related violations.
 */
const LOCATION_DOMAIN_TABLES = new Set([
  't_location',
  't_scene_environment_state',
  't_spatial_anchor',
  't_blocking_preset',
]);

/**
 * Verify foreign key integrity after ID remap.
 * Runs PRAGMA foreign_key_check and filters to location-domain violations only.
 * Must be called AFTER PRAGMA foreign_keys = ON has been restored.
 *
 * We scope to location-domain violations because:
 * - Location contributor only remaps location tables + t_story_scene.location_id
 * - Cross-domain FK violations (e.g., t_story_scene.project_id → t_project)
 *   are the responsibility of their respective contributors (Story, Asset, etc.)
 * - In the full pipeline, all contributors run in sequence and each verifies
 *   their own domain's FK integrity
 *
 * @param db - Target database connection
 * @param context - Description of the operation (for error messages)
 * @throws Error if location-domain FK violations are detected
 */
export function verifyLocationForeignKeyIntegrity(db: Database.Database, context: string): void {
  const allViolations = db.prepare('PRAGMA foreign_key_check').all() as Array<
    Record<string, unknown>
  >;

  // Filter to only location-domain FK violations:
  // 1. Violations IN location tables (child side)
  // 2. Violations REFERENCING t_location (parent side, includes cross-domain t_story_scene.location_id)
  const locationViolations = allViolations.filter((v) => {
    const table = String(v['table'] ?? '');
    const parent = String(v['parent'] ?? '');
    return LOCATION_DOMAIN_TABLES.has(table) || parent === 't_location';
  });

  if (locationViolations.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const first = locationViolations[0]!;
    throw new Error(
      `FK integrity check failed after ${context}: ${locationViolations.length} violation(s) found. ` +
        `First violation: table=${first['table'] ?? 'unknown'}, rowid=${first['rowid'] ?? 'unknown'}, parent=${first['parent'] ?? 'unknown'}`,
    );
  }
}

// ============================================================
// A34: LocationCloneContributor
// ============================================================

/**
 * Location Clone Contributor
 *
 * During project duplication, the entire project.db is copied verbatim.
 * This contributor:
 * 1. contributeClone: No cleanup needed (locations have no soft-delete state)
 * 2. remapProjectReferences: Remap projectIds, generate new UUIDs for all
 *    location entities, and update t_story_scene.location_id cross-reference
 * 3. validateClone: Verify location data integrity in the cloned project
 */
export class LocationCloneContributor implements ProjectCloneContributor {
  readonly remapTables = LOCATION_REMAP_TABLES;
  readonly name = 'location-clone';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeClone(
    _sourceProjectId: string,
    _sourceRoot: string,
    _targetProjectId: string,
    _targetRoot: string,
    _targetDb: Database.Database,
  ): Promise<void> {
    // No cleanup needed — locations don't have soft-delete or recycled state
    this.logger?.debug('locationClone.contributeClone.noop');
  }

  async remapProjectReferences(
    sourceProjectId: string,
    targetProjectId: string,
    targetDb: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): Promise<void> {
    if (remap) {
      remapOwnedProjectEntities(targetDb, remap, this.remapTables);
      return;
    }
    this.logger?.debug('locationClone.remapProjectReferences.start', {
      sourceProjectId,
      targetProjectId,
    });

    // 1. Remap projectId in all location tables
    this.remapProjectIdInTables(targetDb, sourceProjectId, targetProjectId);

    // 2. Generate new UUIDs for all location entities to ensure independence
    this.remapAllEntityIds(targetDb, targetProjectId);

    // 3. Verify FK integrity after remap (must be 0 violations)
    verifyLocationForeignKeyIntegrity(targetDb, 'locationClone.remapAllEntityIds');

    this.logger?.debug('locationClone.remapProjectReferences.done', {
      sourceProjectId,
      targetProjectId,
    });
  }

  async validateClone(
    targetProjectId: string,
    _targetRoot: string,
    targetDb: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('locationClone.validateClone.start', { targetProjectId });

    try {
      // 1. Verify location records exist
      const locationCount = targetDb
        .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
        .get(targetProjectId) as { count: number };

      // 2. Verify no orphan environment states (env state without a location)
      const orphanEnvStates = targetDb
        .prepare(
          `SELECT COUNT(*) as count FROM t_scene_environment_state WHERE project_id = ? AND location_id NOT IN (SELECT id FROM t_location)`,
        )
        .get(targetProjectId) as { count: number };

      if (orphanEnvStates.count > 0) {
        this.logger?.warn('locationClone.validate.orphanEnvStates', {
          count: orphanEnvStates.count,
        });
      }

      // 3. Verify no orphan spatial anchors (anchor without a location)
      const orphanAnchors = targetDb
        .prepare(
          `SELECT COUNT(*) as count FROM t_spatial_anchor WHERE project_id = ? AND location_id NOT IN (SELECT id FROM t_location)`,
        )
        .get(targetProjectId) as { count: number };

      if (orphanAnchors.count > 0) {
        this.logger?.warn('locationClone.validate.orphanAnchors', { count: orphanAnchors.count });
      }

      // 4. Verify no orphan blocking presets (preset without a location)
      const orphanPresets = targetDb
        .prepare(
          `SELECT COUNT(*) as count FROM t_blocking_preset WHERE project_id = ? AND location_id NOT IN (SELECT id FROM t_location)`,
        )
        .get(targetProjectId) as { count: number };

      if (orphanPresets.count > 0) {
        this.logger?.warn('locationClone.validate.orphanPresets', { count: orphanPresets.count });
      }

      this.logger?.debug('locationClone.validateClone.done', {
        targetProjectId,
        locationCount: locationCount.count,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('locationClone.validateClone.failed', {
        targetProjectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private remapProjectIdInTables(
    db: Database.Database,
    sourceProjectId: string,
    targetProjectId: string,
  ): void {
    const tables = [
      't_location',
      't_scene_environment_state',
      't_spatial_anchor',
      't_blocking_preset',
    ];

    for (const table of tables) {
      const result = db
        .prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`)
        .run(targetProjectId, sourceProjectId);
      this.logger?.debug('locationClone.remapProjectId', { table, changes: result.changes });
    }
  }

  private remapAllEntityIds(db: Database.Database, projectId: string): void {
    // Disable FK checks during remap
    db.prepare('PRAGMA foreign_keys = OFF').run();

    try {
      // 1. Collect all entity IDs
      const locations = db
        .prepare(`SELECT id FROM t_location WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const envStates = db
        .prepare(`SELECT id FROM t_scene_environment_state WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const anchors = db
        .prepare(`SELECT id FROM t_spatial_anchor WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const presets = db
        .prepare(`SELECT id FROM t_blocking_preset WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;

      // 2. Build ID remap maps
      const locationRemap = buildIdRemap(locations.map((l) => l.id));
      const envStateRemap = buildIdRemap(envStates.map((e) => e.id));
      const anchorRemap = buildIdRemap(anchors.map((a) => a.id));
      const presetRemap = buildIdRemap(presets.map((p) => p.id));

      // 3. Update blocking presets (leaf entities — depend on location_id)
      for (const [oldId, newId] of presetRemap) {
        const row = db
          .prepare(`SELECT location_id FROM t_blocking_preset WHERE id = ?`)
          .get(oldId) as { location_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_blocking_preset SET id = ?, location_id = ? WHERE id = ?`).run(
            newId,
            locationRemap.get(row.location_id) ?? row.location_id,
            oldId,
          );
        }
      }

      // 3b. Blocking children follow their preset (new preset id, new child ids)
      remapBlockingChildren(db, presetRemap);

      // 4. Update spatial anchors (depend on location_id)
      for (const [oldId, newId] of anchorRemap) {
        const row = db
          .prepare(`SELECT location_id FROM t_spatial_anchor WHERE id = ?`)
          .get(oldId) as { location_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_spatial_anchor SET id = ?, location_id = ? WHERE id = ?`).run(
            newId,
            locationRemap.get(row.location_id) ?? row.location_id,
            oldId,
          );
        }
      }

      // 5. Update environment states (depend on location_id)
      for (const [oldId, newId] of envStateRemap) {
        const row = db
          .prepare(`SELECT location_id FROM t_scene_environment_state WHERE id = ?`)
          .get(oldId) as { location_id: string } | undefined;
        if (row) {
          db.prepare(
            `UPDATE t_scene_environment_state SET id = ?, location_id = ? WHERE id = ?`,
          ).run(newId, locationRemap.get(row.location_id) ?? row.location_id, oldId);
        }
      }

      // 6. Update locations (parent entity — no FK within location domain)
      for (const [oldId, newId] of locationRemap) {
        db.prepare(`UPDATE t_location SET id = ? WHERE id = ?`).run(newId, oldId);
      }

      // 6b. Update cross-domain reference: t_asset_reference.target_id for Location asset bindings
      remapLocationAssetReferences(db, locationRemap);

      // 7. Update cross-domain reference: t_story_scene.location_id
      //    Story contributor runs before Location contributor and does NOT
      //    remap location_id. We handle it here since we own the location ID remap.
      for (const [oldLocationId, newLocationId] of locationRemap) {
        const result = db
          .prepare(`UPDATE t_story_scene SET location_id = ? WHERE location_id = ?`)
          .run(newLocationId, oldLocationId);
        if (result.changes > 0) {
          this.logger?.debug('locationClone.remapSceneLocationRef', {
            oldLocationId,
            newLocationId,
            scenesUpdated: result.changes,
          });
        }
      }

      // 8. Update cross-domain reference: t_place.location_id (B09 Place/Landmark)
      //    Asset contributor does NOT remap location_id. We handle it here
      //    since we own the location ID remap, same pattern as t_story_scene.
      //    NOTE: t_place may not exist if B09 migration hasn't been applied yet.
      const hasPlaceTable =
        db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='t_place'").get() !==
        undefined;
      if (hasPlaceTable) {
        for (const [oldLocationId, newLocationId] of locationRemap) {
          const result = db
            .prepare(`UPDATE t_place SET location_id = ? WHERE location_id = ?`)
            .run(newLocationId, oldLocationId);
          if (result.changes > 0) {
            this.logger?.debug('locationClone.remapPlaceLocationRef', {
              oldLocationId,
              newLocationId,
              placesUpdated: result.changes,
            });
          }
        }
      }

      this.logger?.debug('locationClone.remapAllEntityIds', {
        locations: locationRemap.size,
        envStates: envStateRemap.size,
        anchors: anchorRemap.size,
        presets: presetRemap.size,
      });
    } finally {
      // Re-enable foreign key checks
      db.prepare('PRAGMA foreign_keys = ON').run();
    }
  }
}

// ============================================================
// A34: LocationBackupContributor
// ============================================================

/**
 * Location Backup Contributor
 *
 * During project backup, the DB is already copied by the backup service.
 * This contributor:
 * 1. contributeBackup: Create a location-inventory.json manifest in staging
 *    for verification during restore.
 * 2. validateBackup: Verify the manifest was created and is valid.
 */
export class LocationBackupContributor implements ProjectBackupContributor {
  readonly name = 'location-backup';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeBackup(
    projectId: string,
    _projectRoot: string,
    stagingDir: string,
    db: Database.Database,
  ): Promise<void> {
    this.logger?.debug('locationBackup.contributeBackup.start', { projectId });

    // Build location inventory manifest from DB
    const manifest = this.buildInventoryManifest(db, projectId, 'BACKUP');

    // Write manifest to staging directory
    const manifestPath = join(stagingDir, LOCATION_MANIFEST_FILE);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

    this.logger?.debug('locationBackup.contributeBackup.done', {
      projectId,
      locationCount: manifest.locationCount,
      manifestPath,
    });
  }

  async validateBackup(_projectId: string, stagingDir: string): Promise<boolean> {
    this.logger?.debug('locationBackup.validateBackup.start', { stagingDir });

    try {
      const manifestPath = join(stagingDir, LOCATION_MANIFEST_FILE);
      if (!existsSync(manifestPath)) {
        this.logger?.warn('locationBackup.validate.manifestMissing', { manifestPath });
        return false;
      }

      const content = readFileSync(manifestPath, 'utf-8');
      const manifest = JSON.parse(content) as LocationInventoryManifest;

      if (manifest.version !== LOCATION_MANIFEST_VERSION) {
        this.logger?.warn('locationBackup.validate.versionMismatch', {
          expected: LOCATION_MANIFEST_VERSION,
          actual: manifest.version,
        });
      }

      this.logger?.debug('locationBackup.validateBackup.done', {
        locationCount: manifest.locationCount,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('locationBackup.validateBackup.failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private buildInventoryManifest(
    db: Database.Database,
    projectId: string,
    purpose: 'BACKUP' | 'EXPORT',
  ): LocationInventoryManifest {
    const locationCount = (
      db
        .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
        .get(projectId) as { count: number }
    ).count;
    const environmentStateCount = (
      db
        .prepare(`SELECT COUNT(*) as count FROM t_scene_environment_state WHERE project_id = ?`)
        .get(projectId) as { count: number }
    ).count;
    const spatialAnchorCount = (
      db
        .prepare(`SELECT COUNT(*) as count FROM t_spatial_anchor WHERE project_id = ?`)
        .get(projectId) as { count: number }
    ).count;
    const blockingPresetCount = (
      db
        .prepare(`SELECT COUNT(*) as count FROM t_blocking_preset WHERE project_id = ?`)
        .get(projectId) as { count: number }
    ).count;
    const sceneLocationRefCount = (
      db
        .prepare(
          `SELECT COUNT(*) as count FROM t_story_scene WHERE project_id = ? AND location_id IS NOT NULL`,
        )
        .get(projectId) as { count: number }
    ).count;

    return {
      version: LOCATION_MANIFEST_VERSION,
      projectId,
      exportedAt: nowIso(),
      purpose,
      locationCount,
      environmentStateCount,
      spatialAnchorCount,
      blockingPresetCount,
      sceneLocationRefCount,
    };
  }
}

// ============================================================
// A34: LocationRestoreContributor
// ============================================================

/**
 * Location Restore Contributor
 *
 * During project restore, the DB is already restored by the restore service.
 * This contributor:
 * 1. contributeRestore: Validate Location data integrity after restore
 * 2. validateRestore: Verify FK integrity and data completeness
 */
export class LocationRestoreContributor implements ProjectRestoreContributor {
  readonly name = 'location-restore';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeRestore(
    projectId: string,
    _projectRoot: string,
    _stagingDir: string,
    db: Database.Database,
  ): Promise<void> {
    this.logger?.debug('locationRestore.contributeRestore.start', { projectId });

    // Verify location data exists after restore
    const locationCount = db
      .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
      .get(projectId) as { count: number };

    this.logger?.debug('locationRestore.contributeRestore.done', {
      projectId,
      locationCount: locationCount.count,
    });
  }

  async validateRestore(
    projectId: string,
    _projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('locationRestore.validateRestore.start', { projectId });

    try {
      // Verify FK integrity
      verifyLocationForeignKeyIntegrity(db, 'locationRestore.validateRestore');

      // Verify no orphan environment states
      const orphanEnvStates = db
        .prepare(
          `SELECT COUNT(*) as count FROM t_scene_environment_state WHERE project_id = ? AND location_id NOT IN (SELECT id FROM t_location)`,
        )
        .get(projectId) as { count: number };

      if (orphanEnvStates.count > 0) {
        this.logger?.warn('locationRestore.validate.orphanEnvStates', {
          count: orphanEnvStates.count,
        });
      }

      this.logger?.debug('locationRestore.validateRestore.done', { projectId });
      return true;
    } catch (error: unknown) {
      this.logger?.error('locationRestore.validateRestore.failed', {
        projectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }
}

// ============================================================
// A34: LocationExportContributor
// ============================================================

/**
 * Location Export Contributor
 *
 * During project export, the DB is already copied by the export service.
 * This contributor:
 * 1. contributeExport: Create a location-inventory.json manifest in staging
 *    for verification during import.
 * 2. validateExport: Verify the manifest was created and is valid.
 */
export class LocationExportContributor implements ProjectExportContributor {
  readonly name = 'location-export';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeExport(
    projectId: string,
    _projectRoot: string,
    stagingDir: string,
  ): Promise<void> {
    this.logger?.debug('locationExport.contributeExport.start', { projectId });

    // Open the project DB to read location data
    const { DatabaseClient, DATABASE_SCOPES } = await import('@hairuibo/database');
    const client = new DatabaseClient({
      scope: DATABASE_SCOPES.PROJECT,
      directoryPath: stagingDir,
      readonly: true,
      logger: this.logger,
    });
    client.connect();
    const db = client.getDb();

    try {
      // Build location inventory manifest from DB
      const manifest = this.buildInventoryManifest(db, projectId, 'EXPORT');

      // Write manifest to staging directory
      const manifestPath = join(stagingDir, LOCATION_MANIFEST_FILE);
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

      this.logger?.debug('locationExport.contributeExport.done', {
        projectId,
        locationCount: manifest.locationCount,
        manifestPath,
      });
    } finally {
      client.disconnect();
    }
  }

  async validateExport(_projectId: string, stagingDir: string): Promise<boolean> {
    this.logger?.debug('locationExport.validateExport.start', { stagingDir });

    try {
      const manifestPath = join(stagingDir, LOCATION_MANIFEST_FILE);
      if (!existsSync(manifestPath)) {
        this.logger?.warn('locationExport.validate.manifestMissing', { manifestPath });
        return false;
      }

      this.logger?.debug('locationExport.validateExport.done', { stagingDir });
      return true;
    } catch (error: unknown) {
      this.logger?.error('locationExport.validateExport.failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private buildInventoryManifest(
    db: Database.Database,
    projectId: string,
    purpose: 'BACKUP' | 'EXPORT',
  ): LocationInventoryManifest {
    const locationCount = (
      db
        .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
        .get(projectId) as { count: number }
    ).count;
    const environmentStateCount = (
      db
        .prepare(`SELECT COUNT(*) as count FROM t_scene_environment_state WHERE project_id = ?`)
        .get(projectId) as { count: number }
    ).count;
    const spatialAnchorCount = (
      db
        .prepare(`SELECT COUNT(*) as count FROM t_spatial_anchor WHERE project_id = ?`)
        .get(projectId) as { count: number }
    ).count;
    const blockingPresetCount = (
      db
        .prepare(`SELECT COUNT(*) as count FROM t_blocking_preset WHERE project_id = ?`)
        .get(projectId) as { count: number }
    ).count;
    const sceneLocationRefCount = (
      db
        .prepare(
          `SELECT COUNT(*) as count FROM t_story_scene WHERE project_id = ? AND location_id IS NOT NULL`,
        )
        .get(projectId) as { count: number }
    ).count;

    return {
      version: LOCATION_MANIFEST_VERSION,
      projectId,
      exportedAt: nowIso(),
      purpose,
      locationCount,
      environmentStateCount,
      spatialAnchorCount,
      blockingPresetCount,
      sceneLocationRefCount,
    };
  }
}

// ============================================================
// A34: LocationImportContributor
// ============================================================

/**
 * Location Import Contributor
 *
 * During project import, the DB is already extracted and the project record
 * has been remapped to a new UUID. This contributor:
 * 1. contributeImport: Remap all location entity IDs and project references,
 *    including t_story_scene.location_id cross-reference
 * 2. validateImport: Verify FK integrity and data completeness
 */
export class LocationImportContributor implements ProjectImportContributor {
  readonly remapTables = LOCATION_REMAP_TABLES;
  readonly name = 'location-import';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeImport(
    originalProjectId: string,
    newProjectId: string,
    _projectRoot: string,
    db: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): Promise<void> {
    if (remap) {
      remapOwnedProjectEntities(db, remap, this.remapTables);
      return;
    }
    this.logger?.debug('locationImport.contributeImport.start', {
      originalProjectId,
      newProjectId,
    });

    // 1. Remap projectId in all location tables
    const tables = [
      't_location',
      't_scene_environment_state',
      't_spatial_anchor',
      't_blocking_preset',
    ];

    for (const table of tables) {
      const result = db
        .prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`)
        .run(newProjectId, originalProjectId);
      this.logger?.debug('locationImport.remapProjectId', { table, changes: result.changes });
    }

    // 2. Generate new UUIDs for all location entities
    this.remapAllEntityIds(db, newProjectId);

    // 3. Verify FK integrity after remap
    verifyLocationForeignKeyIntegrity(db, 'locationImport.remapAllEntityIds');

    this.logger?.debug('locationImport.contributeImport.done', {
      originalProjectId,
      newProjectId,
    });
  }

  async validateImport(
    newProjectId: string,
    _projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('locationImport.validateImport.start', { newProjectId });

    try {
      // Verify FK integrity
      verifyLocationForeignKeyIntegrity(db, 'locationImport.validateImport');

      // Verify location records exist
      const locationCount = db
        .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
        .get(newProjectId) as { count: number };

      this.logger?.debug('locationImport.validateImport.done', {
        newProjectId,
        locationCount: locationCount.count,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('locationImport.validateImport.failed', {
        newProjectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private remapAllEntityIds(db: Database.Database, projectId: string): void {
    // Disable FK checks during remap
    db.prepare('PRAGMA foreign_keys = OFF').run();

    try {
      // Collect all entity IDs
      const locations = db
        .prepare(`SELECT id FROM t_location WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const envStates = db
        .prepare(`SELECT id FROM t_scene_environment_state WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const anchors = db
        .prepare(`SELECT id FROM t_spatial_anchor WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const presets = db
        .prepare(`SELECT id FROM t_blocking_preset WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;

      // Build ID remap maps
      const locationRemap = buildIdRemap(locations.map((l) => l.id));
      const envStateRemap = buildIdRemap(envStates.map((e) => e.id));
      const anchorRemap = buildIdRemap(anchors.map((a) => a.id));
      const presetRemap = buildIdRemap(presets.map((p) => p.id));

      // Update blocking presets (leaf entities first)
      for (const [oldId, newId] of presetRemap) {
        const row = db
          .prepare(`SELECT location_id FROM t_blocking_preset WHERE id = ?`)
          .get(oldId) as { location_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_blocking_preset SET id = ?, location_id = ? WHERE id = ?`).run(
            newId,
            locationRemap.get(row.location_id) ?? row.location_id,
            oldId,
          );
        }
      }

      // Blocking children follow their preset (new preset id, new child ids)
      remapBlockingChildren(db, presetRemap);

      // Update spatial anchors
      for (const [oldId, newId] of anchorRemap) {
        const row = db
          .prepare(`SELECT location_id FROM t_spatial_anchor WHERE id = ?`)
          .get(oldId) as { location_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_spatial_anchor SET id = ?, location_id = ? WHERE id = ?`).run(
            newId,
            locationRemap.get(row.location_id) ?? row.location_id,
            oldId,
          );
        }
      }

      // Update environment states
      for (const [oldId, newId] of envStateRemap) {
        const row = db
          .prepare(`SELECT location_id FROM t_scene_environment_state WHERE id = ?`)
          .get(oldId) as { location_id: string } | undefined;
        if (row) {
          db.prepare(
            `UPDATE t_scene_environment_state SET id = ?, location_id = ? WHERE id = ?`,
          ).run(newId, locationRemap.get(row.location_id) ?? row.location_id, oldId);
        }
      }

      // Update locations (parent entity)
      for (const [oldId, newId] of locationRemap) {
        db.prepare(`UPDATE t_location SET id = ? WHERE id = ?`).run(newId, oldId);
      }

      // Update cross-domain reference: t_asset_reference.target_id for Location asset bindings
      remapLocationAssetReferences(db, locationRemap);

      // Update cross-domain reference: t_story_scene.location_id
      for (const [oldLocationId, newLocationId] of locationRemap) {
        const result = db
          .prepare(`UPDATE t_story_scene SET location_id = ? WHERE location_id = ?`)
          .run(newLocationId, oldLocationId);
        if (result.changes > 0) {
          this.logger?.debug('locationImport.remapSceneLocationRef', {
            oldLocationId,
            newLocationId,
            scenesUpdated: result.changes,
          });
        }
      }

      // Update cross-domain reference: t_place.location_id (B09 Place/Landmark)
      //    Asset contributor does NOT remap location_id. We handle it here
      //    since we own the location ID remap, same pattern as t_story_scene.
      //    NOTE: t_place may not exist if B09 migration hasn't been applied yet.
      const hasPlaceTable =
        db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='t_place'").get() !==
        undefined;
      if (hasPlaceTable) {
        for (const [oldLocationId, newLocationId] of locationRemap) {
          const result = db
            .prepare(`UPDATE t_place SET location_id = ? WHERE location_id = ?`)
            .run(newLocationId, oldLocationId);
          if (result.changes > 0) {
            this.logger?.debug('locationImport.remapPlaceLocationRef', {
              oldLocationId,
              newLocationId,
              placesUpdated: result.changes,
            });
          }
        }
      }

      this.logger?.debug('locationImport.remapAllEntityIds', {
        locations: locationRemap.size,
        envStates: envStateRemap.size,
        anchors: anchorRemap.size,
        presets: presetRemap.size,
      });
    } finally {
      // Re-enable foreign key checks
      db.prepare('PRAGMA foreign_keys = ON').run();
    }
  }
}

// ============================================================
// Registration Helper
// ============================================================

/**
 * Register all Location Lifecycle Contributors with project-core services.
 *
 * Call this in the desktop main process during app startup.
 *
 * @example
 * ```typescript
 * import { registerLocationContributors } from '@hairuibo/location-core';
 * import { ProjectDuplicateService, ProjectBackupService, ... } from '@hairuibo/project-core';
 *
 * const duplicateService = new ProjectDuplicateService(logger);
 * const backupService = new ProjectBackupService(logger);
 * // ...
 *
 * registerLocationContributors(
 *   duplicateService, backupService, restoreService, exportService, importService,
 *   logger,
 * );
 * ```
 */
export function registerLocationContributors(
  duplicateService: { registerCloneContributor(c: ProjectCloneContributor): void },
  backupService: { registerBackupContributor(c: ProjectBackupContributor): void },
  restoreService: { registerRestoreContributor(c: ProjectRestoreContributor): void },
  exportService: { registerExportContributor(c: ProjectExportContributor): void },
  importService: { registerImportContributor(c: ProjectImportContributor): void },
  logger?: ILogger,
): void {
  duplicateService.registerCloneContributor(new LocationCloneContributor(logger));
  backupService.registerBackupContributor(new LocationBackupContributor(logger));
  restoreService.registerRestoreContributor(new LocationRestoreContributor(logger));
  exportService.registerExportContributor(new LocationExportContributor(logger));
  importService.registerImportContributor(new LocationImportContributor(logger));

  logger?.info('locationLifecycle.contributorsRegistered');
}
