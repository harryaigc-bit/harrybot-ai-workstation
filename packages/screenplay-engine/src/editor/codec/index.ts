/**
 * Screenplay Codec Layer — barrel export (M07-08)
 *
 * Provides deterministic serialization/deserialization between
 * ProseMirror/Tiptap ↔ ScriptBlock DTO ↔ JSON.
 */

// ---- ScreenplayDocumentCodec ----
export {
  ScreenplayDocumentCodec,
  screenplayDocumentCodec,
  SCRIPT_SERIALIZATION_FAILED,
  SCRIPT_DESERIALIZATION_FAILED,
} from './screenplay-document-codec';

export type { CodecResult, SerializedDocumentEnvelope } from './screenplay-document-codec';

// ---- ProseMirrorScriptAdapter ----
export { ProseMirrorScriptAdapter, prosemirrorScriptAdapter } from './prosemirror-script-adapter';

export type { AdapterResult, ContentNode, ContentTextNode } from './prosemirror-script-adapter';

// ---- ScriptTransactionMapper ----
export { ScriptTransactionMapper, scriptTransactionMapper } from './script-transaction-mapper';

export type {
  BlockOperation,
  ScriptTransactionResult,
  AffectedBlockChange,
  TransactionMappingResult,
} from './script-transaction-mapper';
