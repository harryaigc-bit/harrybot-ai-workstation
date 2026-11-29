/** Pseudo entry id of the 表情库 "2D 资料" page (the FACS reference), reachable from the fixed FACS 系统 block. */
export const FACS_2D = '__facs-2d__';

/** Pseudo entry id of the 表情库 "3D 编辑" page (head preview + expression authoring) of the FACS 系统 block. */
export const FACS_3D = '__facs-3d__';

let pendingEditorTarget: string | null = null;

/** Names the expression the 3D 编辑 opens next (an encoded authoring target); the page takes it once. */
export function openInEditor(target: string): void {
  pendingEditorTarget = target;
}

/** The expression a collection card asked the 3D 编辑 to open, or null (then the editor starts on a new one). */
export function takeEditorTarget(): string | null {
  const target = pendingEditorTarget;
  pendingEditorTarget = null;
  return target;
}

/** Pseudo entry id of the 场景库 "作品地图" page of the project facts: each work's world map entry. */
export const WORLD_MAP_NODE = '__world-map__';

/** True for the ids above: pages of a library that are not library entries (no entry detail to read). */
export function isPseudoEntry(selected: string | null): boolean {
  return selected === FACS_2D || selected === FACS_3D || selected === WORLD_MAP_NODE;
}
