/**
 * @hairuibo/world-map-core
 *
 * World Map Spatial Data Foundation for Hairuibo AI Workstation.
 * Schema, validator, type definitions for WorldMap, Region, SpatialArea, SpatialRelation.
 *
 * B01: WorldMap, Region, SpatialArea, SpatialRelation domain contracts.
 * B02: LocationSpatialContext cross-domain type.
 * B03: World Map Contract Gap Closure — TerrainId, MapFeatureId, PlaceId, RouteId,
 *      WaypointId, MapUnit, MapScale, TransportMode, Passability, MapImportSource,
 *      MapExportManifest.
 * B06: 3D / Heightmap Import Adapters — format adapters (GLB/GLTF/OBJ/FBX/STL/
 *      PNG heightmap), validation, normalized source descriptor, B07 handoff.
 * B07: Terrain Normalization — converts B06 descriptors to unified Terrain facts
 *      (canonical Y-up meters, deterministic normalization) for B08 consumption.
 *
 * BOUNDARY: Schema/Contract/Validator ONLY.
 * No repository, no service (those live in @hairuibo/database).
 * No IPC, no Renderer, no 3D computation.
 *
 * Coordinate System: LOGICAL_2D (x=east-west, y=north-south, meters).
 * 3D extension points reserved (z optional) but NOT computed/rendered.
 */

// ---- Types (re-export from @hairuibo/shared-types) ----

export type {
  WorldMap,
  WorldMapCoordSystem,
  WorldMapStatus,
  WorldMapExtent,
  Region,
  RegionType,
  SpatialArea,
  SpatialAreaType,
  SpatialRelation,
  SpatialRelationDirection,
  CreateWorldMapInput,
  UpdateWorldMapInput,
  CreateRegionInput,
  UpdateRegionInput,
  CreateSpatialAreaInput,
  UpdateSpatialAreaInput,
  CreateSpatialRelationInput,
  UpdateSpatialRelationInput,
  // B02: Location Spatial Integration — cross-domain type
  LocationSpatialContext,
  // B03: World Map Contract Gap Closure — types
  TerrainId,
  MapFeatureId,
  PlaceId,
  RouteId,
  WaypointId,
  MapUnit,
  MapScale,
  TransportMode,
  Passability,
  MapImportSourceType,
  MapImportSource,
  MapExportFormat,
  MapExportManifest,
} from '@hairuibo/shared-types';

// ---- Constants (re-export from @hairuibo/shared-types) ----

export {
  WORLD_MAP_COORD_SYSTEMS,
  WORLD_MAP_STATUSES,
  REGION_TYPES,
  SPATIAL_AREA_TYPES,
  SPATIAL_RELATION_DIRECTIONS,
  // B03: World Map Contract Gap Closure — constants
  MAP_UNITS,
  TRANSPORT_MODES,
  PASSABILITIES,
  MAP_IMPORT_SOURCE_TYPES,
  MAP_EXPORT_FORMATS,
  // B09: Place / Landmark / MapFeature — constants
  PLACE_TYPES,
  LOCATION_PROVENANCES,
} from '@hairuibo/shared-types';

// ---- Schema Contract (B01) ----

export {
  BUILTIN_WORLD_MAP_COORD_SYSTEMS,
  isBuiltInCoordSystem,
  BUILTIN_WORLD_MAP_STATUSES,
  isBuiltInWorldMapStatus,
  DEFAULT_CREATE_WORLD_MAP,
  createWorldMapFromInput,
} from './schema/world-map-schema';

export {
  BUILTIN_REGION_TYPES,
  isBuiltInRegionType,
  DEFAULT_CREATE_REGION,
  createRegionFromInput,
} from './schema/region-schema';

export {
  BUILTIN_SPATIAL_AREA_TYPES,
  isBuiltInSpatialAreaType,
  DEFAULT_CREATE_SPATIAL_AREA,
  createSpatialAreaFromInput,
} from './schema/spatial-area-schema';

