import { inspectMap3DSourceDependencies } from '../import-3d/map-3d-source-dependencies';
export type PackagedGltfFormat = 'GLTF' | 'GLB';
export interface PackagedAssetResourceIssue {
  readonly format: PackagedGltfFormat;
  readonly references: readonly string[];
}
export function gltfFormatOf(name: string, mimeType: string): PackagedGltfFormat | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.gltf') || mimeType === 'model/gltf+json') return 'GLTF';
  if (lower.endsWith('.glb') || mimeType === 'model/gltf-binary') return 'GLB';
  return null;
}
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
export function describeExternalResources(name: string, issue: PackagedAssetResourceIssue): string {
  const shown = issue.references.slice(0, MAX_SHOWN_REFERENCES).map((r) => clip(r));
  const more = issue.references.length - shown.length;
  return `${clip(name, 60)} references ${issue.references.length} external file(s) (${shown.join(', ')}${
    more > 0 ? `, +${more} more` : ''
  }) that the package does not carry`;
}
