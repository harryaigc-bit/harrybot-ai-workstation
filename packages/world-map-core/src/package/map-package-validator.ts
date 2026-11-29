/**
 * World Map package parsing, schema compatibility and structural validation —
 * M08-B14 (pure: no IO, no hashing, no database).
 *
 * parseMapPackage() is the "schema check" stage of the import pipeline. It
 * accepts untrusted input (a parsed JSON value) and either returns a typed
 * MapPackage or the list of every problem found. It validates:
 *   - package marker, manifest (reusing the B03 manifest validator), integrity shape
 *   - schema version compatibility (same major, minor <= supported)
 *   - section shape: array of rows, unique ids, exactly the spec'd columns,
 *     only string | finite number | null values
 *   - internal reference integrity (every reference resolves inside the package)
 *   - domain rules that the database cannot express: route type / transport mode,
 *     waypoint positions, place type / provenance, passability, one terrain per map
 *
 * Content-hash verification is a separate step (needs SHA-256, done by the
 * service with the shared Sha256Service) and runs on the typed result.
 */

import {
  MAP_PACKAGE_FORMAT,
  MAP_PACKAGE_SCHEMA_VERSION,
  MAP_PACKAGE_SECTIONS,
  MAP_PACKAGE_SECTIONS_V1_1,
  MAP_UNITS,
  PASSABILITIES,
  PLACE_TYPES,
  LOCATION_PROVENANCES,
  ROUTE_TYPES,
  TRANSPORT_MODES,
  validateExtent,
  validateMapExportManifest,
  validateMapScale,
  type MapPackage,
  type MapPackageCounts,
  type MapPackageRow,
  type MapPackageSection,
  type MapPackageSectionV11,
  type SpatialObject,
  type SpatialRepresentation,
  validateSpatialScene,
} from '@hairuibo/shared-types';
import {
  MAP_PACKAGE_SECTION_SPECS,
  MAP_PACKAGE_SECTION_SPECS_V1_1,
  PACKAGE_ASSET_BYTES_COLUMNS,
  PACKAGE_ASSET_DEPENDENCY_COLUMNS,
  getPackageSectionSpec,
  type PackageSectionSpecV11,
} from './map-package-spec';

// ---- Canonical JSON (deterministic hashing input) ------------------------------

/**
 * Deterministic JSON: object keys sorted recursively, arrays kept in order,
 * `undefined` object members dropped. Two structurally equal values always
 * produce the same string.
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    // JSON.stringify returns undefined at runtime for undefined / function / symbol values.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalStringify(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const members = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`);
  return `{${members.join(',')}}`;
}

// ---- Counts ------------------------------------------------------------------

export function emptyPackageCounts(): { -readonly [S in MapPackageSection]: number } {
  const counts = {} as { -readonly [S in MapPackageSection]: number };
  for (const s of MAP_PACKAGE_SECTIONS) counts[s] = 0;
  return counts;
}

export function countPackageContent(content: {
  readonly [S in MapPackageSection]: readonly MapPackageRow[];
}): MapPackageCounts {
  const counts = emptyPackageCounts();
  for (const s of MAP_PACKAGE_SECTIONS) counts[s] = content[s].length;
  return counts;
}

// ---- Schema compatibility --------------------------------------------------------

export interface SchemaCompatibility {
  readonly compatible: boolean;
  readonly reason: string | null;
}

function parseSemver(v: string): [number, number, number] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  if (m === null) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Same major version and a minor not newer than this build understands. */
export function checkMapPackageSchemaVersion(version: string): SchemaCompatibility {
  const pkg = parseSemver(version);
  const supported = parseSemver(MAP_PACKAGE_SCHEMA_VERSION) as [number, number, number];
  if (pkg === null) {
    return { compatible: false, reason: `schemaVersion "${version}" is not a valid x.y.z version` };
  }
  if (pkg[0] !== supported[0]) {
    return {
      compatible: false,
      reason: `Package schema ${version} has a different major version than supported ${MAP_PACKAGE_SCHEMA_VERSION}`,
    };
  }
  if (pkg[1] > supported[1]) {
    return {
      compatible: false,
      reason: `Package schema ${version} is newer than supported ${MAP_PACKAGE_SCHEMA_VERSION}`,
    };
  }
  return { compatible: true, reason: null };
}

