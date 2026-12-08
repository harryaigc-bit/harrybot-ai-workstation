import { createHash } from 'node:crypto';
import type { Editor } from '@tiptap/core';
import type { ScriptBlock, ScriptBlockType, ScriptDocument } from '../../types';
import { SCREENPLAY_SCHEMA_VERSION } from '../screenplay-schema';
import { ProseMirrorScriptAdapter, prosemirrorScriptAdapter } from './prosemirror-script-adapter';
export const SCRIPT_SERIALIZATION_FAILED = 'SCRIPT_SERIALIZATION_FAILED' as const;
export const SCRIPT_DESERIALIZATION_FAILED = 'SCRIPT_DESERIALIZATION_FAILED' as const;
export interface CodecResult<T> {
  readonly success: boolean;
  readonly data?: T;
  readonly errors?: string[];
  readonly warnings?: string[];
}
export interface SerializedDocumentEnvelope {
  readonly schemaVersion: number;
  readonly document: ScriptDocument;
  readonly blocks: ScriptBlock[];
}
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
function deterministicStringify(value: unknown): string {
  return JSON.stringify(sortObjectKeys(value));
}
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
export class ScreenplayDocumentCodec {
  private adapter: ProseMirrorScriptAdapter;
  constructor(adapter?: ProseMirrorScriptAdapter) {
    this.adapter = adapter ?? prosemirrorScriptAdapter;
  }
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
  deserializeBlocks(json: string): ScriptBlock[] {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const parsed = JSON.parse(json);
      if (!Array.isArray(parsed)) {
        throw new Error('Expected JSON array of ScriptBlock objects');
      }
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
  computeChecksum(blocks: ScriptBlock[]): string {
    const canonical = blocks.map(toCanonicalBlock);
    const json = deterministicStringify(canonical);
    return createHash('sha256').update(json, 'utf8').digest('hex');
  }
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
  decodeFromBlocks(
    blocks: ScriptBlock[],
    editor: Editor,
    schemaVersion?: number,
  ): CodecResult<void> {
    const errors: string[] = [];
    const warnings: string[] = [];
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
export const screenplayDocumentCodec = new ScreenplayDocumentCodec();
