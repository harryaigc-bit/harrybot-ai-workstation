/**
 * World Map Integration Service — Pre-M14 World Map integration reservation
 *
 * The read/bind surface a future 3D renderer and the M14 UI use to attach to the ONE
 * canonical World Map data model. It adds no second map store: every answer is derived
 * from t_world_map / t_terrain / t_place / t_location rows that already exist, plus the
 * Pre-M14 tables (terrain versions, pinned sources, work links).
 *
 * Operations:
 * - loadRendererView     WorldMapId    → map + frames + terrain metadata + capabilities
 * - getTerrainDescriptor TerrainId     → terrain metadata, placement, versions, provenance
 * - validateTerrain      WorldMapId    → INVALID_SOURCE / MISSING_ASSET / VERSION_CONFLICT /
 *                                         UNSUPPORTED_STATE (optionally re-reading files)
 * - setTerrainPlacement  TerrainId     → store / clear the map ↔ terrain transform
 * - resolveFeature       MapFeatureId  → canonical Place + relations (B09: Place IS the feature)
 * - getLocationTransform LocationId    → every map anchor of a Location, in both frames
 * - link / unlink / list Portfolio work ↔ World Map
 * - getAssetTerrainUsage AssetId       → which terrain versions pin which asset versions
 *
 * BOUNDARY: metadata only. No renderer, no mesh, no geometry sampling, no terrain editing.
 * terrainEditing3d is always NOT_IMPLEMENTED; view3d is the single Main-owned constant
 * VIEW3D_READONLY_PREVIEW below (the read-only preview, CR-06c). Errors are HairuiboError with a
 * Chinese message; a cross-project id answers NOT_FOUND without revealing the owner.
 */

import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  HairuiboError,
  LOCATION_ERROR_CODES,
  WORLD_MAP_ERROR_CODES,
  type HairuiboErrorCode,
} from '@hairuibo/error-codes';
import {
  TERRAIN_COORDINATE_FRAME,
  TERRAIN_SOURCE_FORMATS,
  WORLD_MAP_COORDINATE_FRAME,
  WORLD_MAP_FRAME_ID,
  WORLD_MAP_INTEGRATION_CONTRACT_VERSION,
  type LocationMapAnchor,
  type LocationMapTransform,
  type MapFeatureRelation,
  type MapFeatureResolution,
  type MapFramePoint,
  type TerrainAssetUsage,
  type TerrainHistoricalBlocker,
  type TerrainHistoricalPlacement,
  type TerrainHistoricalSamplingRecipe,
  type TerrainHistoricalSourceState,
  type TerrainVersionHistoricalFlags,
  type TerrainVersionHistoricalView,
  type TerrainFramePoint,
  type TerrainIntegrationDescriptor,
  type TerrainPlacement,
  type TerrainSourceFormat,
  type TerrainSourceProvenance,
  type TerrainValidationReport,
  type TerrainVersion,
  type WorldMap,
  type WorldMapRendererCapabilities,
  type WorldMapRendererLoad,
  type WorldMapWorkLink,
} from '@hairuibo/shared-types';
import {
  WORLD_MAP_3D_SOURCE_ROLES,
  WORLD_MAP_DOMAIN_TYPE,
  WORLD_MAP_TARGET_TYPE,
  evaluateTerrainIntegration,
  mapPointToTerrain,
  parseStoredTerrainPlacement,
  validateTerrainPlacement,
  type TerrainSourceContentCheck,
  type TerrainValidationAssetFacts,
  type TerrainValidationAssetVersionFacts,
  type TerrainValidationBinding,
} from '@hairuibo/world-map-core';
import { LocationRepository } from '../repositories/location-repository';
import { PlaceRepository, type PlaceRow } from '../repositories/place-repository';
import { SpatialAreaRepository } from '../repositories/spatial-area-repository';
import { TerrainRepository, type TerrainRow } from '../repositories/terrain-repository';
import { TerrainSourceRepository } from '../repositories/terrain-source-repository';
import {
  TerrainVersionRepository,
  type TerrainVersionRow,
  type TerrainVersionSourceRow,
} from '../repositories/terrain-version-repository';
import {
  TerrainVersionSnapshotRepository,
  type VersionRecordPresence,
} from '../repositories/terrain-version-snapshot-repository';
import { WorldMapRepository, type WorldMapRow } from '../repositories/world-map-repository';
import { WorldMapWorkLinkRepository } from '../repositories/world-map-work-link-repository';
import {
  StoragePathAssetContentReader,
  type AssetContentReader,
} from './map-3d-asset-content-reader';

