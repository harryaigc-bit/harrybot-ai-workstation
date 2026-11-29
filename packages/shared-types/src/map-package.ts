// ============================================================================
// M08-B14: World Map Import / Export — package, staging, conflict contracts
//
// Pipeline:  package → staging → schema check → integrity → conflict plan →
//            decision → transactional commit
//
// Rules frozen by the M08 source:
//   - Export covers terrain, features (Places), places, routes, scale, unit, metadata.
//   - The package never uses an absolute local file path as map identity.
//   - Assets stay in the Asset Engine: the package holds Asset REFERENCES, never blobs.
//   - The Project transport speed profile is NOT part of a map package.
//   - Import never writes formal tables before staging, schema check, integrity
//     check and conflict plan have succeeded; commit is one transaction.
//   - Same-name conflicts: overwrite (needs an explicit second confirmation),
//     keep (rename) or cancel. Cancel changes nothing.
//   - Import is import-as-copy: every entity gets a new id; Global DB is never touched.
//
// BOUNDARY: Contract/type only.
// ============================================================================

import type { MapExportManifest, MapScale, MapUnit, WorldMapExtent } from './index';

/** Marker identifying a World Map package (first-class discriminator, not a file path/name). */
export const MAP_PACKAGE_FORMAT = 'hairuibo.world-map-package' as const;

/**
 * Schema version written by this build. Importers accept the same major and a minor <= this.
 *
 * CR-04 B14: every newly exported package is 1.1.0 (see CR04_B14_PACKAGE_V1_1_SPEC.md). 1.0.0 is
 * read-only legacy: it is imported according to what it actually contains and is never written
 * again. A 1.1.0 package is never downgraded.
 */
export const MAP_PACKAGE_SCHEMA_VERSION = '1.1.0' as const;

/** The first (legacy) package version: refs-only, no spatial objects / versions / dependencies. */
export const MAP_PACKAGE_LEGACY_SCHEMA_VERSION = '1.0.0' as const;

/** A package row: stable package-local id plus data columns (string | number | null only). */
export type MapPackageValue = string | number | null;
export type MapPackageRow = { readonly id: string } & {
  readonly [column: string]: MapPackageValue;
};

/** The exported WorldMap itself (structured; ids inside the package are package-local). */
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

/** Section keys of a package, in dependency (import) order. */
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

/**
 * CR-04 B14 (1.1.0): sections that exist ONLY in 1.1.0 packages. All of them are required keys of a
 * 1.1.0 content object (possibly empty arrays) and forbidden keys of a 1.0.0 content object.
 *
 * The data sections (spatialObjects … workLinks) mirror database tables; `assetDependencies` and
 * `assetBytes` are package-level records without a table of their own.
 */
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

/** Every section of a 1.1.0 package (the 1.0.0 sections first). */
export type MapPackageSectionV11 = MapPackageSection | MapPackageSectionV11Added;
export const MAP_PACKAGE_SECTIONS_V1_1: readonly MapPackageSectionV11[] = [
  ...MAP_PACKAGE_SECTIONS,
  ...MAP_PACKAGE_SECTIONS_V1_1_ADDED,
];

/** Content of a package. `places` is the feature collection (B09: Place IS the MapFeature). */
export interface MapPackageContent {
  readonly map: MapPackageWorldMap;
  /** Unit of the map scale (null when the map is uncalibrated). Always equals map.scale?.unit. */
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
  /** Asset REFERENCES (asset ids), never asset content. */
  readonly assetReferences: readonly MapPackageRow[];
}

/**
 * CR-04 B14 (1.1.0). Content of a 1.1.0 package: everything of 1.0.0 (the `terrains` rows additionally
 * carry the live `placement_json`) plus:
 *  - terrainVersions / terrainVersionSources / terrainVersionRecipes / terrainVersionPlacements: the
 *    complete TerrainVersion history with its exact pinned AssetVersions, immutable SamplingRecipes
 *    and historical Placement snapshots (CR-02a);
 *  - spatialObjects: the CR-07 scene (identity, hierarchy, local transform, size, representation);
 *  - workLinks: the Portfolio work association (0 or 1 row);
 *  - assetDependencies: one record per EXACT asset version the map depends on, identified by SHA-256;
 *  - assetBytes: optional bytes (base64) for dependencies with bytes_included = 1.
 */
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

/** Content of a package of either supported version (use `isMapPackageV11` to narrow). */
export type MapPackageAnyContent = MapPackageContent | MapPackageContentV11;