export {
  BUILTIN_SPATIAL_RELATION_DIRECTIONS,
  isBuiltInSpatialRelationDirection,
  DEFAULT_CREATE_SPATIAL_RELATION,
  createSpatialRelationFromInput,
} from './schema/spatial-relation-schema';

// ---- Schema Contract (B03: World Map Contract Gap Closure) ----

export {
  BUILTIN_MAP_UNITS,
  isBuiltInMapUnit,
  BUILTIN_METERS_PER_UNIT,
} from './schema/map-unit-schema';

export {
  BUILTIN_MAP_SCALES,
  isBuiltInMapScale,
  createMapScaleFromUnit,
  createCustomMapScale,
} from './schema/map-scale-schema';

export { BUILTIN_TRANSPORT_MODES, isBuiltInTransportMode } from './schema/transport-mode-schema';

export { BUILTIN_PASSABILITIES, isBuiltInPassability } from './schema/passability-schema';

export {
  BUILTIN_MAP_IMPORT_SOURCE_TYPES,
  isBuiltInMapImportSourceType,
} from './schema/map-import-source-schema';

export {
  BUILTIN_MAP_EXPORT_FORMATS,
  isBuiltInMapExportFormat,
} from './schema/map-export-manifest-schema';

// ---- Schema Contract (B04: Coordinate/Scale Calibration & Unit Conversion) ----

export type { CalibrationInput, CalibrationResult } from '@hairuibo/shared-types';

export {
  logicalDistance2D,
  calibrateScale,
  convertToMeters,
  convertFromMeters,
  convertBetweenUnits,
} from './schema/calibration-schema';

// ---- Schema Contract (B05: 2D Map Import) ----

export {
  SUPPORTED_2D_IMAGE_MIME_TYPES,
  SUPPORTED_2D_IMAGE_EXTENSIONS,
  isSupported2DImageMimeType,
  mimeTypeToExtension,
  WORLD_MAP_ASSET_ROLES,
  isWorldMapAssetRole,
  WORLD_MAP_DOMAIN_TYPE,
  WORLD_MAP_TARGET_TYPE,
  IMAGE_COORDINATE_SYSTEM,
  ASSET_REFERENCE_CONTEXT_IMPORT_SOURCE,
  ASSET_REFERENCE_CONTEXT_IMAGE_DIMENSIONS,
  SUPPORTED_FILE_2D_FORMATS,
  isSupportedFile2DFormat,
  mimeTypeToFile2DFormat,
  file2DFormatToMimeType,
} from './schema/map-2d-import-schema';

export type {
  Supported2DImageMimeType,
  Supported2DImageExtension,
  WorldMapAssetRole,
  ImageCoordinateSystem,
  SupportedFile2DFormat,
} from './schema/map-2d-import-schema';

// ---- Schema Contract (B06: 3D / Heightmap Import Adapters) ----

export {
  MAP_3D_SOURCE_FORMATS,
  MAP_3D_SOURCE_TYPES,
  MAP_3D_ADAPTER_IDS,
  isMap3DSourceFormat,
  isMap3DSourceType,
  isMap3DAdapterId,
  WORLD_MAP_3D_SOURCE_ROLES,
  isWorldMap3DSourceRole,
  roleForMap3DSourceType,
  ASSET_REFERENCE_CONTEXT_MAP_3D_SOURCE,
  MAP_3D_DESCRIPTOR_SCHEMA_VERSION,
  MAP_3D_HANDOFF_TARGET,
  MAP_3D_HANDOFF_STATUS_PENDING,
  MAP_3D_SOURCE_MAX_BYTES,
  HEIGHTMAP_MIN_DIMENSION,
  HEIGHTMAP_MAX_DIMENSION,
  HEIGHTMAP_SUPPORTED_BIT_DEPTHS,
  MAP_3D_SPECIFIC_MIME_TYPES,
  MAP_3D_GENERIC_MIME_TYPES,
  MAP_3D_EXTENSIONS,
  MAP_3D_WARNING_CODES,
  toMap3DPersistedSourceRecord,
  fromMap3DPersistedSourceRecord,
  isMap3DPersistedSourceRecord,
} from './schema/map-3d-import-schema';