/**
 * Main-owned capability: the read-only 3D terrain preview inside the World Map page (CR-06c, DEC-09b).
 * 'NOT_IMPLEMENTED' hides the preview switch in the Renderer; 'READY' offers it. This is the single place
 * that decides; it is never computed from, or exported to, the Renderer. Rollback = set it back.
 */
const VIEW3D_READONLY_PREVIEW: WorldMapRendererCapabilities['view3d'] = 'READY';

export interface WorldMapIntegrationServiceOptions {
  /** Project root: required to re-read source files (validateTerrain verifyContent). */
  readonly projectRoot?: string;
  /** Content reader (default: StoragePathAssetContentReader bounded to projectRoot). */
  readonly contentReader?: AssetContentReader;
}

export interface ValidateTerrainOptions {
  /** Re-read every source file and verify size + SHA-256 (needs a project root). */
  readonly verifyContent: boolean;
}

/** Asset lifecycle states that mean "gone". */
const GONE_LIFECYCLE_STATES = new Set(['PURGED', 'FORCE_DELETED']);

interface ContentLocation {
  readonly assetId: string;
  readonly storagePath: string;
  readonly sizeBytes: number;
  readonly expectedHash: string;
}

function notFound(
  code: HairuiboErrorCode,
  message: string,
  context: Record<string, unknown>,
): HairuiboError {
  return new HairuiboError(code, message, context);
}

export class WorldMapIntegrationService {
  private readonly db: Database.Database;
  private readonly worldMaps: WorldMapRepository;
  private readonly terrains: TerrainRepository;
  private readonly terrainSources: TerrainSourceRepository;
  private readonly versions: TerrainVersionRepository;
  private readonly snapshots: TerrainVersionSnapshotRepository;
  private readonly places: PlaceRepository;
  private readonly locations: LocationRepository;
  private readonly areas: SpatialAreaRepository;
  private readonly workLinks: WorldMapWorkLinkRepository;
  private readonly contentReader: AssetContentReader | null;

  constructor(db: Database.Database, options: WorldMapIntegrationServiceOptions = {}) {
    this.db = db;
    this.worldMaps = new WorldMapRepository(db);
    this.terrains = new TerrainRepository(db);
    this.terrainSources = new TerrainSourceRepository(db);
    this.versions = new TerrainVersionRepository(db);
    this.snapshots = new TerrainVersionSnapshotRepository(db);
    this.places = new PlaceRepository(db);
    this.locations = new LocationRepository(db);
    this.areas = new SpatialAreaRepository(db);
    this.workLinks = new WorldMapWorkLinkRepository(db);
    this.contentReader =
      options.contentReader ??
      (options.projectRoot !== undefined
        ? new StoragePathAssetContentReader({ projectRoot: options.projectRoot })
        : null);
  }

  // ---- Renderer load / terrain ----------------------------------------------------

  /** Everything a renderer needs to load one World Map (record-level validation only). */
  loadRendererView(projectId: string, worldMapId: string): WorldMapRendererLoad {
    const worldMap = this.requireWorldMap(projectId, worldMapId);
    const terrainRow = this.terrains.findByWorldMapId(worldMapId, projectId);
    const terrain = terrainRow !== null ? this.describeTerrain(terrainRow) : null;
    const validation = this.evaluate(worldMap.id, terrainRow, terrain, false);
    return {
      contractVersion: WORLD_MAP_INTEGRATION_CONTRACT_VERSION,
      worldMap,
      mapFrame: WORLD_MAP_COORDINATE_FRAME,
      terrainFrame: TERRAIN_COORDINATE_FRAME,
      terrain,
      capabilities: {
        map2d: 'READY',
        terrainData: validation.state,
        view3d: VIEW3D_READONLY_PREVIEW,
        terrainEditing3d: 'NOT_IMPLEMENTED',
        supportedTerrainSourceFormats: TERRAIN_SOURCE_FORMATS,
      },
      validation,
      workId: this.liveWorkIdOf(projectId, worldMapId),
    };
  }

  /** Terrain metadata (never mesh data) with placement, versions and provenance. */
  getTerrainDescriptor(projectId: string, terrainId: string): TerrainIntegrationDescriptor {
    return this.describeTerrain(this.requireTerrain(projectId, terrainId));
  }