/**
 * Which content layout a package version uses. 1.0.x is the legacy layout (refs-only, 13 sections);
 * 1.1.x adds spatial objects, the TerrainVersion history, the work link and asset dependencies.
 * A package is interpreted ONLY by its own version: a 1.0.0 package is never assumed to carry a
 * 1.1.0 section and a 1.1.0 package is never read with the 1.0.0 layout.
 */
export type MapPackageFamily = 'V1_0' | 'V1_1';

export function mapPackageFamily(version: string): MapPackageFamily {
  const v = parseSemver(version);
  return v !== null && v[1] >= 1 ? 'V1_1' : 'V1_0';
}

// ---- Parsing ---------------------------------------------------------------------

export interface MapPackageIssue {
  readonly path: string;
  readonly message: string;
}

export type ParsedMapPackage =
  | { readonly ok: true; readonly package: MapPackage }
  | {
      readonly ok: false;
      readonly kind: 'INVALID' | 'SCHEMA_UNSUPPORTED';
      readonly issues: readonly MapPackageIssue[];
    };

const SHA256_HEX = /^[0-9a-f]{64}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

/** JSON text with a finite x/y position (z optional) — or null when absent. */
function positionIssue(text: unknown, allowNull: boolean): string | null {
  if (text === null) return allowNull ? null : 'position is required';
  if (typeof text !== 'string') return 'position must be a JSON string';
  try {
    const p = JSON.parse(text) as unknown;
    if (!isRecord(p) || !Number.isFinite(p['x']) || !Number.isFinite(p['y'])) {
      return 'position must have finite x and y';
    }
    if (p['z'] !== undefined && !Number.isFinite(p['z'])) return 'position z must be finite';
    return null;
  } catch {
    return 'position is not valid JSON';
  }
}

function validateRows(
  spec: { readonly section: string; readonly columns: readonly string[] },
  rows: unknown,
  issues: MapPackageIssue[],
): MapPackageRow[] {
  if (!Array.isArray(rows)) {
    issues.push({ path: spec.section, message: 'section must be an array' });
    return [];
  }
  const allowed = new Set(['id', ...spec.columns]);
  const seen = new Set<string>();
  const out: MapPackageRow[] = [];
  rows.forEach((row: unknown, index) => {
    const at = `${spec.section}[${index}]`;
    if (!isRecord(row)) {
      issues.push({ path: at, message: 'row must be an object' });
      return;
    }
    if (!isNonEmptyString(row['id'])) {
      issues.push({ path: `${at}.id`, message: 'id must be a non-empty string' });
      return;
    }
    if (seen.has(row['id'])) {
      issues.push({ path: `${at}.id`, message: `duplicate id ${row['id']}` });
      return;
    }
    seen.add(row['id']);
    for (const key of Object.keys(row)) {
      if (!allowed.has(key)) {
        issues.push({ path: `${at}.${key}`, message: 'unknown column' });
      }
    }
    for (const column of spec.columns) {
      if (!(column in row)) {
        issues.push({ path: `${at}.${column}`, message: 'missing column' });
        continue;
      }
      const v = row[column];
      const okType =
        v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
      if (!okType) {
        issues.push({
          path: `${at}.${column}`,
          message: 'value must be string, finite number or null',
        });
      }
    }
    out.push(row as MapPackageRow);
  });
  return out;
}

function checkReferences(
  spec: PackageSectionSpecV11,
  rows: readonly MapPackageRow[],
  ids: ReadonlyMap<string, ReadonlySet<string>>,
  mapId: string,
  issues: MapPackageIssue[],
): void {
  rows.forEach((row, index) => {
    for (const r of spec.refs) {
      const v = row[r.column];
      const at = `${spec.section}[${index}].${r.column}`;
      if (v === null) {
        if (r.required) issues.push({ path: at, message: 'required reference is null' });
        continue;
      }
      if (typeof v !== 'string') {
        issues.push({ path: at, message: 'reference must be a string id' });
        continue;
      }
      const resolved = r.to === 'map' ? v === mapId : (ids.get(r.to)?.has(v) ?? false);
      if (!resolved) {
        issues.push({ path: at, message: `reference ${v} does not resolve to ${r.to}` });
      }
    }
    for (const e of spec.externalRefs) {
      const v = row[e.column];
      if (e.required ? !isNonEmptyString(v) : v !== null && !isNonEmptyString(v)) {
        issues.push({
          path: `${spec.section}[${index}].${e.column}`,
          message: `${e.kind.toLowerCase()} reference must be ${e.required ? 'a non-empty string' : 'null or a non-empty string'}`,
        });
      }
    }
  });
}

