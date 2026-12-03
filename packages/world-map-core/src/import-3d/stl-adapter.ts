/**
 * STL Adapter — M08-B06
 *
 * Binary STL: 80-byte header + uint32 triangle count + 50 bytes per triangle.
 *   Recognized by the exact size formula 84 + 50·n (even if the header text
 *   starts with "solid", which some exporters write — reported as a warning).
 * ASCII STL: solid / facet normal / outer loop / vertex ×3 / endloop /
 *   endfacet / endsolid, parsed strictly.
 *
 * STL carries no unit or axis convention → both UNSPECIFIED.
 */

import type {
  Map3DAdapterId,
  Map3DSourceType,
  Map3DValidationWarning,
} from '../schema/map-3d-import-schema';
import {
  AXIS_UNSPECIFIED,
  BaseMap3DImportAdapter,
  UNIT_UNSPECIFIED,
  type Map3DInspection,
  type Map3DSourceInput,
} from './map-3d-import-adapter';
import {
  BoundsAccumulator,
  ByteReader,
  decodeUtf8,
  headText,
  invalidSource,
  latin1,
  looksLikeText,
} from './map-3d-binary';

const STL_HEADER_BYTES = 80;
const STL_TRIANGLE_BYTES = 50;

function isBinaryStl(bytes: Uint8Array): boolean {
  if (bytes.length < STL_HEADER_BYTES + 4) return false;
  const count = new ByteReader(bytes, 'STL').u32le(STL_HEADER_BYTES);
  return count > 0 && bytes.length === STL_HEADER_BYTES + 4 + count * STL_TRIANGLE_BYTES;
}

export class StlMap3DImportAdapter extends BaseMap3DImportAdapter {
  readonly adapterId: Map3DAdapterId = 'STL';
  readonly sourceType: Map3DSourceType = 'MODEL';

  detect(bytes: Uint8Array): boolean {
    if (isBinaryStl(bytes)) return true;
    return looksLikeText(bytes) && /^\s*solid\b/i.test(headText(bytes, 256));
  }

  inspect(input: Map3DSourceInput): Map3DInspection {
    return isBinaryStl(input.bytes) ? inspectBinary(input.bytes) : inspectAscii(input.bytes);
  }
}

function inspectBinary(bytes: Uint8Array): Map3DInspection {
  const r = new ByteReader(bytes, 'STL');
  const triangleCount = r.u32le(STL_HEADER_BYTES);
  const bounds = new BoundsAccumulator();

  for (let t = 0; t < triangleCount; t++) {
    const base = STL_HEADER_BYTES + 4 + t * STL_TRIANGLE_BYTES;
    // 12 floats: normal (3) + 3 vertices (9)
    for (let k = 0; k < 12; k++) {
      if (!Number.isFinite(r.f32le(base + k * 4))) {
        invalidSource('STL', `triangle ${t} contains a non-finite value`);
      }
    }
    for (let v = 0; v < 3; v++) {
      const o = base + 12 + v * 12;
      bounds.add(r.f32le(o), r.f32le(o + 4), r.f32le(o + 8));
    }
  }

  const warnings: Map3DValidationWarning[] = [];
  if (/^solid/i.test(latin1(bytes.subarray(0, 5)))) {
    warnings.push({
      code: 'STL_BINARY_HEADER_SOLID',
      message: 'binary STL header starts with "solid"; identified as binary by exact size',
    });
  }

  return result('BINARY', triangleCount, bounds, warnings);
}

function inspectAscii(bytes: Uint8Array): Map3DInspection {
  if (!looksLikeText(bytes, bytes.length)) {
    invalidSource('STL', 'content is neither a size-consistent binary STL nor ASCII STL');
  }
  const tokens = decodeUtf8(bytes, 'STL').matchAll(/\S+/g);
  const advance = (): string | undefined => tokens.next().value?.[0];
  let current = advance();
  const peek = (): string | undefined => current?.toLowerCase();
  const expect = (word: string): void => {
    if (peek() !== word) {
      invalidSource(
        'STL',
        `expected "${word}" but found "${(current ?? 'end of file').slice(0, 32)}"`,
      );
    }
    current = advance();
  };
  const readFloat = (): number => {
    const value = Number(current);
    if (current === undefined || !Number.isFinite(value)) {
      invalidSource(
        'STL',
        `expected a finite number but found "${(current ?? 'end of file').slice(0, 32)}"`,
      );
    }
    current = advance();
    return value;
  };

  expect('solid');
  // Optional solid name: skip tokens until the first facet / endsolid
  while (current !== undefined && peek() !== 'facet' && peek() !== 'endsolid') current = advance();

  const bounds = new BoundsAccumulator();
  let triangleCount = 0;
  while (peek() === 'facet') {
    expect('facet');
    expect('normal');
    readFloat();
    readFloat();
    readFloat();
    expect('outer');
    expect('loop');
    for (let v = 0; v < 3; v++) {
      expect('vertex');
      bounds.add(readFloat(), readFloat(), readFloat());
    }
    expect('endloop');
    expect('endfacet');
    triangleCount++;
  }
  expect('endsolid');
  if (triangleCount === 0) invalidSource('STL', 'ASCII STL contains no facets');

  return result('TEXT', triangleCount, bounds, []);
}

function result(
  encoding: 'BINARY' | 'TEXT',
  triangleCount: number,
  bounds: BoundsAccumulator,
  warnings: Map3DValidationWarning[],
): Map3DInspection {
  const b = bounds.result();
  return {
    sourceFormat: 'STL',
    unit: UNIT_UNSPECIFIED,
    axis: AXIS_UNSPECIFIED,
    bounds: b ? { ...b, space: 'SOURCE_VERTICES' } : null,
    model: {
      encoding,
      meshCount: 1,
      primitiveCount: 1,
      vertexCount: triangleCount * 3,
      triangleCount,
      materialCount: null,
      nodeCount: null,
      externalResourceCount: 0,
    },
    heightmap: null,
    metadata: {},
    warnings,
  };
}
