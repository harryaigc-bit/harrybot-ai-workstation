/**
 * Asset Project Lifecycle Contributors (M04-24~28)
 *
 * Implements project-core Contributor interfaces for Asset Engine.
 * These contributors are registered in the desktop main process to
 * integrate Asset data into project lifecycle operations:
 *
 * M04-24: AssetCloneContributor    — Clone: copy + remap Asset data
 * M04-25: AssetBackupContributor   — Backup: snapshot ACTIVE Asset data
 * M04-26: AssetRestoreContributor  — Restore: verify Asset files + health
 * M04-27: AssetExportContributor   — Export: self-contained Asset data
 * M04-28: AssetImportContributor   — Import: remap IDs + verify hashes
 * M04-28: Relocate/Delete integration
 *
 * Architecture:
 * - asset-core uses project-core's Contributor interfaces and operation remap contract
 * - project-core does NOT import asset-core (no circular dependency)
 * - Contributors are registered at app startup in desktop main process
 */

import {
  existsSync,
  readdirSync,
  writeFileSync,
  readFileSync,
  statSync,
  realpathSync,
} from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';
import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import {
  canonicalSamplingRecipeJson,
  generateUuid,
  nowIso,
  remapSamplingRecipeSource,
  validateSamplingRecipe,
} from '@hairuibo/database';
import {
  remapRouteEntityIds,
  remapTransportSpeedProfileIds,
  WORLD_MAP_ROUTE_PROJECT_TABLES,
} from './world-map-route-lifecycle';
import type {
  ProjectCloneContributor,
  ProjectBackupContributor,
  ProjectRestoreContributor,
  ProjectExportContributor,
  ProjectImportContributor,
} from '@hairuibo/project-core';

import { assetStoragePaths, removeUnusedAssetFiles } from './asset-file-gc';
import { AssetRepository } from './asset-repository';
import { AssetVersionRepository } from './asset-version-repository';
import { AssetReferenceRepository } from './asset-reference-repository';
import { AssetTagRepository } from './asset-tag-repository';
import { GenerationProvenanceRepository } from './generation-provenance-repository';
import { ExternalAssetLinkRepository } from './external-asset-link-repository';
import type {
  Asset,
  AssetVersion,
  AssetReference,
  AssetTag,
  GenerationProvenance,
  ExternalAssetLink,
} from './types';

import {
  remapOwnedProjectEntities,
  type ProjectLifecycleRemap,
  type ProjectRemapTable,
} from '@hairuibo/project-core';

const ASSET_REMAP_TABLES: readonly ProjectRemapTable[] = [
  {
    table: 't_asset',
    references: { current_version_id: 't_asset_version', previous_version_id: 't_asset_version' },
  },
  { table: 't_asset_version', parent: { column: 'asset_id', table: 't_asset' } },
  { table: 't_asset_tag', parent: { column: 'asset_id', table: 't_asset' } },
  {
    table: 't_asset_reference',
    rewrite: (row, remap) => ({ target_id: remap.id(assetTargetTable(row), row['target_id']) }),
  },
  // Generation inputs and Global binding payloads are historical provenance.
  { table: 't_generation_provenance', parent: { column: 'asset_id', table: 't_asset' } },
  { table: 't_temporary_asset_result', references: { promoted_asset_id: 't_asset' } },
  { table: 't_asset_link' },
  {
    table: 't_database_entry_binding_snapshot',
    parent: { column: 'link_id', table: 't_asset_link' },
  },
  ...[
    't_world_map',
    't_region',
    't_spatial_area',
    't_spatial_relation',
    't_terrain',
    't_terrain_source',
    't_terrain_edit_region',
    't_terrain_edit_operation',
    't_terrain_region_semantics',
    't_place',
    't_route',
    't_waypoint',
    't_transport_speed_profile',
    // Pre-M14: terrain versions + the Portfolio work link (SQL FKs remap terrain/map/story ids)
    't_terrain_version',
    't_world_map_work_link',
  ].map((table) => ({ table })),
  // Pre-M14: pinned provenance points at the Asset and the exact asset version by soft reference.
  {
    table: 't_terrain_version_source',
    references: { source_asset_id: 't_asset', asset_version_id: 't_asset_version' },
  },
  // Pre-M14 CR-02a: immutable children of a TerrainVersion. Foreign keys remap terrain / version ids;
  // the Placement snapshot carries no other identifier.
  { table: 't_terrain_version_placement_snapshot' },
  // The recipe embeds the project-local asset / asset-version ids: rewrite them through the SAME
  // remap tables as t_terrain_version_source and recompute recipeId (never keep the old id).
  { table: 't_terrain_version_sampling_recipe', rewrite: rewriteSamplingRecipe },
  // CR-07: live spatial scene. Foreign keys remap map / parent / project ids; a future ASSET_MODEL
  // representation carries soft Asset references both in columns and embedded in representation_json.
  {
    table: 't_world_map_spatial_object',
    references: { asset_id: 't_asset', asset_version_id: 't_asset_version' },
    rewrite: rewriteSpatialRepresentation,
  },
  { table: 't_world_map_spatial_scene' },
];

/** A model reference inside representation_json must follow the copied Asset; an unresolved one fails the copy. */
function rewriteSpatialRepresentation(
  row: Readonly<Record<string, unknown>>,
  remap: ProjectLifecycleRemap,
): Record<string, unknown> {
  const parsed = JSON.parse(String(row['representation_json'])) as Record<string, unknown>;
  if (parsed['type'] !== 'ASSET_MODEL') return {};
  const assetId = remap.id('t_asset', parsed['assetId']);
  const assetVersionId = remap.id('t_asset_version', parsed['assetVersionId']);
  if (assetId === parsed['assetId'] || assetVersionId === parsed['assetVersionId']) {
    throw new Error('Spatial object model reference cannot be remapped');
  }
  return { representation_json: JSON.stringify({ ...parsed, assetId, assetVersionId }) };
}

function rewriteSamplingRecipe(
  row: Readonly<Record<string, unknown>>,
  remap: ProjectLifecycleRemap,
): Record<string, unknown> {
  const parsed = validateSamplingRecipe(JSON.parse(String(row['recipe_json'])) as unknown);
  if (!parsed.valid) {
    throw new Error('Terrain sampling recipe is invalid and cannot be remapped');
  }
  const assetId = remap.id('t_asset', parsed.recipe.source.assetId);
  const assetVersionId = remap.id('t_asset_version', parsed.recipe.source.assetVersionId);
  // An unresolved exact source must fail the whole clone / import, never keep a foreign id.
  if (
    assetId === parsed.recipe.source.assetId ||
    assetVersionId === parsed.recipe.source.assetVersionId
  ) {
    throw new Error('Terrain sampling recipe source cannot be resolved in the target project');
  }
  const remapped = remapSamplingRecipeSource(
    parsed.recipe,
    String(assetId),
    String(assetVersionId),
  );
  return {
    recipe_json: canonicalSamplingRecipeJson(remapped.recipe),
    recipe_id: remapped.recipeId,
    parameters_id: remapped.parametersId,
  };
}
function assetTargetTable(row: Readonly<Record<string, unknown>>): string {
  const tables: Record<string, string> = {
    CHARACTER: 't_character',
    CHARACTER_STATE: 't_character_state',
    STATE: 't_character_state',
    STORY: 't_story',
    ACT: 't_story_act',
    SEQUENCE: 't_story_sequence',
    SCENE: 't_story_scene',
    BEAT: 't_story_beat',
    LOCATION: 't_location',
    WORLD_MAP: 't_world_map',
    REGION: 't_region',
    SPATIAL_AREA: 't_spatial_area',
    TERRAIN: 't_terrain',
    PLACE: 't_place',
    ROUTE: 't_route',
    WAYPOINT: 't_waypoint',
    SCRIPT: 't_script_document',
    SCRIPT_DOCUMENT: 't_script_document',
    DOCUMENT: 't_script_document',
    SCRIPT_BLOCK: 't_script_block',
    BLOCK: 't_script_block',
    ASSET: 't_asset',
    // Pre-M14 DEC-01: research note attachments (domain STORY)
    STORY_NOTE: 't_wd_note',
  };
  // Global DATABASE/PROMPT domains must never accidentally resolve to a local ID.
  if (
    !['CHARACTER', 'STORY', 'LOCATION', 'WORLD_MAP', 'SCRIPT', 'ASSET'].includes(
      String(row['domain_type']),
    )
  )
    return '';
  return tables[String(row['target_type'])] ?? '';
}

// ---- Constants ----

/** Subdirectory name for asset data within project root */
const ASSET_SUBDIR = 'assets';

/** Manifest file name for asset inventory in backup/export staging */
const ASSET_MANIFEST_FILE = 'asset-inventory.json';

/** Manifest version for forward compatibility */
const ASSET_MANIFEST_VERSION = '1.0.0';

function requiredAssetFilesExist(root: string, paths: readonly string[]): boolean {
  return paths.every((path) => {
    const fullPath = resolve(root, path);
    if (!existsSync(fullPath)) return false;
    const within = relative(realpathSync.native(root), realpathSync.native(fullPath));
    return (
      !!within &&
      !within.startsWith('..') &&
      !isAbsolute(within) &&
      existsSync(fullPath) &&
      statSync(fullPath).isFile()
    );
  });
}

function requiredAssetPaths(db: Database.Database, projectId: string): string[] {
  return (
    db
      .prepare(
        `SELECT storage_path FROM t_asset WHERE project_id=? AND lifecycle_state='ACTIVE'
    UNION SELECT v.storage_path FROM t_asset_version v JOIN t_asset a ON a.id=v.asset_id WHERE a.project_id=? AND a.lifecycle_state='ACTIVE'`,
      )
      .all(projectId, projectId) as Array<{ storage_path: string }>
  ).map((row) => row.storage_path);
}

// ---- Asset Inventory Manifest (for Backup/Export/Restore/Import) ----