function checkDomainRules(
  content: Readonly<Record<MapPackageSection, readonly MapPackageRow[]>>,
  issues: MapPackageIssue[],
): void {
  if (content.terrains.length > 1) {
    issues.push({ path: 'terrains', message: 'a map has at most one terrain' });
  }
  content.places.forEach((p, i) => {
    const at = `places[${i}]`;
    if (!isNonEmptyString(p['name']))
      issues.push({ path: `${at}.name`, message: 'name must not be empty' });
    if (!(PLACE_TYPES as readonly string[]).includes(String(p['type']))) {
      issues.push({ path: `${at}.type`, message: `unknown place type ${String(p['type'])}` });
    }
    const pos = positionIssue(p['position_json'], true);
    if (pos !== null) issues.push({ path: `${at}.position_json`, message: pos });
    const prov = p['location_provenance'];
    if (prov !== null && !(LOCATION_PROVENANCES as readonly string[]).includes(String(prov))) {
      issues.push({
        path: `${at}.location_provenance`,
        message: `unknown provenance ${String(prov)}`,
      });
    }
  });
  content.terrainRegionSemantics.forEach((s, i) => {
    const pass = s['passability'];
    if (pass !== null && !(PASSABILITIES as readonly string[]).includes(String(pass))) {
      issues.push({
        path: `terrainRegionSemantics[${i}].passability`,
        message: `unknown passability ${String(pass)}`,
      });
    }
  });

  const waypointsByRoute = new Map<string, MapPackageRow[]>();
  content.routes.forEach((r, i) => {
    const at = `routes[${i}]`;
    if (!isNonEmptyString(r['name']))
      issues.push({ path: `${at}.name`, message: 'name must not be empty' });
    if (!(ROUTE_TYPES as readonly string[]).includes(String(r['route_type']))) {
      issues.push({
        path: `${at}.route_type`,
        message: `unknown route type ${String(r['route_type'])}`,
      });
    }
    if (!(TRANSPORT_MODES as readonly string[]).includes(String(r['transport_mode']))) {
      issues.push({
        path: `${at}.transport_mode`,
        message: `unknown transport mode ${String(r['transport_mode'])}`,
      });
    }
    waypointsByRoute.set(r.id, []);
  });
  content.waypoints.forEach((w, i) => {
    const at = `waypoints[${i}]`;
    const pos = positionIssue(w['position_json'], false);
    if (pos !== null) issues.push({ path: `${at}.position_json`, message: pos });
    const seq = w['sequence'];
    if (!(typeof seq === 'number' && Number.isInteger(seq) && seq >= 0)) {
      issues.push({ path: `${at}.sequence`, message: 'sequence must be a non-negative integer' });
    }
    const list = waypointsByRoute.get(String(w['route_id']));
    if (list !== undefined) list.push(w);
  });
  for (const [routeId, list] of waypointsByRoute) {
    if (list.length < 2) {
      issues.push({ path: `routes(${routeId})`, message: 'a route needs at least 2 waypoints' });
    }
    const sequences = list.map((w) => w['sequence']);
    if (new Set(sequences).size !== sequences.length) {
      issues.push({ path: `routes(${routeId})`, message: 'duplicate waypoint sequence' });
    }
  }
}

// ---- 1.1.0 rules --------------------------------------------------------------------

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function isInt(v: unknown, min: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min;
}

function base64DecodedLength(text: string): number | null {
  if (text.length % 4 !== 0 || !BASE64.test(text)) return null;
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  return (text.length / 4) * 3 - pad;
}

