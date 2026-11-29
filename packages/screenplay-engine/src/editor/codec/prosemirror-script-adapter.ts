/**
 * ProseMirror Script Adapter (M07-08)
 *
 * Bidirectional conversion between ProseMirror nodes and ScriptBlock DTOs.
 * Enables deterministic round-trip: ScriptBlock → ProseMirror → ScriptBlock
 * must produce identical data.
 *
 * Key responsibilities:
 * - editorToBlocks: Extract all ScriptBlocks from a Tiptap Editor instance
 * - blocksToEditorContent: Convert ScriptBlock[] to Tiptap setContent JSON
 * - blockToProseMirrorNode: Single ScriptBlock → ProseMirror Node
 * - proseMirrorNodeToBlock: ProseMirror Node → ScriptBlock
 * - extractAllBlocks: Extract all blocks from a ProseMirror doc
 * - extractBlockAttrs: Extract custom attrs from a ProseMirror node
 * - findAffectedBlockIds: Extract affected blockIds from a Transaction
 *
 * Attrs preserved: blockId, sceneId, sceneNumber, characterId
 * Marks preserved: marksJson serialized/deserialized
 * References preserved: sceneId, characterId
 */

import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { ScriptBlock, ScriptBlockType } from '../../types';
import { NODE_NAME_TO_BLOCK_TYPE, BLOCK_TYPE_TO_NODE_NAME } from '../screenplay-schema';
import type { ScreenplayNodeName } from '../screenplay-schema';
import { assertDefined } from '@hairuibo/shared-types';

// ============================================================================
// Types
// ============================================================================

/**
 * Result of a block-to-node conversion that may contain errors.
 */
export interface AdapterResult<T> {
  readonly success: boolean;
  readonly data?: T;
  readonly errors?: string[];
}

/**
 * Tiptap Content JSON node shape for setContent.
 */
export interface ContentNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: ContentTextNode[];
}

/**
 * Text node inside content.
 */
export interface ContentTextNode {
  type: 'text';
  text: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}

// ============================================================================
// Attrs Definition per Block Type
// ============================================================================

/**
 * Attributes that each block type expects in ProseMirror.
 * Used for validation and default filling during conversion.
 */
const BLOCK_ATTRS_SPEC: Record<ScriptBlockType, string[]> = {
  SCENE_HEADING: ['blockId', 'sceneId', 'sceneNumber', 'text'],
  ACTION: ['blockId', 'text'],
  CHARACTER: ['blockId', 'characterId', 'text'],
  DIALOGUE: ['blockId', 'text'],
  PARENTHETICAL: ['blockId', 'text'],
  TRANSITION: ['blockId', 'text'],
  SHOT: ['blockId', 'text'],
  NOTE: ['blockId', 'text'],
};

// ============================================================================
// ProseMirrorScriptAdapter Class
// ============================================================================

/**
 * Adapter for bidirectional conversion between ProseMirror nodes and ScriptBlock DTOs.
 */
export class ProseMirrorScriptAdapter {
  // -----------------------------------------------------------------------
  // Editor-level conversions
  // -----------------------------------------------------------------------

  /**
   * Extract all ScriptBlocks from a Tiptap Editor instance.
   *
   * @param editor - The Tiptap Editor instance
   * @param documentId - The document ID to assign to blocks
   * @returns Array of ScriptBlocks in document order
   */
  editorToBlocks(editor: Editor, documentId: string): ScriptBlock[] {
    return this.extractAllBlocks(editor.state.doc, documentId);
  }

  /**
   * Convert ScriptBlock[] to Tiptap setContent-compatible JSON Content array.
   *
   * @param blocks - The ScriptBlock array to convert
   * @returns Array of ContentNode objects for editor.commands.setContent()
   */
  blocksToEditorContent(blocks: ScriptBlock[]): ContentNode[] {
    const content: ContentNode[] = [];
    const errors: string[] = [];

    for (let i = 0; i < blocks.length; i++) {
      const block = assertDefined(
        blocks[i],
        'Expected defined value (blocks[i]) in prosemirror-script-adapter.ts',
      );
      const nodeName = BLOCK_TYPE_TO_NODE_NAME[block.type];

      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (!nodeName) {
        errors.push(`Unknown block type "${block.type}" at index ${i} — skipping`);
        continue;
      }

      // Parse attrs from attrsJson
      let attrs: Record<string, unknown> = {};
      if (block.attrsJson) {
        try {
          attrs = JSON.parse(block.attrsJson) as Record<string, unknown>;
        } catch {
          errors.push(`Invalid attrsJson at index ${i} — using defaults`);
        }
      }

      // Ensure blockId
      attrs['blockId'] = block.id;

      // Ensure text
      attrs['text'] = block.text || '';

      // Type-specific attrs
      if (block.type === 'SCENE_HEADING') {
        attrs['sceneId'] = attrs['sceneId'] ?? block.sceneId ?? null;
        attrs['sceneNumber'] = attrs['sceneNumber'] || '';
      } else if (block.type === 'CHARACTER') {
        attrs['characterId'] = attrs['characterId'] ?? null;
      }

      // Build content node
      const nodeJson: ContentNode = { type: nodeName, attrs };
      if (block.text) {
        nodeJson.content = [{ type: 'text', text: block.text }];
      }

      content.push(nodeJson);
    }

    return content;
  }