export type {
  Map3DSourceFormat,
  Map3DSourceType,
  Map3DAdapterId,
  WorldMap3DSourceRole,
  HeightmapBitDepth,
  Map3DWarningCode,
  Map3DValidationWarning,
  Map3DValidationStatus,
  Map3DValidationSummary,
  Map3DSourceBounds,
  Map3DSourceUnit,
  Map3DSourceAxis,
  Map3DModelSummary,
  Map3DHeightmapSummary,
  Map3DMetadataValue,
  Map3DSourceProvenance,
  Map3DHandoff,
  Map3DNormalizedSourceDescriptor,
  Map3DPersistedSourceRecord,
} from './schema/map-3d-import-schema';

// ---- Import Adapters (B06: pure, byte-level, no file system) ----

export { BaseMap3DImportAdapter, extensionFromNameHint } from './import-3d/map-3d-import-adapter';

export type {
  Map3DImportAdapter,
  Map3DSourceInput,
  Map3DSourceMetadata,
  Map3DInspection,
  Map3DAdapterValidation,
} from './import-3d/map-3d-import-adapter';

export { classifyExternalReference } from './import-3d/map-3d-external-reference';
export type { ExternalReferenceClass } from './import-3d/map-3d-external-reference';

export { GlbMap3DImportAdapter, GltfMap3DImportAdapter } from './import-3d/gltf-adapters';
export { ObjMap3DImportAdapter } from './import-3d/obj-adapter';
export { FbxMap3DImportAdapter } from './import-3d/fbx-adapter';
export { StlMap3DImportAdapter } from './import-3d/stl-adapter';
export { HeightmapMap3DImportAdapter } from './import-3d/heightmap-adapter';

export {
  Map3DImportAdapterRegistry,
  createDefaultMap3DImportAdapterRegistry,
} from './import-3d/map-3d-adapter-registry';

export type { Map3DAdapterResolution } from './import-3d/map-3d-adapter-registry';

// ---- Validator (B01: re-export from @hairuibo/shared-types) ----

export {
  validateExtent,
  isValidCoordSystem,
  isValidWorldMapStatus,
  isValidRegionType,
  isValidSpatialAreaType,
  isValidSpatialRelationDirection,
  validateSpatialPositionForArea,
  validateWorldMapCreateInput,
  validateWorldMapUpdateInput,
  validateRegionCreateInput,
  validateRegionUpdateInput,
  validateSpatialAreaCreateInput,
  validateSpatialAreaUpdateInput,
  validateSpatialRelationCreateInput,
  validateSpatialRelationUpdateInput,
  // B03: World Map Contract Gap Closure — validators
  isValidMapUnit,
  validateMapScale,
  isValidTransportMode,
  isValidPassability,
  isValidMapImportSourceType,
  validateMapImportSource,
  isValidMapExportFormat,
  validateMapExportManifest,
  // B04: Coordinate/Scale validators
  validateCalibrationInput,
} from '@hairuibo/shared-types';

export type { WorldMapValidationError, WorldMapValidationResult } from '@hairuibo/shared-types';

// ---- Schema Contract (B07: Terrain Normalization) ----

export {
  TERRAIN_NORMALIZATION_STATUSES,
  isTerrainNormalizationStatus,
  TERRAIN_NORMALIZATION_VERSION,
  DEFAULT_TERRAIN_NORMALIZATION_SETTINGS,
  validateTerrainCanonicalBounds,
} from './schema/terrain-schema';

export type {
  TerrainNormalizationStatus,
  TerrainCanonicalBounds,
  NormalizedModelTerrain,
  NormalizedHeightmapTerrain,
  NormalizedTerrain,
  TerrainNormalizationSettings,
  TerrainNormalizationResult,
  TerrainSourceRecord,
  CreateTerrainInput,
  UpdateTerrainInput,
} from './schema/terrain-schema';