/** Package-local spatial row -> a SpatialObject with synthetic ids, so the shared scene rules can run. */
function spatialRowsToObjects(
  rows: readonly MapPackageRow[],
  issues: MapPackageIssue[],
): SpatialObject[] {
  const synthetic = new Map<string, string>();
  rows.forEach((r, i) => synthetic.set(r.id, `spo${String(i).padStart(6, '0')}`));
  const out: SpatialObject[] = [];
  rows.forEach((r, index) => {
    const at = `spatialObjects[${index}]`;
    let representation: unknown;
    try {
      representation = JSON.parse(String(r['representation_json'])) as unknown;
    } catch {
      issues.push({
        path: `${at}.representation_json`,
        message: 'representation is not valid JSON',
      });
      return;
    }
    const parent = r['parent_id'];
    out.push({
      id: synthetic.get(r.id) ?? r.id,
      projectId: 'package',
      worldMapId: 'package',
      kind: String(r['kind']) as SpatialObject['kind'],
      name: String(r['name']),
      parentId: typeof parent === 'string' ? (synthetic.get(parent) ?? parent) : null,
      transform: {
        position: { x: Number(r['pos_x']), y: Number(r['pos_y']), z: Number(r['pos_z']) },
        rotation: {
          yaw: Number(r['rot_yaw']),
          pitch: Number(r['rot_pitch']),
          roll: Number(r['rot_roll']),
        },
      },
      size: { x: Number(r['size_x']), y: Number(r['size_y']), z: Number(r['size_z']) },
      representation: representation as SpatialRepresentation,
      sortOrder: Number(r['sort_order']),
      schemaVersion: Number(r['schema_version']) as SpatialObject['schemaVersion'],
    });
  });
  return out;
}

/**
 * Cross-section rules of a 1.1.0 package (purely structural; hashes and byte contents are verified by
 * the import service with the shared SHA-256 service).
 */
