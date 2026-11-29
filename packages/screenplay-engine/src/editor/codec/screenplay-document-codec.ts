/**
 * Screenplay Document Codec (M07-08)
 *
 * High-level codec for encoding/decoding screenplay documents
 * between ScriptBlock DTO arrays and deterministic JSON.
 *
 * Key responsibilities:
 * - serializeBlocks: ScriptBlock[] → deterministic JSON string (sorted keys)
 * - deserializeBlocks: JSON string → ScriptBlock[]
 * - serializeDocument: ScriptDocument + ScriptBlock[] → JSON
 * - deserializeDocument: JSON → { document, blocks }
 * - computeChecksum: Deterministic SHA-256 checksum for block arrays
 * - encodeToBlocks: Extract blocks from Tiptap Editor
 * - decodeFromBlocks: Load blocks into Tiptap Editor
 *
 * Guarantees:
 * - Deterministic round-trip: serialize → deserialize → serialize = same string
 * - All 8 block types supported
 * - JSON keys sorted alphabetically for determinism
 * - SHA-256 checksum for integrity verification
 * - Unknown schemaVersion handled gracefully (forward compat)
 * - Malformed JSON throws SCRIPT_DESERIALIZATION_FAILED
 * - No React or UI dependencies
 */

import { createHash } from 'node:crypto';
import type { Editor } from '@tiptap/core';
import type { ScriptBlock, ScriptBlockType, ScriptDocument } from '../../types';
import { SCREENPLAY_SCHEMA_VERSION } from '../screenplay-schema';
import { ProseMirrorScriptAdapter, prosemirrorScriptAdapter } from './prosemirror-script-adapter';

// ============================================================================
// Error Codes (M07-24 will unify into @hairuibo/error-codes)
// ============================================================================

/** Serialization failed — blocks could not be serialized */
export const SCRIPT_SERIALIZATION_FAILED = 'SCRIPT_SERIALIZATION_FAILED' as const;

/** Deserialization failed — JSON could not be parsed or is invalid */
export const SCRIPT_DESERIALIZATION_FAILED = 'SCRIPT_DESERIALIZATION_FAILED' as const;

// ============================================================================
// Types
// ============================================================================

/**
 * Result of a codec operation.
 */
export interface CodecResult<T> {
  readonly success: boolean;
  readonly data?: T;
  readonly errors?: string[];
  readonly warnings?: string[];
}

/**
 * Serialized document envelope — wraps ScriptDocument + ScriptBlock[].
 */
export interface SerializedDocumentEnvelope {
  readonly schemaVersion: number;
  readonly document: ScriptDocument;
  readonly blocks: ScriptBlock[];
}

// ============================================================================
// Deterministic JSON Helpers
// ============================================================================

/**
 * Recursively sort object keys alphabetically for deterministic JSON output.
 */
function sortObjectKeys<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys) as T;
  }
  if (typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortObjectKeys((value as Record<string, unknown>)[key]);
    }
    return sorted as T;
  }
  return value;
}

/**
 * JSON.stringify with sorted keys for deterministic output.
 */
function deterministicStringify(value: unknown): string {
  return JSON.stringify(sortObjectKeys(value));
}

// ============================================================================
// Canonical Block Representation (for checksum)
// ============================================================================

/**
 * Canonical representation of a ScriptBlock for checksum computation.
 * Only includes data fields that affect content identity —
 * excludes timestamps which are not content-significant.
 */
interface CanonicalBlock {
  readonly id: string;
  readonly documentId: string;
  readonly sceneId: string | null;
  readonly index: number;
  readonly type: ScriptBlockType;
  readonly text: string;
  readonly attrsJson: string | null;
  readonly marksJson: string | null;
}

function toCanonicalBlock(block: ScriptBlock): CanonicalBlock {
  return {
    id: block.id,
    documentId: block.documentId,
    sceneId: block.sceneId,
    index: block.index,
    type: block.type,
    text: block.text,
    attrsJson: block.attrsJson,
    marksJson: block.marksJson,
  };
}

// ============================================================================
// ScreenplayDocumentCodec Class
// ============================================================================

/**
 * Codec for encoding/decoding screenplay documents between
 * ScriptBlock DTO arrays and deterministic JSON.
 *
 * Also provides Tiptap Editor ↔ ScriptBlock conversion via
 * the ProseMirrorScriptAdapter.
 */
export class ScreenplayDocumentCodec {
  private adapter: ProseMirrorScriptAdapter;

  constructor(adapter?: ProseMirrorScriptAdapter) {
    this.adapter = adapter ?? prosemirrorScriptAdapter;
  }

