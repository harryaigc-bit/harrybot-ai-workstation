/**
 * Terrain Normalization Service — M08-B07
 *
 * Business logic layer for Terrain normalization operations.
 * Converts B06 NormalizedSourceDescriptor → unified Terrain facts
 * that B08 (Terrain Editing) will consume.
 *
 * Operations:
 * - normalizeTerrain: full normalization pipeline for a WorldMap
 * - getTerrain: read terrain for a WorldMap
 * - deleteTerrain: remove terrain (soft delete)
 * - getTerrainSources: read source provenance for a terrain
 * - renormalizeTerrain (Pre-M14): append a new terrain VERSION from re-bound sources
 *
 * Pre-M14 provenance: every normalization pins each source to an Asset VERSION
 * (terrain-source-pinning) and appends an immutable t_terrain_version row. A source whose
 * Asset changed after binding is refused (TERRAIN_SOURCE_VERSION_CONFLICT); an existing
 * terrain is never moved to newer source content implicitly.
 *
 * Design:
 * - Transactional: normalization writes t_terrain + t_terrain_source atomically
 * - Project-scoped: all methods require projectId for FK safety
 * - Source immutability: B06 original source is read-only
 * - Deterministic: same source + same settings + same version → same result
 * - No mesh/vertex/texture storage (B08 owns terrain mesh data)
 *
 * BOUNDARY: no terrain mesh, no editing, no LOD, no passability,
 * no MapScale mutation, no IPC/UI/renderer.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { MapScale, SamplingRecipeAuthoring } from '@hairuibo/shared-types';
import {
  parseStoredTerrainPlacement,
  TERRAIN_NORMALIZATION_VERSION,
  DEFAULT_TERRAIN_NORMALIZATION_SETTINGS,
  normalizeTerrain,
  type NormalizedTerrain,
  type TerrainNormalizationResult,
  type TerrainNormalizationSettings,
  type CreateTerrainInput,
  type NormalizedHeightmapTerrain,
} from '@hairuibo/world-map-core';
import type { Map3DNormalizedSourceDescriptor } from '@hairuibo/world-map-core';
import type { WorldMap3DSourceBinding } from './world-map-3d-import-service';
import { WorldMapRepository, type WorldMapRow } from '../repositories/world-map-repository';
import { TerrainRepository, type TerrainRow } from '../repositories/terrain-repository';
import {
  TerrainSourceRepository,
  type TerrainSourceRow,
  type CreateTerrainSourceInput,
} from '../repositories/terrain-source-repository';
import { generateUuid } from '../repositories/uuid';
import {
  TerrainVersionRepository,
  type TerrainVersionRow,
} from '../repositories/terrain-version-repository';
import { TerrainVersionSnapshotRepository } from '../repositories/terrain-version-snapshot-repository';
import { buildSamplingRecipe, SamplingRecipeError } from './terrain-historical-records';
import {
  applyTerrainSourcePins,
  planTerrainSourcePins,
  terrainSourceFingerprint,
} from './terrain-source-pinning';

// ---- Types ----

/** Options for terrain normalization */
export interface NormalizeTerrainOptions {
  readonly projectId: string;
  readonly worldMapId: string;
  /** Override normalization settings (default: current version) */
  readonly settings?: TerrainNormalizationSettings;
  /** Override B06 handoff (default: auto-fetch from WorldMap3DImportService) */
  readonly handoff?: Map3DB07HandoffPackage;
  /**
   * CR-02a: sampling parameters for the heightmap source of the version being created. The recipe
   * is completed from the PINNED source, validated and stored in the same transaction as the
   * version; an invalid recipe fails the whole normalization. Absent = no recipe (the version is
   * recorded as SAMPLING_RECIPE_MISSING; nothing is guessed).
   */
  readonly samplingRecipe?: SamplingRecipeAuthoring;
}

/** B07 handoff package (re-exported from B06 service for convenience) */
export interface Map3DB07HandoffPackage {
  readonly worldMapId: string;
  readonly target: string;
  readonly worldMapScale: MapScale | null;
  readonly sources: readonly WorldMap3DSourceBinding[];
}

/** Terrain with its source records */
export interface TerrainWithSources {
  readonly terrain: TerrainRow;
  readonly sources: readonly TerrainSourceRow[];
  /** Pre-M14: the terrain version written by this normalization (normalize/renormalize only). */
  readonly version?: TerrainVersionRow;
}

/** Pre-M14: re-normalization into a new terrain version (optimistic concurrency). */
export interface RenormalizeTerrainOptions extends NormalizeTerrainOptions {
  /** The current version id the caller saw (null for a legacy terrain without versions). */
  readonly expectedCurrentVersionId: string | null;
}

