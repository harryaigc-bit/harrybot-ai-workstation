import type { MapPackageSection, MapPackageSectionV11 } from '@hairuibo/shared-types';
export type PackageRefTarget = MapPackageSection | 'map';
export type PackageRefTargetV11 = MapPackageSectionV11 | 'map';
export interface PackageInternalRef<T extends string = PackageRefTarget> {
  readonly column: string;
  readonly to: T;
  readonly required: boolean;
}
export type PackageExternalKind = 'ASSET' | 'LOCATION' | 'ASSET_VERSION' | 'WORK';
export interface PackageExternalRef {
  readonly column: string;
  readonly kind: PackageExternalKind;
  readonly required: boolean;
}
export type PackageScope = 'MAP' | 'TERRAIN' | 'ASSET_REFERENCE';
export interface PackageSectionSpec<TSection extends MapPackageSectionV11 = MapPackageSection> {
  readonly section: TSection;
  readonly table: string;
  readonly scope: PackageScope;
  readonly columns: readonly string[];
  readonly refs: readonly PackageInternalRef<TSection | 'map'>[];
  readonly externalRefs: readonly PackageExternalRef[];
  readonly softDelete: boolean;
  readonly timestamps?: 'BOTH' | 'CREATED_ONLY';
}
export type PackageSectionSpecV11 = PackageSectionSpec<MapPackageSectionV11>;
const ref = <T extends string>(
  column: string,
  to: T,
  required: boolean,
): PackageInternalRef<T> => ({
  column,
  to,
  required,
});
export const MAP_PACKAGE_SECTION_SPECS: readonly PackageSectionSpec[] = [
  {
    section: 'regions',
    table: 't_region',
    scope: 'MAP',
    columns: [
      'world_map_id',
      'name',
      'type',
      'extent_json',
      'description',
      'metadata',
      'sort_order',
    ],
    refs: [ref('world_map_id', 'map', true)],
    externalRefs: [],
    softDelete: true,
  },
  {
    section: 'spatialAreas',
    table: 't_spatial_area',
    scope: 'MAP',
    columns: [
      'region_id',
      'world_map_id',
      'name',
      'type',
      'position_json',
      'extent_json',
      'description',
      'metadata',
      'sort_order',
    ],
    refs: [ref('region_id', 'regions', true), ref('world_map_id', 'map', true)],
    externalRefs: [],
    softDelete: true,
  },
  {
    section: 'spatialRelations',
    table: 't_spatial_relation',
    scope: 'MAP',
    columns: [
      'world_map_id',
      'source_area_id',
      'target_area_id',
      'direction',
      'distance',
      'label',
      'description',
      'metadata',
      'sort_order',
    ],
    refs: [
      ref('world_map_id', 'map', true),
      ref('source_area_id', 'spatialAreas', true),
      ref('target_area_id', 'spatialAreas', true),
    ],
    externalRefs: [],
    softDelete: true,
  },
  {
    section: 'terrains',
    table: 't_terrain',
    scope: 'MAP',
    columns: [
      'world_map_id',
      'status',
      'normalization_version',
      'model_json',
      'heightmap_json',
      'canonical_bounds_json',
      'world_map_scale_json',
      'elevation_mapping_json',
    ],
    refs: [ref('world_map_id', 'map', true)],
    externalRefs: [],
    softDelete: true,
  },
  {
    section: 'terrainSources',
    table: 't_terrain_source',
    scope: 'TERRAIN',
    columns: [
      'terrain_id',
      'source_asset_id',
      'source_type',
      'adapter_id',
      'source_hash_sha256',
      'normalization_version',
    ],
    refs: [ref('terrain_id', 'terrains', true)],
    externalRefs: [{ column: 'source_asset_id', kind: 'ASSET', required: true }],
    softDelete: false,
  },
  {
    section: 'terrainEditRegions',
    table: 't_terrain_edit_region',
    scope: 'TERRAIN',
    columns: ['terrain_id', 'name', 'type', 'extent_json', 'description', 'metadata', 'sort_order'],
    refs: [ref('terrain_id', 'terrains', true)],
    externalRefs: [],
    softDelete: true,
  },
  {
    section: 'terrainEditOperations',
    table: 't_terrain_edit_operation',
    scope: 'TERRAIN',
    columns: [
      'terrain_id',
      'region_id',
      'operation_type',
      'parameters_json',
      'sort_order',
      'enabled',
    ],
    refs: [ref('terrain_id', 'terrains', true), ref('region_id', 'terrainEditRegions', false)],
    externalRefs: [],
    softDelete: true,
  },
  {
    section: 'terrainRegionSemantics',
    table: 't_terrain_region_semantics',
    scope: 'TERRAIN',
    columns: [
      'terrain_id',
      'region_id',
      'water_type',
      'water_surface_elevation_meters',
      'water_metadata',
      'vegetation_category',
      'vegetation_density',
      'vegetation_metadata',
      'infrastructure_type',
      'infrastructure_metadata',
      'passability',
      'semantic_type',
    ],
    refs: [ref('terrain_id', 'terrains', true), ref('region_id', 'terrainEditRegions', true)],
    externalRefs: [],
    softDelete: false,
  },
  {
    section: 'places',
    table: 't_place',
    scope: 'MAP',
    columns: [
      'world_map_id',
      'region_id',
      'name',
      'type',
      'description',
      'position_json',
      'location_id',
      'location_provenance',
      'terrain_id',
      'terrain_region_id',
      'metadata',
      'sort_order',
    ],
    refs: [
      ref('world_map_id', 'map', true),
      ref('region_id', 'regions', false),
      ref('terrain_id', 'terrains', false),
      ref('terrain_region_id', 'terrainEditRegions', false),
    ],
    externalRefs: [{ column: 'location_id', kind: 'LOCATION', required: false }],
    softDelete: true,
  },
  {
    section: 'routes',
    table: 't_route',
    scope: 'MAP',
    columns: [
      'world_map_id',
      'name',
      'route_type',
      'transport_mode',
      'distance_meters',
      'planning_json',
      'description',
      'metadata',
      'sort_order',
    ],
    refs: [ref('world_map_id', 'map', true)],
    externalRefs: [],
    softDelete: true,
  },
  {
    section: 'waypoints',
    table: 't_waypoint',
    scope: 'MAP',
    columns: [
      'route_id',
      'world_map_id',
      'sequence',
      'position_json',
      'name',
      'place_id',
      'metadata',
    ],
    refs: [
      ref('route_id', 'routes', true),
      ref('world_map_id', 'map', true),
      ref('place_id', 'places', false),
    ],
    externalRefs: [],
    softDelete: false,
  },
  {
    section: 'assetReferences',
    table: 't_asset_reference',
    scope: 'ASSET_REFERENCE',
    columns: ['asset_id', 'domain_type', 'target_type', 'target_id', 'role', 'context'],
    refs: [ref('target_id', 'map', true)],
    externalRefs: [{ column: 'asset_id', kind: 'ASSET', required: true }],
    softDelete: false,
  },
];
export function getPackageSectionSpec(section: MapPackageSection): PackageSectionSpec {
  const spec = MAP_PACKAGE_SECTION_SPECS.find((s) => s.section === section);
  if (spec === undefined) throw new Error(`Unknown package section: ${section}`);
  return spec;
}
export const PACKAGE_NEVER_EXPORTED_COLUMNS: readonly string[] = [
  'id',
  'project_id',
  'created_at',
  'updated_at',
  'deleted_at',
];
export const PACKAGE_INTERNAL_ONLY_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  t_terrain: ['placement_json'],
};
export const PACKAGE_WORLD_MAP_COLUMNS: readonly string[] = [
  'name',
  'coord_system',
  'status',
  'extent_json',
  'scale_json',
  'description',
  'metadata',
  'sort_order',
];
const legacy = (...names: MapPackageSection[]): PackageSectionSpecV11[] =>
  names.map((n) => getPackageSectionSpec(n));