  /**
   * CR-02a: read-only description of ONE exact TerrainVersion (HISTORICAL_VERSION view).
   *
   * It uses only that version's own records: its pinned sources, its stored SamplingRecipe and its
   * stored Placement snapshot. It never reads the live Placement, the live ElevationMapping or the
   * Asset's current version, never moves the current-version pointer, and never writes. What is not
   * recorded is reported (SAMPLING_RECIPE_MISSING, HISTORICAL_SNAPSHOT_MISSING, ...), not replaced.
   * CURRENT_LIVE is the unchanged getTerrainDescriptor.
   */
  getTerrainVersionHistoricalView(
    projectId: string,
    terrainId: string,
    terrainVersionId: string,
  ): TerrainVersionHistoricalView {
    const terrain = this.requireTerrain(projectId, terrainId);
    const row = this.versions
      .listByTerrain(terrain.id, projectId)
      .find((candidate) => candidate.id === terrainVersionId);
    if (row === undefined) {
      throw notFound(WORLD_MAP_ERROR_CODES.TERRAIN_VERSION_NOT_FOUND, '地形版本不存在', {
        terrainId,
        terrainVersionId,
      });
    }
    const sources = row.sources.map((source) => this.historicalSourceState(projectId, source));
    const hasHeightmap = row.sources.some((source) => source.sourceType === 'HEIGHTMAP');

    let placement: TerrainHistoricalPlacement;
    try {
      const snapshot = this.snapshots.findPlacementSnapshot(row.id, projectId);
      placement =
        snapshot === null
          ? { status: 'MISSING', blocker: 'HISTORICAL_SNAPSHOT_MISSING' }
          : { status: 'RECORDED', snapshot };
    } catch (error) {
      placement = {
        status: 'INTEGRITY_FAILED',
        blocker: 'HISTORICAL_INTEGRITY_FAILED',
        errorCode: error instanceof HairuiboError ? error.code : 'UNKNOWN_ERROR',
      };
    }

    let samplingRecipe: TerrainHistoricalSamplingRecipe;
    if (!hasHeightmap) {
      samplingRecipe = { status: 'NOT_APPLICABLE' };
    } else {
      try {
        const stored = this.snapshots.findSamplingRecipe(row.id, projectId);
        if (stored === null) {
          samplingRecipe = { status: 'MISSING', blocker: 'SAMPLING_RECIPE_MISSING' };
        } else {
          const pin = row.sources.find((source) => source.sourceType === 'HEIGHTMAP');
          const s = stored.recipe.source;
          const consistent =
            pin !== undefined &&
            s.assetId === pin.sourceAssetId &&
            s.assetVersionId === pin.assetVersionId &&
            s.sha256 === pin.sourceHashSha256.toLowerCase() &&
            s.sizeBytes === pin.fileSizeBytes;
          samplingRecipe = consistent
            ? {
                status: 'RECORDED',
                recipe: stored.recipe,
                recipeId: stored.recipeId,
                parametersId: stored.parametersId,
                recipeSchemaVersion: stored.recipeSchemaVersion,
                createdAt: stored.createdAt,
              }
            : {
                status: 'INTEGRITY_FAILED',
                blocker: 'HISTORICAL_INTEGRITY_FAILED',
                errorCode: WORLD_MAP_ERROR_CODES.TERRAIN_HISTORICAL_INTEGRITY_FAILED,
              };
        }
      } catch (error) {
        samplingRecipe = {
          status: 'INTEGRITY_FAILED',
          blocker: 'HISTORICAL_INTEGRITY_FAILED',
          errorCode: error instanceof HairuiboError ? error.code : 'UNKNOWN_ERROR',
        };
      }
    }

    const blockers = new Set<TerrainHistoricalBlocker>();
    for (const source of sources) {
      if (source.availability === 'SOURCE_VERSION_GONE') blockers.add('SOURCE_VERSION_GONE');
      if (source.availability === 'SOURCE_RECORD_MISMATCH') blockers.add('SOURCE_RECORD_MISMATCH');
    }
    if (samplingRecipe.status === 'MISSING') blockers.add('SAMPLING_RECIPE_MISSING');
    if (samplingRecipe.status === 'INTEGRITY_FAILED') blockers.add('HISTORICAL_INTEGRITY_FAILED');
    if (placement.status === 'MISSING') blockers.add('HISTORICAL_SNAPSHOT_MISSING');
    if (placement.status === 'INTEGRITY_FAILED') blockers.add('HISTORICAL_INTEGRITY_FAILED');

    const geometryInputsReady =
      (samplingRecipe.status === 'RECORDED' || samplingRecipe.status === 'NOT_APPLICABLE') &&
      sources.every((source) => source.availability === 'AVAILABLE');
    const placementReady = placement.status === 'RECORDED';
    return {
      viewMode: 'HISTORICAL_VERSION',
      terrainId: terrain.id,
      terrainVersion: this.toVersion(row, this.snapshots.presenceByTerrain(terrain.id, projectId)),
      sources,
      placement,
      samplingRecipe,
      readiness: {
        geometryInputsReady,
        placementReady,
        historicalAppearanceReady: geometryInputsReady && placementReady,
        blockers: [...blockers],
      },
    };
  }

