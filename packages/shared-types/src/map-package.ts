import type { MapExportManifest, MapScale, MapUnit, WorldMapExtent } from './index';
export const MAP_PACKAGE_FORMAT = 'hairuibo.world-map-package' as const;
export const MAP_PACKAGE_SCHEMA_VERSION = '1.1.0' as const;
export const MAP_PACKAGE_LEGACY_SCHEMA_VERSION = '1.0.0' as const;
export type MapPackageValue = string | number | null;
export type MapPackageRow = { readonly id: string } & {
  readonly [column: string]: MapPackageValue;
};
export interface MapPackageWorldMap {
  readonly id: string;
  readonly name: string;
  readonly coordSystem: string;
  readonly status: string;
  readonly extent: WorldMapExtent | null;
  readonly scale: MapScale | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
}
export const MAP_PACKAGE_SECTIONS = [
  'regions',
  'spatialAreas',
  'spatialRelations',
  'terrains',
  'terrainSources',
  'terrainEditRegions',
  'terrainEditOperations',
  'terrainRegionSemantics',
  'places',
  'routes',
  'waypoints',
  'assetReferences',
] as const;
export type MapPackageSection = (typeof MAP_PACKAGE_SECTIONS)[number];
export const MAP_PACKAGE_SECTIONS_V1_1_ADDED = [
  'terrainVersions',
  'terrainVersionSources',
  'terrainVersionRecipes',
  'terrainVersionPlacements',
  'spatialObjects',
  'workLinks',
  'assetDependencies',
  'assetBytes',
] as const;
export type MapPackageSectionV11Added = (typeof MAP_PACKAGE_SECTIONS_V1_1_ADDED)[number];
export type MapPackageSectionV11 = MapPackageSection | MapPackageSectionV11Added;
export const MAP_PACKAGE_SECTIONS_V1_1: readonly MapPackageSectionV11[] = [
  ...MAP_PACKAGE_SECTIONS,
  ...MAP_PACKAGE_SECTIONS_V1_1_ADDED,
];
export interface MapPackageContent {
  readonly map: MapPackageWorldMap;
  readonly unit: MapUnit | null;
  readonly regions: readonly MapPackageRow[];
  readonly spatialAreas: readonly MapPackageRow[];
  readonly spatialRelations: readonly MapPackageRow[];
  readonly terrains: readonly MapPackageRow[];
  readonly terrainSources: readonly MapPackageRow[];
  readonly terrainEditRegions: readonly MapPackageRow[];
  readonly terrainEditOperations: readonly MapPackageRow[];
  readonly terrainRegionSemantics: readonly MapPackageRow[];
  readonly places: readonly MapPackageRow[];
  readonly routes: readonly MapPackageRow[];
  readonly waypoints: readonly MapPackageRow[];
  readonly assetReferences: readonly MapPackageRow[];
}
export interface MapPackageContentV11 extends MapPackageContent {
  readonly terrainVersions: readonly MapPackageRow[];
  readonly terrainVersionSources: readonly MapPackageRow[];
  readonly terrainVersionRecipes: readonly MapPackageRow[];
  readonly terrainVersionPlacements: readonly MapPackageRow[];
  readonly spatialObjects: readonly MapPackageRow[];
  readonly workLinks: readonly MapPackageRow[];
  readonly assetDependencies: readonly MapPackageRow[];
  readonly assetBytes: readonly MapPackageRow[];
}
export type MapPackageAnyContent = MapPackageContent | MapPackageContentV11;
export interface MapPackageSelfContainment {
  readonly selfContained: boolean;
  readonly assetDependencyCount: number;
  readonly assetBytesIncludedCount: number;
}
export interface MapPackageIntegrity {
  readonly algorithm: 'SHA-256';
  readonly contentHash: string;
  readonly sectionHashes: { readonly [section: string]: string };
}
export interface MapPackage {
  readonly packageFormat: typeof MAP_PACKAGE_FORMAT;
  readonly manifest: MapExportManifest;
  readonly integrity: MapPackageIntegrity;
  readonly content: MapPackageContent;
}
export interface MapPackageV11 extends MapPackage {
  readonly content: MapPackageContentV11;
}
export function isMapPackageV11(pkg: MapPackage): pkg is MapPackageV11 {
  return Object.prototype.hasOwnProperty.call(pkg.content, 'assetDependencies');
}
export type MapPackageCounts = { readonly [section in MapPackageSection]: number };
export const MAP_IMPORT_WARNING_CODES = ['ASSET_NOT_AVAILABLE', 'LOCATION_NOT_AVAILABLE'] as const;
export type MapImportWarningCode = (typeof MAP_IMPORT_WARNING_CODES)[number];
export interface MapImportWarning {
  readonly code: MapImportWarningCode;
  readonly section: MapPackageSection;
  readonly rowId: string;
  readonly detail: string;
}
export const MAP_IMPORT_CONFLICT_KINDS = ['NAME', 'ID'] as const;
export type MapImportConflictKind = (typeof MAP_IMPORT_CONFLICT_KINDS)[number];
export interface MapImportConflict {
  readonly kind: MapImportConflictKind;
  readonly existingWorldMapId: string;
  readonly existingName: string;
}
export const MAP_IMPORT_ACTIONS = ['IMPORT', 'RENAME', 'OVERWRITE', 'CANCEL'] as const;
export type MapImportAction = (typeof MAP_IMPORT_ACTIONS)[number];
export const MAP_IMPORT_DEPENDENCY_STATUSES = [
  'EXACT_MATCH_IN_PROJECT',
  'BYTES_IN_PACKAGE',
  'UNAVAILABLE',
] as const;
export type MapImportDependencyStatusKind = (typeof MAP_IMPORT_DEPENDENCY_STATUSES)[number];
export interface MapImportDependencyStatus {
  readonly dependencyId: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly name: string;
  readonly assetType: string;
  readonly status: MapImportDependencyStatusKind;
  readonly matchedAssetId: string | null;
  readonly matchedAssetVersionId: string | null;
}
export interface MapImportBlocker {
  readonly code: 'ASSET_DEPENDENCY_UNAVAILABLE';
  readonly detail: string;
  readonly dependencyId: string;
  readonly sha256: string;
}
export interface MapImportWorkRef {
  readonly workId: string;
  readonly title: string | null;
}
export interface MapImportWorkLinkPlan {
  readonly packageWork: MapImportWorkRef | null;
  readonly packageWorkExistsInProject: boolean;
  readonly existingLink: MapImportWorkRef | null;
  readonly resolutionRequiredFor: readonly MapImportAction[];
  readonly candidates: readonly MapImportWorkRef[];
}
export type MapImportWorkLinkResolution =
  | { readonly mode: 'PACKAGE' }
  | { readonly mode: 'LINK'; readonly workId: string }
  | { readonly mode: 'NONE' }
  | { readonly mode: 'KEEP_EXISTING' };
