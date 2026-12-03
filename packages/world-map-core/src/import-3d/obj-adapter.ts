/**
 * OBJ Adapter — M08-B06
 *
 * Wavefront OBJ (text). Validates basic statement structure:
 * - every `v` has 3-4 finite numbers
 * - every `f` has >= 3 vertex references that resolve to defined vertices
 * - at least 3 vertices and 1 face
 *
 * Security:
 * - `mtllib` names are classified by the external-reference policy
 *   (scheme/absolute/traversal rejected, relative names unresolved).
 * - `call` (include another file) and `csh` (run a shell command) are
 *   rejected: B06 never executes or follows embedded directives.
 *
 * OBJ carries no unit or axis convention → both UNSPECIFIED.
 */

import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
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
  decodeUtf8,
  headText,
  invalidSource,
  looksLikeText,
} from './map-3d-binary';
import { classifyExternalReference } from './map-3d-external-reference';

/** Statements defined by the OBJ specification (geometry, grouping, display) */
const KNOWN_STATEMENTS = new Set([
  'v', 'vt', 'vn', 'vp', 'f', 'l', 'p', 'o', 'g', 's', 'mg', 'usemtl', 'mtllib',
  'cstype', 'deg', 'bmat', 'step', 'curv', 'curv2', 'surf', 'parm', 'trim', 'hole',
  'scrv', 'sp', 'end', 'con', 'lod', 'bevel', 'c_interp', 'd_interp', 'usemap',
  'maplib', 'shadow_obj', 'trace_obj', 'ctech', 'stech',
]); // prettier-ignore

/** Directives that include files or execute commands — never allowed */
const FORBIDDEN_STATEMENTS = new Set(['call', 'csh']);

export class ObjMap3DImportAdapter extends BaseMap3DImportAdapter {
  readonly adapterId: Map3DAdapterId = 'OBJ';
  readonly sourceType: Map3DSourceType = 'MODEL';

  detect(bytes: Uint8Array): boolean {
    if (!looksLikeText(bytes)) return false;
    return /(^|\n)\s*v\s+[-+.\d]/.test(headText(bytes, 65536));
  }

  inspect(input: Map3DSourceInput): Map3DInspection {
    if (!looksLikeText(input.bytes, input.bytes.length)) {
      invalidSource('OBJ', 'content is not a text file');
    }
    const text = decodeUtf8(input.bytes, 'OBJ');
    const bounds = new BoundsAccumulator();
    const materials = new Set<string>();
    let vertexCount = 0;
    let faceCount = 0;
    let triangleCount = 0;
    let objectCount = 0;
    let groupCount = 0;
    let unknownStatements = 0;
    let externalResourceCount = 0;
    let largestIndex = 0;
    let indexLine = 0;
    let offset = 0;
    let lineNo = 0;
    while (offset < text.length) {
      lineNo++;
      const next = text.indexOf('\n', offset);
      const end = next === -1 ? text.length : next;
      if (end - offset > 1024 * 1024) invalidSource('OBJ', 'statement exceeds 1 MiB');
      const line = text.slice(offset, end).trim();
      offset = end + 1;
      if (line.length === 0 || line.startsWith('#')) continue;

      const tokens = line.split(/\s+/);
      const keyword = (tokens[0] as string).toLowerCase();
      const args = tokens.slice(1);

      if (FORBIDDEN_STATEMENTS.has(keyword)) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED,
          `OBJ statement "${keyword}" (line ${lineNo}) includes files or executes commands and is not allowed`,
          { format: 'OBJ', line: lineNo, statement: keyword },
        );
      }

      switch (keyword) {
        case 'v': {
          if (args.length < 3 || args.length > 4) {
            invalidSource('OBJ', `line ${lineNo}: vertex needs 3 or 4 coordinates`);
          }
          const coords = args.map(Number);
          if (!coords.every((c) => Number.isFinite(c))) {
            invalidSource('OBJ', `line ${lineNo}: vertex coordinate is not a finite number`);
          }
          bounds.add(coords[0] as number, coords[1] as number, coords[2] as number);
          vertexCount++;
          break;
        }
        case 'f': {
          if (args.length < 3) invalidSource('OBJ', `line ${lineNo}: face needs >= 3 vertices`);
          for (const ref of args) {
            const index = parseFaceVertexIndex(ref, lineNo);
            if (index < 0) {
              // Negative indices are relative to vertices defined so far
              if (-index > vertexCount) {
                invalidSource('OBJ', `line ${lineNo}: relative vertex index ${index} out of range`);
              }
            } else if (index > largestIndex) {
              largestIndex = index;
              indexLine = lineNo;
            }
          }
          faceCount++;
          triangleCount += args.length - 2;
          break;
        }
        case 'mtllib': {
          if (args.length === 0) invalidSource('OBJ', `line ${lineNo}: mtllib needs a file name`);
          for (const name of args) {
            if (classifyExternalReference('OBJ', name) === 'RELATIVE_UNRESOLVED') {
              externalResourceCount++;
            }
          }
          break;
        }
        case 'usemtl':
          if (args[0] !== undefined) materials.add(args[0]);
          break;
        case 'o':
          objectCount++;
          break;
        case 'g':
          groupCount++;
          break;
        default:
          if (!KNOWN_STATEMENTS.has(keyword)) unknownStatements++;
      }
    }

    if (largestIndex > vertexCount) {
      invalidSource('OBJ', 'line ' + indexLine + ': vertex index ' + largestIndex + ' exceeds vertex count ' + vertexCount);
    }
    if (vertexCount < 3) invalidSource('OBJ', 'fewer than 3 vertices');
    if (faceCount === 0) invalidSource('OBJ', 'no faces');

    const warnings: Map3DValidationWarning[] = [];
    if (externalResourceCount > 0) {
      warnings.push({
        code: 'EXTERNAL_RESOURCE_UNRESOLVED',
        message: `${externalResourceCount} material library reference(s) not resolved; import them as separate Assets`,
      });
    }
    if (unknownStatements > 0) {
      warnings.push({
        code: 'OBJ_UNKNOWN_STATEMENT',
        message: `${unknownStatements} unrecognized statement(s) ignored`,
      });
    }

    const b = bounds.result();
    return {
      sourceFormat: 'OBJ',
      unit: UNIT_UNSPECIFIED,
      axis: AXIS_UNSPECIFIED,
      bounds: b ? { ...b, space: 'SOURCE_VERTICES' } : null,
      model: {
        encoding: 'TEXT',
        meshCount: null,
        primitiveCount: null,
        vertexCount,
        triangleCount,
        materialCount: materials.size,
        nodeCount: null,
        externalResourceCount,
      },
      heightmap: null,
      metadata: { faceCount, objectCount, groupCount },
      warnings,
    };
  }
}

/** Parse the vertex part of a face reference: v, v/vt, v//vn, v/vt/vn */
function parseFaceVertexIndex(ref: string, lineNo: number): number {
  if (!/^-?\d+(\/(-?\d+)?){0,2}$/.test(ref)) {
    invalidSource('OBJ', `line ${lineNo}: malformed face reference "${ref.slice(0, 32)}"`);
  }
  const index = Number.parseInt(ref.split('/')[0] as string, 10);
  if (index === 0) invalidSource('OBJ', `line ${lineNo}: vertex index 0 is not valid`);
  return index;
}