function checkV11Rules(
  sections: Readonly<Record<string, readonly MapPackageRow[]>>,
  issues: MapPackageIssue[],
): void {
  const rows = (name: MapPackageSectionV11): readonly MapPackageRow[] => sections[name] ?? [];

  // TerrainVersion history
  const versionTerrain = new Map<string, string>();
  const numbers = new Set<string>();
  rows('terrainVersions').forEach((v, i) => {
    const at = `terrainVersions[${i}]`;
    if (!isInt(v['version_number'], 1))
      issues.push({ path: `${at}.version_number`, message: 'must be an integer >= 1' });
    const key = `${String(v['terrain_id'])}#${String(v['version_number'])}`;
    if (numbers.has(key))
      issues.push({
        path: `${at}.version_number`,
        message: 'duplicate version number for the terrain',
      });
    numbers.add(key);
    versionTerrain.set(v.id, String(v['terrain_id']));
  });
  const perVersion = (section: MapPackageSectionV11): void => {
    const seen = new Set<string>();
    rows(section).forEach((r, i) => {
      const at = `${section}[${i}]`;
      const versionId = String(r['terrain_version_id']);
      if (versionTerrain.get(versionId) !== r['terrain_id'])
        issues.push({
          path: `${at}.terrain_id`,
          message: 'must equal the terrain of the referenced terrain version',
        });
      if (section !== 'terrainVersionSources') {
        if (seen.has(versionId))
          issues.push({ path: at, message: 'at most one row per terrain version' });
        seen.add(versionId);
      }
    });
  };
  perVersion('terrainVersionSources');
  perVersion('terrainVersionRecipes');
  perVersion('terrainVersionPlacements');
  rows('terrainVersionRecipes').forEach((r, i) => {
    for (const c of ['recipe_id', 'parameters_id'] as const)
      if (!SHA256_HEX.test(String(r[c])))
        issues.push({ path: `terrainVersionRecipes[${i}].${c}`, message: 'must be a SHA-256 hex' });
    try {
      JSON.parse(String(r['recipe_json']));
    } catch {
      issues.push({ path: `terrainVersionRecipes[${i}].recipe_json`, message: 'not valid JSON' });
    }
  });
  rows('terrainVersionPlacements').forEach((r, i) => {
    const at = `terrainVersionPlacements[${i}]`;
    if (!SHA256_HEX.test(String(r['snapshot_hash'])))
      issues.push({ path: `${at}.snapshot_hash`, message: 'must be a SHA-256 hex' });
    if (!(typeof r['scale'] === 'number' && r['scale'] > 0))
      issues.push({ path: `${at}.scale`, message: 'must be > 0' });
    if (r['captured_as_default_identity'] !== 0 && r['captured_as_default_identity'] !== 1)
      issues.push({ path: `${at}.captured_as_default_identity`, message: 'must be 0 or 1' });
    for (const c of [
      'origin_east',
      'origin_north',
      'origin_elevation',
      'rotation_degrees',
    ] as const)
      if (typeof r[c] !== 'number')
        issues.push({ path: `${at}.${c}`, message: 'must be a finite number' });
  });

  // Spatial scene: the shared CR-07 rules (identity, hierarchy, ranges, parent kinds, cycles, depth)
  const objectRows = rows('spatialObjects');
  const objects = spatialRowsToObjects(objectRows, issues);
  for (const issue of validateSpatialScene(objects, {
    projectId: 'package',
    worldMapId: 'package',
  }))
    issues.push({ path: 'spatialObjects', message: `${issue.code}: ${issue.message}` });
  objectRows.forEach((r, i) => {
    const at = `spatialObjects[${i}]`;
    let rep: Record<string, unknown>;
    try {
      rep = JSON.parse(String(r['representation_json'])) as Record<string, unknown>;
    } catch {
      return;
    }
    const model = rep['type'] === 'ASSET_MODEL';
    const aId = r['asset_id'];
    const vId = r['asset_version_id'];
    if (
      model ? aId !== rep['assetId'] || vId !== rep['assetVersionId'] : aId !== null || vId !== null
    )
      issues.push({
        path: `${at}.asset_id`,
        message: 'asset columns must mirror the model reference of the representation (or be null)',
      });
  });

  // Work association
  if (rows('workLinks').length > 1)
    issues.push({ path: 'workLinks', message: 'a map belongs to at most one work' });
  rows('workLinks').forEach((w, i) => {
    if (!isNonEmptyString(w['work_id']))
      issues.push({ path: `workLinks[${i}].work_id`, message: 'must be a non-empty string' });
  });

  // Asset dependencies + bytes
  const deps = rows('assetDependencies');
  const pair = new Set<string>();
  const byId = new Map<string, MapPackageRow>();
  const byVersion = new Map<string, MapPackageRow>();
  const currentByAsset = new Map<string, MapPackageRow>();
  deps.forEach((d, i) => {
    const at = `assetDependencies[${i}]`;
    for (const c of ['asset_id', 'asset_version_id', 'name', 'asset_type', 'mime_type'] as const)
      if (!isNonEmptyString(d[c]))
        issues.push({ path: `${at}.${c}`, message: 'must be a non-empty string' });
    if (!SHA256_HEX.test(String(d['sha256'])))
      issues.push({ path: `${at}.sha256`, message: 'must be a lower-case SHA-256 hex' });
    if (!isInt(d['size_bytes'], 0))
      issues.push({ path: `${at}.size_bytes`, message: 'must be an integer >= 0' });
    if (!isInt(d['version_number'], 1))
      issues.push({ path: `${at}.version_number`, message: 'must be an integer >= 1' });
    for (const c of ['is_current', 'bytes_included'] as const)
      if (d[c] !== 0 && d[c] !== 1) issues.push({ path: `${at}.${c}`, message: 'must be 0 or 1' });
    const key = `${String(d['asset_id'])}#${String(d['asset_version_id'])}`;
    if (pair.has(key))
      issues.push({ path: at, message: 'duplicate (asset_id, asset_version_id) dependency' });
    pair.add(key);
    byId.set(d.id, d);
    byVersion.set(key, d);
    if (d['is_current'] === 1) {
      if (currentByAsset.has(String(d['asset_id'])))
        issues.push({ path: at, message: 'more than one current version for the asset' });
      currentByAsset.set(String(d['asset_id']), d);
    }
  });
  const dependencyOf = (assetId: unknown, versionId: unknown): MapPackageRow | undefined =>
    byVersion.get(`${String(assetId)}#${String(versionId)}`);
  const missing = (path: string, what: string): void => {
    issues.push({ path, message: `${what} has no matching assetDependencies record` });
  };

  rows('terrainSources').forEach((r, i) => {
    const hit = deps.some(
      (d) => d['asset_id'] === r['source_asset_id'] && d['sha256'] === r['source_hash_sha256'],
    );
    if (!hit) missing(`terrainSources[${i}].source_asset_id`, 'the source (asset id + SHA-256)');
  });
  rows('terrainVersionSources').forEach((r, i) => {
    const d = dependencyOf(r['source_asset_id'], r['asset_version_id']);
    if (d === undefined)
      missing(`terrainVersionSources[${i}].asset_version_id`, 'the pinned version');
    else if (d['sha256'] !== r['source_hash_sha256'])
      issues.push({
        path: `terrainVersionSources[${i}].source_hash_sha256`,
        message: 'differs from the SHA-256 of its dependency record',
      });
  });
  rows('terrainVersionRecipes').forEach((r, i) => {
    try {
      const recipe = JSON.parse(String(r['recipe_json'])) as {
        source?: { assetId?: unknown; assetVersionId?: unknown; sha256?: unknown };
      };
      const d = dependencyOf(recipe.source?.assetId, recipe.source?.assetVersionId);
      if (d === undefined) missing(`terrainVersionRecipes[${i}].recipe_json`, 'the recipe source');
      else if (d['sha256'] !== recipe.source?.sha256)
        issues.push({
          path: `terrainVersionRecipes[${i}].recipe_json`,
          message: 'recipe source SHA-256 differs from its dependency record',
        });
    } catch {
      /* reported above */
    }
  });
  rows('assetReferences').forEach((r, i) => {
    if (!currentByAsset.has(String(r['asset_id'])))
      missing(`assetReferences[${i}].asset_id`, 'the referenced asset (current version)');
  });
  objectRows.forEach((r, i) => {
    if (
      r['asset_version_id'] !== null &&
      dependencyOf(r['asset_id'], r['asset_version_id']) === undefined
    )
      missing(`spatialObjects[${i}].asset_version_id`, 'the model reference');
  });

  const bytes = rows('assetBytes');
  const withBytes = new Set<string>();
  bytes.forEach((b, i) => {
    const at = `assetBytes[${i}]`;
    const d = byId.get(b.id);
    if (d === undefined) {
      issues.push({ path: `${at}.id`, message: 'does not match any assetDependencies record' });
      return;
    }
    withBytes.add(b.id);
    if (d['bytes_included'] !== 1)
      issues.push({
        path: at,
        message: 'bytes present for a dependency marked bytes_included = 0',
      });
    if (b['encoding'] !== 'base64')
      issues.push({ path: `${at}.encoding`, message: 'only base64 is supported' });
    const decoded = typeof b['data'] === 'string' ? base64DecodedLength(b['data']) : null;
    if (decoded === null) issues.push({ path: `${at}.data`, message: 'not valid base64' });
    else if (decoded !== d['size_bytes'])
      issues.push({
        path: `${at}.data`,
        message: 'decoded size differs from the dependency size_bytes',
      });
  });
  for (const d of deps)
    if (d['bytes_included'] === 1 && !withBytes.has(d.id))
      issues.push({
        path: `assetBytes(${d.id})`,
        message: 'bytes_included = 1 but no bytes present',
      });
}

