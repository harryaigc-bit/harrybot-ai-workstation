/**
 * World Map Application Service — M08-B16
 *
 * The single business facade behind the World Map IPC layer. One instance per
 * open Project session: it owns the runtime-only state that must outlive a single
 * request (edit sessions with their undo/redo stacks, staged imports) and is
 * dropped with the session.
 *
 * It composes the existing Services — it adds no business truth:
 *   maps / places / search / routes / ETA / transport speeds / terrain view /
 *   edit session (autosave, undo, redo) / export / staged import /
 *   Pre-M14 integration reservation (renderer load, terrain descriptor + validation,
 *   placement, feature resolution, location transform, Portfolio work links).
 *
 * Contract with the IPC layer:
 * - Every method takes the Project id and enforces it (cross-project ids are rejected
 *   by the underlying services); the IPC layer additionally checks that the id equals
 *   the ACTIVE project.
 * - Typed business requests in, DTOs out. No SQL, no file paths, no raw rows.
 * - Import/export exchange JSON TEXT, never a path.
 *
 * Global DB copy (B15) is not part of this facade: it needs the Global database and
 * lives in database-entry-core; the desktop main process wires it separately.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import {
  MAP_EDIT_REQUEST_KINDS,
  type CreateWorldMapInput,
  type MapEditRequest,
  type MapEditResult,
  type MapEditScope,
  type MapEditSessionState,
  type MapImportCommitInput,
  type MapImportPlan,
  type MapImportResult,
  type MapOverwriteConfirmation,
  type Place,
  type PlaceSearchInput,
  type PlaceSearchResult,
  type RouteSummaryWithEta,
  type SetTransportSpeedInput,
  type TransportMode,
  type TransportSpeedProfileEntry,
  type TransportSpeedTable,
  type WorldMap,
  type WorldMapEditApplyResult,
  type WorldMapEditStepResult,
  type WorldMapExportFile,
  type WorldMapLimits,
  type WorldMapResourceStats,
  type WorldMapRouteDetail,
  type WorldMapTerrainRegionView,
  type LocationMapTransform,
  type MapFeatureResolution,
  type TerrainIntegrationDescriptor,
  type TerrainPlacement,
  type TerrainValidationReport,
  type WorldMapRendererLoad,
  type WorldMapWorkLink,
  type SpatialSceneSnapshot,
  type ElevationMapping,
  type SamplingRecipeAuthoring,
  type TerrainNormalizeResult,
  type TerrainVersionHistoricalView,
  type TerrainSourceBindingView,
  type TerrainSourceInspection,
  type WorldMapTerrainSourcesView,
  type MapPackageV11,
} from '@hairuibo/shared-types';
import { MAP_EDIT_DEFAULT_MAX_UNDO_DEPTH, MapEditSessionRegistry } from '@hairuibo/world-map-core';
import { TerrainRepository } from '../repositories/terrain-repository';
import { MapEditService } from './map-edit-service';
import { PLACE_SEARCH_MAX_LIMIT, PlaceSearchService } from './place-search-service';
import { PlaceService } from './place-service';
import { RouteEtaService } from './route-eta-service';
import { RouteService } from './route-service';
import { TerrainEditingService } from './terrain-editing-service';
import { WorldMap2DImportService, type WorldMapAssetBinding } from './world-map-2d-import-service';
import { TransportSpeedProfileService } from './transport-speed-profile-service';
import { WorldMapExportService } from './world-map-export-service';
import {
  MAP_IMPORT_MAX_STAGED,
  MAP_PACKAGE_MAX_BYTES,
  WorldMapImportService,
} from './world-map-import-service';
import type { PackageAssetPort } from './world-map-package-asset-port';
import { WorldMapService } from './world-map-service';
import { WorldMapIntegrationService } from './world-map-integration-service';
import { WorldMapSpatialService, type SaveSpatialSceneInput } from './world-map-spatial-service';
import { WorldMapTerrainSourceService } from './world-map-terrain-source-service';

export interface WorldMapAppServiceOptions {
  readonly logger?: ILogger;
  /** Share a registry between facades (tests). Default: a new one per facade. */
  readonly registry?: MapEditSessionRegistry;
  /** Project root of the open project (Pre-M14: lets terrain validation re-read source files). */
  readonly projectRoot?: string;
  /**
   * CR-04 B14: the secure asset seam (exact-version byte reads for exports with bytes, verified asset
   * import for packages that carry bytes). Injected by the application; without it a package can still
   * be exported (references only) and imported when every dependency already exists.
   */
  readonly assetPort?: PackageAssetPort;
}

