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
  LocationSpatialContext,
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
export {
  WORLD_MAP_COORD_SYSTEMS,
  WORLD_MAP_STATUSES,
  REGION_TYPES,
  SPATIAL_AREA_TYPES,
  SPATIAL_RELATION_DIRECTIONS,
  MAP_UNITS,
  TRANSPORT_MODES,
  PASSABILITIES,
  MAP_IMPORT_SOURCE_TYPES,
  MAP_EXPORT_FORMATS,
  PLACE_TYPES,
  LOCATION_PROVENANCES,
} from '@hairuibo/shared-types';
export {
  BUILTIN_MAP_UNITS,
  isBuiltInMapUnit,
  BUILTIN_METERS_PER_UNIT,
} from './schema/map-unit-schema';
export type { CalibrationInput, CalibrationResult } from '@hairuibo/shared-types';
export {
  logicalDistance2D,
  calibrateScale,
  convertToMeters,
  convertFromMeters,
  convertBetweenUnits,
} from './schema/calibration-schema';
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
  isValidMapUnit,
  validateMapScale,
  isValidTransportMode,
  isValidPassability,
  isValidMapImportSourceType,
  validateMapImportSource,
  isValidMapExportFormat,
  validateMapExportManifest,
  validateCalibrationInput,
} from '@hairuibo/shared-types';
export type { WorldMapValidationError, WorldMapValidationResult } from '@hairuibo/shared-types';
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
export {
  normalizeModelSource,
  normalizeHeightmapSource,
  normalizeTerrain,
} from './terrain/terrain-normalizer';
export type { NormalizeTerrainOptions } from './terrain/terrain-normalizer';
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
export {
  DEFAULT_TRANSPORT_SPEEDS_MPS,
  kmhToMetersPerSecond,
  metersPerSecondToKmh,
  getDefaultTransportSpeed,
  resolveTransportSpeed,
  computeEtaSeconds,
} from './transport/transport-eta';
export type { DefaultedTransportMode, ResolvedTransportSpeed } from './transport/transport-eta';
export {
  MAP_EDIT_DEFAULT_MAX_UNDO_DEPTH,
  MapEditSession,
  MapEditSessionRegistry,
} from './edit-session/map-edit-session';
export type { MapEditCommand, MapEditSessionOptions } from './edit-session/map-edit-session';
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
export { inspectMap3DSourceDependencies } from './import-3d/map-3d-source-dependencies';
export type {
  Map3DReferenceClass,
  Map3DSourceReference,
  Map3DSourceDependencyReport,
} from './import-3d/map-3d-source-dependencies';
export {
  describeExternalResources,
  findExternalGltfResources,
  gltfFormatOf,
} from './package/package-asset-resources';
export type {
  PackagedAssetResourceIssue,
  PackagedGltfFormat,
} from './package/package-asset-resources';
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