// ---- Service ----

export class TerrainNormalizationService {
  private readonly db: Database.Database;
  private readonly worldMapRepo: WorldMapRepository;
  private readonly terrainRepo: TerrainRepository;
  private readonly terrainSourceRepo: TerrainSourceRepository;
  private readonly versionRepo: TerrainVersionRepository;
  private readonly snapshotRepo: TerrainVersionSnapshotRepository;

  constructor(db: Database.Database) {
    this.db = db;
    this.worldMapRepo = new WorldMapRepository(db);
    this.terrainRepo = new TerrainRepository(db);
    this.terrainSourceRepo = new TerrainSourceRepository(db);
    this.versionRepo = new TerrainVersionRepository(db);
    this.snapshotRepo = new TerrainVersionSnapshotRepository(db);
  }

  // ---- Normalization ----

  /**
   * Normalize terrain for a WorldMap.
   *
   * Flow:
   * 1. Verify WorldMap exists in project
   * 2. Check no existing terrain (or re-normalize if FAILED)
   * 3. Get B06 handoff (source descriptors + scale)
   * 4. Run normalizer (pure computation)
   * 5. Persist t_terrain + t_terrain_source atomically
   *
   * @throws HairuiboError if WorldMap not found, no sources, or normalization fails
   */
  normalizeTerrain(options: NormalizeTerrainOptions): TerrainWithSources {
    const { projectId, worldMapId, settings } = options;

    // 1. Verify WorldMap exists in project
    this.requireWorldMap(worldMapId, projectId);

    // 2. Check existing terrain
    const existing = this.terrainRepo.findByWorldMapId(worldMapId, projectId);
    if (existing !== null && existing.status === 'NORMALIZED') {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_ALREADY_EXISTS,
        `WorldMap ${worldMapId} already has a NORMALIZED terrain`,
        { worldMapId, projectId, terrainId: existing.id },
      );
    }

