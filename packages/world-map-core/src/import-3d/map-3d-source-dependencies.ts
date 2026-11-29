/**
 * Map 3D source dependencies — Pre-M14 G-05 (pure)
 *
 * Lists the external files a 3D source refers to, so the Asset Engine can say honestly
 * whether a stored original is self-contained. It never follows a reference.
 *
 *   GLTF  buffers[].uri, images[].uri          (JSON)
 *   GLB   the same, from the embedded JSON chunk
 *   OBJ   mtllib entries                       (material files may reference textures in turn)
 *   STL   always standalone
 *   FBX   NOT inspected (binary/ASCII FBX may embed or reference media; no parser here)
 *
 * Each reference is classified with the B06 policy (classifyExternalReference):
 * EMBEDDED data URIs, RELATIVE sibling files, or UNSAFE (URL / absolute / traversal).
 */

import { HairuiboError } from '@hairuibo/error-codes';
import { classifyExternalReference } from './map-3d-external-reference';
import { decodeUtf8 } from './map-3d-binary';

export type Map3DReferenceClass = 'EMBEDDED' | 'RELATIVE' | 'UNSAFE';

export interface Map3DSourceReference {
  readonly kind: 'BUFFER' | 'IMAGE' | 'MATERIAL_LIBRARY';
  readonly uri: string;
  readonly classification: Map3DReferenceClass;
}

export interface Map3DSourceDependencyReport {
  /** NOT_INSPECTED: the format is not parsed for references (FBX) or the content is unreadable. */
  readonly inspection: 'INSPECTED' | 'NOT_INSPECTED';
  readonly references: readonly Map3DSourceReference[];
}

const NONE: Map3DSourceDependencyReport = { inspection: 'INSPECTED', references: [] };
const NOT_INSPECTED: Map3DSourceDependencyReport = { inspection: 'NOT_INSPECTED', references: [] };

function classify(format: string, uri: string): Map3DReferenceClass {
  try {
    return classifyExternalReference(format, uri) === 'EMBEDDED' ? 'EMBEDDED' : 'RELATIVE';
  } catch (error) {
    if (error instanceof HairuiboError) return 'UNSAFE';
    throw error;
  }
}

function fromGltfDocument(format: string, doc: unknown): Map3DSourceDependencyReport {
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return NOT_INSPECTED;
  const references: Map3DSourceReference[] = [];
  const collect = (list: unknown, kind: Map3DSourceReference['kind']): void => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      const uri = (item as Record<string, unknown> | null)?.['uri'];
      if (typeof uri === 'string')
        references.push({ kind, uri, classification: classify(format, uri) });
    }
  };
  collect((doc as Record<string, unknown>)['buffers'], 'BUFFER');
  collect((doc as Record<string, unknown>)['images'], 'IMAGE');
  return { inspection: 'INSPECTED', references };
}

function decodeText(bytes: Uint8Array): string {
  return decodeUtf8(bytes, 'SOURCE', false);
}

/** References of a 3D source file, by format id (GLB GLTF OBJ FBX STL). */
export function inspectMap3DSourceDependencies(
  format: string,
  bytes: Uint8Array,
): Map3DSourceDependencyReport {
  switch (format.toUpperCase()) {
    case 'STL':
      return NONE;
    case 'GLTF': {
      try {
        return fromGltfDocument('GLTF', JSON.parse(decodeText(bytes)) as unknown);
      } catch {
        return NOT_INSPECTED;
      }
    }
    case 'GLB': {
      if (bytes.length < 20) return NOT_INSPECTED;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const jsonLength = view.getUint32(12, true);
      const chunkType = view.getUint32(16, true);
      if (chunkType !== 0x4e4f534a || 20 + jsonLength > bytes.length) return NOT_INSPECTED;
      try {
        return fromGltfDocument(
          'GLB',
          JSON.parse(decodeText(bytes.subarray(20, 20 + jsonLength))) as unknown,
        );
      } catch {
        return NOT_INSPECTED;
      }
    }
    case 'OBJ': {
      const references: Map3DSourceReference[] = [];
      for (const line of decodeText(bytes).split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!/^mtllib\s/.test(trimmed)) continue;
        for (const uri of trimmed.split(/\s+/).slice(1)) {
          references.push({ kind: 'MATERIAL_LIBRARY', uri, classification: classify('OBJ', uri) });
        }
      }
      return { inspection: 'INSPECTED', references };
    }
    default:
      return NOT_INSPECTED;
  }
}
