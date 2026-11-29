/**
 * Pre-M14 G-05: 3D source dependency inspection (pure). Never follows a reference.
 */

import { describe, it, expect } from 'vitest';
import { inspectMap3DSourceDependencies } from './import-3d/map-3d-source-dependencies';
import {
  buildFbxBinary,
  buildGlb,
  buildStlBinary,
  textBytes,
} from './test-helpers/map-3d-fixtures';

describe('Pre-M14 G-05 inspectMap3DSourceDependencies', () => {
  it('GLTF: buffers and images, classified EMBEDDED / RELATIVE / UNSAFE', () => {
    const doc = {
      buffers: [{ uri: 'a.bin' }, { uri: 'data:application/octet-stream;base64,AAAA' }],
      images: [
        { uri: 'tex/b.png' },
        { uri: '../escape.png' },
        { uri: 'C:/abs.png' },
        { bufferView: 0 },
      ],
    };
    expect(inspectMap3DSourceDependencies('gltf', textBytes(JSON.stringify(doc)))).toEqual({
      inspection: 'INSPECTED',
      references: [
        { kind: 'BUFFER', uri: 'a.bin', classification: 'RELATIVE' },
        {
          kind: 'BUFFER',
          uri: 'data:application/octet-stream;base64,AAAA',
          classification: 'EMBEDDED',
        },
        { kind: 'IMAGE', uri: 'tex/b.png', classification: 'RELATIVE' },
        { kind: 'IMAGE', uri: '../escape.png', classification: 'UNSAFE' },
        { kind: 'IMAGE', uri: 'C:/abs.png', classification: 'UNSAFE' },
      ],
    });
  });

  it('GLB: the embedded JSON chunk is inspected; a standard GLB has no external file', () => {
    expect(inspectMap3DSourceDependencies('GLB', buildGlb())).toEqual({
      inspection: 'INSPECTED',
      references: [],
    });
  });

  it('OBJ: every mtllib entry; STL is standalone; FBX is not inspected', () => {
    expect(
      inspectMap3DSourceDependencies('OBJ', textBytes('# x\nmtllib a.mtl b.mtl\r\nv 0 0 0\n')),
    ).toEqual({
      inspection: 'INSPECTED',
      references: [
        { kind: 'MATERIAL_LIBRARY', uri: 'a.mtl', classification: 'RELATIVE' },
        { kind: 'MATERIAL_LIBRARY', uri: 'b.mtl', classification: 'RELATIVE' },
      ],
    });
    expect(inspectMap3DSourceDependencies('STL', buildStlBinary())).toEqual({
      inspection: 'INSPECTED',
      references: [],
    });
    expect(inspectMap3DSourceDependencies('FBX', buildFbxBinary()).inspection).toBe(
      'NOT_INSPECTED',
    );
  });

  it('malformed content is NOT_INSPECTED, never a false "self-contained"', () => {
    expect(inspectMap3DSourceDependencies('GLTF', textBytes('{not json')).inspection).toBe(
      'NOT_INSPECTED',
    );
    expect(inspectMap3DSourceDependencies('GLTF', textBytes('[1,2]')).inspection).toBe(
      'NOT_INSPECTED',
    );
    expect(inspectMap3DSourceDependencies('GLB', new Uint8Array(10)).inspection).toBe(
      'NOT_INSPECTED',
    );
    expect(inspectMap3DSourceDependencies('DAE', textBytes('<x/>')).inspection).toBe(
      'NOT_INSPECTED',
    );
  });
});
