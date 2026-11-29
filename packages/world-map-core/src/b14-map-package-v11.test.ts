/**
 * CR-04 B14 — package 1.1.0 layout: parsing, version-specific interpretation, cross-section rules.
 * (The 1.0.0 layout stays pinned by b14-map-package.test.ts.)
 */
import { describe, it, expect } from 'vitest';
import {
  MAP_PACKAGE_FORMAT,
  MAP_PACKAGE_LEGACY_SCHEMA_VERSION,
  MAP_PACKAGE_SCHEMA_VERSION,
  MAP_PACKAGE_SECTIONS_V1_1_ADDED,
  isMapPackageV11,
  type MapPackage,
} from '@hairuibo/shared-types';
import {
  MAP_PACKAGE_SECTION_SPECS,
  MAP_PACKAGE_SECTION_SPECS_V1_1,
  PACKAGE_ASSET_BYTES_COLUMNS,
  PACKAGE_ASSET_DEPENDENCY_COLUMNS,
  mapPackageFamily,
  parseMapPackage,
} from './index';

const HASH = 'a'.repeat(64);
const SHA_A = 'b'.repeat(64);
const SHA_B = 'c'.repeat(64);
/** base64 of 4 bytes -> decodes to 4 bytes ("AAAAAA==" is 4 bytes of zero) */
const FOUR_BYTES = 'AAAAAA==';

type Any = any;

function row(id: string, values: Record<string, unknown>): Any {
  return { ...values, id };
}

const objectBase = {
  world_map_id: 'm1',
  pos_x: 0,
  pos_y: 0,
  pos_z: 0,
  rot_yaw: 0,
  rot_pitch: 0,
  rot_roll: 0,
  size_x: 10,
  size_y: 10,
  size_z: 3,
  asset_id: null,
  asset_version_id: null,
  sort_order: 0,
  schema_version: 1,
};
const prim = (shape: string) => JSON.stringify({ type: 'PRIMITIVE', shape, color: '#aabbcc' });