const terrainsV10 = getPackageSectionSpec('terrains');
export const MAP_PACKAGE_SECTION_SPECS_V1_1: readonly PackageSectionSpecV11[] = [
  ...legacy('regions', 'spatialAreas', 'spatialRelations'),
  { ...terrainsV10, columns: [...terrainsV10.columns, 'placement_json'] },
  ...legacy(
    'terrainSources',
    'terrainEditRegions',
    'terrainEditOperations',
    'terrainRegionSemantics',
  ),
  {
    section: 'terrainVersions',
    table: 't_terrain_version',
    scope: 'TERRAIN',
    columns: [
      'terrain_id',
      'version_number',
      'normalization_version',
      'source_fingerprint',
      'canonical_bounds_json',
    ],
    refs: [ref('terrain_id', 'terrains', true)],
    externalRefs: [],
    softDelete: false,
    timestamps: 'CREATED_ONLY',
  },
  {
    section: 'terrainVersionSources',
    table: 't_terrain_version_source',
    scope: 'TERRAIN',
    columns: [
      'terrain_version_id',
      'terrain_id',
      'source_asset_id',
      'asset_version_id',
      'source_version',
      'source_type',
      'source_format',
      'source_hash_sha256',
      'file_size_bytes',
      'normalization_version',
    ],
    refs: [ref('terrain_version_id', 'terrainVersions', true), ref('terrain_id', 'terrains', true)],
    externalRefs: [
      { column: 'source_asset_id', kind: 'ASSET', required: true },
      { column: 'asset_version_id', kind: 'ASSET_VERSION', required: true },
    ],
    softDelete: false,
    timestamps: 'CREATED_ONLY',
  },
  {
    section: 'terrainVersionRecipes',
    table: 't_terrain_version_sampling_recipe',
    scope: 'TERRAIN',
    columns: [
      'terrain_id',
      'terrain_version_id',
      'recipe_schema_version',
      'recipe_id',
      'parameters_id',
      'recipe_json',
    ],
    refs: [ref('terrain_version_id', 'terrainVersions', true), ref('terrain_id', 'terrains', true)],
    externalRefs: [],
    softDelete: false,
    timestamps: 'CREATED_ONLY',
  },
  {
    section: 'terrainVersionPlacements',
    table: 't_terrain_version_placement_snapshot',
    scope: 'TERRAIN',
    columns: [
      'terrain_id',
      'terrain_version_id',
      'snapshot_schema_version',
      'contract_version',
      'origin_east',
      'origin_north',
      'origin_elevation',
      'rotation_degrees',
      'scale',
      'captured_as_default_identity',
      'snapshot_hash',
    ],
    refs: [ref('terrain_version_id', 'terrainVersions', true), ref('terrain_id', 'terrains', true)],
    externalRefs: [],
    softDelete: false,
    timestamps: 'CREATED_ONLY',
  },
  ...legacy('places', 'routes', 'waypoints', 'assetReferences'),
  {
    section: 'spatialObjects',
    table: 't_world_map_spatial_object',
    scope: 'MAP',
    columns: [
      'world_map_id',
      'parent_id',
      'kind',
      'name',
      'pos_x',
      'pos_y',
      'pos_z',
      'rot_yaw',
      'rot_pitch',
      'rot_roll',
      'size_x',
      'size_y',
      'size_z',
      'representation_json',
      'asset_id',
      'asset_version_id',
      'sort_order',
      'schema_version',
    ],
    refs: [ref('world_map_id', 'map', true), ref('parent_id', 'spatialObjects', false)],
    externalRefs: [
      { column: 'asset_id', kind: 'ASSET', required: false },
      { column: 'asset_version_id', kind: 'ASSET_VERSION', required: false },
    ],
    softDelete: false,
  },
  {
    section: 'workLinks',
    table: 't_world_map_work_link',
    scope: 'MAP',
    columns: ['world_map_id', 'work_id', 'work_title'],
    refs: [ref('world_map_id', 'map', true)],
    externalRefs: [{ column: 'work_id', kind: 'WORK', required: true }],
    softDelete: false,
    timestamps: 'CREATED_ONLY',
  },
];
export const PACKAGE_ASSET_DEPENDENCY_COLUMNS: readonly string[] = [
  'asset_id',
  'asset_version_id',
  'sha256',
  'size_bytes',
  'mime_type',
  'asset_type',
  'name',
  'version_number',
  'is_current',
  'bytes_included',
];
export const PACKAGE_ASSET_BYTES_COLUMNS: readonly string[] = ['encoding', 'data'];
export const PACKAGE_EXPORT_ONLY_COLUMNS_V1_1: Readonly<Record<string, readonly string[]>> = {
  t_world_map_work_link: ['work_title'],
};
export function getPackageSectionSpecV11(section: MapPackageSectionV11): PackageSectionSpecV11 {
  const spec = MAP_PACKAGE_SECTION_SPECS_V1_1.find((s) => s.section === section);
  if (spec === undefined) throw new Error(`Unknown package section: ${section}`);
  return spec;
}
