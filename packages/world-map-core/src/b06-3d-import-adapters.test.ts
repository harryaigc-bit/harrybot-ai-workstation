/**
 * M08-B06: 3D / Heightmap Import Adapters — pure adapter tests
 *
 * A. Registry / dispatch
 * B. Per-format validation (valid minimum + malformed)
 * C. MIME / extension / Asset.type conflicts
 * D. Security (external references, executable directives)
 * E. Normalized descriptor (determinism, provenance, no terrain state)
 * F. Heightmap
 */

import { describe, it, expect } from 'vitest';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  createDefaultMap3DImportAdapterRegistry,
  classifyExternalReference,
  extensionFromNameHint,
  fromMap3DPersistedSourceRecord,
  isMap3DPersistedSourceRecord,
  toMap3DPersistedSourceRecord,
  roleForMap3DSourceType,
  GlbMap3DImportAdapter,
  MAP_3D_ADAPTER_IDS,
  MAP_3D_SOURCE_FORMATS,
  WORLD_MAP_3D_SOURCE_ROLES,
  MAP_IMPORT_SOURCE_TYPES,
  WORLD_MAP_ASSET_ROLES,
  WORLD_MAP_COORD_SYSTEMS,
  type Map3DSourceInput,
  type Map3DNormalizedSourceDescriptor,
} from './index';
import {
  base64,
  buildFbxAscii,
  buildFbxBinary,
  buildGlb,
  buildGltf,
  buildJpegStub,
  buildObj,
  buildPng,
  buildStlAscii,
  buildStlBinary,
  fbxNodes,
  gltfDocument,
  textBytes,
} from './test-helpers/map-3d-fixtures';

// ---- Helpers ----

const HASH = 'A'.repeat(64);
const registry = createDefaultMap3DImportAdapterRegistry();

function input(bytes: Uint8Array, overrides: Partial<Map3DSourceInput> = {}): Map3DSourceInput {
  return {
    assetId: 'asset-b06',
    assetType: 'OTHER',
    mimeType: 'application/octet-stream',
    nameHint: null,
    sizeBytes: bytes.length,
    hashSha256: HASH,
    declaredWidth: null,
    declaredHeight: null,
    bytes,
    ...overrides,
  };
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error: unknown) {
    if (error instanceof HairuiboError) return error.code;
    throw error;
  }
  throw new Error('expected a HairuiboError');
}

function adapt(
  bytes: Uint8Array,
  overrides: Partial<Map3DSourceInput> = {},
): Map3DNormalizedSourceDescriptor {
  return registry.adapt(input(bytes, overrides));
}

function adaptGltf(
  bytes: Uint8Array,
  overrides: Partial<Map3DSourceInput> = {},
): Map3DNormalizedSourceDescriptor {
  return adapt(bytes, { mimeType: 'model/gltf+json', ...overrides });
}

function warningCodes(d: Map3DNormalizedSourceDescriptor): string[] {
  return d.validation.warnings.map((w) => w.code);
}

const E = WORLD_MAP_ERROR_CODES;

/** Specific-MIME, correctly-named inputs for each format */
const VALID_SOURCES: ReadonlyArray<{
  id: string;
  bytes: () => Uint8Array;
  mimeType: string;
  name: string;
  assetType: string;
}> = [
  { id: 'GLB', bytes: () => buildGlb(), mimeType: 'model/gltf-binary', name: 'map.glb', assetType: 'OTHER' },
  { id: 'GLTF', bytes: () => buildGltf(), mimeType: 'model/gltf+json', name: 'map.gltf', assetType: 'OTHER' },
  { id: 'OBJ', bytes: () => buildObj(), mimeType: 'model/obj', name: 'map.obj', assetType: 'OTHER' },
  { id: 'FBX', bytes: () => buildFbxBinary({ upAxis: 1, unitScaleFactor: 100 }), mimeType: 'application/vnd.autodesk.fbx', name: 'map.fbx', assetType: 'OTHER' },
  { id: 'STL', bytes: () => buildStlBinary(), mimeType: 'model/stl', name: 'map.stl', assetType: 'OTHER' },
  { id: 'HEIGHTMAP', bytes: () => buildPng(), mimeType: 'image/png', name: 'height.png', assetType: 'IMAGE' },
]; // prettier-ignore

// ============================================================================
// A. Registry / dispatch
// ============================================================================

