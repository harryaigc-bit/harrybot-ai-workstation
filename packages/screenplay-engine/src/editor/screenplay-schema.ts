/**
 * Screenplay Document Schema Definition (M07-06)
 *
 * Defines schema constants and configuration for screenplay documents.
 * Schema: doc → screenplayBlock+
 *
 * The actual ProseMirror Schema is built by Tiptap from the registered
 * node extensions at editor creation time. This module provides:
 * - Schema version constant for serialization compatibility
 * - Node name constants for type-safe references
 * - Schema group name constant
 *
 * All 8 block node types belong to the 'screenplayBlock' group:
 * SceneHeading, Action, Character, Dialogue, Parenthetical,
 * Transition, Shot, Note
 */

import type { ScriptBlockType } from '../types';

/**
 * Current schema version — increment when schema structure changes.
 * Used for serialization compatibility checks.
 */
export const SCREENPLAY_SCHEMA_VERSION = 1;

/**
 * The ProseMirror node group name shared by all screenplay block nodes.
 * The doc node's content spec is: screenplayBlock+
 */
export const SCREENPLAY_BLOCK_GROUP = 'screenplayBlock' as const;

/**
 * Doc content expression: at least one screenplayBlock required.
 */
export const DOC_CONTENT_SPEC = 'screenplayBlock+' as const;

/**
 * Screenplay block node names — must match the `name` property
 * in each Tiptap Node.create() call.
 */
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

/**
 * Mapping from ScriptBlockType enum values to Tiptap node names.
 * Used for codec serialization/deserialization (M07-08).
 */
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

/**
 * Reverse mapping: Tiptap node name → ScriptBlockType.
 */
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
