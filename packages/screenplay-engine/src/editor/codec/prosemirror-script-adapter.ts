import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { ScriptBlock, ScriptBlockType } from '../../types';
import { NODE_NAME_TO_BLOCK_TYPE, BLOCK_TYPE_TO_NODE_NAME } from '../screenplay-schema';
import type { ScreenplayNodeName } from '../screenplay-schema';
import { assertDefined } from '@hairuibo/shared-types';
export interface AdapterResult<T> {
  readonly success: boolean;
  readonly data?: T;
  readonly errors?: string[];
}
export interface ContentNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: ContentTextNode[];
}
export interface ContentTextNode {
  type: 'text';
  text: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}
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
export class ProseMirrorScriptAdapter {
  editorToBlocks(editor: Editor, documentId: string): ScriptBlock[] {
    return this.extractAllBlocks(editor.state.doc, documentId);
  }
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
      let attrs: Record<string, unknown> = {};
      if (block.attrsJson) {
        try {
          attrs = JSON.parse(block.attrsJson) as Record<string, unknown>;
        } catch {
          errors.push(`Invalid attrsJson at index ${i} — using defaults`);
        }
      }
      attrs['blockId'] = block.id;
      attrs['text'] = block.text || '';
      if (block.type === 'SCENE_HEADING') {
        attrs['sceneId'] = attrs['sceneId'] ?? block.sceneId ?? null;
        attrs['sceneNumber'] = attrs['sceneNumber'] || '';
      } else if (block.type === 'CHARACTER') {
        attrs['characterId'] = attrs['characterId'] ?? null;
      }
      const nodeJson: ContentNode = { type: nodeName, attrs };
      if (block.text) {
        nodeJson.content = [{ type: 'text', text: block.text }];
      }
      content.push(nodeJson);
    }
    return content;
  }
  blockToProseMirrorNode(block: ScriptBlock, schema: Schema): AdapterResult<ProseMirrorNode> {
    const errors: string[] = [];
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
    let attrs: Record<string, unknown> = {};
    if (block.attrsJson) {
      try {
        attrs = JSON.parse(block.attrsJson) as Record<string, unknown>;
      } catch {
        errors.push(`Invalid attrsJson for block ${block.id}: ${block.attrsJson}`);
        // Continue with empty attrs
      }
    }
    if (!attrs['blockId']) {
      attrs['blockId'] = block.id;
    }
    if (!attrs['text'] && block.text) {
      attrs['text'] = block.text;
    }
    const requiredAttrs = BLOCK_ATTRS_SPEC[block.type];
    for (const attr of requiredAttrs) {
      if (!(attr in attrs)) {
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
    const nodeAttrs = { ...(node.attrs as Record<string, unknown>) };
    const text = node.textContent || (nodeAttrs['text'] as string) || '';
    const attrsForJson: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(nodeAttrs)) {
      if (key !== 'text') {
        attrsForJson[key] = value;
      }
    }
    // eslint-disable-next-line no-useless-assignment
    let marksJson: string | null = null;
    if ('marksJson' in nodeAttrs && nodeAttrs['marksJson']) {
      marksJson = nodeAttrs['marksJson'] as string;
    } else {
      marksJson = this.extractMarksJson(node);
    }
    const blockId = (nodeAttrs['blockId'] as string) || '';
    const sceneId = 'sceneId' in nodeAttrs ? (nodeAttrs['sceneId'] as string | null) : null;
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
  extractBlockAttrs(node: ProseMirrorNode): Record<string, unknown> {
    const nodeName = node.type.name as ScreenplayNodeName;
    const blockType = NODE_NAME_TO_BLOCK_TYPE[nodeName];
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!blockType) {
      return {};
    }
    const nodeAttrs = { ...(node.attrs as Record<string, unknown>) };
    return nodeAttrs;
  }
  findAffectedBlockIds(transaction: Transaction): string[] {
    if (!transaction.docChanged) {
      return [];
    }
    const affectedIds = new Set<string>();
    const oldDoc = transaction.before;
    const newDoc = transaction.doc;
    oldDoc.forEach((node) => {
      const blockId = (node.attrs as Record<string, unknown>)['blockId'] as string | undefined;
      if (blockId) {
        affectedIds.add(blockId);
      }
    });
    newDoc.forEach((node) => {
      const blockId = (node.attrs as Record<string, unknown>)['blockId'] as string | undefined;
      if (blockId) {
        affectedIds.add(blockId);
      }
    });
    return Array.from(affectedIds);
  }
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
export const prosemirrorScriptAdapter = new ProseMirrorScriptAdapter();