// ---- Terrain Normalizer (B07: pure computation, no persistence) ----

export {
  normalizeModelSource,
  normalizeHeightmapSource,
  normalizeTerrain,
} from './terrain/terrain-normalizer';

export type { NormalizeTerrainOptions } from './terrain/terrain-normalizer';

// ---- B08: Terrain Editing ----

export {
  TERRAIN_EDIT_REGION_TYPES,
  TERRAIN_SEMANTIC_TYPES,
  WATER_TYPES,
  VEGETATION_CATEGORIES,
  INFRASTRUCTURE_TYPES,
  TERRAIN_EDIT_OPERATION_TYPES,
  isBuiltInTerrainEditRegionType,
  isBuiltInTerrainSemanticType,
  isBuiltInWaterType,
  isBuiltInVegetationCategory,
  isBuiltInInfrastructureType,
  isBuiltInTerrainEditOperationType,
  DEFAULT_CREATE_TERRAIN_EDIT_REGION,
  DEFAULT_CREATE_TERRAIN_EDIT_OPERATION,
  DEFAULT_CREATE_TERRAIN_REGION_SEMANTICS,
  validateElevationOffsetParameters,
  validateSetElevationParameters,
  validateFlattenParameters,
  validateSlopeParameters,
  validateOperationParameters,
  operationRequiresElevationMapping,
} from './schema/terrain-edit-schema';

export type {
  TerrainEditRegionType,
  TerrainSemanticType,
  WaterType,
  VegetationCategory,
  InfrastructureType,
  TerrainEditOperationType,
  ElevationMapping,
  TerrainEditRegionExtent,
  TerrainEditRegion,
  CreateTerrainEditRegionInput,
  UpdateTerrainEditRegionInput,
  TerrainEditOperation,
  CreateTerrainEditOperationInput,
  UpdateTerrainEditOperationInput,
  TerrainRegionSemantics,
  CreateTerrainRegionSemanticsInput,
  UpdateTerrainRegionSemanticsInput,
  ElevationOffsetParameters,
  SetElevationParameters,
  FlattenParameters,
  SlopeParameters,
  EditableTerrainState,
} from './schema/terrain-edit-schema';

// ---- B09: Place / Landmark / MapFeature ----

export {
  BUILTIN_PLACE_TYPES,
  isBuiltInPlaceType,
  BUILTIN_LOCATION_PROVENANCES,
  isBuiltInLocationProvenance,
  DEFAULT_CREATE_PLACE,
  createPlaceFromInput,
} from './schema/place-schema';

export type {
  Place,
  PlaceType,
  LocationProvenance,
  CreatePlaceInput,
  UpdatePlaceInput,
  SpatialPosition,
} from './schema/place-schema';

// ---- B11: Route / Waypoint (pure geometry + AUTO planner; persistence lives in @hairuibo/database) ----

export { BUILTIN_ROUTE_TYPES, isBuiltInRouteType } from './route/route-schema';

export {
  ROUTE_GEOMETRY_EPSILON,
  distance2D,
  routeDistanceMeters,
  pointInRect,
  segmentCrossesRect,
  findPassabilityContacts,
} from './route/route-geometry';

export type { RouteRect, PassabilityObstacle, PassabilityContact } from './route/route-geometry';

export {
  AUTO_ROUTE_ALGORITHM,
  AUTO_ROUTE_TARGET_RESOLUTION,
  AUTO_ROUTE_MAX_CELLS,
  AUTO_ROUTE_MAX_REFINEMENTS,
  AUTO_ROUTE_COST_FACTORS,
  planAutoRoute,
} from './route/route-planner';

export type {
  AutoRouteFailureReason,
  PlanAutoRouteParams,
  PlanAutoRouteResult,
} from './route/route-planner';

export { buildPassabilityObstacles } from './route/route-terrain';

// ---- B12: Transport speed defaults + ETA (pure) ----