/**
 * Validate an untrusted value as a World Map package.
 * Every problem is reported (not just the first) so a user can fix a file in one pass.
 */
export function parseMapPackage(raw: unknown): ParsedMapPackage {
  const issues: MapPackageIssue[] = [];
  if (!isRecord(raw)) {
    return {
      ok: false,
      kind: 'INVALID',
      issues: [{ path: '', message: 'package must be a JSON object' }],
    };
  }
  if (raw['packageFormat'] !== MAP_PACKAGE_FORMAT) {
    return {
      ok: false,
      kind: 'INVALID',
      issues: [
        {
          path: 'packageFormat',
          message: `not a World Map package (expected ${MAP_PACKAGE_FORMAT})`,
        },
      ],
    };
  }

  // Manifest (B03 contract) + version compatibility
  const manifestCheck = validateMapExportManifest(raw['manifest']);
  if (!manifestCheck.valid) {
    for (const e of manifestCheck.errors)
      issues.push({ path: `manifest.${e.field}`, message: e.message });
    return { ok: false, kind: 'INVALID', issues };
  }
  const manifest = raw['manifest'] as MapPackage['manifest'];
  const compat = checkMapPackageSchemaVersion(manifest.schemaVersion);
  if (!compat.compatible) {
    return {
      ok: false,
      kind: 'SCHEMA_UNSUPPORTED',
      issues: [{ path: 'manifest.schemaVersion', message: compat.reason ?? 'unsupported schema' }],
    };
  }

  // Integrity block shape
  const integrity = raw['integrity'];
  if (
    !isRecord(integrity) ||
    integrity['algorithm'] !== 'SHA-256' ||
    typeof integrity['contentHash'] !== 'string' ||
    !SHA256_HEX.test(integrity['contentHash']) ||
    !isRecord(integrity['sectionHashes'])
  ) {
    issues.push({
      path: 'integrity',
      message: 'integrity must be {algorithm: SHA-256, contentHash, sectionHashes}',
    });
  }

  const content = raw['content'];
  if (!isRecord(content)) {
    issues.push({ path: 'content', message: 'content must be an object' });
    return { ok: false, kind: 'INVALID', issues };
  }

  // The map
  const map = content['map'];
  let mapId = '';
  if (!isRecord(map)) {
    issues.push({ path: 'content.map', message: 'map must be an object' });
  } else {
    if (!isNonEmptyString(map['id']))
      issues.push({ path: 'content.map.id', message: 'id must be a non-empty string' });
    else mapId = map['id'];
    if (!isNonEmptyString(map['name']))
      issues.push({ path: 'content.map.name', message: 'name must not be empty' });
    if (typeof map['coordSystem'] !== 'string')
      issues.push({ path: 'content.map.coordSystem', message: 'must be a string' });
    if (typeof map['status'] !== 'string')
      issues.push({ path: 'content.map.status', message: 'must be a string' });
    if (!(typeof map['sortOrder'] === 'number' && Number.isFinite(map['sortOrder']))) {
      issues.push({ path: 'content.map.sortOrder', message: 'must be a finite number' });
    }
    if (map['extent'] !== null) {
      for (const e of validateExtent(map['extent']).errors)
        issues.push({ path: `content.map.${e.field}`, message: e.message });
    }
    if (map['scale'] !== null) {
      for (const e of validateMapScale(map['scale']).errors)
        issues.push({ path: `content.map.scale.${e.field}`, message: e.message });
    }
    const scaleUnit = isRecord(map['scale']) ? (map['scale']['unit'] ?? null) : null;
    const unit = content['unit'];
    if (unit !== null && !(MAP_UNITS as readonly unknown[]).includes(unit)) {
      issues.push({ path: 'content.unit', message: 'unit must be a built-in map unit or null' });
    } else if (unit !== scaleUnit) {
      issues.push({
        path: 'content.unit',
        message: 'unit must equal map.scale.unit (or null when uncalibrated)',
      });
    }
    if (
      typeof manifest.worldMapId === 'string' &&
      isNonEmptyString(map['id']) &&
      manifest.worldMapId !== map['id']
    ) {
      issues.push({
        path: 'manifest.worldMapId',
        message: 'manifest.worldMapId must equal content.map.id',
      });
    }
  }

  // Sections (the layout follows the package's own version)
  const family = mapPackageFamily(manifest.schemaVersion);
  const specs: readonly PackageSectionSpecV11[] =
    family === 'V1_1' ? MAP_PACKAGE_SECTION_SPECS_V1_1 : MAP_PACKAGE_SECTION_SPECS;
  const sections: Record<string, MapPackageRow[]> = {};
  const ids = new Map<string, Set<string>>();
  for (const spec of specs) {
    const rows = validateRows(spec, content[spec.section], issues);
    sections[spec.section] = rows;
    ids.set(spec.section, new Set(rows.map((r) => r.id)));
  }
  for (const spec of specs) {
    checkReferences(spec, sections[spec.section] ?? [], ids, mapId, issues);
  }
  if (family === 'V1_1') {
    sections['assetDependencies'] = validateRows(
      { section: 'assetDependencies', columns: PACKAGE_ASSET_DEPENDENCY_COLUMNS },
      content['assetDependencies'],
      issues,
    );
    sections['assetBytes'] = validateRows(
      { section: 'assetBytes', columns: PACKAGE_ASSET_BYTES_COLUMNS },
      content['assetBytes'],
      issues,
    );
  }
  checkDomainRules(sections as Record<MapPackageSection, MapPackageRow[]>, issues);
  if (family === 'V1_1') checkV11Rules(sections, issues);

  // No extra top-level content keys (a typo must not silently drop data; a 1.0.0 package that
  // carries 1.1.0 sections is rejected instead of guessed at)
  const known = new Set<string>([
    'map',
    'unit',
    ...(family === 'V1_1' ? MAP_PACKAGE_SECTIONS_V1_1 : MAP_PACKAGE_SECTIONS),
  ]);
  for (const key of Object.keys(content)) {
    if (!known.has(key))
      issues.push({ path: `content.${key}`, message: 'unknown content section' });
  }

  if (issues.length > 0) return { ok: false, kind: 'INVALID', issues };
  return { ok: true, package: raw as unknown as MapPackage };
}

export { getPackageSectionSpec };