    // 3. Get B06 handoff
    const handoff = options.handoff ?? null;
    if (handoff === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_NO_SOURCES,
        `No B06 handoff provided for WorldMap ${worldMapId}. Call WorldMap3DImportService.getB07Handoff() first.`,
        { worldMapId, projectId },
      );
    }

    if (handoff.sources.length === 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_NO_SOURCES,
        `WorldMap ${worldMapId} has no bound 3D/heightmap sources`,
        { worldMapId, projectId },
      );
    }

    // Pre-M14: every source must still be the content that was bound (read-only check)
    const pinPlans = planTerrainSourcePins(this.db, projectId, handoff.sources);

    // 4. Separate MODEL and HEIGHTMAP descriptors
    let modelDescriptor: Map3DNormalizedSourceDescriptor | null = null;
    let heightmapDescriptor: Map3DNormalizedSourceDescriptor | null = null;
    for (const source of handoff.sources) {
      if (source.descriptor.sourceType === 'MODEL') {
        modelDescriptor = source.descriptor;
      } else {
        heightmapDescriptor = source.descriptor;
      }
    }

    // 5. Run normalizer (pure computation)
    const terrainId = existing?.id ?? generateUuid();
    let result: TerrainNormalizationResult;
    try {
      result = normalizeTerrain({
        terrainId,
        worldMapId,
        projectId,
        worldMapScale: handoff.worldMapScale,
        modelDescriptor,
        heightmapDescriptor,
        settings: settings ?? DEFAULT_TERRAIN_NORMALIZATION_SETTINGS,
      });
    } catch (error: unknown) {
      // Persist FAILED terrain record
      this.persistFailedTerrain(
        existing,
        terrainId,
        worldMapId,
        projectId,
        handoff.worldMapScale,
        error,
      );
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_NORMALIZATION_FAILED,
        `Terrain normalization failed for WorldMap ${worldMapId}: ${error instanceof Error ? error.message : String(error)}`,
        { worldMapId, projectId, error: String(error) },
      );
    }

    // 6. Persist t_terrain + t_terrain_source atomically
    return this.db.transaction((): TerrainWithSources => {
      // Pre-M14 bridge fix: a FAILED / PENDING terrain is re-normalized IN PLACE (same id).
      // The previous soft-delete + insert collided with the B07 UNIQUE(world_map_id) index,
      // which does not exclude soft-deleted rows, so a retry after a failure could never succeed.
      let terrain: TerrainRow;
      if (existing !== null) {
        this.terrainSourceRepo.deleteByTerrainId(existing.id);
        this.db
          .prepare(`UPDATE t_terrain SET normalization_version = ? WHERE id = ?`)
          .run(result.terrain.normalizationVersion, existing.id);
        terrain = this.terrainRepo.update(existing.id, {
          worldMapScaleJson: this.toCreateInput(result.terrain).worldMapScaleJson,
        });
      } else {
        terrain = this.terrainRepo.create(this.toCreateInput(result.terrain));
      }

      // Update status to NORMALIZED
      const updated = this.terrainRepo.update(terrain.id, {
        status: 'NORMALIZED',
        modelJson: result.terrain.model !== null ? JSON.stringify(result.terrain.model) : null,
        heightmapJson:
          result.terrain.heightmap !== null ? JSON.stringify(result.terrain.heightmap) : null,
        canonicalBoundsJson:
          result.terrain.canonicalBounds !== null
            ? JSON.stringify(result.terrain.canonicalBounds)
            : null,
      });

      // Create source records
      // Pre-M14 fix: sources reference the PERSISTED terrain row (RepositoryBase.create assigns
      // its own id; the normalizer's pre-generated id was never written, so the FK failed).
      const sourceInputs = this.toSourceInputs(
        updated.id,
        result.terrain,
        handoff.sources,
        projectId,
      );
      const sources = sourceInputs.map((input) => this.terrainSourceRepo.create(input));

      // Pre-M14: pin sources to asset versions and record version 1
      const version = this.appendVersion(updated, applyTerrainSourcePins(this.db, pinPlans), {
        heightmap: result.terrain.heightmap,
        descriptor: heightmapDescriptor,
        authoring: options.samplingRecipe,
      });

      return { terrain: updated, sources, version };
    })();
  }

  /**
   * Pre-M14: re-normalize a NORMALIZED terrain into a NEW version.
   *
   * The terrain id (and everything attached to it: placement, elevation mapping, edit
   * regions, Places) stays the same. Older versions and the asset versions they pinned are
   * never modified. The caller must name the current version it saw; a mismatch is a
   * TERRAIN_VERSION_CONFLICT. A failed normalization leaves the terrain unchanged.
   */
  renormalizeTerrain(options: RenormalizeTerrainOptions): TerrainWithSources {
    const { projectId, worldMapId, settings } = options;
    this.requireWorldMap(worldMapId, projectId);

    const existing = this.terrainRepo.findByWorldMapId(worldMapId, projectId);
    if (existing === null || existing.status !== 'NORMALIZED') {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_NOT_FOUND,
        `WorldMap ${worldMapId} has no NORMALIZED terrain to re-normalize`,
        { worldMapId, projectId },
      );
    }
    const current = this.versionRepo.findCurrent(existing.id, projectId);
    if ((current?.id ?? null) !== options.expectedCurrentVersionId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_VERSION_CONFLICT,
        `Terrain ${existing.id} is at version ${current?.versionNumber ?? 'none'}, not the expected one`,
        { terrainId: existing.id, currentVersionId: current?.id ?? null },
      );
    }

    const handoff = options.handoff ?? null;
    if (handoff === null || handoff.sources.length === 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_NO_SOURCES,
        `WorldMap ${worldMapId} has no bound 3D/heightmap sources`,
        { worldMapId, projectId },
      );
    }
    const pinPlans = planTerrainSourcePins(this.db, projectId, handoff.sources);

    let modelDescriptor: Map3DNormalizedSourceDescriptor | null = null;
    let heightmapDescriptor: Map3DNormalizedSourceDescriptor | null = null;
    for (const source of handoff.sources) {
      if (source.descriptor.sourceType === 'MODEL') modelDescriptor = source.descriptor;
      else heightmapDescriptor = source.descriptor;
    }

    let result: TerrainNormalizationResult;
    try {
      result = normalizeTerrain({
        terrainId: existing.id,
        worldMapId,
        projectId,
        worldMapScale: handoff.worldMapScale,
        modelDescriptor,
        heightmapDescriptor,
        settings: settings ?? DEFAULT_TERRAIN_NORMALIZATION_SETTINGS,
      });
    } catch (error: unknown) {
      // The terrain and its current version stay untouched.
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_NORMALIZATION_FAILED,
        `Terrain re-normalization failed for WorldMap ${worldMapId}: ${error instanceof Error ? error.message : String(error)}`,
        { worldMapId, projectId, error: String(error) },
      );
    }

    return this.db.transaction((): TerrainWithSources => {
      const input = this.toCreateInput(result.terrain);
      this.db
        .prepare(`UPDATE t_terrain SET normalization_version = ? WHERE id = ?`)
        .run(result.terrain.normalizationVersion, existing.id);
      const updated = this.terrainRepo.update(existing.id, {
        status: 'NORMALIZED',
        modelJson: input.modelJson,
        heightmapJson: input.heightmapJson,
        canonicalBoundsJson: input.canonicalBoundsJson,
        worldMapScaleJson: input.worldMapScaleJson,
      });
      this.terrainSourceRepo.deleteByTerrainId(existing.id);
      const sources = this.toSourceInputs(
        existing.id,
        result.terrain,
        handoff.sources,
        projectId,
      ).map((sourceInput) => this.terrainSourceRepo.create(sourceInput));
      const version = this.appendVersion(updated, applyTerrainSourcePins(this.db, pinPlans), {
        heightmap: result.terrain.heightmap,
        descriptor: heightmapDescriptor,
        authoring: options.samplingRecipe,
      });
      return { terrain: updated, sources, version };
    })();
  }

  /** Every version of a terrain, oldest first (Pre-M14). */
  listTerrainVersions(terrainId: string, projectId: string): readonly TerrainVersionRow[] {
    return this.versionRepo.listByTerrain(terrainId, projectId);
  }

  // ---- Queries ----

  /** Get terrain for a WorldMap */
  getTerrain(worldMapId: string, projectId: string): TerrainWithSources | null {
    const terrain = this.terrainRepo.findByWorldMapId(worldMapId, projectId);
    if (terrain === null) return null;
    const sources = this.terrainSourceRepo.findByTerrainIdAndProject(terrain.id, projectId);
    return { terrain, sources };
  }

  /** Get terrain by terrain ID */
  getTerrainById(terrainId: string, projectId: string): TerrainWithSources | null {
    const terrain = this.terrainRepo.findById(terrainId);
    if (terrain === null || terrain.projectId !== projectId) return null;
    const sources = this.terrainSourceRepo.findByTerrainIdAndProject(terrain.id, projectId);
    return { terrain, sources };
  }

  /** Get all terrains for a project */
  listTerrains(projectId: string): readonly TerrainRow[] {
    return this.terrainRepo.findByProjectId(projectId);
  }

  /** Get source provenance for a terrain */
  getTerrainSources(terrainId: string, projectId: string): readonly TerrainSourceRow[] {
    return this.terrainSourceRepo.findByTerrainIdAndProject(terrainId, projectId);
  }

  /** Delete terrain for a WorldMap (soft delete) */
  deleteTerrain(worldMapId: string, projectId: string): void {
    const terrain = this.terrainRepo.findByWorldMapId(worldMapId, projectId);
    if (terrain === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_NOT_FOUND,
        `No terrain found for WorldMap ${worldMapId}`,
        { worldMapId, projectId },
      );
    }
    this.db.transaction(() => {
      this.terrainSourceRepo.deleteByTerrainId(terrain.id);
      this.terrainRepo.softDelete(terrain.id);
    })();
  }

  // ---- Helpers ----

  private requireWorldMap(worldMapId: string, projectId: string): WorldMapRow {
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

  /**
   * Append the next TerrainVersion and, in the SAME transaction (the callers' db.transaction),
   * record its immutable children:
   * - the Placement snapshot: the validated live placement at this moment (an explicit identity when
   *   none is stored). A stored placement that no longer validates is not snapshotted (the version
   *   keeps working, its Placement is reported as missing; nothing is repaired or guessed).
   * - the SamplingRecipe, only when the caller supplied sampling parameters for a heightmap source.
   * Any failure here aborts the whole normalization.
   */
  private appendVersion(
    terrain: TerrainRow,
    pinned: ReturnType<typeof applyTerrainSourcePins>,
    context: {
      readonly heightmap: NormalizedHeightmapTerrain | null;
      readonly descriptor: Map3DNormalizedSourceDescriptor | null;
      readonly authoring: SamplingRecipeAuthoring | undefined;
    },
  ): TerrainVersionRow {
    const created = this.versionRepo.create({
      projectId: terrain.projectId,
      terrainId: terrain.id,
      normalizationVersion: terrain.normalizationVersion,
      sourceFingerprint: terrainSourceFingerprint(pinned),
      canonicalBoundsJson:
        terrain.canonicalBounds !== null ? JSON.stringify(terrain.canonicalBounds) : null,
      sources: pinned,
    });

    const placement = parseStoredTerrainPlacement(
      this.terrainRepo.findPlacementJson(terrain.id, terrain.projectId),
    );
    if (placement.ok) {
      this.snapshotRepo.insertPlacementSnapshot({
        projectId: terrain.projectId,
        terrainId: terrain.id,
        terrainVersionId: created.id,
        placement: placement.placement,
        capturedAsDefaultIdentity: placement.isDefault,
      });
    }

    if (context.authoring !== undefined) {
      this.recordSamplingRecipe(terrain, created, context.authoring, context);
    }
    return created;
  }

  private recordSamplingRecipe(
    terrain: TerrainRow,
    version: TerrainVersionRow,
    authoring: SamplingRecipeAuthoring,
    context: {
      readonly heightmap: NormalizedHeightmapTerrain | null;
      readonly descriptor: Map3DNormalizedSourceDescriptor | null;
    },
  ): void {
    const pin = version.sources.find((source) => source.sourceType === 'HEIGHTMAP');
    const raster = context.descriptor?.heightmap ?? null;
    if (pin === undefined || context.heightmap === null || raster === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_SAMPLING_RECIPE_INVALID,
        'A sampling recipe needs a heightmap source in the terrain version being created',
        { terrainId: terrain.id },
      );
    }
    try {
      const built = buildSamplingRecipe(authoring, {
        assetId: pin.sourceAssetId,
        assetVersionId: pin.assetVersionId,
        sha256: pin.sourceHashSha256,
        sizeBytes: pin.fileSizeBytes,
        bitDepth: context.heightmap.bitDepth,
        width: context.heightmap.width,
        height: context.heightmap.height,
        rasterFormat: raster.rasterFormat,
        interlaced: raster.interlaced,
      });
      this.snapshotRepo.insertSamplingRecipe({
        projectId: terrain.projectId,
        terrainId: terrain.id,
        terrainVersionId: version.id,
        recipe: built.recipe,
      });
    } catch (error) {
      if (error instanceof SamplingRecipeError) {
        throw new HairuiboError(
          error.kind === 'SOURCE_MISMATCH'
            ? WORLD_MAP_ERROR_CODES.TERRAIN_SAMPLING_RECIPE_SOURCE_MISMATCH
            : WORLD_MAP_ERROR_CODES.TERRAIN_SAMPLING_RECIPE_INVALID,
          error.message,
          {
            terrainId: terrain.id,
            issues: error.issues.slice(0, 8).map((i) => `${i.field}: ${i.message}`),
          },
        );
      }
      throw error;
    }
  }

  private toCreateInput(terrain: NormalizedTerrain): CreateTerrainInput {
    return {
      projectId: terrain.projectId,
      worldMapId: terrain.worldMapId,
      normalizationVersion: terrain.normalizationVersion,
      modelJson: terrain.model !== null ? JSON.stringify(terrain.model) : null,
      heightmapJson: terrain.heightmap !== null ? JSON.stringify(terrain.heightmap) : null,
      canonicalBoundsJson:
        terrain.canonicalBounds !== null ? JSON.stringify(terrain.canonicalBounds) : null,
      worldMapScaleJson:
        terrain.worldMapScale !== null ? JSON.stringify(terrain.worldMapScale) : null,
    };
  }

  private toSourceInputs(
    terrainId: string,
    terrain: NormalizedTerrain,
    bindings: readonly WorldMap3DSourceBinding[],
    projectId: string,
  ): CreateTerrainSourceInput[] {
    return bindings.map((binding) => ({
      projectId,
      terrainId,
      sourceAssetId: binding.assetId,
      sourceType: binding.descriptor.sourceType,
      adapterId: binding.descriptor.adapterId,
      sourceHashSha256: binding.descriptor.provenance.sourceHashSha256,
      normalizationVersion: terrain.normalizationVersion,
    }));
  }

  private persistFailedTerrain(
    existing: TerrainRow | null,
    _terrainId: string,
    worldMapId: string,
    projectId: string,
    worldMapScale: MapScale | null,
    _error: unknown,
  ): void {
    const scaleJson = worldMapScale !== null ? JSON.stringify(worldMapScale) : null;
    this.db.transaction(() => {
      if (existing !== null) {
        // Pre-M14 bridge fix: mark the existing row FAILED in place (no UNIQUE collision).
        this.terrainSourceRepo.deleteByTerrainId(existing.id);
        this.terrainRepo.update(existing.id, {
          status: 'FAILED',
          modelJson: null,
          heightmapJson: null,
          canonicalBoundsJson: null,
          worldMapScaleJson: scaleJson,
        });
        return;
      }
      const created = this.terrainRepo.create({
        projectId,
        worldMapId,
        normalizationVersion: TERRAIN_NORMALIZATION_VERSION,
        modelJson: null,
        heightmapJson: null,
        canonicalBoundsJson: null,
        worldMapScaleJson: scaleJson,
      });
      this.terrainRepo.update(created.id, { status: 'FAILED' });
    })();
  }
}
