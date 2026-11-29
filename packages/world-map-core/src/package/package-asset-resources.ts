/**
 * CR-08 L2 — external resources of a packaged glTF / GLB document (pure).
 *
 * A package that embeds the bytes of a `.gltf` file is NOT self-contained when that document refers
 * to buffers or images that live in other files: the loader would look for them next to the
 * document and find nothing in the destination. This module answers one question — "does this
 * document refer to anything that is not inside it?" — by reusing the Pre-M14 G-05 inspector, so the
 * package and the asset engine use one definition of "external".
 *
 * Deliberately small:
 *   - only GLTF (JSON) and GLB (binary container) are inspected; OBJ material libraries, FBX and
 *     other formats are not part of this check;
 *   - a `data:` URI is embedded content, never a missing file;
 *   - every other `uri` (relative sibling, URL, absolute path, traversal) is external;
 *   - bytes that are not a readable glTF document report nothing: there is no document whose
 *     references could be followed (the bytes themselves are still verified by SHA-256);
 *   - it never follows or resolves a reference and does not track companion files.
 */

import { inspectMap3DSourceDependencies } from '../import-3d/map-3d-source-dependencies';

export type PackagedGltfFormat = 'GLTF' | 'GLB';

export interface PackagedAssetResourceIssue {
  readonly format: PackagedGltfFormat;
  /** The non-embedded `uri` values, unique, in document order. */
  readonly references: readonly string[];
}

/** Which glTF format an asset is, judged by its file name and media type; null when it is neither. */
export function gltfFormatOf(name: string, mimeType: string): PackagedGltfFormat | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.gltf') || mimeType === 'model/gltf+json') return 'GLTF';
  if (lower.endsWith('.glb') || mimeType === 'model/gltf-binary') return 'GLB';
  return null;
}

/**
 * The external resources a packaged asset refers to, or null when it has none (not a glTF document,
 * an unreadable one, or one whose buffers and images are all embedded).
 */
export function findExternalGltfResources(
  name: string,
  mimeType: string,
  bytes: Uint8Array,
): PackagedAssetResourceIssue | null {
  const format = gltfFormatOf(name, mimeType);
  if (format === null) return null;
  const report = inspectMap3DSourceDependencies(format, bytes);
  if (report.inspection !== 'INSPECTED') return null;
  const references: string[] = [];
  for (const ref of report.references) {
    if (ref.classification === 'EMBEDDED') continue;
    if (!references.includes(ref.uri)) references.push(ref.uri);
  }
  return references.length === 0 ? null : { format, references };
}

const MAX_SHOWN_REFERENCES = 3;

function clip(text: string, max = 40): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** One English sentence for the import plan (never contains a path the package author did not write). */
export function describeExternalResources(name: string, issue: PackagedAssetResourceIssue): string {
  const shown = issue.references.slice(0, MAX_SHOWN_REFERENCES).map((r) => clip(r));
  const more = issue.references.length - shown.length;
  return `${clip(name, 60)} references ${issue.references.length} external file(s) (${shown.join(', ')}${
    more > 0 ? `, +${more} more` : ''
  }) that the package does not carry`;
}