/** A complete 1.1.0 package: every added section is non-empty. Hashes are shape-valid only. */
function pkg11(): Any {
  const recipe = JSON.stringify({
    source: { assetId: 'asset-1', assetVersionId: 'av-1', sha256: SHA_A, sizeBytes: 4 },
  });
  return {
    packageFormat: MAP_PACKAGE_FORMAT,
    manifest: {
      schemaVersion: MAP_PACKAGE_SCHEMA_VERSION,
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
      regions: [],
      spatialAreas: [],
      spatialRelations: [],
      terrains: [
        row('t1', {
          world_map_id: 'm1',
          status: 'NORMALIZED',
          normalization_version: '2.0.0',
          model_json: null,
          heightmap_json: null,
          canonical_bounds_json: null,
          world_map_scale_json: null,
          elevation_mapping_json: null,
          placement_json: '{"contractVersion":"1.0.0"}',
        }),
      ],
      terrainSources: [
        row('ts1', {
          terrain_id: 't1',
          source_asset_id: 'asset-1',
          source_type: 'HEIGHTMAP',
          adapter_id: 'PNG',
          source_hash_sha256: SHA_A,
          normalization_version: '2.0.0',
        }),
      ],
      terrainEditRegions: [],
      terrainEditOperations: [],
      terrainRegionSemantics: [],
      terrainVersions: [
        row('tv1', {
          terrain_id: 't1',
          version_number: 1,
          normalization_version: '2.0.0',
          source_fingerprint: 'fp',
          canonical_bounds_json: null,
        }),
      ],
      terrainVersionSources: [
        row('tvs1', {
          terrain_version_id: 'tv1',
          terrain_id: 't1',
          source_asset_id: 'asset-1',
          asset_version_id: 'av-1',
          source_version: 1,
          source_type: 'HEIGHTMAP',
          source_format: 'PNG',
          source_hash_sha256: SHA_A,
          file_size_bytes: 4,
          normalization_version: '2.0.0',
        }),
      ],
      terrainVersionRecipes: [
        row('tvr1', {
          terrain_id: 't1',
          terrain_version_id: 'tv1',
          recipe_schema_version: '1.0.0',
          recipe_id: HASH,
          parameters_id: HASH,
          recipe_json: recipe,
        }),
      ],
      terrainVersionPlacements: [
        row('tvp1', {
          terrain_id: 't1',
          terrain_version_id: 'tv1',
          snapshot_schema_version: '1.0.0',
          contract_version: '1.0.0',
          origin_east: 1,
          origin_north: 2,
          origin_elevation: 3,
          rotation_degrees: 10,
          scale: 1.5,
          captured_as_default_identity: 0,
          snapshot_hash: HASH,
        }),
      ],
      places: [],
      routes: [],
      waypoints: [],
      assetReferences: [
        row('ar1', {
          asset_id: 'asset-1',
          domain_type: 'WORLD_MAP',
          target_type: 'WORLD_MAP',
          target_id: 'm1',
          role: 'BACKGROUND',
          context: null,
        }),
      ],
      spatialObjects: [
        row('o-building', {
          ...objectBase,
          parent_id: null,
          kind: 'BUILDING',
          name: 'House',
          representation_json: prim('BOX'),
        }),
        row('o-floor', {
          ...objectBase,
          parent_id: 'o-building',
          kind: 'FLOOR',
          name: 'F1',
          representation_json: prim('BOX'),
        }),
        row('o-room', {
          ...objectBase,
          parent_id: 'o-floor',
          kind: 'ROOM',
          name: 'R1',
          representation_json: prim('ROOM_SHELL'),
        }),
        row('o-chair', {
          ...objectBase,
          parent_id: 'o-room',
          kind: 'FURNITURE',
          name: 'Chair',
          size_x: 1,
          size_y: 1,
          size_z: 1,
          asset_id: 'asset-2',
          asset_version_id: 'av-2',
          representation_json: JSON.stringify({
            type: 'ASSET_MODEL',
            assetId: 'asset-2',
            assetVersionId: 'av-2',
            fallbackShape: 'BOX',
            color: '#aabbcc',
          }),
        }),
      ],
      workLinks: [row('wl1', { world_map_id: 'm1', work_id: 'story-1', work_title: 'My film' })],
      assetDependencies: [
        row('dep-1', {
          asset_id: 'asset-1',
          asset_version_id: 'av-1',
          sha256: SHA_A,
          size_bytes: 4,
          mime_type: 'image/png',
          asset_type: 'IMAGE',
          name: 'hills.png',
          version_number: 1,
          is_current: 1,
          bytes_included: 1,
        }),
        row('dep-2', {
          asset_id: 'asset-2',
          asset_version_id: 'av-2',
          sha256: SHA_B,
          size_bytes: 123,
          mime_type: 'model/gltf-binary',
          asset_type: 'MODEL_3D',
          name: 'chair.glb',
          version_number: 1,
          is_current: 1,
          bytes_included: 0,
        }),
      ],
      assetBytes: [row('dep-1', { encoding: 'base64', data: FOUR_BYTES })],
    },
  };
}

function issuesOf(value: unknown): string[] {
  const r = parseMapPackage(value);
  return r.ok ? [] : r.issues.map((i) => `${i.path}: ${i.message}`);
}
const mutated = (fn: (p: Any) => void): Any => {
  const p = pkg11();
  fn(p);
  return p;
};
const has = (issues: string[], text: string): boolean => issues.some((i) => i.includes(text));