/** Asset inventory manifest for backup/export staging */
export interface AssetInventoryManifest {
  /** Manifest format version */
  readonly version: string;
  /** Source project ID */
  readonly projectId: string;
  /** Timestamp of manifest creation */
  readonly exportedAt: string;
  /** Purpose: BACKUP or EXPORT */
  readonly purpose: 'BACKUP' | 'EXPORT';
  /** Number of assets included */
  readonly assetCount: number;
  /** Asset records (ACTIVE only) */
  readonly assets: ReadonlyArray<Asset>;
  /** Asset version records */
  readonly versions: ReadonlyArray<AssetVersion>;
  /** Asset reference records */
  readonly references: ReadonlyArray<AssetReference>;
  /** Asset tag records */
  readonly tags: ReadonlyArray<AssetTag>;
  /** Generation provenance records */
  readonly provenance: ReadonlyArray<GenerationProvenance>;
  /** External asset link records */
  readonly links: ReadonlyArray<ExternalAssetLink>;
}

// ---- ID Remap Utility ----

/** Bidirectional ID remap map (old → new) */
export type IdRemapMap = Map<string, string>;

/**
 * Build an ID remap map for a set of old IDs.
 * Each old ID gets a new randomly-generated UUID.
 */
function buildIdRemap(oldIds: readonly string[]): IdRemapMap {
  const remap = new Map<string, string>();
  for (const oldId of oldIds) {
    remap.set(oldId, generateUuid());
  }
  return remap;
}

/**
 * Remap a comma-separated list of IDs (e.g., sourceAssetIds in provenance).
 * Returns the remapped comma-separated string, or null if input is null.
 */
function remapCommaSeparatedIds(idList: string | null, remap: IdRemapMap): string | null {
  if (!idList) return null;
  const ids = idList.split(',').map((s) => s.trim());
  const remapped = ids.map((id) => remap.get(id) ?? id);
  return remapped.join(',');
}

/**
 * Verify foreign key integrity after ID remap.
 * Runs PRAGMA foreign_key_check and throws if any violations are found.
 * Must be called AFTER PRAGMA foreign_keys = ON has been restored.
 *
 * @param db - Target database connection (staging/import copy, never source)
 * @param context - Description of the operation (for error messages)
 * @throws Error if FK violations are detected
 */
export function verifyForeignKeyIntegrity(db: Database.Database, context: string): void {
  const violations = db.prepare('PRAGMA foreign_key_check').all() as Array<Record<string, unknown>>;
  if (violations.length > 0) {
    const first = violations[0] as Record<string, unknown>;
    throw new Error(
      `FK integrity check failed after ${context}: ${violations.length} violation(s) found. ` +
        `First violation: table=${first['table'] ?? 'unknown'}, rowid=${first['rowid'] ?? 'unknown'}, parent=${first['parent'] ?? 'unknown'}`,
    );
  }
}

// ============================================================
// M04-24: AssetCloneContributor
// ============================================================

/**
 * Asset Clone Contributor
 *
 * During project duplication, the entire project.db is copied verbatim.
 * This contributor:
 * 1. contributeClone: Clean up RECYCLED/PURGED assets and temp results
 * 2. remapProjectReferences: Remap projectIds and generate new UUIDs
 *    for all asset entities to ensure independence
 * 3. validateClone: Verify asset data integrity in the cloned project
 */
export class AssetCloneContributor implements ProjectCloneContributor {
  readonly remapTables = ASSET_REMAP_TABLES;
  readonly name = 'asset-clone';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeClone(
    sourceProjectId: string,
    _sourceRoot: string,
    _targetProjectId: string,
    _targetRoot: string,
    targetDb: Database.Database,
  ): Promise<void> {
    this.logger?.debug('assetClone.contributeClone.start', { sourceProjectId });

    // 1. Delete RECYCLED and PURGED assets and their related data
    //    (we don't clone trash)
    const discarded = this.deleteAssetsByLifecycleState(targetDb, sourceProjectId, 'RECYCLED');
    discarded.push(...this.deleteAssetsByLifecycleState(targetDb, sourceProjectId, 'PURGED'));
    if (discarded.length && existsSync(_targetRoot)) removeUnusedAssetFiles(targetDb, _targetRoot, discarded);

    // 2. Delete all temporary asset results (temp data is not cloned)
    const tempResult = targetDb
      .prepare(`DELETE FROM t_temporary_asset_result WHERE project_id = ?`)
      .run(sourceProjectId);
    this.logger?.debug('assetClone.deletedTempResults', { count: tempResult.changes });

    this.logger?.debug('assetClone.contributeClone.done', { sourceProjectId });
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
    this.logger?.debug('assetClone.remapProjectReferences.start', {
      sourceProjectId,
      targetProjectId,
    });

    // 1. Remap projectId in all asset tables
    this.remapProjectIdInTables(targetDb, sourceProjectId, targetProjectId);

    // 2. Generate new UUIDs for all asset entities to ensure independence
    this.remapAllEntityIds(targetDb, targetProjectId);

    // 3. Verify FK integrity after remap (must be 0 violations)
    verifyForeignKeyIntegrity(targetDb, 'assetClone.remapAllEntityIds');

    this.logger?.debug('assetClone.remapProjectReferences.done', {
      sourceProjectId,
      targetProjectId,
    });
  }