export {
  DEFAULT_TRANSPORT_SPEEDS_MPS,
  kmhToMetersPerSecond,
  metersPerSecondToKmh,
  getDefaultTransportSpeed,
  resolveTransportSpeed,
  computeEtaSeconds,
} from './transport/transport-eta';

export type { DefaultedTransportMode, ResolvedTransportSpeed } from './transport/transport-eta';

// ---- B13: Map Edit Session — Autosave / Undo / Redo (runtime state machine, no persistence) ----

export {
  MAP_EDIT_DEFAULT_MAX_UNDO_DEPTH,
  MapEditSession,
  MapEditSessionRegistry,
} from './edit-session/map-edit-session';

export type { MapEditCommand, MapEditSessionOptions } from './edit-session/map-edit-session';

// ---- B14: World Map package — table spec, parsing/validation, canonical JSON (pure) ----

export {
  MAP_PACKAGE_SECTION_SPECS,
  MAP_PACKAGE_SECTION_SPECS_V1_1,
  PACKAGE_ASSET_BYTES_COLUMNS,
  PACKAGE_ASSET_DEPENDENCY_COLUMNS,
  PACKAGE_EXPORT_ONLY_COLUMNS_V1_1,
  getPackageSectionSpecV11,
  PACKAGE_NEVER_EXPORTED_COLUMNS,
  PACKAGE_INTERNAL_ONLY_COLUMNS,
  PACKAGE_WORLD_MAP_COLUMNS,
  getPackageSectionSpec,
} from './package/map-package-spec';

export type {
  PackageSectionSpec,
  PackageSectionSpecV11,
  PackageInternalRef,
  PackageExternalRef,
  PackageExternalKind,
  PackageRefTarget,
  PackageScope,
} from './package/map-package-spec';

export {
  canonicalStringify,
  emptyPackageCounts,
  countPackageContent,
  checkMapPackageSchemaVersion,
  mapPackageFamily,
  parseMapPackage,
} from './package/map-package-validator';

export type {
  MapPackageFamily,
  MapPackageIssue,
  ParsedMapPackage,
  SchemaCompatibility,
} from './package/map-package-validator';

// ---- Pre-M14: World Map integration reservation — placement + terrain validation (pure) ----

export {
  DEFAULT_TERRAIN_PLACEMENT,
  TERRAIN_PLACEMENT_MIN_SCALE,
  TERRAIN_PLACEMENT_MAX_SCALE,
  validateTerrainPlacement,
  parseStoredTerrainPlacement,
  mapPointToTerrain,
  terrainPointToMap,
  terrainBoundsToMapExtent,
} from './integration/terrain-placement';

export {
  evaluateTerrainIntegration,
  terrainSourceProtection,
} from './integration/terrain-validation';

export type {
  TerrainSourceContentCheck,
  TerrainValidationAssetFacts,
  TerrainValidationAssetVersionFacts,
  TerrainValidationBinding,
  TerrainValidationInput,
} from './integration/terrain-validation';

// ---- Pre-M14 G-05: 3D source dependency inspection (pure; never follows references) ----

export { inspectMap3DSourceDependencies } from './import-3d/map-3d-source-dependencies';
export type {
  Map3DReferenceClass,
  Map3DSourceReference,
  Map3DSourceDependencyReport,
} from './import-3d/map-3d-source-dependencies';

// ---- CR-08 L2: external resources of a packaged glTF / GLB document (pure) ----

export {
  describeExternalResources,
  findExternalGltfResources,
  gltfFormatOf,
} from './package/package-asset-resources';
export type {
  PackagedAssetResourceIssue,
  PackagedGltfFormat,
} from './package/package-asset-resources';

