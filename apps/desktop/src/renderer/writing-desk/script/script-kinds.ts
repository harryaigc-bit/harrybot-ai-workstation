/**
 * The eight screenplay element kinds of the approved editor and how they map to the Screenplay
 * Engine's block types. The kind order is the order Tab / Shift+Tab cycle through; the Enter map is
 * the approved editor's (dialogue returns to character).
 */
import type { ScriptBlockTypeDto } from '@hairuibo/ipc-contracts';

export type BlockKind =
  'heading' | 'action' | 'char' | 'paren' | 'dialogue' | 'transition' | 'shot' | 'note';

export const KIND_ORDER: readonly BlockKind[] = [
  'heading',
  'action',
  'char',
  'paren',
  'dialogue',
  'transition',
  'shot',
  'note',
];

export const KIND_LABELS: Readonly<Record<BlockKind, string>> = {
  heading: '场景标题',
  action: '动作',
  char: '角色',
  dialogue: '对白',
  paren: '括号',
  transition: '转场',
  shot: '镜头',
  note: '备注',
};

const ENGINE_TYPE: Readonly<Record<BlockKind, ScriptBlockTypeDto>> = {
  heading: 'SCENE_HEADING',
  action: 'ACTION',
  char: 'CHARACTER',
  paren: 'PARENTHETICAL',
  dialogue: 'DIALOGUE',
  transition: 'TRANSITION',
  shot: 'SHOT',
  note: 'NOTE',
};

export function engineTypeOf(kind: BlockKind): ScriptBlockTypeDto {
  return ENGINE_TYPE[kind];
}

export function kindOfEngineType(type: ScriptBlockTypeDto): BlockKind {
  return KIND_ORDER.find((kind) => ENGINE_TYPE[kind] === type) ?? 'action';
}

export function isBlockKind(value: string | undefined): value is BlockKind {
  return KIND_ORDER.some((kind) => kind === value);
}

const ENTER_NEXT: Readonly<Record<BlockKind, BlockKind>> = {
  heading: 'action',
  action: 'action',
  char: 'dialogue',
  paren: 'dialogue',
  dialogue: 'char',
  transition: 'heading',
  shot: 'action',
  note: 'action',
};

/** The kind of the block that Enter creates after a block of `kind`. */
export function enterKind(kind: BlockKind): BlockKind {
  return ENTER_NEXT[kind];
}

/** Tab (+1) / Shift+Tab (-1) cycle through all eight kinds. */
export function cycleKind(kind: BlockKind, step: 1 | -1): BlockKind {
  const index = KIND_ORDER.indexOf(kind);
  return KIND_ORDER[(index + step + KIND_ORDER.length) % KIND_ORDER.length] ?? kind;
}