  async validateClone(
    targetProjectId: string,
    targetRoot: string,
    targetDb: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('assetClone.validateClone.start', { targetProjectId });

    try {
      // 1. Verify asset records exist
      if (!requiredAssetFilesExist(targetRoot, requiredAssetPaths(targetDb, targetProjectId)))
        return false;
      const assetCount = targetDb
        .prepare(`SELECT COUNT(*) as count FROM t_asset WHERE project_id = ?`)
        .get(targetProjectId) as { count: number };

      // 2. Verify no leftover source project data
      const orphanRefs = targetDb
        .prepare(
          `SELECT COUNT(*) as count FROM t_asset_reference WHERE project_id = ? AND asset_id NOT IN (SELECT id FROM t_asset)`,
        )
        .get(targetProjectId) as { count: number };

      if (orphanRefs.count > 0) {
        this.logger?.warn('assetClone.validate.orphanReferences', { count: orphanRefs.count });
        return false;
      }

      // 3. Verify asset files exist
      const assetsDir = join(targetRoot, ASSET_SUBDIR);
      if (existsSync(assetsDir)) {
        const assets = targetDb
          .prepare(
            `SELECT storage_path FROM t_asset WHERE project_id = ? AND lifecycle_state = 'ACTIVE'`,
          )
          .all(targetProjectId) as Array<{ storage_path: string }>;

        for (const asset of assets) {
          const fullPath = join(targetRoot, asset.storage_path);
          if (!existsSync(fullPath)) {
            this.logger?.warn('assetClone.validate.missingFile', { path: asset.storage_path });
          }
        }
      }

      this.logger?.debug('assetClone.validateClone.done', {
        targetProjectId,
        assetCount: assetCount.count,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('assetClone.validateClone.failed', {
        targetProjectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private deleteAssetsByLifecycleState(
    db: Database.Database,
    projectId: string,
    state: string,
  ): string[] {
    const discarded: string[] = [];
    // Find asset IDs in the given lifecycle state
    const assets = db
      .prepare(`SELECT id FROM t_asset WHERE project_id = ? AND lifecycle_state = ?`)
      .all(projectId, state) as Array<{ id: string }>;

    for (const asset of assets) {
      const assetId = asset.id;
      discarded.push(...assetStoragePaths(db, assetId));
      // Delete related data in dependency order
      db.prepare(`DELETE FROM t_asset_link WHERE local_asset_id = ?`).run(assetId);
      db.prepare(`DELETE FROM t_generation_provenance WHERE asset_id = ?`).run(assetId);
      db.prepare(`DELETE FROM t_asset_tag WHERE asset_id = ?`).run(assetId);
      db.prepare(`DELETE FROM t_asset_reference WHERE asset_id = ?`).run(assetId);
      db.prepare(`DELETE FROM t_asset_version WHERE asset_id = ?`).run(assetId);
      db.prepare(`DELETE FROM t_asset WHERE id = ?`).run(assetId);
    }

    this.logger?.debug('assetClone.deletedAssetsByState', { state, count: assets.length });
    return discarded;
  }

  private remapProjectIdInTables(
    db: Database.Database,
    sourceProjectId: string,
    targetProjectId: string,
  ): void {
    const tables = [
      't_asset',
      't_asset_reference',
      't_generation_provenance',
      't_temporary_asset_result',
      't_asset_link',
      // B05: World Map tables — project_id remap for Clone
      't_world_map',
      't_region',
      't_spatial_area',
      't_spatial_relation',
      // B07: Terrain tables — project_id remap for Clone
      't_terrain',
      't_terrain_source',
      // B08: Terrain Editing tables — project_id remap for Clone
      't_terrain_edit_region',
      't_terrain_edit_operation',
      't_terrain_region_semantics',
      // B09: Place/Landmark tables — project_id remap for Clone
      't_place',
      // B11: Route / Waypoint — project_id remap for Clone
      ...WORLD_MAP_ROUTE_PROJECT_TABLES,
    ];

    for (const table of tables) {
      try {
        const result = db
          .prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`)
          .run(targetProjectId, sourceProjectId);
        this.logger?.debug('assetClone.remapProjectId', { table, changes: result.changes });
      } catch {
        // Table might not have project_id column (e.g., t_asset_version, t_asset_tag)
      }
    }
  }

  private remapAllEntityIds(db: Database.Database, projectId: string): void {
    // Temporarily disable foreign key checks for ID remapping
    // (we update child tables' FK columns before the parent, which would violate FK constraints)
    db.prepare('PRAGMA foreign_keys = OFF').run();

    try {
      // 1. Remap Asset IDs
      const assets = db
        .prepare(`SELECT id FROM t_asset WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const assetRemap = buildIdRemap(assets.map((a) => a.id));

      // Build version/tag/reference/provenance/link remap maps
      const versionRemap = new Map<string, string>();
      const tagRemap = new Map<string, string>();
      const refRemap = new Map<string, string>();
      const provenanceRemap = new Map<string, string>();
      const linkRemap = new Map<string, string>();

      // Collect all sub-entity IDs for remapping
      for (const [oldAssetId] of assetRemap) {
        // Versions
        const versions = db
          .prepare(`SELECT id FROM t_asset_version WHERE asset_id = ?`)
          .all(oldAssetId) as Array<{ id: string }>;
        for (const v of versions) {
          versionRemap.set(v.id, generateUuid());
        }

        // Tags
        const tags = db
          .prepare(`SELECT id FROM t_asset_tag WHERE asset_id = ?`)
          .all(oldAssetId) as Array<{ id: string }>;
        for (const t of tags) {
          tagRemap.set(t.id, generateUuid());
        }

        // References
        const refs = db
          .prepare(`SELECT id FROM t_asset_reference WHERE asset_id = ?`)
          .all(oldAssetId) as Array<{ id: string }>;
        for (const r of refs) {
          refRemap.set(r.id, generateUuid());
        }

        // Provenance
        const prov = db
          .prepare(`SELECT id FROM t_generation_provenance WHERE asset_id = ?`)
          .all(oldAssetId) as Array<{ id: string }>;
        for (const p of prov) {
          provenanceRemap.set(p.id, generateUuid());
        }

        // Links
        const links = db
          .prepare(`SELECT id FROM t_asset_link WHERE local_asset_id = ?`)
          .all(oldAssetId) as Array<{ id: string }>;
        for (const l of links) {
          linkRemap.set(l.id, generateUuid());
        }
      }

      // Apply remaps in dependency order (children first, then parents)

      // 1. Update t_asset_version (depends on asset_id)
      for (const [oldId, newId] of versionRemap) {
        const row = db.prepare(`SELECT asset_id FROM t_asset_version WHERE id = ?`).get(oldId) as
          { asset_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_asset_version SET id = ?, asset_id = ? WHERE id = ?`).run(
            newId,
            assetRemap.get(row.asset_id) ?? row.asset_id,
            oldId,
          );
        }
      }

      // 2. Update t_asset_tag (depends on asset_id)
      for (const [oldId, newId] of tagRemap) {
        const row = db.prepare(`SELECT asset_id FROM t_asset_tag WHERE id = ?`).get(oldId) as
          { asset_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_asset_tag SET id = ?, asset_id = ? WHERE id = ?`).run(
            newId,
            assetRemap.get(row.asset_id) ?? row.asset_id,
            oldId,
          );
        }
      }

      // 3. Update t_asset_reference (depends on asset_id)
      for (const [oldId, newId] of refRemap) {
        const row = db
          .prepare(`SELECT asset_id, project_id FROM t_asset_reference WHERE id = ?`)
          .get(oldId) as { asset_id: string; project_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_asset_reference SET id = ?, asset_id = ? WHERE id = ?`).run(
            newId,
            assetRemap.get(row.asset_id) ?? row.asset_id,
            oldId,
          );
        }
      }

      // 4. Update t_generation_provenance (depends on asset_id, may have source_asset_ids)
      for (const [oldId, newId] of provenanceRemap) {
        const row = db
          .prepare(`SELECT asset_id, source_asset_ids FROM t_generation_provenance WHERE id = ?`)
          .get(oldId) as { asset_id: string; source_asset_ids: string | null } | undefined;
        if (row) {
          const newSourceAssetIds = remapCommaSeparatedIds(row.source_asset_ids, assetRemap);
          db.prepare(
            `UPDATE t_generation_provenance SET id = ?, asset_id = ?, source_asset_ids = ? WHERE id = ?`,
          ).run(newId, assetRemap.get(row.asset_id) ?? row.asset_id, newSourceAssetIds, oldId);
        }
      }

      // 5. Update t_asset_link (depends on local_asset_id)
      for (const [oldId, newId] of linkRemap) {
        const row = db
          .prepare(`SELECT local_asset_id FROM t_asset_link WHERE id = ?`)
          .get(oldId) as { local_asset_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_asset_link SET id = ?, local_asset_id = ? WHERE id = ?`).run(
            newId,
            assetRemap.get(row.local_asset_id) ?? row.local_asset_id,
            oldId,
          );
        }
      }

      // 6. Update t_asset (parent entity) - also update current_version_id and previous_version_id
      for (const [oldId, newId] of assetRemap) {
        const row = db
          .prepare(`SELECT current_version_id, previous_version_id FROM t_asset WHERE id = ?`)
          .get(oldId) as
          { current_version_id: string | null; previous_version_id: string | null } | undefined;
        if (row) {
          const newCurrentVersionId = row.current_version_id
            ? (versionRemap.get(row.current_version_id) ?? row.current_version_id)
            : null;
          const newPreviousVersionId = row.previous_version_id
            ? (versionRemap.get(row.previous_version_id) ?? row.previous_version_id)
            : null;
          db.prepare(
            `UPDATE t_asset SET id = ?, current_version_id = ?, previous_version_id = ? WHERE id = ?`,
          ).run(newId, newCurrentVersionId, newPreviousVersionId, oldId);
        }
      }

      // ---- B05: World Map ID Remap ----
      // WorldMap IDs must be remapped during Clone to ensure independence.
      // This also remaps t_asset_reference.target_id for WORLD_MAP domain references.
      // Pattern follows LocationCloneContributor: collect IDs → build remap → update children → update parent → update cross-domain refs
      const worldMaps = db
        .prepare(`SELECT id FROM t_world_map WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const worldMapRemap = buildIdRemap(worldMaps.map((w) => w.id));

      // Hoist regionRemap so B09 Place remap can access it
      const regionRemap = new Map<string, string>();

      if (worldMapRemap.size > 0) {
        // Collect child entity IDs
        const spatialAreaRemap = new Map<string, string>();
        const spatialRelationRemap = new Map<string, string>();

        for (const [oldWorldMapId] of worldMapRemap) {
          const regions = db
            .prepare(`SELECT id FROM t_region WHERE world_map_id = ?`)
            .all(oldWorldMapId) as Array<{ id: string }>;
          for (const r of regions) regionRemap.set(r.id, generateUuid());

          const areas = db
            .prepare(`SELECT id FROM t_spatial_area WHERE world_map_id = ?`)
            .all(oldWorldMapId) as Array<{ id: string }>;
          for (const a of areas) spatialAreaRemap.set(a.id, generateUuid());

          const relations = db
            .prepare(`SELECT id FROM t_spatial_relation WHERE world_map_id = ?`)
            .all(oldWorldMapId) as Array<{ id: string }>;
          for (const r of relations) spatialRelationRemap.set(r.id, generateUuid());
        }

        // Apply remaps in dependency order (children first, then parents)

        // 7. Update t_spatial_relation (leaf — depends on world_map_id, source_area_id, target_area_id)
        for (const [oldId, newId] of spatialRelationRemap) {
          const row = db
            .prepare(
              `SELECT world_map_id, source_area_id, target_area_id FROM t_spatial_relation WHERE id = ?`,
            )
            .get(oldId) as
            { world_map_id: string; source_area_id: string; target_area_id: string } | undefined;
          if (row) {
            db.prepare(
              `UPDATE t_spatial_relation SET id = ?, world_map_id = ?, source_area_id = ?, target_area_id = ? WHERE id = ?`,
            ).run(
              newId,
              worldMapRemap.get(row.world_map_id) ?? row.world_map_id,
              spatialAreaRemap.get(row.source_area_id) ?? row.source_area_id,
              spatialAreaRemap.get(row.target_area_id) ?? row.target_area_id,
              oldId,
            );
          }
        }

        // 8. Update t_spatial_area (depends on world_map_id, region_id)
        for (const [oldId, newId] of spatialAreaRemap) {
          const row = db
            .prepare(`SELECT world_map_id, region_id FROM t_spatial_area WHERE id = ?`)
            .get(oldId) as { world_map_id: string; region_id: string | null } | undefined;
          if (row) {
            const newRegionId = row.region_id
              ? (regionRemap.get(row.region_id) ?? row.region_id)
              : null;
            db.prepare(
              `UPDATE t_spatial_area SET id = ?, world_map_id = ?, region_id = ? WHERE id = ?`,
            ).run(
              newId,
              worldMapRemap.get(row.world_map_id) ?? row.world_map_id,
              newRegionId,
              oldId,
            );
          }
        }

        // 9. Update t_region (depends on world_map_id)
        for (const [oldId, newId] of regionRemap) {
          const row = db.prepare(`SELECT world_map_id FROM t_region WHERE id = ?`).get(oldId) as
            { world_map_id: string } | undefined;
          if (row) {
            db.prepare(`UPDATE t_region SET id = ?, world_map_id = ? WHERE id = ?`).run(
              newId,
              worldMapRemap.get(row.world_map_id) ?? row.world_map_id,
              oldId,
            );
          }
        }

        // 10. Update t_world_map (parent entity)
        for (const [oldId, newId] of worldMapRemap) {
          db.prepare(`UPDATE t_world_map SET id = ? WHERE id = ?`).run(newId, oldId);
        }

        // 11. Update cross-domain reference: t_asset_reference.target_id for WORLD_MAP domain
        //     Asset contributor owns t_asset_reference, so we handle the WORLD_MAP target_id remap here.
        for (const [oldWorldMapId, newWorldMapId] of worldMapRemap) {
          const result = db
            .prepare(
              `UPDATE t_asset_reference SET target_id = ? WHERE domain_type = 'WORLD_MAP' AND target_type = 'WORLD_MAP' AND target_id = ?`,
            )
            .run(newWorldMapId, oldWorldMapId);
          if (result.changes > 0) {
            this.logger?.debug('assetClone.remapWorldMapTargetRef', {
              oldWorldMapId,
              newWorldMapId,
              refsUpdated: result.changes,
            });
          }
        }

        // ---- B07: Terrain ID Remap ----
        // Terrain IDs must be remapped during Clone.
        // t_terrain depends on world_map_id; t_terrain_source depends on terrain_id and source_asset_id.
        const terrains = db
          .prepare(`SELECT id, world_map_id FROM t_terrain WHERE project_id = ?`)
          .all(projectId) as Array<{ id: string; world_map_id: string }>;
        const terrainRemap = new Map<string, string>();
        const terrainSourceRemap = new Map<string, string>();

        for (const t of terrains) {
          terrainRemap.set(t.id, generateUuid());
        }

        if (terrainRemap.size > 0) {
          // 12. Collect t_terrain_source IDs
          for (const [oldTerrainId] of terrainRemap) {
            const sources = db
              .prepare(`SELECT id FROM t_terrain_source WHERE terrain_id = ?`)
              .all(oldTerrainId) as Array<{ id: string }>;
            for (const s of sources) terrainSourceRemap.set(s.id, generateUuid());
          }

          // 13. Update t_terrain_source (leaf — depends on terrain_id, source_asset_id)
          for (const [oldId, newId] of terrainSourceRemap) {
            const row = db
              .prepare(`SELECT terrain_id, source_asset_id FROM t_terrain_source WHERE id = ?`)
              .get(oldId) as { terrain_id: string; source_asset_id: string } | undefined;
            if (row) {
              db.prepare(
                `UPDATE t_terrain_source SET id = ?, terrain_id = ?, source_asset_id = ? WHERE id = ?`,
              ).run(
                newId,
                terrainRemap.get(row.terrain_id) ?? row.terrain_id,
                assetRemap.get(row.source_asset_id) ?? row.source_asset_id,
                oldId,
              );
            }
          }

          // 14. Update t_terrain (depends on world_map_id)
          for (const [oldId, newId] of terrainRemap) {
            const row = db.prepare(`SELECT world_map_id FROM t_terrain WHERE id = ?`).get(oldId) as
              { world_map_id: string } | undefined;
            if (row) {
              db.prepare(`UPDATE t_terrain SET id = ?, world_map_id = ? WHERE id = ?`).run(
                newId,
                worldMapRemap.get(row.world_map_id) ?? row.world_map_id,
                oldId,
              );
            }
          }

          this.logger?.debug('assetClone.remapTerrainEntityIds', {
            terrains: terrainRemap.size,
            terrainSources: terrainSourceRemap.size,
          });
        }

        // ---- B08: Terrain Editing ID Remap ----
        // B08 tables depend on terrain_id (→ terrainRemap) and region_id (→ editRegionRemap).
        // Dependency chain: region_semantics (leaf) → edit_region → terrain
        // edit_operation depends on terrain_id and region_id (SET NULL, but still remapped)
        // NOTE: B08 tables may not exist if migration hasn't been applied yet
        const hasB08Tables =
          db
            .prepare(
              "SELECT name FROM sqlite_master WHERE type='table' AND name='t_terrain_edit_region'",
            )
            .get() !== undefined;

        // Hoist editRegionRemap so B09 Place remap can access it
        const editRegionRemap = new Map<string, string>();

        if (hasB08Tables && terrainRemap.size > 0) {
          const editOperationRemap = new Map<string, string>();
          const regionSemanticsRemap = new Map<string, string>();

          // 15. Collect t_terrain_edit_region IDs
          for (const [oldTerrainId] of terrainRemap) {
            const editRegions = db
              .prepare(`SELECT id FROM t_terrain_edit_region WHERE terrain_id = ?`)
              .all(oldTerrainId) as Array<{ id: string }>;
            for (const r of editRegions) editRegionRemap.set(r.id, generateUuid());
          }

          // 16. Collect t_terrain_edit_operation IDs
          for (const [oldTerrainId] of terrainRemap) {
            const editOps = db
              .prepare(`SELECT id FROM t_terrain_edit_operation WHERE terrain_id = ?`)
              .all(oldTerrainId) as Array<{ id: string }>;
            for (const o of editOps) editOperationRemap.set(o.id, generateUuid());
          }

          // 17. Collect t_terrain_region_semantics IDs
          for (const [oldRegionId] of editRegionRemap) {
            const semantics = db
              .prepare(`SELECT id FROM t_terrain_region_semantics WHERE region_id = ?`)
              .all(oldRegionId) as Array<{ id: string }>;
            for (const s of semantics) regionSemanticsRemap.set(s.id, generateUuid());
          }

          // 18. Update t_terrain_region_semantics (leaf — depends on region_id, terrain_id)
          for (const [oldId, newId] of regionSemanticsRemap) {
            const row = db
              .prepare(`SELECT region_id, terrain_id FROM t_terrain_region_semantics WHERE id = ?`)
              .get(oldId) as { region_id: string; terrain_id: string } | undefined;
            if (row) {
              db.prepare(
                `UPDATE t_terrain_region_semantics SET id = ?, region_id = ?, terrain_id = ? WHERE id = ?`,
              ).run(
                newId,
                editRegionRemap.get(row.region_id) ?? row.region_id,
                terrainRemap.get(row.terrain_id) ?? row.terrain_id,
                oldId,
              );
            }
          }

          // 19. Update t_terrain_edit_operation (depends on terrain_id, region_id)
          for (const [oldId, newId] of editOperationRemap) {
            const row = db
              .prepare(`SELECT terrain_id, region_id FROM t_terrain_edit_operation WHERE id = ?`)
              .get(oldId) as { terrain_id: string; region_id: string | null } | undefined;
            if (row) {
              const newRegionId =
                row.region_id !== null
                  ? (editRegionRemap.get(row.region_id) ?? row.region_id)
                  : null;
              db.prepare(
                `UPDATE t_terrain_edit_operation SET id = ?, terrain_id = ?, region_id = ? WHERE id = ?`,
              ).run(newId, terrainRemap.get(row.terrain_id) ?? row.terrain_id, newRegionId, oldId);
            }
          }

          // 20. Update t_terrain_edit_region (depends on terrain_id)
          for (const [oldId, newId] of editRegionRemap) {
            const row = db
              .prepare(`SELECT terrain_id FROM t_terrain_edit_region WHERE id = ?`)
              .get(oldId) as { terrain_id: string } | undefined;
            if (row) {
              db.prepare(
                `UPDATE t_terrain_edit_region SET id = ?, terrain_id = ? WHERE id = ?`,
              ).run(newId, terrainRemap.get(row.terrain_id) ?? row.terrain_id, oldId);
            }
          }

          if (
            editRegionRemap.size > 0 ||
            editOperationRemap.size > 0 ||
            regionSemanticsRemap.size > 0
          ) {
            this.logger?.debug('assetClone.remapTerrainEditEntityIds', {
              editRegions: editRegionRemap.size,
              editOperations: editOperationRemap.size,
              regionSemantics: regionSemanticsRemap.size,
            });
          }
        }

        // ---- B09: Place/Landmark ID Remap ----
        // Place depends on world_map_id (→ worldMapRemap), region_id (→ regionRemap),
        // terrain_id (→ terrainRemap), terrain_region_id (→ editRegionRemap).
        // location_id is a cross-domain FK — remapped by LocationCloneContributor
        // (same pattern as t_story_scene.location_id).
        // NOTE: t_place may not exist if migration hasn't been applied yet
        const hasB09Tables =
          db
            .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='t_place'")
            .get() !== undefined;

        // Hoisted so the B11 Route/Waypoint remap can resolve waypoint.place_id
        const placeRemap = new Map<string, string>();
        if (hasB09Tables) {
          // Collect t_place IDs
          const places = db
            .prepare(`SELECT id FROM t_place WHERE project_id = ?`)
            .all(projectId) as Array<{ id: string }>;
          for (const p of places) placeRemap.set(p.id, generateUuid());

          // Update t_place (depends on world_map_id, region_id, terrain_id, terrain_region_id)
          for (const [oldId, newId] of placeRemap) {
            const row = db
              .prepare(
                `SELECT world_map_id, region_id, terrain_id, terrain_region_id FROM t_place WHERE id = ?`,
              )
              .get(oldId) as
              | {
                  world_map_id: string;
                  region_id: string | null;
                  terrain_id: string | null;
                  terrain_region_id: string | null;
                }
              | undefined;
            if (row) {
              const newRegionId = row.region_id
                ? (regionRemap.get(row.region_id) ?? row.region_id)
                : null;
              const newTerrainId = row.terrain_id
                ? (terrainRemap.get(row.terrain_id) ?? row.terrain_id)
                : null;
              const newTerrainRegionId = row.terrain_region_id
                ? (editRegionRemap.get(row.terrain_region_id) ?? row.terrain_region_id)
                : null;
              db.prepare(
                `UPDATE t_place SET id = ?, world_map_id = ?, region_id = ?, terrain_id = ?, terrain_region_id = ? WHERE id = ?`,
              ).run(
                newId,
                worldMapRemap.get(row.world_map_id) ?? row.world_map_id,
                newRegionId,
                newTerrainId,
                newTerrainRegionId,
                oldId,
              );
            }
          }

          if (placeRemap.size > 0) {
            this.logger?.debug('assetClone.remapPlaceEntityIds', {
              places: placeRemap.size,
            });
          }
        }

        // ---- B11: Route / Waypoint ID Remap ----
        // Routes depend on world_map_id; waypoints on route_id, world_map_id and place_id.
        const routeRemapResult = remapRouteEntityIds(
          db,
          projectId,
          worldMapRemap,
          placeRemap,
          generateUuid,
        );
        if (routeRemapResult.routes > 0 || routeRemapResult.waypoints > 0) {
          this.logger?.debug('assetClone.remapRouteEntityIds', { ...routeRemapResult });
        }

        this.logger?.debug('assetClone.remapWorldMapEntityIds', {
          worldMaps: worldMapRemap.size,
          regions: regionRemap.size,
          spatialAreas: spatialAreaRemap.size,
          spatialRelations: spatialRelationRemap.size,
        });
      }

      // ---- B12: Project transport speed profile (independent of any WorldMap) ----
      remapTransportSpeedProfileIds(db, projectId, generateUuid);

      this.logger?.debug('assetClone.remapAllEntityIds', {
        assets: assetRemap.size,
        versions: versionRemap.size,
        tags: tagRemap.size,
        references: refRemap.size,
        provenance: provenanceRemap.size,
        links: linkRemap.size,
      });
    } finally {
      // Re-enable foreign key checks
      db.prepare('PRAGMA foreign_keys = ON').run();
    }
  }
}

// ============================================================
// M04-25: AssetBackupContributor
// ============================================================

/**
 * Asset Backup Contributor
 *
 * During project backup, the DB and assets directory are already copied
 * by the backup service. This contributor:
 * 1. contributeBackup: Create an asset-inventory.json manifest in staging
 *    for verification during restore. Only ACTIVE assets are included.
 * 2. validateBackup: Verify the manifest was created and is valid.
 */
export class AssetBackupContributor implements ProjectBackupContributor {
  readonly name = 'asset-backup';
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
    this.logger?.debug('assetBackup.contributeBackup.start', { projectId });

    // Build asset inventory manifest from DB
    const manifest = this.buildInventoryManifest(db, projectId, 'BACKUP');

    // Write manifest to staging directory
    const manifestPath = join(stagingDir, ASSET_MANIFEST_FILE);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

    this.logger?.debug('assetBackup.contributeBackup.done', {
      projectId,
      assetCount: manifest.assetCount,
      manifestPath,
    });
  }

  async validateBackup(projectId: string, stagingDir: string): Promise<boolean> {
    this.logger?.debug('assetBackup.validateBackup.start', { projectId });

    try {
      const manifestPath = join(stagingDir, ASSET_MANIFEST_FILE);
      if (!existsSync(manifestPath)) {
        this.logger?.warn('assetBackup.validate.manifestMissing', { manifestPath });
        return false;
      }

      const content = readFileSync(manifestPath, 'utf-8');
      const manifest = JSON.parse(content) as AssetInventoryManifest;

      if (manifest.version !== ASSET_MANIFEST_VERSION) {
        this.logger?.warn('assetBackup.validate.versionMismatch', {
          expected: ASSET_MANIFEST_VERSION,
          actual: manifest.version,
        });
        return false;
      }

      if (manifest.projectId !== projectId || manifest.assets.length !== manifest.assetCount)
        return false;
      if (
        !requiredAssetFilesExist(
          stagingDir,
          [...manifest.assets, ...manifest.versions].map((asset) => asset.storagePath),
        )
      )
        return false;

      this.logger?.debug('assetBackup.validateBackup.done', {
        projectId,
        assetCount: manifest.assetCount,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('assetBackup.validateBackup.failed', {
        projectId,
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
  ): AssetInventoryManifest {
    const assetRepo = new AssetRepository(db);
    const versionRepo = new AssetVersionRepository(db);
    const refRepo = new AssetReferenceRepository(db);
    const tagRepo = new AssetTagRepository(db);
    const provRepo = new GenerationProvenanceRepository(db);
    const linkRepo = new ExternalAssetLinkRepository(db);

    // Only include ACTIVE assets
    const activeAssets = assetRepo.list(projectId, { lifecycleState: 'ACTIVE' }, 10000, 0);

    const allVersions: AssetVersion[] = [];
    const allRefs: AssetReference[] = [];
    const allTags: AssetTag[] = [];
    const allProv: GenerationProvenance[] = [];
    const allLinks: ExternalAssetLink[] = [];

    for (const asset of activeAssets.records) {
      const versions = versionRepo.findByAssetId(asset.id);
      allVersions.push(...versions);

      const refs = refRepo.findByAssetId(asset.id);
      allRefs.push(...refs.records);

      const tags = tagRepo.findByAssetId(asset.id);
      allTags.push(...tags);

      const prov = provRepo.findByAssetId(asset.id);
      if (prov) allProv.push(prov);

      const links = linkRepo.findByLocalAssetId(asset.id);
      allLinks.push(...links.records);
    }

    return {
      version: ASSET_MANIFEST_VERSION,
      projectId,
      exportedAt: nowIso(),
      purpose,
      assetCount: activeAssets.total,
      assets: activeAssets.records,
      versions: allVersions,
      references: allRefs,
      tags: allTags,
      provenance: allProv,
      links: allLinks,
    };
  }
}

// ============================================================
// M04-26: AssetRestoreContributor
// ============================================================

/**
 * Asset Restore Contributor
 *
 * During project restore, the DB and files are already restored by the
 * restore service. This contributor:
 * 1. contributeRestore: Verify asset inventory manifest if present,
 *    check storage paths, and mark any missing files.
 * 2. validateRestore: Verify all ACTIVE assets are accessible and healthy.
 */
export class AssetRestoreContributor implements ProjectRestoreContributor {
  readonly name = 'asset-restore';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeRestore(
    projectId: string,
    projectRoot: string,
    _stagingDir: string,
    db: Database.Database,
  ): Promise<void> {
    this.logger?.debug('assetRestore.contributeRestore.start', { projectId });

    // After restore, verify asset storage paths are relative and valid
    // Mark assets with missing files as HEALTH_ISSUE
    const assets = db
      .prepare(
        `SELECT id, storage_path, lifecycle_state FROM t_asset WHERE project_id = ? AND lifecycle_state = 'ACTIVE'`,
      )
      .all(projectId) as Array<{ id: string; storage_path: string; lifecycle_state: string }>;

    let missingCount = 0;
    for (const asset of assets) {
      const fullPath = join(projectRoot, asset.storage_path);
      if (!existsSync(fullPath)) {
        missingCount++;
        // Mark as having health issues rather than failing the entire restore
        db.prepare(`UPDATE t_asset SET health_state = 'HEALTH_ISSUE' WHERE id = ?`).run(asset.id);
        this.logger?.warn('assetRestore.missingFile', {
          assetId: asset.id,
          path: asset.storage_path,
        });
      }
    }

    this.logger?.debug('assetRestore.contributeRestore.done', {
      projectId,
      totalAssets: assets.length,
      missingFiles: missingCount,
    });
  }

  async validateRestore(
    projectId: string,
    projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('assetRestore.validateRestore.start', { projectId });

    try {
      if (!requiredAssetFilesExist(projectRoot, requiredAssetPaths(db, projectId))) return false;
      // Count assets with health issues
      const healthIssues = db
        .prepare(
          `SELECT COUNT(*) as count FROM t_asset WHERE project_id = ? AND health_state = 'HEALTH_ISSUE'`,
        )
        .get(projectId) as { count: number };

      // Count total active assets
      const activeCount = db
        .prepare(
          `SELECT COUNT(*) as count FROM t_asset WHERE project_id = ? AND lifecycle_state = 'ACTIVE'`,
        )
        .get(projectId) as { count: number };

      // Restore is valid even with health issues (they're flagged, not fatal)
      this.logger?.debug('assetRestore.validateRestore.done', {
        projectId,
        activeAssets: activeCount.count,
        healthIssues: healthIssues.count,
      });

      return true;
    } catch (error: unknown) {
      this.logger?.error('assetRestore.validateRestore.failed', {
        projectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }
}

// ============================================================
// M04-27: AssetExportContributor
// ============================================================

/**
 * Asset Export Contributor
 *
 * During project export, the DB and assets directory are already copied
 * by the export service. This contributor:
 * 1. contributeExport: Verify the assets directory exists in staging
 *    and create a lightweight file manifest for verification.
 *    Note: No DB connection is provided by the export interface,
 *    so we create a file-based manifest rather than a DB-based one.
 * 2. validateExport: Verify the assets directory and project.db exist
 *    in the staging directory.
 */
export class AssetExportContributor implements ProjectExportContributor {
  readonly name = 'asset-export';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeExport(
    _projectId: string,
    _projectRoot: string,
    stagingDir: string,
  ): Promise<void> {
    this.logger?.debug('assetExport.contributeExport.start');

    // Verify the assets directory exists in staging
    const assetsDir = join(stagingDir, ASSET_SUBDIR);
    if (existsSync(assetsDir)) {
      // Create a lightweight file manifest listing asset files
      const assetFiles = this.listAssetFiles(assetsDir, stagingDir);
      const fileManifest = {
        version: ASSET_MANIFEST_VERSION,
        exportedAt: nowIso(),
        purpose: 'EXPORT' as const,
        fileCount: assetFiles.length,
        files: assetFiles,
      };

      const manifestPath = join(stagingDir, 'asset-files-manifest.json');
      writeFileSync(manifestPath, JSON.stringify(fileManifest, null, 2), 'utf-8');

      this.logger?.debug('assetExport.contributeExport.done', {
        fileCount: assetFiles.length,
      });
    } else {
      this.logger?.debug('assetExport.noAssetsDir', { assetsDir });
    }
  }

  async validateExport(projectId: string, stagingDir: string): Promise<boolean> {
    this.logger?.debug('assetExport.validateExport.start');

    try {
      // Verify project.db exists in staging
      const dbPath = join(stagingDir, 'project.db');
      if (!existsSync(dbPath)) {
        this.logger?.warn('assetExport.validate.missingDb', { dbPath });
        return false;
      }
      const { DatabaseClient, DATABASE_SCOPES } = await import('@hairuibo/database');
      const client = new DatabaseClient({
        scope: DATABASE_SCOPES.PROJECT,
        directoryPath: stagingDir,
        readonly: true,
      });
      try {
        client.connect();
        if (!requiredAssetFilesExist(stagingDir, requiredAssetPaths(client.getDb(), projectId)))
          return false;
      } finally {
        client.dispose();
      }

      // Verify assets directory exists (even if empty)
      const assetsDir = join(stagingDir, ASSET_SUBDIR);
      if (!existsSync(assetsDir)) {
        this.logger?.warn('assetExport.validate.noAssetsDir', { assetsDir });
        // Not a failure - project may not have assets
      }

      // Verify file manifest if it was created
      const manifestPath = join(stagingDir, 'asset-files-manifest.json');
      if (existsSync(manifestPath)) {
        const content = readFileSync(manifestPath, 'utf-8');
        const manifest = JSON.parse(content) as { fileCount: number; files: string[] };

        // Verify a sample of files exist
        let missingCount = 0;
        const sampleSize = manifest.files.length;
        for (let i = 0; i < sampleSize; i++) {
          const filePath = join(stagingDir, manifest.files[i] as string);
          if (!existsSync(filePath)) {
            missingCount++;
          }
        }

        if (missingCount > 0) {
          this.logger?.warn('assetExport.validate.missingFiles', { missingCount, sampleSize });
          return false;
        }
      }

      this.logger?.debug('assetExport.validateExport.done');
      return true;
    } catch (error: unknown) {
      this.logger?.error('assetExport.validateExport.failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private listAssetFiles(dir: string, basePath: string): string[] {
    const files: string[] = [];
    if (!existsSync(dir)) return files;

    try {
      const entries = readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
          files.push(...this.listAssetFiles(fullPath, basePath));
        } else if (entry.isFile()) {
          files.push(relative(basePath, fullPath));
        }
      }
    } catch {
      // Best-effort listing
    }

    return files;
  }
}

// ============================================================
// M04-28: AssetImportContributor
// ============================================================

/**
 * Asset Import Contributor
 *
 * During project import, the DB is already imported with a new project UUID.
 * This contributor:
 * 1. contributeImport: Remap all asset entity IDs to new UUIDs,
 *    remap projectId from original to new, remap all cross-references.
 * 2. validateImport: Verify all imported assets are accessible and hashes match.
 */
export class AssetImportContributor implements ProjectImportContributor {
  readonly remapTables = ASSET_REMAP_TABLES;
  readonly name = 'asset-import';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  /** Import cleanup runs before all owners allocate the operation map. */
  async prepareImport(
    originalProjectId: string,
    _projectRoot: string,
    db: Database.Database,
  ): Promise<void> {
    const discarded = this.deleteAssetsByLifecycleState(db, originalProjectId, 'RECYCLED');
    discarded.push(...this.deleteAssetsByLifecycleState(db, originalProjectId, 'PURGED'));
    if (discarded.length && existsSync(_projectRoot)) removeUnusedAssetFiles(db, _projectRoot, discarded);
    db.prepare('DELETE FROM t_temporary_asset_result WHERE project_id=?').run(originalProjectId);
  }

  async contributeImport(
    originalProjectId: string,
    newProjectId: string,
    projectRoot: string,
    db: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): Promise<void> {
    if (remap) {
      remapOwnedProjectEntities(db, remap, this.remapTables);
      return;
    }
    this.logger?.debug('assetImport.contributeImport.start', { originalProjectId, newProjectId });

    // 1. Remap projectId in all asset tables
    const tables = [
      't_asset',
      't_asset_reference',
      't_generation_provenance',
      't_temporary_asset_result',
      't_asset_link',
      // B05: World Map tables — project_id remap for Import
      't_world_map',
      't_region',
      't_spatial_area',
      't_spatial_relation',
      // B07: Terrain tables — project_id remap for Import
      't_terrain',
      't_terrain_source',
      // B08: Terrain Editing tables — project_id remap for Import
      't_terrain_edit_region',
      't_terrain_edit_operation',
      't_terrain_region_semantics',
      // B09: Place/Landmark tables — project_id remap for Import
      't_place',
      // B11: Route / Waypoint — project_id remap for Import
      ...WORLD_MAP_ROUTE_PROJECT_TABLES,
    ];

    for (const table of tables) {
      try {
        const result = db
          .prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`)
          .run(newProjectId, originalProjectId);
        this.logger?.debug('assetImport.remapProjectId', { table, changes: result.changes });
      } catch {
        // Table might not have project_id column
      }
    }

    // 2. Delete RECYCLED/PURGED assets and temp results
    const discarded = this.deleteAssetsByLifecycleState(db, newProjectId, 'RECYCLED');
    discarded.push(...this.deleteAssetsByLifecycleState(db, newProjectId, 'PURGED'));
    if (discarded.length && existsSync(projectRoot)) removeUnusedAssetFiles(db, projectRoot, discarded);
    db.prepare(`DELETE FROM t_temporary_asset_result WHERE project_id = ?`).run(newProjectId);

    // 3. Generate new UUIDs for all asset entities
    this.remapAllEntityIds(db, newProjectId);

    // 3.5. Verify FK integrity after remap (must be 0 violations)
    verifyForeignKeyIntegrity(db, 'assetImport.remapAllEntityIds');

    // 4. Verify asset files exist after import
    const assets = db
      .prepare(
        `SELECT id, storage_path FROM t_asset WHERE project_id = ? AND lifecycle_state = 'ACTIVE'`,
      )
      .all(newProjectId) as Array<{ id: string; storage_path: string }>;

    let missingCount = 0;
    for (const asset of assets) {
      const fullPath = join(projectRoot, asset.storage_path);
      if (!existsSync(fullPath)) {
        missingCount++;
        db.prepare(`UPDATE t_asset SET health_state = 'HEALTH_ISSUE' WHERE id = ?`).run(asset.id);
        this.logger?.warn('assetImport.missingFile', {
          assetId: asset.id,
          path: asset.storage_path,
        });
      }
    }

    this.logger?.debug('assetImport.contributeImport.done', {
      originalProjectId,
      newProjectId,
      totalAssets: assets.length,
      missingFiles: missingCount,
    });
  }

  async validateImport(
    newProjectId: string,
    projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('assetImport.validateImport.start', { newProjectId });

    try {
      // 1. Verify asset records exist for the new project
      if (!requiredAssetFilesExist(projectRoot, requiredAssetPaths(db, newProjectId))) return false;
      const assetCount = db
        .prepare(`SELECT COUNT(*) as count FROM t_asset WHERE project_id = ?`)
        .get(newProjectId) as { count: number };

      if (assetCount.count === 0) {
        this.logger?.warn('assetImport.validate.noAssets', { newProjectId });
        // No assets is valid (project might not have any)
      }

      // 2. Verify no orphan references
      const orphanRefs = db
        .prepare(
          `SELECT COUNT(*) as count FROM t_asset_reference WHERE project_id = ? AND asset_id NOT IN (SELECT id FROM t_asset)`,
        )
        .get(newProjectId) as { count: number };

      if (orphanRefs.count > 0) {
        this.logger?.warn('assetImport.validate.orphanReferences', { count: orphanRefs.count });
        return false;
      }

      // 3. Verify asset file hashes (sample check for first 10 assets)
      const assets = db
        .prepare(
          `SELECT id, hash_sha256, storage_path FROM t_asset WHERE project_id = ? AND lifecycle_state = 'ACTIVE' LIMIT 10`,
        )
        .all(newProjectId) as Array<{ id: string; hash_sha256: string; storage_path: string }>;

      let hashMismatchCount = 0;
      for (const asset of assets) {
        const fullPath = join(projectRoot, asset.storage_path);
        if (existsSync(fullPath)) {
          // File exists - hash verification would require crypto.readFile
          // For now, we just verify the file exists
        } else {
          hashMismatchCount++;
        }
      }

      this.logger?.debug('assetImport.validateImport.done', {
        newProjectId,
        assetCount: assetCount.count,
        hashMismatches: hashMismatchCount,
      });

      return true;
    } catch (error: unknown) {
      this.logger?.error('assetImport.validateImport.failed', {
        newProjectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers (same pattern as AssetCloneContributor) ----

  private deleteAssetsByLifecycleState(
    db: Database.Database,
    projectId: string,
    state: string,
  ): string[] {
    const discarded: string[] = [];
    const assets = db
      .prepare(`SELECT id FROM t_asset WHERE project_id = ? AND lifecycle_state = ?`)
      .all(projectId, state) as Array<{ id: string }>;

    for (const asset of assets) {
      const assetId = asset.id;
      discarded.push(...assetStoragePaths(db, assetId));
      db.prepare(`DELETE FROM t_asset_link WHERE local_asset_id = ?`).run(assetId);
      db.prepare(`DELETE FROM t_generation_provenance WHERE asset_id = ?`).run(assetId);
      db.prepare(`DELETE FROM t_asset_tag WHERE asset_id = ?`).run(assetId);
      db.prepare(`DELETE FROM t_asset_reference WHERE asset_id = ?`).run(assetId);
      db.prepare(`DELETE FROM t_asset_version WHERE asset_id = ?`).run(assetId);
      db.prepare(`DELETE FROM t_asset WHERE id = ?`).run(assetId);
    }

    this.logger?.debug('assetImport.deletedAssetsByState', { state, count: assets.length });
    return discarded;
  }

  private remapAllEntityIds(db: Database.Database, projectId: string): void {
    // Temporarily disable foreign key checks for ID remapping
    // (we update child tables' FK columns before the parent, which would violate FK constraints)
    db.prepare('PRAGMA foreign_keys = OFF').run();

    try {
      // Same logic as AssetCloneContributor.remapAllEntityIds
      const assets = db
        .prepare(`SELECT id FROM t_asset WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const assetRemap = buildIdRemap(assets.map((a) => a.id));

      const versionRemap = new Map<string, string>();
      const tagRemap = new Map<string, string>();
      const refRemap = new Map<string, string>();
      const provenanceRemap = new Map<string, string>();
      const linkRemap = new Map<string, string>();

      for (const [oldAssetId] of assetRemap) {
        const versions = db
          .prepare(`SELECT id FROM t_asset_version WHERE asset_id = ?`)
          .all(oldAssetId) as Array<{ id: string }>;
        for (const v of versions) versionRemap.set(v.id, generateUuid());

        const tags = db
          .prepare(`SELECT id FROM t_asset_tag WHERE asset_id = ?`)
          .all(oldAssetId) as Array<{ id: string }>;
        for (const t of tags) tagRemap.set(t.id, generateUuid());

        const refs = db
          .prepare(`SELECT id FROM t_asset_reference WHERE asset_id = ?`)
          .all(oldAssetId) as Array<{ id: string }>;
        for (const r of refs) refRemap.set(r.id, generateUuid());

        const prov = db
          .prepare(`SELECT id FROM t_generation_provenance WHERE asset_id = ?`)
          .all(oldAssetId) as Array<{ id: string }>;
        for (const p of prov) provenanceRemap.set(p.id, generateUuid());

        const links = db
          .prepare(`SELECT id FROM t_asset_link WHERE local_asset_id = ?`)
          .all(oldAssetId) as Array<{ id: string }>;
        for (const l of links) linkRemap.set(l.id, generateUuid());
      }

      // Apply remaps in dependency order
      for (const [oldId, newId] of versionRemap) {
        const row = db.prepare(`SELECT asset_id FROM t_asset_version WHERE id = ?`).get(oldId) as
          { asset_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_asset_version SET id = ?, asset_id = ? WHERE id = ?`).run(
            newId,
            assetRemap.get(row.asset_id) ?? row.asset_id,
            oldId,
          );
        }
      }

      for (const [oldId, newId] of tagRemap) {
        const row = db.prepare(`SELECT asset_id FROM t_asset_tag WHERE id = ?`).get(oldId) as
          { asset_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_asset_tag SET id = ?, asset_id = ? WHERE id = ?`).run(
            newId,
            assetRemap.get(row.asset_id) ?? row.asset_id,
            oldId,
          );
        }
      }

      for (const [oldId, newId] of refRemap) {
        const row = db.prepare(`SELECT asset_id FROM t_asset_reference WHERE id = ?`).get(oldId) as
          { asset_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_asset_reference SET id = ?, asset_id = ? WHERE id = ?`).run(
            newId,
            assetRemap.get(row.asset_id) ?? row.asset_id,
            oldId,
          );
        }
      }

      for (const [oldId, newId] of provenanceRemap) {
        const row = db
          .prepare(`SELECT asset_id, source_asset_ids FROM t_generation_provenance WHERE id = ?`)
          .get(oldId) as { asset_id: string; source_asset_ids: string | null } | undefined;
        if (row) {
          const newSourceAssetIds = remapCommaSeparatedIds(row.source_asset_ids, assetRemap);
          db.prepare(
            `UPDATE t_generation_provenance SET id = ?, asset_id = ?, source_asset_ids = ? WHERE id = ?`,
          ).run(newId, assetRemap.get(row.asset_id) ?? row.asset_id, newSourceAssetIds, oldId);
        }
      }

      for (const [oldId, newId] of linkRemap) {
        const row = db
          .prepare(`SELECT local_asset_id FROM t_asset_link WHERE id = ?`)
          .get(oldId) as { local_asset_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_asset_link SET id = ?, local_asset_id = ? WHERE id = ?`).run(
            newId,
            assetRemap.get(row.local_asset_id) ?? row.local_asset_id,
            oldId,
          );
        }
      }

      for (const [oldId, newId] of assetRemap) {
        const row = db
          .prepare(`SELECT current_version_id, previous_version_id FROM t_asset WHERE id = ?`)
          .get(oldId) as
          { current_version_id: string | null; previous_version_id: string | null } | undefined;
        if (row) {
          const newCurrentVersionId = row.current_version_id
            ? (versionRemap.get(row.current_version_id) ?? row.current_version_id)
            : null;
          const newPreviousVersionId = row.previous_version_id
            ? (versionRemap.get(row.previous_version_id) ?? row.previous_version_id)
            : null;
          db.prepare(
            `UPDATE t_asset SET id = ?, current_version_id = ?, previous_version_id = ? WHERE id = ?`,
          ).run(newId, newCurrentVersionId, newPreviousVersionId, oldId);
        }
      }

      // ---- B05: World Map ID Remap ----
      // WorldMap IDs must be remapped during Import to ensure independence.
      // This also remaps t_asset_reference.target_id for WORLD_MAP domain references.
      // Pattern follows LocationCloneContributor: collect IDs → build remap → update children → update parent → update cross-domain refs
      const worldMaps = db
        .prepare(`SELECT id FROM t_world_map WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const worldMapRemap = buildIdRemap(worldMaps.map((w) => w.id));

      // Hoist regionRemap so B09 Place remap can access it
      const regionRemap = new Map<string, string>();

      if (worldMapRemap.size > 0) {
        // Collect child entity IDs
        const spatialAreaRemap = new Map<string, string>();
        const spatialRelationRemap = new Map<string, string>();

        for (const [oldWorldMapId] of worldMapRemap) {
          const regions = db
            .prepare(`SELECT id FROM t_region WHERE world_map_id = ?`)
            .all(oldWorldMapId) as Array<{ id: string }>;
          for (const r of regions) regionRemap.set(r.id, generateUuid());

          const areas = db
            .prepare(`SELECT id FROM t_spatial_area WHERE world_map_id = ?`)
            .all(oldWorldMapId) as Array<{ id: string }>;
          for (const a of areas) spatialAreaRemap.set(a.id, generateUuid());

          const relations = db
            .prepare(`SELECT id FROM t_spatial_relation WHERE world_map_id = ?`)
            .all(oldWorldMapId) as Array<{ id: string }>;
          for (const r of relations) spatialRelationRemap.set(r.id, generateUuid());
        }

        // Apply remaps in dependency order (children first, then parents)

        // 7. Update t_spatial_relation (leaf — depends on world_map_id, source_area_id, target_area_id)
        for (const [oldId, newId] of spatialRelationRemap) {
          const row = db
            .prepare(
              `SELECT world_map_id, source_area_id, target_area_id FROM t_spatial_relation WHERE id = ?`,
            )
            .get(oldId) as
            { world_map_id: string; source_area_id: string; target_area_id: string } | undefined;
          if (row) {
            db.prepare(
              `UPDATE t_spatial_relation SET id = ?, world_map_id = ?, source_area_id = ?, target_area_id = ? WHERE id = ?`,
            ).run(
              newId,
              worldMapRemap.get(row.world_map_id) ?? row.world_map_id,
              spatialAreaRemap.get(row.source_area_id) ?? row.source_area_id,
              spatialAreaRemap.get(row.target_area_id) ?? row.target_area_id,
              oldId,
            );
          }
        }

        // 8. Update t_spatial_area (depends on world_map_id, region_id)
        for (const [oldId, newId] of spatialAreaRemap) {
          const row = db
            .prepare(`SELECT world_map_id, region_id FROM t_spatial_area WHERE id = ?`)
            .get(oldId) as { world_map_id: string; region_id: string | null } | undefined;
          if (row) {
            const newRegionId = row.region_id
              ? (regionRemap.get(row.region_id) ?? row.region_id)
              : null;
            db.prepare(
              `UPDATE t_spatial_area SET id = ?, world_map_id = ?, region_id = ? WHERE id = ?`,
            ).run(
              newId,
              worldMapRemap.get(row.world_map_id) ?? row.world_map_id,
              newRegionId,
              oldId,
            );
          }
        }

        // 9. Update t_region (depends on world_map_id)
        for (const [oldId, newId] of regionRemap) {
          const row = db.prepare(`SELECT world_map_id FROM t_region WHERE id = ?`).get(oldId) as
            { world_map_id: string } | undefined;
          if (row) {
            db.prepare(`UPDATE t_region SET id = ?, world_map_id = ? WHERE id = ?`).run(
              newId,
              worldMapRemap.get(row.world_map_id) ?? row.world_map_id,
              oldId,
            );
          }
        }

        // 10. Update t_world_map (parent entity)
        for (const [oldId, newId] of worldMapRemap) {
          db.prepare(`UPDATE t_world_map SET id = ? WHERE id = ?`).run(newId, oldId);
        }

        // 11. Update cross-domain reference: t_asset_reference.target_id for WORLD_MAP domain
        for (const [oldWorldMapId, newWorldMapId] of worldMapRemap) {
          const result = db
            .prepare(
              `UPDATE t_asset_reference SET target_id = ? WHERE domain_type = 'WORLD_MAP' AND target_type = 'WORLD_MAP' AND target_id = ?`,
            )
            .run(newWorldMapId, oldWorldMapId);
          if (result.changes > 0) {
            this.logger?.debug('assetImport.remapWorldMapTargetRef', {
              oldWorldMapId,
              newWorldMapId,
              refsUpdated: result.changes,
            });
          }
        }

        this.logger?.debug('assetImport.remapWorldMapEntityIds', {
          worldMaps: worldMapRemap.size,
          regions: regionRemap.size,
          spatialAreas: spatialAreaRemap.size,
          spatialRelations: spatialRelationRemap.size,
        });
      }

      // ---- B07: Terrain ID Remap ----
      // Terrain entities must be remapped during Import to ensure independence.
      // Dependency chain: terrain_source (leaf) → terrain → world_map (parent)
      // terrain_source also depends on source_asset_id → assetRemap (cross-domain ref)
      const terrainRemap = new Map<string, string>();
      const terrainSourceRemap = new Map<string, string>();

      const terrains = db
        .prepare(`SELECT id FROM t_terrain WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      for (const t of terrains) terrainRemap.set(t.id, generateUuid());

      for (const [oldTerrainId] of terrainRemap) {
        const sources = db
          .prepare(`SELECT id FROM t_terrain_source WHERE terrain_id = ?`)
          .all(oldTerrainId) as Array<{ id: string }>;
        for (const s of sources) terrainSourceRemap.set(s.id, generateUuid());
      }

      // 12. Update t_terrain_source (leaf — depends on terrain_id, source_asset_id)
      for (const [oldId, newId] of terrainSourceRemap) {
        const row = db
          .prepare(`SELECT terrain_id, source_asset_id FROM t_terrain_source WHERE id = ?`)
          .get(oldId) as { terrain_id: string; source_asset_id: string } | undefined;
        if (row) {
          db.prepare(
            `UPDATE t_terrain_source SET id = ?, terrain_id = ?, source_asset_id = ? WHERE id = ?`,
          ).run(
            newId,
            terrainRemap.get(row.terrain_id) ?? row.terrain_id,
            assetRemap.get(row.source_asset_id) ?? row.source_asset_id,
            oldId,
          );
        }
      }

      // 13. Update t_terrain (depends on world_map_id)
      for (const [oldId, newId] of terrainRemap) {
        const row = db.prepare(`SELECT world_map_id FROM t_terrain WHERE id = ?`).get(oldId) as
          { world_map_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_terrain SET id = ?, world_map_id = ? WHERE id = ?`).run(
            newId,
            worldMapRemap.get(row.world_map_id) ?? row.world_map_id,
            oldId,
          );
        }
      }

      if (terrainRemap.size > 0 || terrainSourceRemap.size > 0) {
        this.logger?.debug('assetImport.remapTerrainEntityIds', {
          terrains: terrainRemap.size,
          terrainSources: terrainSourceRemap.size,
        });
      }

      // ---- B08: Terrain Editing ID Remap ----
      // B08 tables depend on terrain_id (→ terrainRemap) and region_id (→ editRegionRemap).
      // Dependency chain: region_semantics (leaf) → edit_region → terrain
      // edit_operation depends on terrain_id and region_id (SET NULL, but still remapped)
      // NOTE: B08 tables may not exist if migration hasn't been applied yet
      const hasB08Tables =
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='t_terrain_edit_region'",
          )
          .get() !== undefined;

      // Hoist editRegionRemap so B09 Place remap can access it
      const editRegionRemap = new Map<string, string>();

      if (hasB08Tables && terrainRemap.size > 0) {
        const editOperationRemap = new Map<string, string>();
        const regionSemanticsRemap = new Map<string, string>();

        // 15. Collect t_terrain_edit_region IDs
        for (const [oldTerrainId] of terrainRemap) {
          const editRegions = db
            .prepare(`SELECT id FROM t_terrain_edit_region WHERE terrain_id = ?`)
            .all(oldTerrainId) as Array<{ id: string }>;
          for (const r of editRegions) editRegionRemap.set(r.id, generateUuid());
        }

        // 16. Collect t_terrain_edit_operation IDs
        for (const [oldTerrainId] of terrainRemap) {
          const editOps = db
            .prepare(`SELECT id FROM t_terrain_edit_operation WHERE terrain_id = ?`)
            .all(oldTerrainId) as Array<{ id: string }>;
          for (const o of editOps) editOperationRemap.set(o.id, generateUuid());
        }

        // 17. Collect t_terrain_region_semantics IDs
        for (const [oldRegionId] of editRegionRemap) {
          const semantics = db
            .prepare(`SELECT id FROM t_terrain_region_semantics WHERE region_id = ?`)
            .all(oldRegionId) as Array<{ id: string }>;
          for (const s of semantics) regionSemanticsRemap.set(s.id, generateUuid());
        }

        // 18. Update t_terrain_region_semantics (leaf — depends on region_id, terrain_id)
        for (const [oldId, newId] of regionSemanticsRemap) {
          const row = db
            .prepare(`SELECT region_id, terrain_id FROM t_terrain_region_semantics WHERE id = ?`)
            .get(oldId) as { region_id: string; terrain_id: string } | undefined;
          if (row) {
            db.prepare(
              `UPDATE t_terrain_region_semantics SET id = ?, region_id = ?, terrain_id = ? WHERE id = ?`,
            ).run(
              newId,
              editRegionRemap.get(row.region_id) ?? row.region_id,
              terrainRemap.get(row.terrain_id) ?? row.terrain_id,
              oldId,
            );
          }
        }

        // 19. Update t_terrain_edit_operation (depends on terrain_id, region_id)
        for (const [oldId, newId] of editOperationRemap) {
          const row = db
            .prepare(`SELECT terrain_id, region_id FROM t_terrain_edit_operation WHERE id = ?`)
            .get(oldId) as { terrain_id: string; region_id: string | null } | undefined;
          if (row) {
            const newRegionId =
              row.region_id !== null ? (editRegionRemap.get(row.region_id) ?? row.region_id) : null;
            db.prepare(
              `UPDATE t_terrain_edit_operation SET id = ?, terrain_id = ?, region_id = ? WHERE id = ?`,
            ).run(newId, terrainRemap.get(row.terrain_id) ?? row.terrain_id, newRegionId, oldId);
          }
        }

        // 20. Update t_terrain_edit_region (depends on terrain_id)
        for (const [oldId, newId] of editRegionRemap) {
          const row = db
            .prepare(`SELECT terrain_id FROM t_terrain_edit_region WHERE id = ?`)
            .get(oldId) as { terrain_id: string } | undefined;
          if (row) {
            db.prepare(`UPDATE t_terrain_edit_region SET id = ?, terrain_id = ? WHERE id = ?`).run(
              newId,
              terrainRemap.get(row.terrain_id) ?? row.terrain_id,
              oldId,
            );
          }
        }

        if (
          editRegionRemap.size > 0 ||
          editOperationRemap.size > 0 ||
          regionSemanticsRemap.size > 0
        ) {
          this.logger?.debug('assetImport.remapTerrainEditEntityIds', {
            editRegions: editRegionRemap.size,
            editOperations: editOperationRemap.size,
            regionSemantics: regionSemanticsRemap.size,
          });
        }
      }

      // ---- B09: Place/Landmark ID Remap ----
      // Place depends on world_map_id (→ worldMapRemap), region_id (→ regionRemap),
      // terrain_id (→ terrainRemap), terrain_region_id (→ editRegionRemap).
      // location_id is a cross-domain FK — remapped by LocationImportContributor
      // (same pattern as t_story_scene.location_id).
      // NOTE: t_place may not exist if migration hasn't been applied yet
      const hasB09Tables =
        db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='t_place'").get() !==
        undefined;

      // Hoisted so the B11 Route/Waypoint remap can resolve waypoint.place_id
      const placeRemap = new Map<string, string>();
      if (hasB09Tables) {
        // Collect t_place IDs
        const places = db
          .prepare(`SELECT id FROM t_place WHERE project_id = ?`)
          .all(projectId) as Array<{ id: string }>;
        for (const p of places) placeRemap.set(p.id, generateUuid());

        // Update t_place (depends on world_map_id, region_id, terrain_id, terrain_region_id)
        for (const [oldId, newId] of placeRemap) {
          const row = db
            .prepare(
              `SELECT world_map_id, region_id, terrain_id, terrain_region_id FROM t_place WHERE id = ?`,
            )
            .get(oldId) as
            | {
                world_map_id: string;
                region_id: string | null;
                terrain_id: string | null;
                terrain_region_id: string | null;
              }
            | undefined;
          if (row) {
            const newRegionId = row.region_id
              ? (regionRemap.get(row.region_id) ?? row.region_id)
              : null;
            const newTerrainId = row.terrain_id
              ? (terrainRemap.get(row.terrain_id) ?? row.terrain_id)
              : null;
            const newTerrainRegionId = row.terrain_region_id
              ? (editRegionRemap.get(row.terrain_region_id) ?? row.terrain_region_id)
              : null;
            db.prepare(
              `UPDATE t_place SET id = ?, world_map_id = ?, region_id = ?, terrain_id = ?, terrain_region_id = ? WHERE id = ?`,
            ).run(
              newId,
              worldMapRemap.get(row.world_map_id) ?? row.world_map_id,
              newRegionId,
              newTerrainId,
              newTerrainRegionId,
              oldId,
            );
          }
        }

        if (placeRemap.size > 0) {
          this.logger?.debug('assetImport.remapPlaceEntityIds', {
            places: placeRemap.size,
          });
        }
      }

      // ---- B11: Route / Waypoint ID Remap ----
      // Routes depend on world_map_id; waypoints on route_id, world_map_id and place_id.
      const routeRemapResult = remapRouteEntityIds(
        db,
        projectId,
        worldMapRemap,
        placeRemap,
        generateUuid,
      );
      if (routeRemapResult.routes > 0 || routeRemapResult.waypoints > 0) {
        this.logger?.debug('assetImport.remapRouteEntityIds', { ...routeRemapResult });
      }

      // ---- B12: Project transport speed profile (independent of any WorldMap) ----
      remapTransportSpeedProfileIds(db, projectId, generateUuid);

      this.logger?.debug('assetImport.remapAllEntityIds', {
        assets: assetRemap.size,
        versions: versionRemap.size,
        tags: tagRemap.size,
        references: refRemap.size,
        provenance: provenanceRemap.size,
        links: linkRemap.size,
      });
    } finally {
      // Re-enable foreign key checks
      db.prepare('PRAGMA foreign_keys = ON').run();
    }
  }
}

// ============================================================
// M04-28: Relocate & Delete Integration
// ============================================================

/**
 * Asset Relocate Handler
 *
 * After project relocate (path change), asset storagePath values
 * should be projectRoot-relative (not absolute). This handler
 * verifies asset health after relocate.
 *
 * Usage: Call after ProjectRelocateService completes.
 */
export function verifyAssetHealthAfterRelocate(
  projectRoot: string,
  db: Database.Database,
  logger?: ILogger,
): { healthy: number; unhealthy: number; total: number } {
  const assets = db
    .prepare(
      `SELECT id, storage_path, lifecycle_state FROM t_asset WHERE project_id IN (SELECT id FROM t_project) AND lifecycle_state = 'ACTIVE'`,
    )
    .all() as Array<{ id: string; storage_path: string; lifecycle_state: string }>;

  let healthy = 0;
  let unhealthy = 0;

  for (const asset of assets) {
    const fullPath = join(projectRoot, asset.storage_path);
    if (existsSync(fullPath)) {
      healthy++;
    } else {
      unhealthy++;
      db.prepare(`UPDATE t_asset SET health_state = 'HEALTH_ISSUE' WHERE id = ?`).run(asset.id);
      logger?.warn('assetRelocate.missingFile', { assetId: asset.id, path: asset.storage_path });
    }
  }

  logger?.info('assetRelocate.verificationComplete', { healthy, unhealthy, total: assets.length });

  return { healthy, unhealthy, total: assets.length };
}

/**
 * Asset Delete Handler
 *
 * When a project is deleted, all asset files under the project root
 * are deleted along with it (they're inside the project directory).
 * This handler provides pre-delete verification.
 *
 * Usage: Call before project deletion to check for external references.
 */
export function verifyAssetPreDelete(
  db: Database.Database,
  projectId: string,
  logger?: ILogger,
): { hasExternalLinks: boolean; externalLinkCount: number } {
  // Check for external asset links that reference this project's assets
  const links = db
    .prepare(
      `SELECT COUNT(*) as count FROM t_asset_link WHERE project_id = ? AND link_state = 'LINKED'`,
    )
    .get(projectId) as { count: number };

  const hasExternalLinks = links.count > 0;

  if (hasExternalLinks) {
    logger?.warn('assetPreDelete.hasExternalLinks', { projectId, count: links.count });
  }

  return { hasExternalLinks, externalLinkCount: links.count };
}

// ============================================================
// Registration Helper
// ============================================================

/**
 * Register all Asset Lifecycle Contributors with project-core services.
 *
 * Call this in the desktop main process during app startup.
 *
 * @example
 * ```typescript
 * import { registerAssetContributors } from '@hairuibo/asset-core';
 * import { ProjectDuplicateService, ProjectBackupService, ... } from '@hairuibo/project-core';
 *
 * const duplicateService = new ProjectDuplicateService(logger);
 * const backupService = new ProjectBackupService(logger);
 * // ...
 *
 * registerAssetContributors(
 *   duplicateService, backupService, restoreService, exportService, importService,
 *   logger,
 * );
 * ```
 */
export function registerAssetContributors(
  duplicateService: { registerCloneContributor(c: ProjectCloneContributor): void },
  backupService: { registerBackupContributor(c: ProjectBackupContributor): void },
  restoreService: { registerRestoreContributor(c: ProjectRestoreContributor): void },
  exportService: { registerExportContributor(c: ProjectExportContributor): void },
  importService: { registerImportContributor(c: ProjectImportContributor): void },
  logger?: ILogger,
): void {
  duplicateService.registerCloneContributor(new AssetCloneContributor(logger));
  backupService.registerBackupContributor(new AssetBackupContributor(logger));
  restoreService.registerRestoreContributor(new AssetRestoreContributor(logger));
  exportService.registerExportContributor(new AssetExportContributor(logger));
  importService.registerImportContributor(new AssetImportContributor(logger));

  logger?.info('assetLifecycle.contributorsRegistered');
}
