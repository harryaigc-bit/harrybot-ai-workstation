import type { ScriptBlockType } from '../types';
export const SCREENPLAY_SCHEMA_VERSION = 1;
export const SCREENPLAY_BLOCK_GROUP = 'screenplayBlock' as const;
export const DOC_CONTENT_SPEC = 'screenplayBlock+' as const;
export const SCREENPLAY_NODE_NAMES = [
  'sceneHeading',
  'action',
  'character',
  'dialogue',
  'parenthetical',
  'transition',
  'shot',
  'note',
] as const;
export type ScreenplayNodeName = (typeof SCREENPLAY_NODE_NAMES)[number];
export const BLOCK_TYPE_TO_NODE_NAME = {
  SCENE_HEADING: 'sceneHeading',
  ACTION: 'action',
  CHARACTER: 'character',
  DIALOGUE: 'dialogue',
  PARENTHETICAL: 'parenthetical',
  TRANSITION: 'transition',
  SHOT: 'shot',
  NOTE: 'note',
} as const satisfies Record<ScriptBlockType, ScreenplayNodeName>;
export const NODE_NAME_TO_BLOCK_TYPE = {
  sceneHeading: 'SCENE_HEADING',
  action: 'ACTION',
  character: 'CHARACTER',
  dialogue: 'DIALOGUE',
  parenthetical: 'PARENTHETICAL',
  transition: 'TRANSITION',
  shot: 'SHOT',
  note: 'NOTE',
} as const satisfies Record<ScreenplayNodeName, ScriptBlockType>;