  /** Record-level check of one pinned source (bytes are verified by the exact-version byte API). */
  private historicalSourceState(
    projectId: string,
    source: TerrainVersionSourceRow,
  ): TerrainHistoricalSourceState {
    const base = {
      assetId: source.sourceAssetId,
      assetVersionId: source.assetVersionId,
      sha256: source.sourceHashSha256,
      sizeBytes: source.fileSizeBytes,
      format: source.sourceFormat as TerrainSourceFormat,
      sourceType: source.sourceType,
    };
    const asset = this.db
      .prepare(`SELECT project_id, lifecycle_state, deleted_at FROM t_asset WHERE id = ?`)
      .get(source.sourceAssetId) as Record<string, unknown> | undefined;
    const version = this.db
      .prepare(`SELECT asset_id, hash_sha256, size_bytes FROM t_asset_version WHERE id = ?`)
      .get(source.assetVersionId) as Record<string, unknown> | undefined;
    const assetGone =
      asset === undefined ||
      asset['project_id'] !== projectId ||
      asset['deleted_at'] !== null ||
      GONE_LIFECYCLE_STATES.has(String(asset['lifecycle_state']));
    if (assetGone || version === undefined || version['asset_id'] !== source.sourceAssetId) {
      return { ...base, availability: 'SOURCE_VERSION_GONE' };
    }
    const same =
      String(version['hash_sha256']).toLowerCase() === source.sourceHashSha256.toLowerCase() &&
      version['size_bytes'] === source.fileSizeBytes;
    return { ...base, availability: same ? 'AVAILABLE' : 'SOURCE_RECORD_MISMATCH' };
  }