// WorldMap V2 Phase 2A; no persistence or renderer dependencies.
export { createBlankTerrain, TerrainDocument, sameSample } from './v2/terrain-document';
export { SparseTerrain } from './v2/sparse-terrain';
export { SPARSE_LIMITS } from './v2/sparse-validation';
export { MemoryTerrainPageBacking } from './v2/sparse-pages';
export { planTerrainExpansion, expansionBounds } from './v2/terrain-expansion';
export { generateTerrain, terrainNoise, generationProvenance } from './v2/terrain-generation';
export type { EditableTerrainDocument, TerrainGenerationProvenance } from '@hairuibo/shared-types';
export type { TerrainGenerationParameters } from './v2/terrain-generation';
export type { TerrainExpansionOptions } from './v2/terrain-expansion';
export type { SparseTerrainOptions } from './v2/sparse-terrain';
export type { TerrainPageBacking } from './v2/sparse-pages';
export { importHeightmap } from './v2/heightmap-import';
export type { HeightmapImportOptions, ImportSourceUnit } from './v2/heightmap-import';
export { proposeMeshConversion, MESH_CONVERSION_LIMITS } from './v2/mesh-conversion';
export type {
  TriangleMeshSource,
  MeshConversionOptions,
  MeshConversionProposal,
  MeshConversionDiagnostics,
} from './v2/mesh-conversion';
export { sampleHeight } from './v2/terrain-sampling';
export { applyTerrainCommand, planTerrainCommand } from './v2/terrain-commands';
export { emptyDirtySet, mergeDirtySets, sampleOwner } from './v2/terrain-ownership';
export { validateBlankTerrain } from './v2/terrain-validation';
export { assessV1Terrain } from './v2/v1-compatibility';
export type {
  LegacyTerrainAssessmentInput,
  LegacyTerrainAssessment,
  LegacyTerrainDiagnostic,
} from './v2/v1-compatibility';
export {
  captureTerrain,
  restoreTerrain,
  validateTerrainSnapshot,
  sameTerrainContent,
} from './v2/terrain-snapshot';
export { validateScene, emptyScene, SCENE_LIMITS, polygonValid } from './v2/scene-validation';
export { planSceneCommand, defaultLayers } from './v2/scene-commands';
export type { SceneCommand } from './v2/scene-commands';
export {
  resolveObject,
  transformPoint,
  pathPoints,
  pathLength,
  pointInPolygon,
} from './v2/scene-spatial';
export {
  makeSceneObject,
  previewConstruction,
  buildingInteriors,
  visibleSceneObjects,
} from './v2/scene-construction';
export { previewSlopeConstraint, previewControlPointConstraint } from './v2/terrain-constraints';
export type {
  SlopeConstraintOptions,
  ControlPointConstraintOptions,
  ElevationControlPoint,
} from './v2/terrain-constraints';
export { previewWorldScale, previewDisplayUnits } from './v2/world-scale';
export type { WorldScaleOptions, DisplayUnitOptions } from './v2/world-scale';
export { previewSelectiveRestore } from './v2/selective-history';
export type {
  SelectiveRestoreSelection,
  SelectiveRestoreProposal,
  SelectiveRestoreDependencies,
} from './v2/selective-history';
export { terrainAffectsLockedScene } from './v2/scene-spatial';
export { previewBuildingFloorCount } from './v2/building-floors';
export { ROAD_TEMPLATES, previewRoadTemplate } from './v2/road-templates';
export { generateOfflineScene, sceneGenerationCapabilities } from './v2/scene-generation';
export type { SceneGenerationLifecycle } from './v2/scene-generation';
export {
  validateGenerateSceneRequest,
  validateScenePlan,
  GENERATION_ELEMENTS,
  GENERATION_LIMITS,
} from './v2/scene-generation-validation';
export { AsyncPagedTerrain } from './v2/async-paged-terrain';
export type {
  AsyncTerrainScope,
  AsyncTerrainResource,
  AsyncTerrainResources,
  AsyncTerrainPromotionState,
  AsyncTerrainJournalValue,
  AsyncTerrainJournal,
  AsyncTerrainStore,
  AsyncTerrainPage,
  AsyncTerrainManifest,
  AsyncTerrainPageWrite,
  AsyncPagedTerrainOptions,
} from './v2/async-paged-terrain-types';