/** What a package says about its own self-containment (manifest.metadata JSON, 1.1.0). */
export interface MapPackageSelfContainment {
  /** true only when every asset dependency carries its bytes (vacuously true without dependencies). */
  readonly selfContained: boolean;
  readonly assetDependencyCount: number;
  readonly assetBytesIncludedCount: number;
}

export interface MapPackageIntegrity {
  readonly algorithm: 'SHA-256';
  /** Hex SHA-256 of the canonical JSON of `content`. */
  readonly contentHash: string;
  /** Hex SHA-256 of the canonical JSON of each content part (for diagnosis). */
  readonly sectionHashes: { readonly [section: string]: string };
}

/** A complete World Map package. The manifest reuses the B03 MapExportManifest contract. */
export interface MapPackage {
  readonly packageFormat: typeof MAP_PACKAGE_FORMAT;
  readonly manifest: MapExportManifest;
  readonly integrity: MapPackageIntegrity;
  readonly content: MapPackageContent;
}

/** A 1.1.0 package (what this build writes). */
export interface MapPackageV11 extends MapPackage {
  readonly content: MapPackageContentV11;
}

/** A 1.1.0 package carries every added section; a 1.0.0 package carries none of them. */
export function isMapPackageV11(pkg: MapPackage): pkg is MapPackageV11 {
  return Object.prototype.hasOwnProperty.call(pkg.content, 'assetDependencies');
}

// ---- Import: counts, warnings, conflict plan ---------------------------------

/** Row counts per section (plus the map itself = 1). */
export type MapPackageCounts = { readonly [section in MapPackageSection]: number };

export const MAP_IMPORT_WARNING_CODES = ['ASSET_NOT_AVAILABLE', 'LOCATION_NOT_AVAILABLE'] as const;
export type MapImportWarningCode = (typeof MAP_IMPORT_WARNING_CODES)[number];

export interface MapImportWarning {
  readonly code: MapImportWarningCode;
  readonly section: MapPackageSection;
  /** Package-local id of the affected row. */
  readonly rowId: string;
  readonly detail: string;
}

export const MAP_IMPORT_CONFLICT_KINDS = ['NAME', 'ID'] as const;
export type MapImportConflictKind = (typeof MAP_IMPORT_CONFLICT_KINDS)[number];

/** An existing map in the target Project that collides with the package. */
export interface MapImportConflict {
  readonly kind: MapImportConflictKind;
  readonly existingWorldMapId: string;
  readonly existingName: string;
}

export const MAP_IMPORT_ACTIONS = ['IMPORT', 'RENAME', 'OVERWRITE', 'CANCEL'] as const;
export type MapImportAction = (typeof MAP_IMPORT_ACTIONS)[number];

// ---- CR-04 B14 (1.1.0): asset dependencies and work link resolution ------------------

/**
 * How one exact asset dependency (identified by SHA-256, never by name or id) is satisfied in the
 * target project:
 *  - EXACT_MATCH_IN_PROJECT: an ACTIVE asset version with the same SHA-256 already exists;
 *  - BYTES_IN_PACKAGE: the package carries verified bytes that the commit imports through the asset
 *    pipeline (an existing identical asset is always preferred);
 *  - UNAVAILABLE: neither: the import is blocked (never replaced by a similar asset, never emptied).
 */
export const MAP_IMPORT_DEPENDENCY_STATUSES = [
  'EXACT_MATCH_IN_PROJECT',
  'BYTES_IN_PACKAGE',
  'UNAVAILABLE',
] as const;
export type MapImportDependencyStatusKind = (typeof MAP_IMPORT_DEPENDENCY_STATUSES)[number];

export interface MapImportDependencyStatus {
  /** Package-local id of the dependency record. */
  readonly dependencyId: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly name: string;
  readonly assetType: string;
  readonly status: MapImportDependencyStatusKind;
  /** The existing asset version of the target project that satisfies it (null unless EXACT_MATCH). */
  readonly matchedAssetId: string | null;
  readonly matchedAssetVersionId: string | null;
}

/** Why an import cannot be committed (any decision except CANCEL). */
export interface MapImportBlocker {
  readonly code: 'ASSET_DEPENDENCY_UNAVAILABLE';
  readonly detail: string;
  /** Package-local dependency id. */
  readonly dependencyId: string;
  readonly sha256: string;
}

/** A work (Story) of the target project the map may be linked to. */
export interface MapImportWorkRef {
  readonly workId: string;
  readonly title: string | null;
}