  // -----------------------------------------------------------------------
  // JSON Serialization / Deserialization (deterministic)
  // -----------------------------------------------------------------------

  /**
   * Serialize ScriptBlock[] to a deterministic JSON string.
   *
   * Keys are sorted alphabetically to ensure the same input
   * always produces the same output string.
   *
   * @param blocks - The ScriptBlock array to serialize
   * @returns Deterministic JSON string
   * @throws Error with SCRIPT_SERIALIZATION_FAILED if serialization fails
   */
  serializeBlocks(blocks: ScriptBlock[]): string {
    try {
      return deterministicStringify(blocks);
    } catch (err) {
      throw new Error(
        `${SCRIPT_SERIALIZATION_FAILED}: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }
  }

  /**
   *
   * Deserialize a JSON string into ScriptBlock[].
   *
   * @param json - The JSON string to deserialize
   * @returns ScriptBlock array
   * @throws Error with SCRIPT_DESERIALIZATION_FAILED if JSON is malformed or invalid
   */
  deserializeBlocks(json: string): ScriptBlock[] {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const parsed = JSON.parse(json);
      if (!Array.isArray(parsed)) {
        throw new Error('Expected JSON array of ScriptBlock objects');
      }
      // Basic validation — ensure each item has required fields
      for (let i = 0; i < parsed.length; i++) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const item = parsed[i];
        if (!item || typeof item !== 'object') {
          throw new Error(`Item at index ${i} is not an object`);
        }
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        if (typeof item.type !== 'string') {
          throw new Error(`Item at index ${i} missing required "type" field`);
        }
      }
      return parsed as ScriptBlock[];
    } catch (err) {
      if (err instanceof Error && err.message.startsWith(SCRIPT_DESERIALIZATION_FAILED)) {
        throw err;
      }
      throw new Error(
        `${SCRIPT_DESERIALIZATION_FAILED}: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }
  }

  /**
   * Serialize a ScriptDocument + ScriptBlock[] into a deterministic JSON string.
   *
   * @param document - The ScriptDocument metadata
   * @param blocks - The ScriptBlock array
   * @returns Deterministic JSON string
   * @throws Error with SCRIPT_SERIALIZATION_FAILED if serialization fails
   */
  serializeDocument(document: ScriptDocument, blocks: ScriptBlock[]): string {
    try {
      const envelope: SerializedDocumentEnvelope = {
        schemaVersion: SCREENPLAY_SCHEMA_VERSION,
        document,
        blocks,
      };
      return deterministicStringify(envelope);
    } catch (err) {
      throw new Error(
        `${SCRIPT_SERIALIZATION_FAILED}: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }
  }

  /**
   *
   * Deserialize a JSON string into a ScriptDocument + ScriptBlock[].
   *
   * Handles unknown schemaVersion gracefully:
   * - Newer versions: warning, data preserved
   * - Older versions: warning, data preserved
   *
   * @param json - The JSON string to deserialize
   * @returns Object with document, blocks, and optional warnings
   * @throws Error with SCRIPT_DESERIALIZATION_FAILED if JSON is malformed
   */
  deserializeDocument(json: string): {
    document: ScriptDocument;
    blocks: ScriptBlock[];
    warnings?: string[];
  } {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const parsed = JSON.parse(json);

      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Expected JSON object with document and blocks');
      }

      const envelope = parsed as SerializedDocumentEnvelope;

      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (!envelope.document || typeof envelope.document !== 'object') {
        throw new Error('Missing "document" field in envelope');
      }

      if (!Array.isArray(envelope.blocks)) {
        throw new Error('Missing "blocks" array in envelope');
      }

      const warnings: string[] = [];

      // Handle schema version compatibility
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      const envelopeSchemaVersion = envelope.schemaVersion ?? 0;
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      const docSchemaVersion = envelope.document?.schemaVersion ?? 0;
      const effectiveSchemaVersion = Math.max(envelopeSchemaVersion, docSchemaVersion);

      if (effectiveSchemaVersion > SCREENPLAY_SCHEMA_VERSION) {
        warnings.push(
          `Schema version ${effectiveSchemaVersion} is newer than supported ${SCREENPLAY_SCHEMA_VERSION}. ` +
            `Some features may not be preserved.`,
        );
      } else if (effectiveSchemaVersion < SCREENPLAY_SCHEMA_VERSION && effectiveSchemaVersion > 0) {
        warnings.push(
          `Schema version ${effectiveSchemaVersion} is older than current ${SCREENPLAY_SCHEMA_VERSION}. ` +
            `Data will be migrated automatically.`,
        );
      }

      return {
        document: envelope.document,
        blocks: envelope.blocks,
        warnings: warnings.length > 0 ? warnings : undefined,
      };
    } catch (err) {
      if (err instanceof Error && err.message.startsWith(SCRIPT_DESERIALIZATION_FAILED)) {
        throw err;
      }
      throw new Error(
        `${SCRIPT_DESERIALIZATION_FAILED}: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }
  }

  // -----------------------------------------------------------------------
  // Checksum
  // -----------------------------------------------------------------------

  /**
   * Compute a deterministic SHA-256 checksum for a block array.
   *
   * Uses a canonical JSON serialization of the blocks (sorted keys,
   * timestamps excluded) to ensure the same content always produces
   * the same checksum.
   *
   * @param blocks - The ScriptBlock array to checksum
   * @returns SHA-256 hex digest string
   */
  computeChecksum(blocks: ScriptBlock[]): string {
    const canonical = blocks.map(toCanonicalBlock);
    const json = deterministicStringify(canonical);
    return createHash('sha256').update(json, 'utf8').digest('hex');
  }

  // -----------------------------------------------------------------------
  // Tiptap Editor ↔ ScriptBlock Conversion
  // -----------------------------------------------------------------------

  /**
   * Encode all blocks from a Tiptap Editor into ScriptBlock DTOs.
   *
   * @param editor - The Tiptap Editor instance
   * @param documentId - The document ID to assign to blocks
   * @returns CodecResult containing the ScriptBlock array
   */
  encodeToBlocks(editor: Editor, documentId: string): CodecResult<ScriptBlock[]> {
    const errors: string[] = [];
    const warnings: string[] = [];

    try {
      const doc = editor.state.doc;
      const blocks = this.adapter.extractAllBlocks(doc, documentId);

      if (blocks.length === 0) {
        warnings.push('Document is empty — no blocks extracted');
      }

      return {
        success: true,
        data: blocks,
        errors: errors.length > 0 ? errors : undefined,
        warnings: warnings.length > 0 ? warnings : undefined,
      };
    } catch (err) {
      return {
        success: false,
        errors: [`Failed to encode document: ${err instanceof Error ? err.message : String(err)}`],
      };
    }
  }

  /**
   * Decode ScriptBlock DTOs and load them into a Tiptap Editor.
   *
   * @param blocks - The ScriptBlock DTOs to load
   * @param editor - The Tiptap Editor instance to load into
   * @param schemaVersion - Optional schema version for compatibility checks
   * @returns CodecResult indicating success or errors
   */
  decodeFromBlocks(
    blocks: ScriptBlock[],
    editor: Editor,
    schemaVersion?: number,
  ): CodecResult<void> {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Check schema version compatibility
    if (schemaVersion !== undefined && schemaVersion !== SCREENPLAY_SCHEMA_VERSION) {
      if (schemaVersion > SCREENPLAY_SCHEMA_VERSION) {
        warnings.push(
          `Schema version ${schemaVersion} is newer than supported ${SCREENPLAY_SCHEMA_VERSION}. ` +
            `Some features may not be preserved.`,
        );
      } else {
        warnings.push(
          `Schema version ${schemaVersion} is older than current ${SCREENPLAY_SCHEMA_VERSION}. ` +
            `Data will be migrated automatically.`,
        );
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!blocks || blocks.length === 0) {
      // Empty document — set minimal content
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'sceneHeading',
            attrs: { blockId: '', sceneId: null, sceneNumber: '', text: '' },
          },
        ],
      });
      warnings.push('No blocks provided — initialized empty document');
      return {
        success: true,
        warnings: warnings.length > 0 ? warnings : undefined,
      };
    }

    try {
      const content = this.adapter.blocksToEditorContent(blocks);

      if (content.length === 0) {
        // All blocks were invalid — set minimal content
        editor.commands.setContent({
          type: 'doc',
          content: [
            {
              type: 'sceneHeading',
              attrs: { blockId: '', sceneId: null, sceneNumber: '', text: '' },
            },
          ],
        });
        errors.push('All blocks were invalid — initialized empty document');
        return {
          success: false,
          errors,
        };
      }

      editor.commands.setContent({
        type: 'doc',
        content,
      });

      return {
        success: true,
        errors: errors.length > 0 ? errors : undefined,
        warnings: warnings.length > 0 ? warnings : undefined,
      };
    } catch (err) {
      return {
        success: false,
        errors: [`Failed to decode blocks: ${err instanceof Error ? err.message : String(err)}`],
      };
    }
  }
}

// ============================================================================
// Singleton
// ============================================================================

/** Shared ScreenplayDocumentCodec instance */
export const screenplayDocumentCodec = new ScreenplayDocumentCodec();