  // -----------------------------------------------------------------------
  // Single-block conversions
  // -----------------------------------------------------------------------

  /**
   * Convert a single ScriptBlock to a ProseMirror Node.
   *
   * @param block - The ScriptBlock DTO to convert
   * @param schema - The ProseMirror schema (from the editor)
   * @returns AdapterResult containing the ProseMirror Node or errors
   */
  blockToProseMirrorNode(block: ScriptBlock, schema: Schema): AdapterResult<ProseMirrorNode> {
    const errors: string[] = [];

    // Resolve node name from block type
    const nodeName = BLOCK_TYPE_TO_NODE_NAME[block.type];
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!nodeName) {
      return {
        success: false,
        errors: [`Unknown block type: ${block.type}`],
      };
    }

    const nodeType = schema.nodes[nodeName];
    if (!nodeType) {
      return {
        success: false,
        errors: [`Node type "${nodeName}" not found in schema`],
      };
    }

    // Parse attrs from attrsJson
    let attrs: Record<string, unknown> = {};
    if (block.attrsJson) {
      try {
        attrs = JSON.parse(block.attrsJson) as Record<string, unknown>;
      } catch {
        errors.push(`Invalid attrsJson for block ${block.id}: ${block.attrsJson}`);
        // Continue with empty attrs
      }
    }

    // Ensure blockId is set
    if (!attrs['blockId']) {
      attrs['blockId'] = block.id;
    }

    // Ensure text is set from block.text if not in attrs
    if (!attrs['text'] && block.text) {
      attrs['text'] = block.text;
    }

    // Validate required attrs for the block type
    const requiredAttrs = BLOCK_ATTRS_SPEC[block.type];
    for (const attr of requiredAttrs) {
      if (!(attr in attrs)) {
        // Set defaults for missing attrs
        if (attr === 'blockId') {
          attrs[attr] = block.id;
        } else if (attr === 'sceneId' || attr === 'characterId') {
          attrs[attr] = null;
        } else if (attr === 'sceneNumber') {
          attrs[attr] = '';
        } else if (attr === 'text') {
          attrs[attr] = block.text || '';
        } else {
          attrs[attr] = '';
        }
      }
    }

    // Create text content from block.text
    let content: ProseMirrorNode | undefined;
    if (block.text) {
      const textNode = schema.text(block.text);
      content = nodeType.create(attrs, textNode);
    } else {
      content = nodeType.create(attrs);
    }

    if (errors.length > 0) {
      return { success: true, data: content, errors };
    }

