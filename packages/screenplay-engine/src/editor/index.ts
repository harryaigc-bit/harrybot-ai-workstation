/**
 * Screenplay Editor — barrel export (M07-05 / M07-06 / M07-07 / M07-08)
 *
 * Public API for the headless Tiptap editor and screenplay node schema.
 */

// ---- Editor Factory ----
export { createScreenplayEditor, SCREENPLAY_NODE_EXTENSIONS } from './screenplay-editor';

// ---- Schema Constants ----
export {
  SCREENPLAY_SCHEMA_VERSION,
  SCREENPLAY_BLOCK_GROUP,
  DOC_CONTENT_SPEC,
  SCREENPLAY_NODE_NAMES,
  BLOCK_TYPE_TO_NODE_NAME,
  NODE_NAME_TO_BLOCK_TYPE,
} from './screenplay-schema';

export type { ScreenplayNodeName } from './screenplay-schema';

// ---- Node Extensions ----
export {
  SceneHeadingNode,
  ActionNode,
  CharacterNode,
  DialogueNode,
  ParentheticalNode,
  TransitionNode,
  ShotNode,
  NoteNode,
} from './nodes';

// ---- Node Attr Types ----
export type {
  SceneHeadingAttrs,
  ActionAttrs,
  CharacterAttrs,
  DialogueAttrs,
  ParentheticalAttrs,
  TransitionAttrs,
  ShotAttrs,
  NoteAttrs,
} from './nodes';

// ---- Transition Policy (M07-07) ----
export { TransitionPolicy, TransitionPolicyExtension } from './transition-policy';
export { transitionPolicy } from './transition-policy';
export type {
  BackspaceBehavior,
  OnSceneHeadingDelete,
  TransitionPolicyOptions,
} from './transition-policy';

// ---- Codec Layer (M07-08) ----
export {
  ScreenplayDocumentCodec,
  screenplayDocumentCodec,
  SCRIPT_SERIALIZATION_FAILED,
  SCRIPT_DESERIALIZATION_FAILED,
} from './codec/screenplay-document-codec';
export type { CodecResult } from './codec/screenplay-document-codec';

export {
  ProseMirrorScriptAdapter,
  prosemirrorScriptAdapter,
} from './codec/prosemirror-script-adapter';
export type { AdapterResult } from './codec/prosemirror-script-adapter';

export {
  ScriptTransactionMapper,
  scriptTransactionMapper,
} from './codec/script-transaction-mapper';
export type {
  AffectedBlockChange,
  TransactionMappingResult,
  ScriptTransactionResult,
  BlockOperation,
} from './codec/script-transaction-mapper';