/** What the plan knows about the Portfolio work association (1.1.0 only; 1.0.0 carries none). */
export interface MapImportWorkLinkPlan {
  /** The work the package says the map belongs to (null: the package has no link). */
  readonly packageWork: MapImportWorkRef | null;
  /** true when that exact work (same id) exists in the target project. */
  readonly packageWorkExistsInProject: boolean;
  /** The link of the map an OVERWRITE would replace (null when none, or without a single target). */
  readonly existingLink: MapImportWorkRef | null;
  /** Actions for which the commit needs an explicit `workLink` resolution. */
  readonly resolutionRequiredFor: readonly MapImportAction[];
  /** Works of the target project that may be chosen with `{ mode: 'LINK' }` (bounded list). */
  readonly candidates: readonly MapImportWorkRef[];
}

/**
 * Explicit resolution of the work association. Never inferred when it is required:
 *  - PACKAGE: use the package's work (must exist in the target project);
 *  - LINK: link to this existing work of the target project;
 *  - NONE: leave the map without a work link (removes an existing one on OVERWRITE);
 *  - KEEP_EXISTING: OVERWRITE only, keep the link the target map already has.
 */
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

/** Row counts of the sections that exist only in 1.1.0 (all zero for a 1.0.0 package). */
export type MapPackageAddedCounts = {
  readonly [section in MapPackageSectionV11Added]: number;
};

/** Result of staging: everything the caller needs to decide. Nothing has been written. */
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
  /** Decisions that are legal right now (e.g. IMPORT only when there is no conflict). */
  readonly availableActions: readonly MapImportAction[];
  /** The single existing map OVERWRITE would replace (null when overwrite is not available). */
  readonly overwriteTarget: { readonly worldMapId: string; readonly name: string } | null;
  readonly warnings: readonly MapImportWarning[];
  /** CR-04 B14: counts of the 1.1.0-only sections (all zero for a legacy package). */
  readonly addedCounts: MapPackageAddedCounts;
  /**
   * Sections of the current format the package version does NOT carry (1.0.0 → spatialObjects, terrain
   * history, live placement, work link, asset identity). Empty for 1.1.0. Shown to the user: a legacy
   * package is never described as containing data that was never serialized.
   */
  readonly notCarriedByVersion: readonly string[];
  /** 1.1.0: every asset dependency and how it would be satisfied here. Empty for 1.0.0. */
  readonly dependencies: readonly MapImportDependencyStatus[];
  /** null for 1.0.0 (never claimed); otherwise whether every dependency carries its bytes. */
  readonly selfContained: boolean | null;
  /** Non-empty: only CANCEL is available. */
  readonly blockers: readonly MapImportBlocker[];
  /**
   * CR-08 L2: why the package is NOT self-contained although its bytes are present, or where its declared
   * completeness contradicts its contents (a packaged glTF that refers to files the package does not carry; a
   * "self-contained" claim without every asset). Present only when there is something to say.
   */
  readonly completenessIssues?: readonly string[];
  /** null for 1.0.0 (the package carries no work association). */
  readonly workLink: MapImportWorkLinkPlan | null;
}

/** What an overwrite would replace — returned by the first confirmation step. */
export interface MapOverwriteConfirmation {
  readonly stagingId: string;
  /** Single-use token that must accompany the OVERWRITE decision. */
  readonly confirmToken: string;
  readonly targetWorldMapId: string;
  readonly targetName: string;
  /** Existing content that will be REPLACED (rows per section). */
  readonly willReplace: MapPackageCounts;
  /** CR-04 B14: the same for the 1.1.0-only sections (history, spatial scene, work link, dependencies). */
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
  /** The map that now holds the imported content (null when CANCELLED). */
  readonly worldMapId: string | null;
  readonly mapName: string | null;
  readonly counts: MapPackageCounts | null;
  readonly warnings: readonly MapImportWarning[];
  /** On OVERWRITE: package of the replaced map, so the replacement can itself be re-imported. */
  readonly replacedBackup: MapPackage | null;
  /** CR-04 B14: rows written for the 1.1.0-only sections (null when CANCELLED). */
  readonly addedCounts: MapPackageAddedCounts | null;
  /** CR-04 B14: how the work association ended up (never inferred silently). */
  readonly workLink: MapImportWorkLinkResult;
  /** CR-04 B14: dependencies the commit satisfied (exact matches + assets imported from package bytes). */
  readonly dependencies: {
    readonly exactMatches: number;
    readonly importedFromPackage: number;
  };
}