describe('B06 A. Registry / dispatch', () => {
  it('registers exactly the six B06 adapters', () => {
    expect(
      registry
        .list()
        .map((a) => a.adapterId)
        .sort(),
    ).toEqual([...MAP_3D_ADAPTER_IDS].sort());
  });

  for (const source of VALID_SOURCES) {
    it(`dispatches ${source.id} content to the ${source.id} adapter`, () => {
      const resolved = registry.resolve(
        input(source.bytes(), {
          mimeType: source.mimeType,
          nameHint: source.name,
          assetType: source.assetType,
        }),
      );
      expect(resolved.adapter.adapterId).toBe(source.id);
      expect(resolved.warnings).toEqual([]);
    });
  }

  it('dispatches ASCII STL, ASCII FBX and 64-bit binary FBX', () => {
    expect(registry.resolve(input(buildStlAscii())).adapter.adapterId).toBe('STL');
    expect(registry.resolve(input(buildFbxAscii())).adapter.adapterId).toBe('FBX');
    expect(registry.resolve(input(buildFbxBinary({ version: 7500 }))).adapter.adapterId).toBe(
      'FBX',
    );
  });

  it('rejects unsupported content (JPEG / random bytes / empty)', () => {
    expect(codeOf(() => adapt(buildJpegStub(), { mimeType: 'image/jpeg' }))).toBe(
      E.WORLD_MAP_3D_SOURCE_UNSUPPORTED,
    );
    expect(codeOf(() => adapt(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])))).toBe(
      E.WORLD_MAP_3D_SOURCE_UNSUPPORTED,
    );
    expect(codeOf(() => adapt(new Uint8Array(0)))).toBe(E.WORLD_MAP_3D_SOURCE_UNSUPPORTED);
  });

  it('get() throws WORLD_MAP_3D_ADAPTER_NOT_FOUND for unknown adapters', () => {
    expect(codeOf(() => registry.get('USDZ'))).toBe(E.WORLD_MAP_3D_ADAPTER_NOT_FOUND);
    expect(registry.get('GLB')).toBeInstanceOf(GlbMap3DImportAdapter);
  });

  it('refuses duplicate adapter registration', () => {
    expect(() =>
      createDefaultMap3DImportAdapterRegistry().register(new GlbMap3DImportAdapter()),
    ).toThrow(/already registered/);
  });

  it('adapter canHandle reflects declared MIME / extension only', () => {
    const glb = registry.get('GLB');
    expect(glb.canHandle({ mimeType: 'model/gltf-binary', extension: null })).toBe(true);
    expect(glb.canHandle({ mimeType: 'application/octet-stream', extension: '.glb' })).toBe(true);
    expect(glb.canHandle({ mimeType: 'application/octet-stream', extension: '.bin' })).toBe(false);
  });

  it('adapter validate() reports instead of throwing', () => {
    const glb = registry.get('GLB');
    expect(glb.validate(input(buildGlb()))).toEqual({ valid: true, warnings: [] });
    const bad = glb.validate(input(buildGlb({ declaredLength: 1 })));
    expect(bad.valid).toBe(false);
    if (!bad.valid) expect(bad.errorCode).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });

  it('source type → role mapping', () => {
    expect(roleForMap3DSourceType('MODEL')).toBe('MODEL_3D_SOURCE');
    expect(roleForMap3DSourceType('HEIGHTMAP')).toBe('HEIGHTMAP_SOURCE');
    expect(WORLD_MAP_3D_SOURCE_ROLES).toEqual(['MODEL_3D_SOURCE', 'HEIGHTMAP_SOURCE']);
  });

  it('does not alter B03/B05 contracts', () => {
    expect(MAP_IMPORT_SOURCE_TYPES).toEqual(['FILE_2D', 'MANUAL', 'API', 'CUSTOM']);
    expect(WORLD_MAP_ASSET_ROLES).toEqual(['BACKGROUND', 'REFERENCE']);
    expect(WORLD_MAP_COORD_SYSTEMS).toEqual(['LOGICAL_2D']);
  });
});

// ============================================================================
// B. Per-format validation
// ============================================================================