  /**
   * Validate the terrain data of a World Map. With verifyContent the source FILES are
   * re-read (pinned version files; the Asset file for legacy sources) and their size and
   * SHA-256 checked; without a project root that is impossible and the call is refused.
   */
  validateTerrain(
    projectId: string,
    worldMapId: string,
    options: ValidateTerrainOptions,
  ): TerrainValidationReport {
    const worldMap = this.requireWorldMap(projectId, worldMapId);
    if (options.verifyContent && this.contentReader === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_CONTENT_UNAVAILABLE,
        '无法校验地形源文件：未提供项目根目录',
        { worldMapId },
      );
    }
    const terrainRow = this.terrains.findByWorldMapId(worldMapId, projectId);
    const terrain = terrainRow !== null ? this.describeTerrain(terrainRow) : null;
    return this.evaluate(worldMap.id, terrainRow, terrain, options.verifyContent);
  }

  /**
   * Store the terrain placement (map frame ↔ terrain frame). null clears it (identity
   * placement). The 2D map data is never touched: placement only describes the terrain.
   */
  setTerrainPlacement(
    projectId: string,
    terrainId: string,
    placement: unknown,
  ): TerrainIntegrationDescriptor {
    const terrain = this.requireTerrain(projectId, terrainId);
    if (placement === null) {
      this.terrains.updatePlacementJson(terrain.id, projectId, null);
      return this.describeTerrain(terrain);
    }
    const result = validateTerrainPlacement(placement);
    if (!result.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_PLACEMENT_INVALID,
        '地形放置参数无效：原点、旋转或缩放超出允许范围',
        { terrainId, errors: result.errors.map((e) => ({ field: e.field, message: e.message })) },
      );
    }
    const p = placement as TerrainPlacement;
    const canonical: TerrainPlacement = {
      contractVersion: p.contractVersion,
      origin: { x: p.origin.x, y: p.origin.y, elevation: p.origin.elevation },
      rotationDegrees: p.rotationDegrees,
      scale: p.scale,
    };
    this.terrains.updatePlacementJson(terrain.id, projectId, JSON.stringify(canonical));
    return this.describeTerrain(terrain);
  }

  // ---- Features / locations ----------------------------------------------------------

  /** Resolve a selected feature to its canonical Place and related entities. */
  resolveFeature(projectId: string, featureId: string): MapFeatureResolution {
    const place = this.places.findByIdAndProject(featureId, projectId);
    if (place === null || this.worldMaps.findByIdAndProject(place.worldMapId, projectId) === null) {
      throw notFound(WORLD_MAP_ERROR_CODES.MAP_FEATURE_NOT_FOUND, '地图要素不存在', { featureId });
    }
    const point = this.placePoint(place);
    const relations: MapFeatureRelation[] = [];
    const relate = (
      kind: MapFeatureRelation['kind'],
      targetId: string | null,
      ownerId: string | null = null,
      label: string | null = null,
    ): void => {
      if (targetId !== null) relations.push({ kind, targetId, ownerId, label });
    };
    relate('IN_REGION', place.regionId);
    if (place.locationId !== null) {
      const location = this.locations.findByIdAndProject(place.locationId, projectId);
      if (location !== null) {
        relate('AT_LOCATION', location.id, null, location.name);
        for (const scene of this.scenesAtLocation(projectId, location.id)) {
          relate('LOCATION_SCENE', scene.id, location.id, scene.title);
        }
      }
    }
    relate('ON_TERRAIN', place.terrainId);
    relate('IN_TERRAIN_REGION', place.terrainRegionId);
    for (const waypoint of this.liveWaypointsOfPlace(projectId, place.id)) {
      relate('ROUTE_WAYPOINT', waypoint.id, waypoint.routeId);
    }
    return {
      featureId: place.id,
      featureType: place.type,
      worldMapId: place.worldMapId,
      name: place.name,
      canonical: { entity: 'PLACE', placeId: place.id },
      position:
        point === null
          ? { frame: WORLD_MAP_FRAME_ID, kind: 'UNPLACED' }
          : { frame: WORLD_MAP_FRAME_ID, kind: 'POINT', point },
      terrainPoint: point === null ? null : this.toTerrainPoint(projectId, place.worldMapId, point),
      relations,
    };
  }

  /** Every map anchor of a Location (Place.location_id and Location.spatial_area_id). */
  getLocationTransform(projectId: string, locationId: string): LocationMapTransform {
    const location = this.locations.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw notFound(LOCATION_ERROR_CODES.LOCATION_NOT_FOUND, '场景地点不存在', { locationId });
    }
    const anchors: LocationMapAnchor[] = [];
    for (const place of this.places.findByLocationId(location.id, projectId)) {
      if (this.worldMaps.findByIdAndProject(place.worldMapId, projectId) === null) continue;
      const point = this.placePoint(place);
      anchors.push(
        this.anchor(
          projectId,
          'PLACE',
          place.id,
          place.worldMapId,
          point,
          point ? 'POSITION' : 'NONE',
        ),
      );
    }
    if (location.spatialAreaId !== null) {
      const area = this.areas.findByIdAndProject(location.spatialAreaId, projectId);
      if (area !== null && this.worldMaps.findByIdAndProject(area.worldMapId, projectId) !== null) {
        let point: MapFramePoint | null = null;
        let pointSource: LocationMapAnchor['pointSource'] = 'NONE';
        if (area.position !== null) {
          point = { x: area.position.x, y: area.position.y, elevation: area.position.z ?? null };
          pointSource = 'POSITION';
        } else if (area.extent !== null) {
          point = {
            x: (area.extent.minX + area.extent.maxX) / 2,
            y: (area.extent.minY + area.extent.maxY) / 2,
            elevation: null,
          };
          pointSource = 'EXTENT_CENTER';
        }
        anchors.push(
          this.anchor(projectId, 'SPATIAL_AREA', area.id, area.worldMapId, point, pointSource),
        );
      }
    }
    return {
      locationId: location.id,
      locationName: location.name,
      mapFrame: WORLD_MAP_COORDINATE_FRAME,
      terrainFrame: TERRAIN_COORDINATE_FRAME,
      anchors,
    };
  }

  // ---- Portfolio work ↔ World Map -----------------------------------------------------

  /**
   * Link a World Map to a Portfolio work (a t_story row). Linking the same work again is a
   * no-op; a map already linked to ANOTHER work is refused (clear it first) so a link can
   * never move silently.
   */
  linkWorldMapToWork(projectId: string, worldMapId: string, workId: string): WorldMapWorkLink {
    this.requireWorldMap(projectId, worldMapId);
    this.requireWork(projectId, workId);
    const existing = this.workLinks.findByWorldMap(worldMapId, projectId);
    if (existing !== null && existing.workId !== workId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_WORK_LINK_CONFLICT,
        '该地图已关联到其他作品，请先解除关联',
        { worldMapId, linkedWorkId: existing.workId },
      );
    }
    const link = existing ?? this.workLinks.create(projectId, worldMapId, workId);
    return { worldMapId: link.worldMapId, workId: link.workId, linkedAt: link.createdAt };
  }

  /** Remove the work link of a map. `removed` is false when it had none. */
  unlinkWorldMapFromWork(projectId: string, worldMapId: string): { readonly removed: boolean } {
    this.requireWorldMap(projectId, worldMapId);
    return { removed: this.workLinks.deleteByWorldMap(worldMapId, projectId) };
  }

  /** Maps owned by a work (soft-deleted maps excluded). The map rows are never copied. */
  listWorldMapsByWork(projectId: string, workId: string): readonly WorldMap[] {
    this.requireWork(projectId, workId);
    const maps: WorldMap[] = [];
    for (const link of this.workLinks.listByWork(workId, projectId)) {
      const map = this.worldMaps.findByIdAndProject(link.worldMapId, projectId);
      if (map !== null) maps.push(map);
    }
    // Deterministic map order (sort order, creation, id), independent of link timing / ids.
    return maps.sort(
      (a, b) =>
        a.sortOrder - b.sortOrder ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  }

  // ---- Asset side -----------------------------------------------------------------------

  /** Which terrain versions pin which versions of an Asset (any terrain version, oldest first). */
  getAssetTerrainUsage(projectId: string, assetId: string): readonly TerrainAssetUsage[] {
    const usages: TerrainAssetUsage[] = [];
    const versionCache = new Map<string, readonly TerrainVersionRow[]>();
    for (const source of this.versions.listSourcesByAsset(assetId, projectId)) {
      const terrain = this.terrains.findById(source.terrainId);
      if (terrain === null || terrain.projectId !== projectId) continue;
      const versions =
        versionCache.get(terrain.id) ?? this.versions.listByTerrain(terrain.id, projectId);
      versionCache.set(terrain.id, versions);
      const version = versions.find((v) => v.id === source.terrainVersionId);
      if (version === undefined) continue;
      usages.push({
        assetId: source.sourceAssetId,
        assetVersionId: source.assetVersionId,
        sourceVersion: source.sourceVersion,
        worldMapId: terrain.worldMapId,
        terrainId: terrain.id,
        terrainVersionId: version.id,
        terrainVersionNumber: version.versionNumber,
        isCurrentTerrainVersion: versions[versions.length - 1]?.id === version.id,
      });
    }
    return usages;
  }

  // ---- Helpers: lookups ----------------------------------------------------------------

  private requireWorldMap(projectId: string, worldMapId: string): WorldMapRow {
    const map = this.worldMaps.findByIdAndProject(worldMapId, projectId);
    if (map === null) {
      throw notFound(WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND, '世界地图不存在', { worldMapId });
    }
    return map;
  }

  private requireTerrain(projectId: string, terrainId: string): TerrainRow {
    const terrain = this.terrains.findById(terrainId);
    if (terrain === null || terrain.projectId !== projectId) {
      throw notFound(WORLD_MAP_ERROR_CODES.TERRAIN_NOT_FOUND, '地形不存在', { terrainId });
    }
    return terrain;
  }

  /** A Portfolio work IS a live t_story row of the project (PortfolioWork). */
  private requireWork(projectId: string, workId: string): void {
    const row = this.db
      .prepare(`SELECT 1 FROM t_story WHERE id = ? AND project_id = ? AND deleted_at IS NULL`)
      .get(workId, projectId);
    if (row === undefined) {
      throw notFound(WORLD_MAP_ERROR_CODES.WORLD_MAP_WORK_NOT_FOUND, '作品不存在', { workId });
    }
  }

  /** The linked work, reported only while that work is alive (a soft-deleted story hides it). */
  private liveWorkIdOf(projectId: string, worldMapId: string): string | null {
    const link = this.workLinks.findByWorldMap(worldMapId, projectId);
    if (link === null) return null;
    const alive = this.db
      .prepare(`SELECT 1 FROM t_story WHERE id = ? AND project_id = ? AND deleted_at IS NULL`)
      .get(link.workId, projectId);
    return alive === undefined ? null : link.workId;
  }

  private scenesAtLocation(
    projectId: string,
    locationId: string,
  ): Array<{ id: string; title: string | null }> {
    return this.db
      .prepare(
        `SELECT id, title FROM t_story_scene WHERE location_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC`,
      )
      .all(locationId, projectId) as Array<{ id: string; title: string | null }>;
  }

  private liveWaypointsOfPlace(
    projectId: string,
    placeId: string,
  ): Array<{ id: string; routeId: string }> {
    return this.db
      .prepare(
        `SELECT w.id AS id, w.route_id AS routeId FROM t_waypoint w JOIN t_route r ON r.id = w.route_id WHERE w.place_id = ? AND w.project_id = ? AND r.deleted_at IS NULL ORDER BY w.route_id ASC, w.sequence ASC, w.id ASC`,
      )
      .all(placeId, projectId) as Array<{ id: string; routeId: string }>;
  }

  // ---- Helpers: coordinates -------------------------------------------------------------

  private placePoint(place: PlaceRow): MapFramePoint | null {
    if (place.position === null) return null;
    return { x: place.position.x, y: place.position.y, elevation: place.position.z ?? null };
  }

  /** Placement of the map's terrain: null when there is no terrain or the stored value is invalid. */
  private placementOf(
    projectId: string,
    worldMapId: string,
  ): { terrainId: string; placement: TerrainPlacement | null } | null {
    const terrain = this.terrains.findByWorldMapId(worldMapId, projectId);
    if (terrain === null) return null;
    const parsed = parseStoredTerrainPlacement(
      this.terrains.findPlacementJson(terrain.id, projectId),
    );
    return { terrainId: terrain.id, placement: parsed.ok ? parsed.placement : null };
  }

  private toTerrainPoint(
    projectId: string,
    worldMapId: string,
    point: MapFramePoint,
  ): TerrainFramePoint | null {
    const placed = this.placementOf(projectId, worldMapId);
    return placed?.placement ? mapPointToTerrain(point, placed.placement) : null;
  }

  private anchor(
    projectId: string,
    source: LocationMapAnchor['source'],
    sourceId: string,
    worldMapId: string,
    mapPoint: MapFramePoint | null,
    pointSource: LocationMapAnchor['pointSource'],
  ): LocationMapAnchor {
    const placed = this.placementOf(projectId, worldMapId);
    const placement = placed?.placement ?? null;
    return {
      source,
      sourceId,
      worldMapId,
      mapPoint,
      pointSource,
      terrainId: placed?.terrainId ?? null,
      placement,
      terrainPoint:
        mapPoint !== null && placement !== null ? mapPointToTerrain(mapPoint, placement) : null,
    };
  }

  // ---- Helpers: terrain description + validation -----------------------------------------

  private describeTerrain(terrain: TerrainRow): TerrainIntegrationDescriptor {
    const parsed = parseStoredTerrainPlacement(
      this.terrains.findPlacementJson(terrain.id, terrain.projectId),
    );
    const presence = this.snapshots.presenceByTerrain(terrain.id, terrain.projectId);
    const versions = this.versions
      .listByTerrain(terrain.id, terrain.projectId)
      .map((v) => this.toVersion(v, presence));
    const currentVersion = versions[versions.length - 1] ?? null;
    const sources =
      currentVersion !== null
        ? currentVersion.sources
        : terrain.status === 'NORMALIZED'
          ? this.legacySources(terrain)
          : [];
    return {
      terrainId: terrain.id,
      worldMapId: terrain.worldMapId,
      status: terrain.status,
      normalizationVersion: terrain.normalizationVersion,
      canonicalBounds: terrain.canonicalBounds,
      elevationMapping: terrain.elevationMapping,
      placement: parsed.ok ? parsed.placement : null,
      placementIsDefault: parsed.ok && parsed.isDefault,
      currentVersion,
      versions,
      sources,
    };
  }

  private toVersion(
    row: TerrainVersionRow,
    presence: ReadonlyMap<string, VersionRecordPresence>,
  ): TerrainVersion {
    const recorded = presence.get(row.id);
    const historical: TerrainVersionHistoricalFlags = {
      placementSnapshot: recorded?.placementSnapshot === true ? 'RECORDED' : 'MISSING',
      samplingRecipe: row.sources.some((source) => source.sourceType === 'HEIGHTMAP')
        ? recorded?.samplingRecipe === true
          ? 'RECORDED'
          : 'MISSING'
        : 'NOT_APPLICABLE',
    };
    return {
      terrainVersionId: row.id,
      terrainId: row.terrainId,
      versionNumber: row.versionNumber,
      normalizationVersion: row.normalizationVersion,
      sourceFingerprint: row.sourceFingerprint,
      canonicalBounds: row.canonicalBounds,
      sources: row.sources.map((s) => this.toPinnedProvenance(s)),
      createdAt: row.createdAt,
      historical,
    };
  }

  private toPinnedProvenance(row: TerrainVersionSourceRow): TerrainSourceProvenance {
    return {
      terrainSourceId: row.id,
      terrainId: row.terrainId,
      terrainVersionId: row.terrainVersionId,
      assetId: row.sourceAssetId,
      assetVersionId: row.assetVersionId,
      sourceType: row.sourceType,
      format: row.sourceFormat as TerrainSourceFormat,
      fileHash: row.sourceHashSha256,
      fileSize: row.fileSizeBytes,
      sourceVersion: row.sourceVersion,
      normalizationVersion: row.normalizationVersion,
      createdAt: row.createdAt,
    };
  }

  /** Terrains normalized before pinning existed (or imported from B14): explicitly unpinned. */
  private legacySources(terrain: TerrainRow): TerrainSourceProvenance[] {
    return this.terrainSources
      .findByTerrainIdAndProject(terrain.id, terrain.projectId)
      .map((s) => ({
        terrainSourceId: s.id,
        terrainId: s.terrainId,
        terrainVersionId: null,
        assetId: s.sourceAssetId,
        assetVersionId: null,
        sourceType: s.sourceType,
        format: s.adapterId,
        fileHash: s.sourceHashSha256,
        fileSize: null,
        sourceVersion: null,
        normalizationVersion: s.normalizationVersion,
        createdAt: s.createdAt,
      }));
  }

  private evaluate(
    worldMapId: string,
    terrainRow: TerrainRow | null,
    terrain: TerrainIntegrationDescriptor | null,
    verifyContent: boolean,
  ): TerrainValidationReport {
    const projectId = terrainRow?.projectId ?? '';
    const sources = terrain?.sources ?? [];
    const assets = new Map<string, TerrainValidationAssetFacts>();
    const assetVersions = new Map<string, TerrainValidationAssetVersionFacts>();
    const locations = new Map<string, ContentLocation>();

    for (const source of sources) {
      const asset = this.db
        .prepare(
          `SELECT project_id, current_version_id, hash_sha256, storage_path, size_bytes, lifecycle_state, deleted_at FROM t_asset WHERE id = ?`,
        )
        .get(source.assetId) as Record<string, unknown> | undefined;
      const assetExists =
        asset !== undefined &&
        asset['project_id'] === projectId &&
        asset['deleted_at'] === null &&
        !GONE_LIFECYCLE_STATES.has(String(asset['lifecycle_state']));
      assets.set(source.assetId, {
        exists: assetExists,
        currentVersionId: assetExists
          ? ((asset['current_version_id'] as string | null) ?? null)
          : null,
        hashSha256: assetExists ? (asset['hash_sha256'] as string) : null,
      });

      if (source.assetVersionId !== null) {
        const version = this.db
          .prepare(
            `SELECT asset_id, hash_sha256, storage_path, size_bytes FROM t_asset_version WHERE id = ?`,
          )
          .get(source.assetVersionId) as Record<string, unknown> | undefined;
        const versionExists = version !== undefined && version['asset_id'] === source.assetId;
        assetVersions.set(source.assetVersionId, {
          exists: versionExists,
          hashSha256: versionExists ? (version['hash_sha256'] as string) : null,
        });
        if (versionExists) {
          locations.set(source.terrainSourceId, {
            assetId: source.assetId,
            storagePath: version['storage_path'] as string,
            sizeBytes: version['size_bytes'] as number,
            expectedHash: source.fileHash,
          });
        }
      } else if (assetExists) {
        locations.set(source.terrainSourceId, {
          assetId: source.assetId,
          storagePath: asset['storage_path'] as string,
          sizeBytes: asset['size_bytes'] as number,
          expectedHash: source.fileHash,
        });
      }
    }

    return evaluateTerrainIntegration({
      worldMapId,
      terrain: terrain === null ? null : { terrainId: terrain.terrainId, status: terrain.status },
      placementValid: terrain === null || terrain.placement !== null,
      sources,
      assets,
      assetVersions,
      bindings: terrainRow === null ? [] : this.currentBindings(projectId, worldMapId),
      contentChecks: verifyContent ? this.checkContent(locations) : null,
    });
  }

  private currentBindings(projectId: string, worldMapId: string): TerrainValidationBinding[] {
    const placeholders = WORLD_MAP_3D_SOURCE_ROLES.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT asset_id, role FROM t_asset_reference WHERE project_id = ? AND domain_type = ? AND target_type = ? AND target_id = ? AND role IN (${placeholders})`,
      )
      .all(
        projectId,
        WORLD_MAP_DOMAIN_TYPE,
        WORLD_MAP_TARGET_TYPE,
        worldMapId,
        ...WORLD_MAP_3D_SOURCE_ROLES,
      ) as Array<{ asset_id: string; role: string }>;
    return rows.map((r) => ({
      assetId: r.asset_id,
      sourceType: r.role === 'MODEL_3D_SOURCE' ? 'MODEL' : 'HEIGHTMAP',
    }));
  }

  /** Re-read each source file through the project-root bounded reader. */
  private checkContent(
    locations: ReadonlyMap<string, ContentLocation>,
  ): Map<string, TerrainSourceContentCheck> {
    const reader = this.contentReader;
    const checks = new Map<string, TerrainSourceContentCheck>();
    if (reader === null) return checks;
    for (const [terrainSourceId, location] of locations) {
      try {
        const bytes = reader.read(location);
        const hash = createHash('sha256').update(bytes).digest('hex');
        checks.set(
          terrainSourceId,
          hash === location.expectedHash.toLowerCase() ? 'OK' : 'MISMATCH',
        );
      } catch (error: unknown) {
        const code = error instanceof HairuiboError ? error.code : '';
        checks.set(
          terrainSourceId,
          code === WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_INTEGRITY_MISMATCH
            ? 'MISMATCH'
            : 'MISSING',
        );
      }
    }
    return checks;
  }
}
