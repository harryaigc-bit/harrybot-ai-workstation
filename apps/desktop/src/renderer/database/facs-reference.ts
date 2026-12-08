export const FACS_2D = '__facs-2d__';
export const FACS_3D = '__facs-3d__';
let pendingEditorTarget: string | null = null;
export function openInEditor(target: string): void {
  pendingEditorTarget = target;
}
export function takeEditorTarget(): string | null {
  const target = pendingEditorTarget;
  pendingEditorTarget = null;
  return target;
}
export const WORLD_MAP_NODE = '__world-map__';
export function isPseudoEntry(selected: string | null): boolean {
  return selected === FACS_2D || selected === FACS_3D || selected === WORLD_MAP_NODE;
}