describe('B06 B. GLB', () => {
  it('valid minimum GLB → descriptor', () => {
    const d = adapt(buildGlb(), { mimeType: 'model/gltf-binary', nameHint: 'map.glb' });
    expect(d.sourceFormat).toBe('GLB');
    expect(d.model).toMatchObject({
      encoding: 'BINARY',
      meshCount: 1,
      primitiveCount: 1,
      vertexCount: 3,
      triangleCount: 1,
      nodeCount: 1,
      externalResourceCount: 0,
    });
    expect(d.bounds).toEqual({
      min: [0, 0, 0],
      max: [10, 5, 10],
      space: 'MESH_LOCAL_UNTRANSFORMED',
    });
    expect(d.unit).toEqual({ name: 'METER', metersPerSourceUnit: 1, basis: 'FORMAT_SPEC' });
    expect(d.axis).toEqual({ upAxis: 'Y', upAxisSign: 1, basis: 'FORMAT_SPEC' });
    expect(d.metadata).toEqual({
      generator: 'hairuibo-b06-fixture',
      gltfVersion: '2.0',
      sceneCount: 1,
    });
  });

  it('rejects header length mismatch', () => {
    expect(codeOf(() => adapt(buildGlb({ declaredLength: 99999 })))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
  });

  it('rejects unsupported container version', () => {
    expect(codeOf(() => adapt(buildGlb({ version: 1 })))).toBe(E.WORLD_MAP_3D_SOURCE_UNSUPPORTED);
  });

  it('rejects truncated GLB', () => {
    expect(codeOf(() => adapt(buildGlb().subarray(0, 16)))).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });

  it('rejects buffer without uri when BIN chunk is missing', () => {
    expect(codeOf(() => adapt(buildGlb({ includeBin: false })))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
  });

  it('rejects glTF 1.0 JSON inside GLB', () => {
    const doc = { ...gltfDocument(), asset: { version: '1.0' } };
    expect(codeOf(() => adapt(buildGlb({ doc })))).toBe(E.WORLD_MAP_3D_SOURCE_UNSUPPORTED);
  });

  it('rejects out-of-range accessor references', () => {
    const doc = gltfDocument();
    doc['meshes'] = [{ primitives: [{ attributes: { POSITION: 7 } }] }];
    expect(codeOf(() => adapt(buildGlb({ doc })))).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });

  it('rejects documents without meshes', () => {
    const doc = gltfDocument();
    doc['meshes'] = [];
    doc['nodes'] = [];
    doc['scenes'] = [];
    expect(codeOf(() => adapt(buildGlb({ doc })))).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });

  it('reports missing POSITION min/max as BOUNDS_UNAVAILABLE', () => {
    const doc = gltfDocument();
    doc['accessors'] = [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }];
    const d = adapt(buildGlb({ doc }));
    expect(d.bounds).toBeNull();
    expect(warningCodes(d)).toContain('BOUNDS_UNAVAILABLE');
  });

  it('surfaces extensionsRequired as a warning', () => {
    const doc = { ...gltfDocument(), extensionsRequired: ['KHR_draco_mesh_compression'] };
    expect(warningCodes(adapt(buildGlb({ doc })))).toContain('EXTENSIONS_REQUIRED');
  });
});

describe('B06 B. GLTF', () => {
  it('valid minimum .gltf with embedded data URI', () => {
    const d = adaptGltf(buildGltf(), { mimeType: 'model/gltf+json', nameHint: 'map.gltf' });
    expect(d.sourceFormat).toBe('GLTF');
    expect(d.model?.encoding).toBe('TEXT');
    expect(d.model?.externalResourceCount).toBe(0);
    expect(d.validation.status).toBe('VALID');
  });

  it('records a relative external buffer as unresolved (never loaded)', () => {
    const d = adaptGltf(buildGltf(gltfDocument('terrain.bin')), { mimeType: 'model/gltf+json' });
    expect(d.model?.externalResourceCount).toBe(1);
    expect(warningCodes(d)).toContain('EXTERNAL_RESOURCE_UNRESOLVED');
    expect(JSON.stringify(d)).not.toContain('terrain.bin');
  });

  it('rejects malformed JSON', () => {
    expect(codeOf(() => adaptGltf(textBytes('{ "asset": { "version": "2.0" }, ')))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
  });

  it('rejects a buffer with neither uri nor GLB chunk', () => {
    expect(codeOf(() => adaptGltf(buildGltf(gltfDocument())))).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });

  it('rejects asset.version that is not major.minor', () => {
    const doc = {
      ...gltfDocument('data:application/octet-stream;base64,AAAA'),
      asset: { version: 2 },
    };
    expect(codeOf(() => adaptGltf(buildGltf(doc)))).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });
});

describe('B06 B. OBJ', () => {
  it('valid minimum OBJ → counts and exact bounds', () => {
    const d = adapt(buildObj(), { mimeType: 'model/obj', nameHint: 'map.obj' });
    expect(d.sourceFormat).toBe('OBJ');
    expect(d.model).toMatchObject({ vertexCount: 4, triangleCount: 2, materialCount: 1 });
    expect(d.bounds).toEqual({ min: [0, 0, 0], max: [10, 5, 10], space: 'SOURCE_VERTICES' });
    expect(d.unit.basis).toBe('UNSPECIFIED');
    expect(d.axis.upAxis).toBeNull();
    expect(d.metadata).toEqual({ faceCount: 2, groupCount: 0, objectCount: 1 });
  });

  it('accepts relative negative face indices', () => {
    const d = adapt(buildObj('v 0 0 0\nv 1 0 0\nv 0 1 0\nf -3 -2 -1\n'));
    expect(d.model?.triangleCount).toBe(1);
  });

  it('rejects malformed vertices', () => {
    expect(codeOf(() => adapt(buildObj('v 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
    expect(codeOf(() => adapt(buildObj('v 0 0 x\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
  });

  it('rejects face indices beyond defined vertices', () => {
    expect(codeOf(() => adapt(buildObj('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 9\n')))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
  });

  it('rejects OBJ without faces', () => {
    expect(codeOf(() => adapt(buildObj('v 0 0 0\nv 1 0 0\nv 0 1 0\n')))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
  });

  it('warns on unknown statements', () => {
    expect(warningCodes(adapt(buildObj(`${objWith('frobnicate 1')}`)))).toContain(
      'OBJ_UNKNOWN_STATEMENT',
    );
  });
});

function objWith(extraLine: string): string {
  return `v 0 0 0\nv 1 0 0\nv 0 1 0\n${extraLine}\nf 1 2 3\n`;
}

describe('B06 B. FBX', () => {
  it('valid binary FBX 7400 (32-bit records) with unit/axis metadata', () => {
    const d = adapt(buildFbxBinary({ upAxis: 2, upAxisSign: 1, unitScaleFactor: 1 }), {
      mimeType: 'application/vnd.autodesk.fbx',
      nameHint: 'map.fbx',
    });
    expect(d.sourceFormat).toBe('FBX');
    expect(d.model).toMatchObject({
      encoding: 'BINARY',
      meshCount: 1,
      vertexCount: 3,
      nodeCount: 1,
    });
    expect(d.unit).toEqual({
      name: 'CENTIMETER',
      metersPerSourceUnit: 0.01,
      basis: 'FILE_METADATA',
    });
    expect(d.axis).toEqual({ upAxis: 'Z', upAxisSign: 1, basis: 'FILE_METADATA' });
    expect(d.metadata).toEqual({ fbxVersion: 7400 });
    expect(d.bounds).toBeNull();
  });

  it('valid binary FBX 7500 (64-bit records)', () => {
    const d = adapt(buildFbxBinary({ version: 7500, meshCount: 2, unitScaleFactor: 100 }));
    expect(d.model?.meshCount).toBe(2);
    expect(d.unit.name).toBe('METER');
  });

  it('valid ASCII FBX', () => {
    const d = adapt(buildFbxAscii({ upAxis: 1, unitScaleFactor: 2.54 }));
    expect(d.model).toMatchObject({ encoding: 'TEXT', meshCount: 1, vertexCount: 3 });
    expect(d.unit.name).toBe('INCH');
    expect(d.axis.upAxis).toBe('Y');
  });

  it('metadata absent → unit/axis UNSPECIFIED (never guessed)', () => {
    const d = adapt(buildFbxBinary());
    expect(d.unit.basis).toBe('UNSPECIFIED');
    expect(d.axis.basis).toBe('UNSPECIFIED');
  });

  it('accepts 6.x with FBX_LEGACY_VERSION warning; rejects other versions', () => {
    expect(warningCodes(adapt(buildFbxBinary({ version: 6100 })))).toContain('FBX_LEGACY_VERSION');
    expect(codeOf(() => adapt(buildFbxBinary({ version: 5800 })))).toBe(
      E.WORLD_MAP_3D_SOURCE_UNSUPPORTED,
    );
  });

  it('rejects truncated binary FBX', () => {
    const bytes = buildFbxBinary();
    expect(codeOf(() => adapt(bytes.subarray(0, 60)))).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });

  it('rejects out-of-range node end offsets', () => {
    const bytes = buildFbxBinary().slice();
    new DataView(bytes.buffer).setUint32(27, 0xfffffff0, true);
    expect(codeOf(() => adapt(bytes))).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });

  it('rejects FBX without Objects / without mesh geometry', () => {
    expect(codeOf(() => adapt(buildFbxBinary({ includeObjects: false })))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
    expect(codeOf(() => adapt(buildFbxBinary({ meshCount: 0 })))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
    expect(codeOf(() => adapt(buildFbxAscii({ includeObjects: false })))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
  });

  it('rejects ASCII FBX with unbalanced braces', () => {
    const text = new globalThis.TextDecoder().decode(buildFbxAscii()).replace(/\}\s*$/, '');
    expect(codeOf(() => adapt(textBytes(text)))).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });

  it('ignores (never follows) external file names, even absolute ones', () => {
    const d = adapt(buildFbxBinary({ externalFileName: 'C:\\Users\\artist\\tex.png' }));
    expect(warningCodes(d)).toContain('FBX_EXTERNAL_REFERENCES_IGNORED');
    expect(JSON.stringify(d)).not.toContain('artist');
  });

  it('rejects FBX header without FBXHeaderExtension', () => {
    const nodes = fbxNodes().filter((n) => n.name !== 'FBXHeaderExtension');
    expect(codeOf(() => adapt(buildFbxBinary({}, nodes)))).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });
});

describe('B06 B. STL', () => {
  it('valid binary STL → exact bounds and counts', () => {
    const d = adapt(buildStlBinary(), { mimeType: 'model/stl', nameHint: 'map.stl' });
    expect(d.sourceFormat).toBe('STL');
    expect(d.model).toMatchObject({ encoding: 'BINARY', triangleCount: 2, vertexCount: 6 });
    expect(d.bounds).toEqual({ min: [0, 0, 0], max: [10, 5, 10], space: 'SOURCE_VERTICES' });
  });

  it('valid ASCII STL', () => {
    const d = adapt(buildStlAscii(), { mimeType: 'model/stl', nameHint: 'map.stl' });
    expect(d.model).toMatchObject({ encoding: 'TEXT', triangleCount: 2 });
  });

  it('binary STL whose header starts with "solid" is identified by size', () => {
    const d = adapt(buildStlBinary(undefined, 'solid exporter header'));
    expect(d.model?.encoding).toBe('BINARY');
    expect(warningCodes(d)).toContain('STL_BINARY_HEADER_SOLID');
  });

  it('rejects size-inconsistent binary STL declared as STL', () => {
    const bytes = buildStlBinary().subarray(0, 120);
    expect(codeOf(() => adapt(bytes, { mimeType: 'model/stl', nameHint: 'x.stl' }))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
  });

  it('rejects non-finite coordinates', () => {
    expect(codeOf(() => adapt(buildStlBinary([[0, 0, 0, NaN, 0, 0, 0, 1, 0]])))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
  });

  it('rejects ASCII STL missing endsolid', () => {
    const text = new globalThis.TextDecoder()
      .decode(buildStlAscii())
      .replace(/endsolid fixture\s*$/, '');
    expect(codeOf(() => adapt(textBytes(text)))).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
  });
});

// ============================================================================
// C. MIME / extension / Asset.type conflicts
// ============================================================================

describe('B06 C. MIME / extension / Asset.type conflicts', () => {
  it('specific MIME of another format → VALIDATION_FAILED', () => {
    expect(codeOf(() => adapt(buildGlb(), { mimeType: 'model/stl' }))).toBe(
      E.WORLD_MAP_3D_VALIDATION_FAILED,
    );
    expect(codeOf(() => adapt(buildGlb(), { mimeType: 'image/png' }))).toBe(
      E.WORLD_MAP_3D_VALIDATION_FAILED,
    );
  });

  it('unknown MIME with valid content → VALIDATION_FAILED (no silent guess)', () => {
    expect(codeOf(() => adapt(buildGlb(), { mimeType: 'video/mp4' }))).toBe(
      E.WORLD_MAP_3D_VALIDATION_FAILED,
    );
  });

  it('extension of another known format → VALIDATION_FAILED', () => {
    expect(codeOf(() => adapt(buildGlb(), { nameHint: 'map.obj' }))).toBe(
      E.WORLD_MAP_3D_VALIDATION_FAILED,
    );
    expect(codeOf(() => adapt(buildStlBinary(), { nameHint: 'map.jpg' }))).toBe(
      E.WORLD_MAP_3D_VALIDATION_FAILED,
    );
  });

  it('generic MIME / missing / unknown extension → explicit warnings', () => {
    const d = adapt(buildGlb(), { mimeType: 'application/octet-stream', nameHint: 'map.dat' });
    expect(warningCodes(d)).toEqual(['MIME_GENERIC', 'EXTENSION_UNRECOGNIZED']);
    expect(d.validation.status).toBe('VALID_WITH_WARNINGS');
    expect(warningCodes(adapt(buildGlb(), { mimeType: 'model/gltf-binary' }))).toEqual([
      'EXTENSION_MISSING',
    ]);
  });

  it('extension alone is never sufficient: .glb name + GLB MIME + garbage → SOURCE_INVALID', () => {
    const garbage = textBytes('this is not a model');
    expect(
      codeOf(() => adapt(garbage, { mimeType: 'model/gltf-binary', nameHint: 'map.glb' })),
    ).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
    expect(codeOf(() => adapt(new Uint8Array([9, 9, 9, 9]), { nameHint: 'map.fbx' }))).toBe(
      E.WORLD_MAP_3D_SOURCE_INVALID,
    );
  });

  it('Asset.type conflicts: AUDIO/VIDEO never; IMAGE only for heightmaps', () => {
    expect(codeOf(() => adapt(buildGlb(), { assetType: 'AUDIO' }))).toBe(
      E.WORLD_MAP_3D_VALIDATION_FAILED,
    );
    expect(codeOf(() => adapt(buildGlb(), { assetType: 'image' }))).toBe(
      E.WORLD_MAP_3D_VALIDATION_FAILED,
    );
    expect(adapt(buildPng(), { mimeType: 'image/png', assetType: 'IMAGE' }).sourceType).toBe(
      'HEIGHTMAP',
    );
  });

  it('extensionFromNameHint extracts only plausible extensions', () => {
    expect(extensionFromNameHint('Terrain.GLB')).toBe('.glb');
    expect(extensionFromNameHint('dir/sub/map.obj')).toBe('.obj');
    expect(extensionFromNameHint('Map without ext')).toBeNull();
    expect(extensionFromNameHint('.hidden')).toBeNull();
    expect(extensionFromNameHint(null)).toBeNull();
  });
});

// ============================================================================
// D. Security
// ============================================================================

describe('B06 D. Security — external references and directives', () => {
  const REJECTED = [
    'http://example.com/terrain.bin',
    'https://example.com/terrain.bin',
    'file:///etc/passwd',
    'ftp://host/x.bin',
    '/etc/passwd',
    '\\\\server\\share\\x.bin',
    'C:\\Windows\\system32\\x.bin',
    'c:/x.bin',
    '../secret.bin',
    'textures/../../secret.bin',
    '..\\secret.bin',
    '%2e%2e/secret.bin',
    '%2E%2E%5Csecret.bin',
    'x\u0000.bin',
  ];

  for (const uri of REJECTED) {
    it(`glTF buffer uri ${JSON.stringify(uri)} → EXTERNAL_REFERENCE_REJECTED`, () => {
      expect(codeOf(() => adaptGltf(buildGltf(gltfDocument(uri))))).toBe(
        E.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED,
      );
    });
  }

  it('glTF image uri traversal is rejected', () => {
    const doc = gltfDocument(`data:application/octet-stream;base64,${base64(new Uint8Array(36))}`);
    doc['images'] = [{ uri: '../../outside.png' }];
    expect(codeOf(() => adaptGltf(buildGltf(doc)))).toBe(
      E.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED,
    );
  });

  it('OBJ mtllib traversal / absolute / URL is rejected; relative name only warned', () => {
    for (const ref of ['../evil.mtl', '/abs/evil.mtl', 'http://x/evil.mtl']) {
      expect(codeOf(() => adapt(buildObj(objWith(`mtllib ${ref}`))))).toBe(
        E.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED,
      );
    }
    const d = adapt(buildObj(objWith('mtllib terrain.mtl')));
    expect(warningCodes(d)).toContain('EXTERNAL_RESOURCE_UNRESOLVED');
    expect(d.model?.externalResourceCount).toBe(1);
  });

  it('OBJ call/csh directives (include / shell execution) are rejected', () => {
    expect(codeOf(() => adapt(buildObj(objWith('call other.obj'))))).toBe(
      E.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED,
    );
    expect(codeOf(() => adapt(buildObj(objWith('csh rm -rf /'))))).toBe(
      E.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED,
    );
  });

  it('classifyExternalReference: embedded vs relative', () => {
    expect(classifyExternalReference('GLTF', 'data:application/octet-stream;base64,AAAA')).toBe(
      'EMBEDDED',
    );
    expect(classifyExternalReference('GLTF', 'textures/rock.png')).toBe('RELATIVE_UNRESOLVED');
    expect(codeOf(() => classifyExternalReference('GLTF', ''))).toBe(
      E.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED,
    );
    expect(codeOf(() => classifyExternalReference('GLTF', 'data:%%%'))).toBe(
      E.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED,
    );
  });
});

// ============================================================================
// E. Normalized descriptor
// ============================================================================

describe('B06 E. Normalized descriptor', () => {
  const FORBIDDEN_KEYS = [
    'terrainMesh',
    'mesh',
    'vertices',
    'heights',
    'elevation',
    'sculpt',
    'vegetation',
    'water',
    'infrastructure',
    'passability',
    'lod',
    'chunks',
    'storagePath',
    'filePath',
    'path',
    'fileName',
    'projectId',
    'worldMapId',
  ];

  function allKeys(value: unknown, keys = new Set<string>()): Set<string> {
    if (Array.isArray(value)) {
      for (const v of value) allKeys(v, keys);
    } else if (typeof value === 'object' && value !== null) {
      for (const [k, v] of Object.entries(value)) {
        keys.add(k);
        allKeys(v, keys);
      }
    }
    return keys;
  }

  for (const source of VALID_SOURCES) {
    it(`${source.id}: deterministic, correct identity/provenance, no terrain edit state`, () => {
      const make = (): Map3DNormalizedSourceDescriptor =>
        adapt(source.bytes(), {
          mimeType: source.mimeType,
          nameHint: source.name,
          assetType: source.assetType,
        });
      const a = make();
      const b = make();
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));

      expect(a.schemaVersion).toBe('1.0.0');
      expect(a.sourceAssetId).toBe('asset-b06');
      expect(MAP_3D_SOURCE_FORMATS).toContain(a.sourceFormat);
      expect(a.adapterId).toBe(source.id);
      expect(a.sourceType).toBe(source.id === 'HEIGHTMAP' ? 'HEIGHTMAP' : 'MODEL');
      expect(a.provenance).toEqual({
        origin: 'ORIGINAL_SOURCE',
        immutable: true,
        sourceHashSha256: HASH.toLowerCase(),
        sourceSizeBytes: source.bytes().length,
        sourceMimeType: source.mimeType,
      });
      expect(a.handoff).toEqual({
        target: 'B07_TERRAIN_NORMALIZATION',
        status: 'PENDING_NORMALIZATION',
        terrainId: null,
      });

      const keys = allKeys(a);
      for (const forbidden of FORBIDDEN_KEYS) expect(keys.has(forbidden)).toBe(false);
      expect(JSON.stringify(a)).not.toContain(source.name);
    });
  }

  it('adapt does not mutate the source bytes', () => {
    const bytes = buildGlb();
    const copy = bytes.slice();
    adapt(bytes);
    expect(bytes).toEqual(copy);
  });

  it('persisted record strips sourceAssetId and round-trips', () => {
    const d = adapt(buildGlb());
    const record = toMap3DPersistedSourceRecord(d);
    expect('sourceAssetId' in record).toBe(false);
    expect(isMap3DPersistedSourceRecord(JSON.parse(JSON.stringify(record)))).toBe(true);
    expect(fromMap3DPersistedSourceRecord(record, 'other-asset')).toEqual({
      ...d,
      sourceAssetId: 'other-asset',
    });
  });

  it('isMap3DPersistedSourceRecord rejects foreign or ID-carrying records', () => {
    const record = toMap3DPersistedSourceRecord(adapt(buildGlb()));
    expect(isMap3DPersistedSourceRecord(null)).toBe(false);
    expect(isMap3DPersistedSourceRecord({})).toBe(false);
    expect(isMap3DPersistedSourceRecord({ ...record, schemaVersion: '0.1' })).toBe(false);
    expect(isMap3DPersistedSourceRecord({ ...record, sourceFormat: 'USDZ' })).toBe(false);
    expect(isMap3DPersistedSourceRecord({ ...record, sourceAssetId: 'x' })).toBe(false);
  });
});

// ============================================================================
// F. Heightmap
// ============================================================================

describe('B06 F. Heightmap', () => {
  const hm = (
    bytes: Uint8Array,
    overrides: Partial<Map3DSourceInput> = {},
  ): Map3DNormalizedSourceDescriptor =>
    adapt(bytes, {
      mimeType: 'image/png',
      nameHint: 'height.png',
      assetType: 'IMAGE',
      ...overrides,
    });

  it('valid 8-bit grayscale → heightmap summary, no model facts', () => {
    const d = hm(buildPng({ width: 65, height: 33 }));
    expect(d.sourceType).toBe('HEIGHTMAP');
    expect(d.sourceFormat).toBe('PNG');
    expect(d.heightmap).toEqual({
      rasterFormat: 'PNG',
      width: 65,
      height: 33,
      bitDepth: 8,
      channels: 1,
      colorModel: 'GRAYSCALE',
      interlaced: false,
      sampleCount: 65 * 33,
    });
    expect(d.model).toBeNull();
    expect(d.bounds).toBeNull();
    expect(d.unit.basis).toBe('UNSPECIFIED');
  });

  it('valid 16-bit grayscale', () => {
    expect(hm(buildPng({ bitDepth: 16 })).heightmap?.bitDepth).toBe(16);
  });

  it('dimension bounds: 2 and 16384 accepted; 1 and 16385 rejected', () => {
    expect(hm(buildPng({ width: 2, height: 2 })).heightmap?.width).toBe(2);
    expect(hm(buildPng({ width: 16384, height: 2 })).heightmap?.width).toBe(16384);
    expect(codeOf(() => hm(buildPng({ width: 1, height: 4 })))).toBe(
      E.WORLD_MAP_3D_HEIGHTMAP_INVALID,
    );
    expect(codeOf(() => hm(buildPng({ width: 4, height: 16385 })))).toBe(
      E.WORLD_MAP_3D_HEIGHTMAP_INVALID,
    );
  });

  it('unsupported bit depth (1/2/4) rejected', () => {
    for (const bitDepth of [1, 2, 4]) {
      expect(codeOf(() => hm(buildPng({ bitDepth })))).toBe(E.WORLD_MAP_3D_HEIGHTMAP_INVALID);
    }
  });

  it('multi-channel / palette PNG rejected', () => {
    for (const colorType of [2, 3, 4, 6]) {
      expect(codeOf(() => hm(buildPng({ colorType })))).toBe(E.WORLD_MAP_3D_HEIGHTMAP_INVALID);
    }
  });

  it('malformed PNG rejected: bad CRC, missing IDAT, truncated (no IEND), bad signature', () => {
    expect(codeOf(() => hm(buildPng({ corruptIhdrCrc: true })))).toBe(
      E.WORLD_MAP_3D_HEIGHTMAP_INVALID,
    );
    expect(codeOf(() => hm(buildPng({ omitIdat: true })))).toBe(E.WORLD_MAP_3D_HEIGHTMAP_INVALID);
    expect(codeOf(() => hm(buildPng({ omitIend: true })))).toBe(E.WORLD_MAP_3D_HEIGHTMAP_INVALID);
    expect(codeOf(() => hm(buildPng().subarray(0, 30)))).toBe(E.WORLD_MAP_3D_HEIGHTMAP_INVALID);
    expect(codeOf(() => hm(buildJpegStub()))).toBe(E.WORLD_MAP_3D_HEIGHTMAP_INVALID);
  });

  it('Asset-recorded dimensions must agree with the PNG header', () => {
    expect(
      hm(buildPng({ width: 8, height: 4 }), { declaredWidth: 8, declaredHeight: 4 }).heightmap
        ?.width,
    ).toBe(8);
    expect(
      codeOf(() =>
        hm(buildPng({ width: 8, height: 4 }), { declaredWidth: 1920, declaredHeight: 1080 }),
      ),
    ).toBe(E.WORLD_MAP_3D_VALIDATION_FAILED);
  });

  it('interlaced and trailing data are explicit warnings', () => {
    expect(warningCodes(hm(buildPng({ interlace: 1 })))).toEqual(['HEIGHTMAP_INTERLACED']);
    expect(warningCodes(hm(buildPng({ trailing: new Uint8Array([1, 2, 3]) })))).toEqual([
      'TRAILING_DATA',
    ]);
  });
});