describe('1.1.0 layout', () => {
  it('this build writes 1.1.0 and still recognises 1.0.0 as the legacy layout', () => {
    expect(MAP_PACKAGE_SCHEMA_VERSION).toBe('1.1.0');
    expect(MAP_PACKAGE_LEGACY_SCHEMA_VERSION).toBe('1.0.0');
    expect(mapPackageFamily('1.1.0')).toBe('V1_1');
    expect(mapPackageFamily('1.1.9')).toBe('V1_1');
    expect(mapPackageFamily('1.0.0')).toBe('V1_0');
  });

  it('parses a complete 1.1.0 package and exposes the added sections', () => {
    const parsed = parseMapPackage(pkg11());
    expect(issuesOf(pkg11())).toEqual([]);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const typed: MapPackage = parsed.package;
    expect(isMapPackageV11(typed)).toBe(true);
    for (const s of MAP_PACKAGE_SECTIONS_V1_1_ADDED)
      expect((typed.content as unknown as Any)[s].length).toBeGreaterThan(0);
  });

  it('the 1.1.0 specs are the 1.0.0 specs plus the version, spatial and work sections', () => {
    const legacy = MAP_PACKAGE_SECTION_SPECS.map((s) => s.section);
    const v11 = MAP_PACKAGE_SECTION_SPECS_V1_1.map((s) => s.section);
    for (const s of legacy) expect(v11).toContain(s);
    expect(v11).toEqual(
      expect.arrayContaining([
        'terrainVersions',
        'terrainVersionSources',
        'terrainVersionRecipes',
        'terrainVersionPlacements',
        'spatialObjects',
        'workLinks',
      ]),
    );
    // terrains additionally carry the live Placement in 1.1.0 and never in 1.0.0
    const t10 = MAP_PACKAGE_SECTION_SPECS.find((s) => s.section === 'terrains');
    const t11 = MAP_PACKAGE_SECTION_SPECS_V1_1.find((s) => s.section === 'terrains');
    expect(t10?.columns).not.toContain('placement_json');
    expect(t11?.columns).toContain('placement_json');
    expect(PACKAGE_ASSET_DEPENDENCY_COLUMNS).toContain('sha256');
    expect(PACKAGE_ASSET_BYTES_COLUMNS).toEqual(['encoding', 'data']);
  });

  it('references point at earlier sections (dependency order)', () => {
    const order = MAP_PACKAGE_SECTION_SPECS_V1_1.map((s) => s.section as string);
    for (const spec of MAP_PACKAGE_SECTION_SPECS_V1_1)
      for (const r of spec.refs) {
        expect(spec.columns).toContain(r.column);
        if (r.to !== 'map' && r.to !== spec.section)
          expect(order.indexOf(r.to)).toBeLessThan(order.indexOf(spec.section));
      }
  });
});

