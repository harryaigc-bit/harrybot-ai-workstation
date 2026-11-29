/**
 * M08-B14 World Map package: spec, canonical JSON, parsing / schema validation (pure)
 *
 * A. Canonical JSON determinism
 * B. Section spec sanity
 * C. Schema version compatibility
 * D. parseMapPackage: valid package
 * E. parseMapPackage: rejection of every kind of malformed package
 */

import { describe, it, expect } from 'vitest';
import {
  MAP_PACKAGE_FORMAT,
  MAP_PACKAGE_LEGACY_SCHEMA_VERSION,
  MAP_PACKAGE_SCHEMA_VERSION,
  MAP_PACKAGE_SECTIONS,
} from '@hairuibo/shared-types';
import {
  MAP_PACKAGE_SECTION_SPECS,
  PACKAGE_NEVER_EXPORTED_COLUMNS,
  PACKAGE_INTERNAL_ONLY_COLUMNS,
  canonicalStringify,
  checkMapPackageSchemaVersion,
  countPackageContent,
  emptyPackageCounts,
  getPackageSectionSpec,
  parseMapPackage,
} from './index';

const HASH = 'a'.repeat(64);

/**
 * A small but complete, internally consistent LEGACY (1.0.0) package (hashes are shape-valid only).
 * CR-04 B14: this fixture keeps pinning the 1.0.0 layout; the 1.1.0 layout is covered by
 * b14-map-package-v11.test.ts.
 */
function validPackage(): any {
  return {
    packageFormat: MAP_PACKAGE_FORMAT,
    manifest: {
      schemaVersion: MAP_PACKAGE_LEGACY_SCHEMA_VERSION,
      worldMapId: 'm1',
      exportedAt: '2026-03-01T00:00:00.000Z',
      format: 'JSON',
      metadata: null,
    },
    integrity: { algorithm: 'SHA-256', contentHash: HASH, sectionHashes: {} },
    content: {
      map: {
        id: 'm1',
        name: 'Realm',
        coordSystem: 'LOGICAL_2D',
        status: 'ACTIVE',
        extent: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
        scale: { metersPerUnit: 1, unit: 'METER', label: null },
        description: null,
        metadata: null,
        sortOrder: 0,
      },
      unit: 'METER',
      regions: [
        {
          id: 'r1',
          world_map_id: 'm1',
          name: 'North',
          type: 'DISTRICT',
          extent_json: null,
          description: null,
          metadata: null,
          sort_order: 0,
        },
      ],
      spatialAreas: [
        {
          id: 'a1',
          region_id: 'r1',
          world_map_id: 'm1',
          name: 'Keep',
          type: 'BUILDING',
          position_json: null,
          extent_json: null,
          description: null,
          metadata: null,
          sort_order: 0,
        },
        {
          id: 'a2',
          region_id: 'r1',
          world_map_id: 'm1',
          name: 'Gate',
          type: 'BUILDING',
          position_json: null,
          extent_json: null,
          description: null,
          metadata: null,
          sort_order: 1,
        },
      ],
      spatialRelations: [
        {
          id: 'sr1',
          world_map_id: 'm1',
          source_area_id: 'a1',
          target_area_id: 'a2',
          direction: 'NORTH_OF',
          distance: 12.5,
          label: null,
          description: null,
          metadata: null,
          sort_order: 0,
        },
      ],
      terrains: [
        {
          id: 't1',
          world_map_id: 'm1',
          status: 'NORMALIZED',
          normalization_version: '2.0.0',
          model_json: null,
          heightmap_json: null,
          canonical_bounds_json: null,
          world_map_scale_json: null,
          elevation_mapping_json: null,
        },
      ],
      terrainSources: [
        {
          id: 'ts1',
          terrain_id: 't1',
          source_asset_id: 'asset-1',
          source_type: 'MODEL',
          adapter_id: 'GLB',
          source_hash_sha256: 'h',
          normalization_version: '2.0.0',
        },
      ],
      terrainEditRegions: [
        {
          id: 'er1',
          terrain_id: 't1',
          name: 'River',
          type: 'ZONE',
          extent_json: '{"minX":1,"minY":1,"maxX":2,"maxY":2}',
          description: null,
          metadata: null,
          sort_order: 0,
        },
      ],
      terrainEditOperations: [
        {
          id: 'eo1',
          terrain_id: 't1',
          region_id: 'er1',
          operation_type: 'SET_ELEVATION',
          parameters_json: '{}',
          sort_order: 0,
          enabled: 1,
        },
        {
          id: 'eo2',
          terrain_id: 't1',
          region_id: null,
          operation_type: 'SET_ELEVATION',
          parameters_json: '{}',
          sort_order: 1,
          enabled: 1,
        },
      ],
      terrainRegionSemantics: [
        {
          id: 'sem1',
          terrain_id: 't1',
          region_id: 'er1',
          water_type: null,
          water_surface_elevation_meters: null,
          water_metadata: null,
          vegetation_category: null,
          vegetation_density: null,
          vegetation_metadata: null,
          infrastructure_type: null,
          infrastructure_metadata: null,
          passability: 'IMPASSABLE',
          semantic_type: null,
        },
      ],
      places: [
        {
          id: 'p1',
          world_map_id: 'm1',
          region_id: 'r1',
          name: 'Harbor',
          type: 'ROAD',
          description: null,
          position_json: '{"x":5,"y":6}',
          location_id: 'loc-1',
          location_provenance: 'MANUAL',
          terrain_id: 't1',
          terrain_region_id: 'er1',
          metadata: null,
          sort_order: 0,
        },
      ],
      routes: [
        {
          id: 'ro1',
          world_map_id: 'm1',
          name: 'Road',
          route_type: 'HAND_DRAWN',
          transport_mode: 'WALK',
          distance_meters: 10,
          planning_json: null,
          description: null,
          metadata: null,
          sort_order: 0,
        },
      ],
      waypoints: [
        {
          id: 'w1',
          route_id: 'ro1',
          world_map_id: 'm1',
          sequence: 0,
          position_json: '{"x":0,"y":0}',
          name: null,
          place_id: 'p1',
          metadata: null,
        },
        {
          id: 'w2',
          route_id: 'ro1',
          world_map_id: 'm1',
          sequence: 1,
          position_json: '{"x":10,"y":0}',
          name: null,
          place_id: null,
          metadata: null,
        },
      ],
      assetReferences: [
        {
          id: 'ar1',
          asset_id: 'asset-1',
          domain_type: 'WORLD_MAP',
          target_type: 'WORLD_MAP',
          target_id: 'm1',
          role: 'BACKGROUND',
          context: null,
        },
      ],
    },
  };
}