export type MapImportWorkLinkOutcome =
  'NOT_APPLICABLE' | 'LINKED_FROM_PACKAGE' | 'LINKED_TO_CHOSEN_WORK' | 'NO_LINK' | 'KEPT_EXISTING';
export interface MapImportWorkLinkResult {
  readonly outcome: MapImportWorkLinkOutcome;
  readonly workId: string | null;
}
export type MapPackageAddedCounts = {
  readonly [section in MapPackageSectionV11Added]: number;
};
export interface MapImportPlan {
  readonly stagingId: string;
  readonly projectId: string;
  readonly source: {
    readonly worldMapId: string;
    readonly mapName: string;
    readonly exportedAt: string;
    readonly schemaVersion: string;
  };
  readonly contentHash: string;
  readonly counts: MapPackageCounts;
  readonly conflicts: readonly MapImportConflict[];
  readonly availableActions: readonly MapImportAction[];
  readonly overwriteTarget: { readonly worldMapId: string; readonly name: string } | null;
  readonly warnings: readonly MapImportWarning[];
  readonly addedCounts: MapPackageAddedCounts;
  readonly notCarriedByVersion: readonly string[];
  readonly dependencies: readonly MapImportDependencyStatus[];
  readonly selfContained: boolean | null;
  readonly blockers: readonly MapImportBlocker[];
  readonly completenessIssues?: readonly string[];
  readonly workLink: MapImportWorkLinkPlan | null;
}
export interface MapOverwriteConfirmation {
  readonly stagingId: string;
  readonly confirmToken: string;
  readonly targetWorldMapId: string;
  readonly targetName: string;
  readonly willReplace: MapPackageCounts;
  readonly willReplaceAdded: MapPackageAddedCounts;
}
export type MapImportDecision =
  | { readonly action: 'IMPORT'; readonly workLink?: MapImportWorkLinkResolution }
  | {
      readonly action: 'RENAME';
      readonly newName?: string;
      readonly workLink?: MapImportWorkLinkResolution;
    }
  | {
      readonly action: 'OVERWRITE';
      readonly confirmToken: string;
      readonly workLink?: MapImportWorkLinkResolution;
    }
  | { readonly action: 'CANCEL' };
export interface MapImportCommitInput {
  readonly projectId: string;
  readonly stagingId: string;
  readonly decision: MapImportDecision;
}
export type MapImportStatus = 'IMPORTED' | 'RENAMED' | 'OVERWRITTEN' | 'CANCELLED';
export interface MapImportResult {
  readonly status: MapImportStatus;
  readonly worldMapId: string | null;
  readonly mapName: string | null;
  readonly counts: MapPackageCounts | null;
  readonly warnings: readonly MapImportWarning[];
  readonly replacedBackup: MapPackage | null;
  readonly addedCounts: MapPackageAddedCounts | null;
  readonly workLink: MapImportWorkLinkResult;
  readonly dependencies: {
    readonly exactMatches: number;
    readonly importedFromPackage: number;
  };
}