describe('version-specific interpretation (never guessed)', () => {
  it('a 1.1.0 package missing an added section is rejected', () => {
    for (const s of MAP_PACKAGE_SECTIONS_V1_1_ADDED) {
      const p = mutated((x) => delete x.content[s]);
      expect(issuesOf(p).length, s).toBeGreaterThan(0);
    }
  });

  it('a 1.0.0 package that carries 1.1.0 sections is rejected, not interpreted', () => {
    const p = pkg11();
    p.manifest.schemaVersion = '1.0.0';
    const issues = issuesOf(p);
    expect(has(issues, 'content.spatialObjects: unknown content section')).toBe(true);
    expect(has(issues, 'terrains[0].placement_json: unknown column')).toBe(true);
  });

  it('a newer minor than 1.1 is unsupported (fail-closed, never downgraded)', () => {
    const p = pkg11();
    p.manifest.schemaVersion = '1.2.0';
    const r = parseMapPackage(p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe('SCHEMA_UNSUPPORTED');
    p.manifest.schemaVersion = '2.0.0';
    const r2 = parseMapPackage(p);
    expect(!r2.ok && r2.kind).toBe('SCHEMA_UNSUPPORTED');
  });

  it('unknown columns and unknown sections of a 1.1.0 package are rejected', () => {
    expect(
      has(issuesOf(mutated((p) => (p.content.spatialObjects[0].extra = 1))), 'unknown column'),
    ).toBe(true);
    expect(
      has(issuesOf(mutated((p) => (p.content.surprise = []))), 'unknown content section'),
    ).toBe(true);
  });
});

describe('TerrainVersion history rules', () => {
  it('terrain version rows must reference an exported terrain and be unique per terrain', () => {
    expect(
      has(
        issuesOf(mutated((p) => (p.content.terrainVersions[0].terrain_id = 'nope'))),
        'does not resolve',
      ),
    ).toBe(true);
    const dup = mutated((p) =>
      p.content.terrainVersions.push(
        row('tv2', { ...p.content.terrainVersions[0], version_number: 1 }),
      ),
    );
    expect(has(issuesOf(dup), 'duplicate version number')).toBe(true);
    expect(
      has(
        issuesOf(mutated((p) => (p.content.terrainVersions[0].version_number = 0))),
        'integer >= 1',
      ),
    ).toBe(true);
  });

  it('children must belong to the terrain of their version; at most one recipe/placement per version', () => {
    const p1 = mutated((p) => {
      p.content.terrains.push(row('t2', { ...p.content.terrains[0] }));
      p.content.terrainVersionRecipes[0].terrain_id = 't2';
    });
    expect(has(issuesOf(p1), 'must equal the terrain of the referenced terrain version')).toBe(
      true,
    );
    const p2 = mutated((p) =>
      p.content.terrainVersionPlacements.push(
        row('tvp2', { ...p.content.terrainVersionPlacements[0] }),
      ),
    );
    expect(has(issuesOf(p2), 'at most one row per terrain version')).toBe(true);
  });

  it('recipe and snapshot identifiers must be SHA-256 hex; placement values must be valid', () => {
    expect(
      has(
        issuesOf(mutated((p) => (p.content.terrainVersionRecipes[0].recipe_id = 'x'))),
        'SHA-256 hex',
      ),
    ).toBe(true);
    expect(
      has(
        issuesOf(mutated((p) => (p.content.terrainVersionPlacements[0].scale = 0))),
        'must be > 0',
      ),
    ).toBe(true);
    expect(
      has(
        issuesOf(mutated((p) => (p.content.terrainVersionPlacements[0].snapshot_hash = 'short'))),
        'SHA-256 hex',
      ),
    ).toBe(true);
  });
});

describe('spatial objects rules (shared CR-07 scene rules)', () => {
  it('rejects a furniture directly under a building (parent kind)', () => {
    const p = mutated((x) => (x.content.spatialObjects[3].parent_id = 'o-building'));
    expect(has(issuesOf(p), 'PARENT_KIND')).toBe(true);
  });

  it('rejects a parent cycle, an unknown parent and an invalid transform', () => {
    const cyc = mutated((x) => (x.content.spatialObjects[0].parent_id = 'o-chair'));
    expect(issuesOf(cyc).length).toBeGreaterThan(0);
    const unknown = mutated((x) => (x.content.spatialObjects[1].parent_id = 'ghost'));
    expect(has(issuesOf(unknown), 'does not resolve')).toBe(true);
    const range = mutated((x) => (x.content.spatialObjects[0].rot_pitch = 120));
    expect(has(issuesOf(range), 'RANGE')).toBe(true);
    const size = mutated((x) => (x.content.spatialObjects[0].size_x = 0));
    expect(issuesOf(size).length).toBeGreaterThan(0);
  });

  it('rejects a broken representation and asset columns that do not mirror the model', () => {
    expect(
      has(
        issuesOf(mutated((x) => (x.content.spatialObjects[0].representation_json = '{'))),
        'not valid JSON',
      ),
    ).toBe(true);
    expect(
      issuesOf(mutated((x) => (x.content.spatialObjects[3].asset_version_id = 'av-1'))).length,
    ).toBeGreaterThan(0);
    expect(
      has(
        issuesOf(mutated((x) => (x.content.spatialObjects[0].asset_id = 'asset-1'))),
        'asset columns must mirror',
      ),
    ).toBe(true);
  });

  it('children may come before their parents in the package (order is not a rule)', () => {
    const p = mutated((x) => x.content.spatialObjects.reverse());
    expect(issuesOf(p)).toEqual([]);
  });
});

describe('work association rules', () => {
  it('at most one work link and a non-empty work id', () => {
    expect(
      has(
        issuesOf(
          mutated((p) => p.content.workLinks.push(row('wl2', { ...p.content.workLinks[0] }))),
        ),
        'at most one work',
      ),
    ).toBe(true);
    expect(has(issuesOf(mutated((p) => (p.content.workLinks[0].work_id = ''))), 'work_id')).toBe(
      true,
    );
  });
});

describe('asset dependency records and bytes', () => {
  it('every asset reference resolves to an exact dependency record', () => {
    for (const [what, fn] of [
      ['terrain source', (p: Any) => (p.content.terrainSources[0].source_hash_sha256 = SHA_B)],
      [
        'version source',
        (p: Any) => (p.content.terrainVersionSources[0].asset_version_id = 'av-x'),
      ],
      ['asset reference', (p: Any) => (p.content.assetReferences[0].asset_id = 'asset-x')],
      [
        'model reference',
        (p: Any) => {
          p.content.spatialObjects[3].asset_version_id = 'av-x';
          const rep = JSON.parse(p.content.spatialObjects[3].representation_json);
          rep.assetVersionId = 'av-x';
          p.content.spatialObjects[3].representation_json = JSON.stringify(rep);
        },
      ],
    ] as const) {
      expect(has(issuesOf(mutated(fn)), 'no matching assetDependencies record'), what).toBe(true);
    }
  });

  it('the recipe source must match its dependency (id and SHA-256)', () => {
    const p = mutated((x) => {
      const r = JSON.parse(x.content.terrainVersionRecipes[0].recipe_json);
      r.source.sha256 = SHA_B;
      x.content.terrainVersionRecipes[0].recipe_json = JSON.stringify(r);
    });
    expect(has(issuesOf(p), 'recipe source SHA-256 differs')).toBe(true);
  });

  it('a version source SHA-256 must equal its dependency SHA-256', () => {
    const p = mutated((x) => (x.content.terrainVersionSources[0].source_hash_sha256 = SHA_B));
    expect(has(issuesOf(p), 'differs from the SHA-256 of its dependency record')).toBe(true);
  });

  it('dependency records are validated (sha, size, flags, uniqueness, one current version per asset)', () => {
    expect(
      has(issuesOf(mutated((p) => (p.content.assetDependencies[0].sha256 = 'XYZ'))), 'SHA-256 hex'),
    ).toBe(true);
    expect(
      has(
        issuesOf(mutated((p) => (p.content.assetDependencies[0].size_bytes = -1))),
        'integer >= 0',
      ),
    ).toBe(true);
    expect(
      has(
        issuesOf(mutated((p) => (p.content.assetDependencies[0].bytes_included = 2))),
        'must be 0 or 1',
      ),
    ).toBe(true);
    expect(
      has(
        issuesOf(
          mutated((p) =>
            p.content.assetDependencies.push(row('dep-3', { ...p.content.assetDependencies[0] })),
          ),
        ),
        'duplicate (asset_id, asset_version_id)',
      ),
    ).toBe(true);
    expect(
      has(
        issuesOf(
          mutated((p) =>
            p.content.assetDependencies.push(
              row('dep-3', {
                ...p.content.assetDependencies[0],
                asset_version_id: 'av-1b',
                version_number: 2,
              }),
            ),
          ),
        ),
        'more than one current version',
      ),
    ).toBe(true);
  });

  it('bytes must match a dependency marked bytes_included, be valid base64 and have the declared size', () => {
    expect(
      has(issuesOf(mutated((p) => (p.content.assetBytes[0].id = 'dep-9'))), 'does not match any'),
    ).toBe(true);
    expect(
      has(issuesOf(mutated((p) => (p.content.assetBytes[0].data = '!!!!'))), 'not valid base64'),
    ).toBe(true);
    expect(
      has(
        issuesOf(mutated((p) => (p.content.assetBytes[0].data = 'AAAAAAAA'))),
        'decoded size differs',
      ),
    ).toBe(true);
    expect(
      has(issuesOf(mutated((p) => (p.content.assetBytes[0].encoding = 'hex'))), 'only base64'),
    ).toBe(true);
    expect(
      has(issuesOf(mutated((p) => (p.content.assetBytes = []))), 'bytes_included = 1 but no bytes'),
    ).toBe(true);
    expect(
      has(
        issuesOf(
          mutated((p) =>
            p.content.assetBytes.push(row('dep-2', { encoding: 'base64', data: FOUR_BYTES })),
          ),
        ),
        'bytes present for a dependency marked bytes_included = 0',
      ),
    ).toBe(true);
  });
});