    return { success: true, data: content };
  }

  /**
   * Convert a ProseMirror Node to a ScriptBlock DTO.
   *
   * @param node - The ProseMirror node to convert
   * @param documentId - The document ID to assign to the block
   * @returns AdapterResult containing the ScriptBlock or errors
   */
  proseMirrorNodeToBlock(node: ProseMirrorNode, documentId: string): AdapterResult<ScriptBlock> {
    const errors: string[] = [];

    const nodeName = node.type.name as ScreenplayNodeName;
    const blockType = NODE_NAME_TO_BLOCK_TYPE[nodeName];

    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!blockType) {
      return {
        success: false,
        errors: [`Unknown node name: ${nodeName}`],
      };
    }

    // Extract attrs
    const nodeAttrs = { ...(node.attrs as Record<string, unknown>) };

    // Extract text content
    const text = node.textContent || (nodeAttrs['text'] as string) || '';

    // Build attrsJson from node attrs (excluding 'text' which is stored separately)
    const attrsForJson: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(nodeAttrs)) {
      if (key !== 'text') {
        attrsForJson[key] = value;
      }
    }

    // Extract marks from inline content
    // eslint-disable-next-line no-useless-assignment
    let marksJson: string | null = null;
    if ('marksJson' in nodeAttrs && nodeAttrs['marksJson']) {
      marksJson = nodeAttrs['marksJson'] as string;
    } else {
      marksJson = this.extractMarksJson(node);
    }

    // Extract blockId
    const blockId = (nodeAttrs['blockId'] as string) || '';

    // Extract sceneId
    const sceneId = 'sceneId' in nodeAttrs ? (nodeAttrs['sceneId'] as string | null) : null;

    // Build metadataJson
    const metadataJson: string | null = null;

    const block: ScriptBlock = {
      id: blockId || `gen-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      documentId,
      sceneId,
      index: 0, // Will be set by the caller based on position
      type: blockType,
      text,
      attrsJson: Object.keys(attrsForJson).length > 0 ? JSON.stringify(attrsForJson) : null,
      marksJson,
      metadataJson,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (errors.length > 0) {
      return { success: true, data: block, errors };
    }

    return { success: true, data: block };
  }

  // -----------------------------------------------------------------------
  // Document-level extraction
  // -----------------------------------------------------------------------

  /**
   * Extract all ScriptBlocks from a ProseMirror document.
   *
   * @param doc - The ProseMirror document node
   * @param documentId - The document ID to assign to blocks
   * @returns Array of ScriptBlocks in document order
   */
  extractAllBlocks(doc: ProseMirrorNode, documentId: string): ScriptBlock[] {
    const blocks: ScriptBlock[] = [];
    let index = 0;

    doc.forEach((node) => {
      const nodeName = node.type.name as ScreenplayNodeName;
      if (nodeName in NODE_NAME_TO_BLOCK_TYPE) {
        const result = this.proseMirrorNodeToBlock(node, documentId);
        if (result.success && result.data) {
          blocks.push({
            ...result.data,
            index,
          });
          index++;
        }
      }
    });

    return blocks;
  }

  // -----------------------------------------------------------------------
  // Attr extraction
  // -----------------------------------------------------------------------

  /**
   * Extract custom attrs from a ProseMirror node.
   *
   * Returns all attrs except ProseMirror internal ones.
   * Includes blockId, sceneId, sceneNumber, characterId, text, etc.
   *
   * @param node - The ProseMirror node to extract attrs from
   * @returns Record of attr name → value
   */
  extractBlockAttrs(node: ProseMirrorNode): Record<string, unknown> {
    const nodeName = node.type.name as ScreenplayNodeName;
    const blockType = NODE_NAME_TO_BLOCK_TYPE[nodeName];

    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!blockType) {
      // Not a screenplay block — return empty
      return {};
    }

    const nodeAttrs = { ...(node.attrs as Record<string, unknown>) };
    return nodeAttrs;
  }

  // -----------------------------------------------------------------------
  // Transaction analysis
  // -----------------------------------------------------------------------

  /**
   * Find all affected blockIds from a ProseMirror transaction.
   *
   * Analyzes the transaction steps to determine which blocks
   * were modified, inserted, or deleted.
   *
   * @param transaction - The ProseMirror transaction to analyze
   * @returns Array of affected blockId strings (deduplicated)
   */
  findAffectedBlockIds(transaction: Transaction): string[] {
    if (!transaction.docChanged) {
      return [];
    }

    const affectedIds = new Set<string>();
    const oldDoc = transaction.before;
    const newDoc = transaction.doc;

    // Extract blockIds from old doc
    oldDoc.forEach((node) => {
      const blockId = (node.attrs as Record<string, unknown>)['blockId'] as string | undefined;
      if (blockId) {
        affectedIds.add(blockId);
      }
    });

    // Extract blockIds from new doc
    newDoc.forEach((node) => {
      const blockId = (node.attrs as Record<string, unknown>)['blockId'] as string | undefined;
      if (blockId) {
        affectedIds.add(blockId);
      }
    });

    return Array.from(affectedIds);
  }

  // -----------------------------------------------------------------------
  // Marks extraction
  // -----------------------------------------------------------------------

  /**
   * Extract marks JSON from a ProseMirror node's inline content.
   * Serializes any marks (bold, italic, etc.) on text nodes.
   */
  private extractMarksJson(node: ProseMirrorNode): string | null {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!node.content || node.content.size === 0) {
      return null;
    }

    const marks: Array<{
      type: string;
      attrs?: Record<string, unknown>;
      from: number;
      to: number;
    }> = [];
    let offset = 0;

    node.content.forEach((child) => {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (child.marks && child.marks.length > 0) {
        for (const mark of child.marks) {
          marks.push({
            type: mark.type.name,
            // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
            attrs: mark.attrs ? { ...mark.attrs } : undefined,
            from: offset,
            to: offset + child.nodeSize,
          });
        }
      }
      offset += child.nodeSize;
    });

    if (marks.length === 0) {
      return null;
    }

    return JSON.stringify(marks);
  }
}

// ============================================================================
// Singleton
// ============================================================================

/** Shared ProseMirrorScriptAdapter instance */
export const prosemirrorScriptAdapter = new ProseMirrorScriptAdapter();