/** A file-name HINT for exports: no path separators or control characters. */
export function exportFileNameHint(mapName: string): string {
  const cleaned = mapName
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${cleaned.length > 0 ? cleaned : 'world-map'}.hairuibo-map.json`;
}

/** What validating a package for saving reveals (CR-08 L3). */
export interface WorldMapPackageCheck {
  readonly contentHash: string;
  readonly schemaVersion: string;
  readonly mapName: string;
  /** `<map name>.hairuibo-map.json`, a hint (never a path). */
  readonly fileNameHint: string;
}

export class WorldMapAppService {
  private readonly maps: WorldMapService;
  private readonly places: PlaceService;
  private readonly placeSearch: PlaceSearchService;
  private readonly routes: RouteService;
  private readonly eta: RouteEtaService;
  private readonly speeds: TransportSpeedProfileService;
  private readonly terrain: TerrainEditingService;
  private readonly import2d: WorldMap2DImportService;
  private readonly terrainRepo: TerrainRepository;
  private readonly registry: MapEditSessionRegistry;
  private readonly edit: MapEditService;
  private readonly exporter: WorldMapExportService;
  private readonly importer: WorldMapImportService;
  private readonly integration: WorldMapIntegrationService;
  private readonly spatial: WorldMapSpatialService;
  private readonly db: Database.Database;
  private readonly projectRoot: string | undefined;
  private readonly assetPort: PackageAssetPort;
  private terrainSourcesService: WorldMapTerrainSourceService | null = null;

  constructor(db: Database.Database, options: WorldMapAppServiceOptions = {}) {
    this.maps = new WorldMapService(db);
    this.places = new PlaceService(db);
    this.placeSearch = new PlaceSearchService(db);
    this.routes = new RouteService(db);
    this.eta = new RouteEtaService(db);
    this.speeds = new TransportSpeedProfileService(db);
    this.terrain = new TerrainEditingService(db);
    this.import2d = new WorldMap2DImportService(db);
    this.terrainRepo = new TerrainRepository(db);
    this.registry = options.registry ?? new MapEditSessionRegistry();
    this.edit = new MapEditService(db, this.registry);
    this.exporter = new WorldMapExportService(db, { logger: options.logger });
    this.assetPort = options.assetPort ?? {};
    this.importer = new WorldMapImportService(db, {
      logger: options.logger,
      assetPort: this.assetPort,
    });
    this.spatial = new WorldMapSpatialService(db);
    this.db = db;
    this.projectRoot = options.projectRoot;
    this.integration = new WorldMapIntegrationService(
      db,
      options.projectRoot !== undefined ? { projectRoot: options.projectRoot } : {},
    );
  }

  // ---- CR-07: spatial scene (explicit-save creative objects) ---------------------

  loadSpatialScene(projectId: string, worldMapId: string): SpatialSceneSnapshot {
    return this.spatial.load(projectId, worldMapId);
  }

  saveSpatialScene(input: SaveSpatialSceneInput): SpatialSceneSnapshot {
    return this.spatial.save(input);
  }

  // ---- Maps -----------------------------------------------------------------

  listWorldMaps(projectId: string): readonly WorldMap[] {
    return this.maps.listWorldMaps(projectId, { limit: 500 }).records;
  }

  getWorldMap(projectId: string, worldMapId: string): WorldMap {
    return this.maps.getWorldMap(worldMapId, projectId);
  }

  createWorldMap(input: CreateWorldMapInput): WorldMap {
    return this.maps.createWorldMap(input);
  }

  // ---- Places ---------------------------------------------------------------

  listPlaces(projectId: string, worldMapId: string): readonly Place[] {
    return this.places.listPlaces(worldMapId, projectId);
  }

  searchPlaces(input: PlaceSearchInput): PlaceSearchResult {
    return this.placeSearch.searchPlaces(input);
  }

  // ---- Routes + ETA + passability --------------------------------------------

  listRoutes(projectId: string, worldMapId: string): readonly RouteSummaryWithEta[] {
    return this.eta.listRoutesWithEta(worldMapId, projectId);
  }

  getRoute(projectId: string, routeId: string): WorldMapRouteDetail {
    return {
      route: this.eta.getRouteWithEta(routeId, projectId),
      passability: this.routes.getPassabilityReport(routeId, projectId),
    };
  }

  // ---- Terrain (read-only view) ----------------------------------------------

  listTerrainRegions(projectId: string, worldMapId: string): readonly WorldMapTerrainRegionView[] {
    this.maps.getWorldMap(worldMapId, projectId); // scope check
    const terrain = this.terrainRepo.findByWorldMapId(worldMapId, projectId);
    if (terrain === null) return [];
    const state = this.terrain.getEditableTerrainState(terrain.id, projectId);
    if (state === null) return [];
    const passabilityByRegion = new Map(
      state.regionSemantics.map((s) => [s.regionId, s.passability]),
    );
    return state.regions.map((r) => ({
      id: r.id,
      terrainId: r.terrainId,
      name: r.name,
      type: r.type,
      extent: r.extent,
      passability: passabilityByRegion.get(r.id) ?? null,
    }));
  }

  // ---- Pre-M14 integration reservation (future renderer / M14 UI binding) -----

  loadRendererView(projectId: string, worldMapId: string): WorldMapRendererLoad {
    return this.integration.loadRendererView(projectId, worldMapId);
  }

  getTerrainDescriptor(projectId: string, terrainId: string): TerrainIntegrationDescriptor {
    return this.integration.getTerrainDescriptor(projectId, terrainId);
  }

  /** CR-02a: HISTORICAL_VERSION view of one exact terrain version (read-only). */
  getTerrainVersionHistoricalView(
    projectId: string,
    terrainId: string,
    terrainVersionId: string,
  ): TerrainVersionHistoricalView {
    return this.integration.getTerrainVersionHistoricalView(projectId, terrainId, terrainVersionId);
  }

  /** Explicit validation: re-reads source files (size + SHA-256). */
  validateTerrain(projectId: string, worldMapId: string): TerrainValidationReport {
    return this.integration.validateTerrain(projectId, worldMapId, { verifyContent: true });
  }

  setTerrainPlacement(
    projectId: string,
    terrainId: string,
    placement: TerrainPlacement | null,
  ): TerrainIntegrationDescriptor {
    return this.integration.setTerrainPlacement(projectId, terrainId, placement);
  }

  resolveFeature(projectId: string, featureId: string): MapFeatureResolution {
    return this.integration.resolveFeature(projectId, featureId);
  }

  getLocationTransform(projectId: string, locationId: string): LocationMapTransform {
    return this.integration.getLocationTransform(projectId, locationId);
  }

  linkWorldMapToWork(projectId: string, worldMapId: string, workId: string): WorldMapWorkLink {
    return this.integration.linkWorldMapToWork(projectId, worldMapId, workId);
  }

  unlinkWorldMapFromWork(projectId: string, worldMapId: string): { readonly removed: boolean } {
    return this.integration.unlinkWorldMapFromWork(projectId, worldMapId);
  }

  listWorldMapsByWork(projectId: string, workId: string): readonly WorldMap[] {
    return this.integration.listWorldMapsByWork(projectId, workId);
  }

  // ---- Pre-M14 terrain binding bridge (Asset → AssetVersion → binding → TerrainVersion) ----

  private terrainSources(): WorldMapTerrainSourceService {
    if (this.projectRoot === undefined) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_CONTENT_UNAVAILABLE,
        '未提供项目根目录，无法读取地形源文件',
      );
    }
    this.terrainSourcesService ??= new WorldMapTerrainSourceService(this.db, {
      projectRoot: this.projectRoot,
    });
    return this.terrainSourcesService;
  }

  inspectTerrainSource(projectId: string, assetId: string): TerrainSourceInspection {
    return this.terrainSources().inspectSource(projectId, assetId);
  }

  bindTerrainSource(
    projectId: string,
    worldMapId: string,
    assetId: string,
  ): TerrainSourceBindingView {
    return this.terrainSources().bindSource(projectId, worldMapId, assetId);
  }

  unbindTerrainSource(projectId: string, referenceId: string): { readonly removed: boolean } {
    return this.terrainSources().unbindSource(projectId, referenceId);
  }

  listTerrainSources(projectId: string, worldMapId: string): WorldMapTerrainSourcesView {
    return this.terrainSources().listSources(projectId, worldMapId);
  }

  normalizeTerrain(
    projectId: string,
    worldMapId: string,
    expectedCurrentVersionId: string | null | undefined,
    samplingRecipe?: SamplingRecipeAuthoring,
  ): TerrainNormalizeResult {
    return this.terrainSources().normalize(
      projectId,
      worldMapId,
      expectedCurrentVersionId,
      samplingRecipe,
    );
  }

  // ---- Pre-M14 R-6: heightmap elevation mapping (pixel value -> meters) ---------

  getElevationMapping(projectId: string, terrainId: string): ElevationMapping | null {
    return this.terrain.getElevationMapping(terrainId, projectId);
  }

  setElevationMapping(
    projectId: string,
    terrainId: string,
    mapping: ElevationMapping,
  ): ElevationMapping | null {
    // Meters only make sense for a heightmap terrain (pixel value -> elevation).
    const terrain = this.terrainRepo.findById(terrainId);
    if (terrain !== null && terrain.projectId === projectId && terrain.heightmap === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_ELEVATION_MAPPING_INVALID,
        '该地形不是高度图，无需设置高程映射',
        { terrainId },
      );
    }
    return this.terrain.setElevationMapping(terrainId, projectId, mapping).elevationMapping;
  }

  clearElevationMapping(projectId: string, terrainId: string): ElevationMapping | null {
    return this.terrain.removeElevationMapping(terrainId, projectId).elevationMapping;
  }

  // ---- Pre-M14 R-13: 2D background / reference images (project Asset ids only) ---

  getBackground(projectId: string, worldMapId: string): WorldMapAssetBinding | null {
    return this.import2d.getBackgroundAsset(worldMapId, projectId);
  }

  setBackground(projectId: string, worldMapId: string, assetId: string): WorldMapAssetBinding {
    return this.import2d.bindExistingAssetAsBackground({ projectId, worldMapId, assetId });
  }

  clearBackground(projectId: string, worldMapId: string): { readonly removed: boolean } {
    this.import2d.unbindBackground(worldMapId, projectId);
    return { removed: true };
  }

  listReferenceImages(projectId: string, worldMapId: string): readonly WorldMapAssetBinding[] {
    return this.import2d.listReferenceAssets(worldMapId, projectId);
  }

  addReferenceImage(projectId: string, worldMapId: string, assetId: string): WorldMapAssetBinding {
    return this.import2d.addReferenceAsset({ projectId, worldMapId, assetId });
  }

  removeReferenceImage(projectId: string, referenceId: string): { readonly removed: boolean } {
    this.import2d.removeReferenceAsset(referenceId, projectId);
    return { removed: true };
  }

  // ---- Transport speed profile (Project preference data) ----------------------

  getTransportTable(projectId: string): TransportSpeedTable {
    return this.speeds.getSpeedTable(projectId);
  }

  setTransportSpeed(input: SetTransportSpeedInput): TransportSpeedProfileEntry {
    return this.speeds.setSpeed(input);
  }

  resetTransportSpeed(projectId: string, mode: TransportMode): { readonly removed: boolean } {
    return { removed: this.speeds.resetSpeed(projectId, mode) };
  }

  // ---- Edit session (autosave / undo / redo) -----------------------------------

  editState(scope: MapEditScope): MapEditSessionState {
    return this.edit.peekState(scope);
  }

  /** Apply an edit through the session: persisted on success, one undo step. */
  applyEdit(scope: MapEditScope, request: MapEditRequest): WorldMapEditApplyResult {
    const kind = (request as { kind?: unknown }).kind;
    if (typeof kind !== 'string' || !(MAP_EDIT_REQUEST_KINDS as readonly string[]).includes(kind)) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_COMMAND_INVALID,
        `Unknown edit request kind: ${String(kind)}`,
        { kind },
      );
    }
    const factory = this.edit.commands(scope);
    let result: MapEditResult;

    switch (request.kind) {
      case 'PLACE_CREATE': {
        const place = this.edit.commit(scope, factory.createPlace(request.place));
        result = {
          kind: 'PLACE_CREATE',
          entityKind: 'PLACE',
          entityId: place.id,
          passability: null,
        };
        break;
      }
      case 'PLACE_UPDATE': {
        this.edit.commit(scope, factory.updatePlace(request.placeId, request.patch));
        result = {
          kind: 'PLACE_UPDATE',
          entityKind: 'PLACE',
          entityId: request.placeId,
          passability: null,
        };
        break;
      }
      case 'PLACE_DELETE': {
        this.edit.commit(scope, factory.deletePlace(request.placeId));
        result = {
          kind: 'PLACE_DELETE',
          entityKind: 'PLACE',
          entityId: request.placeId,
          passability: null,
        };
        break;
      }
      case 'ROUTE_CREATE_HAND_DRAWN': {
        const r = this.edit.commit(scope, factory.createHandDrawnRoute(request.route));
        result = {
          kind: 'ROUTE_CREATE',
          entityKind: 'ROUTE',
          entityId: r.route.id,
          passability: r.passability,
        };
        break;
      }
      case 'ROUTE_PLAN_AUTO': {
        const r = this.edit.commit(scope, factory.planAutoRoute(request.route));
        result = {
          kind: 'ROUTE_CREATE',
          entityKind: 'ROUTE',
          entityId: r.route.id,
          passability: r.passability,
        };
        break;
      }
      case 'ROUTE_UPDATE': {
        this.edit.commit(scope, factory.updateRoute(request.routeId, request.patch));
        result = {
          kind: 'ROUTE_UPDATE',
          entityKind: 'ROUTE',
          entityId: request.routeId,
          passability: null,
        };
        break;
      }
      case 'ROUTE_DELETE': {
        this.edit.commit(scope, factory.deleteRoute(request.routeId));
        result = {
          kind: 'ROUTE_DELETE',
          entityKind: 'ROUTE',
          entityId: request.routeId,
          passability: null,
        };
        break;
      }
      case 'ROUTE_REPLAN': {
        this.edit.commit(scope, factory.replanAutoRoute(request.routeId));
        result = {
          kind: 'ROUTE_REPLAN',
          entityKind: 'ROUTE',
          entityId: request.routeId,
          passability: this.routes.getPassabilityReport(request.routeId, scope.projectId),
        };
        break;
      }
      case 'ROUTE_CONVERT_TO_HAND_DRAWN': {
        this.edit.commit(scope, factory.convertToHandDrawn(request.routeId));
        result = {
          kind: 'ROUTE_UPDATE',
          entityKind: 'ROUTE',
          entityId: request.routeId,
          passability: null,
        };
        break;
      }
      case 'WAYPOINT_ADD': {
        const r = this.edit.commit(
          scope,
          factory.addWaypoint(request.routeId, request.waypoint, request.atSequence),
        );
        result = {
          kind: 'WAYPOINT_EDIT',
          entityKind: 'ROUTE',
          entityId: r.route.id,
          passability: this.routes.getPassabilityReport(r.route.id, scope.projectId),
        };
        break;
      }
      case 'WAYPOINT_UPDATE': {
        const r = this.edit.commit(
          scope,
          factory.updateWaypoint(request.waypointId, request.patch),
        );
        result = {
          kind: 'WAYPOINT_EDIT',
          entityKind: 'WAYPOINT',
          entityId: request.waypointId,
          passability: this.routes.getPassabilityReport(r.route.id, scope.projectId),
        };
        break;
      }
      case 'WAYPOINT_REMOVE': {
        const r = this.edit.commit(scope, factory.removeWaypoint(request.waypointId));
        result = {
          kind: 'WAYPOINT_EDIT',
          entityKind: 'ROUTE',
          entityId: r.route.id,
          passability: this.routes.getPassabilityReport(r.route.id, scope.projectId),
        };
        break;
      }
      case 'WAYPOINT_REORDER': {
        const r = this.edit.commit(
          scope,
          factory.reorderWaypoints(request.routeId, request.orderedWaypointIds),
        );
        result = {
          kind: 'WAYPOINT_EDIT',
          entityKind: 'ROUTE',
          entityId: r.route.id,
          passability: this.routes.getPassabilityReport(r.route.id, scope.projectId),
        };
        break;
      }
      case 'TERRAIN_PASSABILITY_SET': {
        this.edit.commit(
          scope,
          factory.setRegionPassability(request.regionId, request.passability),
        );
        result = {
          kind: 'TERRAIN_PASSABILITY_SET',
          entityKind: 'TERRAIN_REGION',
          entityId: request.regionId,
          passability: null,
        };
        break;
      }
      case 'MAP_SETTINGS_UPDATE': {
        this.edit.commit(scope, factory.updateWorldMapSettings(request.patch));
        result = {
          kind: 'MAP_SETTINGS_UPDATE',
          entityKind: 'WORLD_MAP',
          entityId: scope.worldMapId,
          passability: null,
        };
        break;
      }
    }
    return { result, state: this.edit.state(scope) };
  }

  undo(scope: MapEditScope): WorldMapEditStepResult {
    const changed = this.edit.undo(scope);
    return { changed, state: this.edit.peekState(scope) };
  }

  redo(scope: MapEditScope): WorldMapEditStepResult {
    const changed = this.edit.redo(scope);
    return { changed, state: this.edit.peekState(scope) };
  }

  /** End the edit session of one map (undo/redo history is dropped; data is untouched). */
  resetEdit(scope: MapEditScope): MapEditSessionState {
    this.edit.reset(scope);
    return this.edit.peekState(scope);
  }

  // ---- Export / import ------------------------------------------------------------

  private exportFileOf(pkg: MapPackageV11): WorldMapExportFile {
    const deps = pkg.content.assetDependencies;
    const included = pkg.content.assetBytes.length;
    return {
      fileNameHint: exportFileNameHint(pkg.content.map.name),
      contentHash: pkg.integrity.contentHash,
      json: JSON.stringify(pkg),
      schemaVersion: pkg.manifest.schemaVersion,
      selfContained: deps.every((d) => d['bytes_included'] === 1),
      assetDependencyCount: deps.length,
      assetBytesIncludedCount: included,
    };
  }

  /**
   * CR-08 L3: validate a package (the backup of an overwritten map) exactly as an import would, writing
   * nothing, and name the file it should be saved as. A package that fails here is never written to a file.
   */
  validatePackage(projectId: string, packageJson: string): WorldMapPackageCheck {
    const checked = this.importer.validatePackage(projectId, packageJson);
    return { ...checked, fileNameHint: exportFileNameHint(checked.mapName) };
  }

  /** Export WITHOUT asset bytes: exact dependency records only (the package says it is not self-contained). */
  exportMap(projectId: string, worldMapId: string): WorldMapExportFile {
    return this.exportFileOf(this.exporter.exportMap(worldMapId, projectId));
  }

  /** Export WITH the verified bytes of every asset dependency (needs the asset seam). */
  async exportMapWithAssetBytes(
    projectId: string,
    worldMapId: string,
  ): Promise<WorldMapExportFile> {
    const reader = this.assetPort.reader;
    if (reader === undefined) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EXPORT_ASSET_BYTES_UNAVAILABLE,
        'Asset bytes cannot be included: no secure asset reader is available for this project',
        { projectId, worldMapId },
      );
    }
    return this.exportFileOf(
      await this.exporter.exportMapWithAssetBytes(
        worldMapId,
        projectId,
        reader,
        MAP_PACKAGE_MAX_BYTES,
      ),
    );
  }

  stageImport(projectId: string, packageJson: string): MapImportPlan {
    return this.importer.stage(projectId, packageJson);
  }

  confirmOverwrite(projectId: string, stagingId: string): MapOverwriteConfirmation {
    return this.importer.requestOverwriteConfirmation(projectId, stagingId);
  }

  commitImport(input: MapImportCommitInput): MapImportResult {
    return this.afterCommit(input, this.importer.commit(input));
  }

  /** Commit; asset bytes that travel in a 1.1.0 package are imported through the asset pipeline first. */
  async commitImportAsync(input: MapImportCommitInput): Promise<MapImportResult> {
    return this.afterCommit(input, await this.importer.commitAsync(input));
  }

  private afterCommit(input: MapImportCommitInput, result: MapImportResult): MapImportResult {
    if (result.status === 'OVERWRITTEN' && result.worldMapId !== null) {
      // The map's content was replaced: its undo history no longer applies.
      this.edit.reset({ projectId: input.projectId, worldMapId: result.worldMapId });
    }
    return result;
  }

  cancelImport(projectId: string, stagingId: string): { readonly cancelled: boolean } {
    return { cancelled: this.importer.cancel(projectId, stagingId) };
  }

  // ---- Limits + diagnostics ----------------------------------------------------

  /** The resource limits this service enforces (the repository's existing guards). */
  getLimits(): WorldMapLimits {
    return {
      maxPackageBytes: MAP_PACKAGE_MAX_BYTES,
      maxUndoDepth: MAP_EDIT_DEFAULT_MAX_UNDO_DEPTH,
      maxStagedImports: MAP_IMPORT_MAX_STAGED,
      maxSearchPageSize: PLACE_SEARCH_MAX_LIMIT,
    };
  }

  /** Runtime state currently held (edit sessions, staged imports). */
  resourceStats(): WorldMapResourceStats {
    return {
      editSessions: this.registry.size,
      stagedImports: this.importer.stagedCount,
    };
  }

  /** Drop all runtime state (sessions, staged imports). Called when the Project session ends. */
  dispose(): void {
    this.importer.discardAll();
    this.registry.clear();
  }
}