function issuesOf(pkg: unknown): string[] {
  const r = parseMapPackage(pkg);
  return r.ok ? [] : r.issues.map((i) => `${i.path}: ${i.message}`);
}

describe('B14 A. canonical JSON', () => {
  it('is independent of object key order', () => {
    expect(canonicalStringify({ b: 1, a: { d: [1, { z: 1, y: 2 }], c: null } })).toBe(
      canonicalStringify({ a: { c: null, d: [1, { y: 2, z: 1 }] }, b: 1 }),
    );
  });

  it('keeps array order and distinguishes values', () => {
    expect(canonicalStringify([1, 2])).not.toBe(canonicalStringify([2, 1]));
    expect(canonicalStringify({ a: 1 })).not.toBe(canonicalStringify({ a: '1' }));
    expect(canonicalStringify({ a: null })).not.toBe(canonicalStringify({}));
  });

  it('drops undefined members and handles primitives', () => {
    expect(canonicalStringify({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(canonicalStringify(null)).toBe('null');
    expect(canonicalStringify('x')).toBe('"x"');
    expect(canonicalStringify(3)).toBe('3');
  });
});

describe('B14 B. section spec', () => {
  it('covers every package section exactly once, in dependency order', () => {
    expect(MAP_PACKAGE_SECTION_SPECS.map((s) => s.section)).toEqual([...MAP_PACKAGE_SECTIONS]);
  });

  it('never exports ids, project ids, timestamps or deleted_at as data columns', () => {
    for (const spec of MAP_PACKAGE_SECTION_SPECS) {
      for (const never of PACKAGE_NEVER_EXPORTED_COLUMNS) {
        expect(spec.columns).not.toContain(never);
      }
    }
  });

  it('never exports internal-only columns (Pre-M14: t_terrain.placement_json)', () => {
    expect(PACKAGE_INTERNAL_ONLY_COLUMNS).toEqual({ t_terrain: ['placement_json'] });
    for (const spec of MAP_PACKAGE_SECTION_SPECS) {
      for (const internal of PACKAGE_INTERNAL_ONLY_COLUMNS[spec.table] ?? []) {
        expect(spec.columns).not.toContain(internal);
      }
    }
  });

  it('every internal reference column is an exported column and points at an earlier section', () => {
    const order = MAP_PACKAGE_SECTION_SPECS.map((s) => s.section);
    for (const spec of MAP_PACKAGE_SECTION_SPECS) {
      for (const r of spec.refs) {
        expect(spec.columns).toContain(r.column);
        if (r.to !== 'map') {
          expect(order.indexOf(r.to)).toBeLessThan(order.indexOf(spec.section));
        }
      }
      for (const e of spec.externalRefs) {
        expect(spec.columns).toContain(e.column);
      }
    }
  });

  it('the Project transport speed profile is not a package section', () => {
    expect(MAP_PACKAGE_SECTION_SPECS.some((s) => /speed|transport/i.test(s.table))).toBe(false);
  });

  it('getPackageSectionSpec resolves and rejects', () => {
    expect(getPackageSectionSpec('places').table).toBe('t_place');
    expect(() => getPackageSectionSpec('nope' as any)).toThrow();
  });

  it('counts', () => {
    const counts = emptyPackageCounts();
    expect(Object.keys(counts).sort()).toEqual([...MAP_PACKAGE_SECTIONS].sort());
    expect(Object.values(counts).every((n) => n === 0)).toBe(true);
    expect(countPackageContent(validPackage().content)).toMatchObject({
      regions: 1,
      spatialAreas: 2,
      waypoints: 2,
      assetReferences: 1,
    });
  });
});

describe('B14 C. schema version compatibility', () => {
  it('accepts the current and older minor/patch versions of the same major', () => {
    expect(checkMapPackageSchemaVersion(MAP_PACKAGE_SCHEMA_VERSION).compatible).toBe(true);
    expect(checkMapPackageSchemaVersion(MAP_PACKAGE_LEGACY_SCHEMA_VERSION).compatible).toBe(true);
    expect(checkMapPackageSchemaVersion('1.0.7').compatible).toBe(true);
    expect(checkMapPackageSchemaVersion('1.1.3').compatible).toBe(true);
  });

  it('rejects another major version, a newer minor, and malformed versions', () => {
    expect(checkMapPackageSchemaVersion('2.0.0').compatible).toBe(false);
    expect(checkMapPackageSchemaVersion('0.9.0').compatible).toBe(false);
    expect(checkMapPackageSchemaVersion('1.2.0').compatible).toBe(false); // newer than 1.1.x
    for (const bad of ['', 'v1', '1.0', '1.0.0-beta', 'abc']) {
      const r = checkMapPackageSchemaVersion(bad);
      expect(r.compatible).toBe(false);
      expect(r.reason).toBeTruthy();
    }
  });
});

describe('B14 D. valid package', () => {
  it('parses a complete package', () => {
    const r = parseMapPackage(validPackage());
    expect(r.ok).toBe(true);
  });

  it('parses a package with empty sections and an uncalibrated map', () => {
    const pkg = validPackage();
    for (const s of MAP_PACKAGE_SECTIONS) pkg.content[s] = [];
    pkg.content.map.scale = null;
    pkg.content.unit = null;
    pkg.content.map.extent = null;
    expect(issuesOf(pkg)).toEqual([]);
  });
});

describe('B14 E. malformed packages are rejected with precise issues', () => {
  it('non-objects and wrong marker', () => {
    for (const bad of [null, 5, 'x', [], undefined]) {
      expect(parseMapPackage(bad).ok).toBe(false);
    }
    const pkg = validPackage();
    pkg.packageFormat = 'something-else';
    expect(issuesOf(pkg)[0]).toContain('packageFormat');
  });

  it('manifest problems', () => {
    const pkg = validPackage();
    pkg.manifest.exportedAt = '';
    expect(issuesOf(pkg).some((i) => i.startsWith('manifest.exportedAt'))).toBe(true);
    const pkg2 = validPackage();
    pkg2.manifest = null;
    expect(parseMapPackage(pkg2).ok).toBe(false);
    const pkg3 = validPackage();
    pkg3.manifest.format = 'ZIP';
    expect(parseMapPackage(pkg3).ok).toBe(false);
  });

  it('manifest.worldMapId must match the map', () => {
    const pkg = validPackage();
    pkg.manifest.worldMapId = 'other';
    expect(issuesOf(pkg).some((i) => i.startsWith('manifest.worldMapId'))).toBe(true);
  });

  it('unsupported schema versions are a distinct failure kind', () => {
    for (const v of ['2.0.0', '1.9.0', 'garbage']) {
      const pkg = validPackage();
      pkg.manifest.schemaVersion = v;
      const r = parseMapPackage(pkg);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.kind).toBe('SCHEMA_UNSUPPORTED');
    }
  });

  it('integrity block must be well-formed', () => {
    for (const mutate of [
      (p: any) => delete p.integrity,
      (p: any) => (p.integrity.algorithm = 'MD5'),
      (p: any) => (p.integrity.contentHash = 'xyz'),
      (p: any) => (p.integrity.sectionHashes = null),
    ]) {
      const pkg = validPackage();
      mutate(pkg);
      expect(issuesOf(pkg).some((i) => i.startsWith('integrity'))).toBe(true);
    }
  });

  it('map validation: name, extent, scale, unit consistency', () => {
    const cases: Array<[(p: any) => void, string]> = [
      [(p) => (p.content.map.name = '  '), 'content.map.name'],
      [(p) => (p.content.map.extent = { minX: 5, minY: 0, maxX: 1, maxY: 1 }), 'content.map'],
      [
        (p) => (p.content.map.scale = { metersPerUnit: -1, unit: 'METER', label: null }),
        'content.map.scale',
      ],
      [(p) => (p.content.unit = 'MILE'), 'content.unit'],
      [(p) => (p.content.unit = 'LIGHTYEAR'), 'content.unit'],
      [(p) => (p.content.map.sortOrder = 'x'), 'content.map.sortOrder'],
    ];
    for (const [mutate, prefix] of cases) {
      const pkg = validPackage();
      mutate(pkg);
      expect(issuesOf(pkg).some((i) => i.startsWith(prefix))).toBe(true);
    }
  });

  it('section shape: not an array, non-object rows, missing/duplicate id', () => {
    const a = validPackage();
    a.content.places = {};
    expect(issuesOf(a).some((i) => i.startsWith('places'))).toBe(true);
    const b = validPackage();
    b.content.places = ['x'];
    expect(issuesOf(b).some((i) => i.includes('row must be an object'))).toBe(true);
    const c = validPackage();
    delete c.content.places[0].id;
    expect(issuesOf(c).some((i) => i.includes('id must be'))).toBe(true);
    const d = validPackage();
    d.content.regions.push({ ...d.content.regions[0] });
    expect(issuesOf(d).some((i) => i.includes('duplicate id'))).toBe(true);
  });

  it('columns: unknown, missing and mistyped values', () => {
    const a = validPackage();
    a.content.places[0].project_id = 'proj-1'; // a package must never carry project ids
    expect(issuesOf(a).some((i) => i.includes('project_id') && i.includes('unknown column'))).toBe(
      true,
    );
    const b = validPackage();
    delete b.content.places[0].name;
    expect(issuesOf(b).some((i) => i.includes('places[0].name') && i.includes('missing'))).toBe(
      true,
    );
    const c = validPackage();
    c.content.places[0].sort_order = { n: 1 };
    expect(issuesOf(c).some((i) => i.includes('places[0].sort_order'))).toBe(true);
    const d = validPackage();
    d.content.places[0].sort_order = Number.NaN;
    expect(issuesOf(d).some((i) => i.includes('places[0].sort_order'))).toBe(true);
  });

  it('unknown content sections are rejected (a typo must not silently drop data)', () => {
    const pkg = validPackage();
    pkg.content.plces = [];
    expect(issuesOf(pkg).some((i) => i.includes('content.plces'))).toBe(true);
  });

  it('every internal reference must resolve inside the package', () => {
    const cases: Array<[(p: any) => void, string]> = [
      [(p) => (p.content.regions[0].world_map_id = 'other-map'), 'regions[0].world_map_id'],
      [(p) => (p.content.spatialAreas[0].region_id = 'ghost'), 'spatialAreas[0].region_id'],
      [
        (p) => (p.content.spatialRelations[0].target_area_id = 'ghost'),
        'spatialRelations[0].target_area_id',
      ],
      [(p) => (p.content.terrainSources[0].terrain_id = 'ghost'), 'terrainSources[0].terrain_id'],
      [
        (p) => (p.content.terrainEditOperations[0].region_id = 'ghost'),
        'terrainEditOperations[0].region_id',
      ],
      [
        (p) => (p.content.terrainRegionSemantics[0].region_id = null),
        'terrainRegionSemantics[0].region_id',
      ],
      [(p) => (p.content.places[0].terrain_region_id = 'ghost'), 'places[0].terrain_region_id'],
      [(p) => (p.content.waypoints[0].route_id = 'ghost'), 'waypoints[0].route_id'],
      [(p) => (p.content.waypoints[0].place_id = 'ghost'), 'waypoints[0].place_id'],
      [
        (p) => (p.content.assetReferences[0].target_id = 'other-map'),
        'assetReferences[0].target_id',
      ],
    ];
    for (const [mutate, path] of cases) {
      const pkg = validPackage();
      mutate(pkg);
      expect(issuesOf(pkg).some((i) => i.startsWith(path))).toBe(true);
    }
  });

  it('external references must at least be well-formed ids', () => {
    const a = validPackage();
    a.content.terrainSources[0].source_asset_id = '';
    expect(issuesOf(a).some((i) => i.includes('terrainSources[0].source_asset_id'))).toBe(true);
    const b = validPackage();
    b.content.places[0].location_id = 5;
    expect(parseMapPackage(b).ok).toBe(false);
  });

  it('domain rules: one terrain, place/route/semantics enums, positions', () => {
    const cases: Array<[(p: any) => void, string]> = [
      [(p) => p.content.terrains.push({ ...p.content.terrains[0], id: 't2' }), 'terrains'],
      [(p) => (p.content.places[0].type = 'PORTAL'), 'places[0].type'],
      [(p) => (p.content.places[0].name = ' '), 'places[0].name'],
      [(p) => (p.content.places[0].position_json = '{"x":"a","y":1}'), 'places[0].position_json'],
      [(p) => (p.content.places[0].position_json = 'not json'), 'places[0].position_json'],
      [(p) => (p.content.places[0].location_provenance = 'MAGIC'), 'places[0].location_provenance'],
      [
        (p) => (p.content.terrainRegionSemantics[0].passability = 'WALKABLE'),
        'terrainRegionSemantics[0].passability',
      ],
      [(p) => (p.content.routes[0].route_type = 'GPS'), 'routes[0].route_type'],
      [(p) => (p.content.routes[0].transport_mode = 'TELEPORT'), 'routes[0].transport_mode'],
      [(p) => (p.content.waypoints[0].position_json = null), 'waypoints[0].position_json'],
      [(p) => (p.content.waypoints[1].sequence = 0), 'routes(ro1)'],
      [(p) => (p.content.waypoints[1].sequence = -1), 'waypoints[1].sequence'],
      [(p) => (p.content.waypoints[1].sequence = 1.5), 'waypoints[1].sequence'],
      [(p) => p.content.waypoints.pop(), 'routes(ro1)'],
    ];
    for (const [mutate, path] of cases) {
      const pkg = validPackage();
      mutate(pkg);
      expect(issuesOf(pkg).some((i) => i.startsWith(path))).toBe(true);
    }
  });

  it('reports all problems at once', () => {
    const pkg = validPackage();
    pkg.content.places[0].type = 'PORTAL';
    pkg.content.routes[0].route_type = 'GPS';
    pkg.content.waypoints[0].route_id = 'ghost';
    expect(issuesOf(pkg).length).toBeGreaterThanOrEqual(3);
  });
});
