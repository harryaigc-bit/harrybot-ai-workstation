import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { ScriptBlock } from '../../types';
import { ProseMirrorScriptAdapter, prosemirrorScriptAdapter } from './prosemirror-script-adapter';
import { assertDefined } from '@hairuibo/shared-types';
export type BlockOperation =
  | { readonly type: 'INSERT'; readonly block: ScriptBlock; readonly index: number }
  | { readonly type: 'UPDATE'; readonly blockId: string; readonly changes: Record<string, unknown> }
  | { readonly type: 'DELETE'; readonly blockId: string }
  | { readonly type: 'REORDER'; readonly blockId: string; readonly newIndex: number };
export interface ScriptTransactionResult {
  readonly documentId: string;
  readonly affectedBlockIds: string[];
  readonly operations: BlockOperation[];
  readonly contentVersionDelta: number;
}
export interface AffectedBlockChange {
  blockId: string;
  type: 'insert' | 'update' | 'delete';
  block?: ScriptBlock;
}
export interface TransactionMappingResult {
  readonly changes: AffectedBlockChange[];
  readonly errors?: string[];
}
export class ScriptTransactionMapper {
  private adapter: ProseMirrorScriptAdapter;
  constructor(adapter?: ProseMirrorScriptAdapter) {
    this.adapter = adapter ?? prosemirrorScriptAdapter;
  }
  mapTransaction(transaction: Transaction, documentId: string): ScriptTransactionResult {
    const operations: BlockOperation[] = [];
    const affectedBlockIds: string[] = [];
    if (!transaction.docChanged) {
      return {
        documentId,
        affectedBlockIds: [],
        operations: [],
        contentVersionDelta: 0,
      };
    }
    const oldDoc = transaction.before;
    const newDoc = transaction.doc;
    const oldBlocks = this.extractBlockSnapshot(oldDoc, documentId);
    const oldBlockMap = new Map<string, ScriptBlock>();
    for (const block of oldBlocks) {
      oldBlockMap.set(block.id, block);
    }
    const newBlocks = this.extractBlockSnapshot(newDoc, documentId);
    const newBlockMap = new Map<string, ScriptBlock>();
    for (const block of newBlocks) {
      newBlockMap.set(block.id, block);
    }
    for (const blockId of oldBlockMap.keys()) {
      if (!newBlockMap.has(blockId)) {
        operations.push({ type: 'DELETE', blockId });
        affectedBlockIds.push(blockId);
      }
    }
    let index = 0;
    for (const newBlock of newBlocks) {
      const blockId = newBlock.id;
      if (oldBlockMap.has(blockId)) {
        const oldBlock = assertDefined(
          oldBlockMap.get(blockId),
          'Expected defined value (oldBlockMap.get(blockId)) in script-transaction-mapper.ts',
        );
        if (this.blockChanged(oldBlock, newBlock)) {
          operations.push({
            type: 'UPDATE',
            blockId,
            changes: this.computeChanges(oldBlock, newBlock),
          });
          affectedBlockIds.push(blockId);
        }
        if (oldBlock.index !== index) {
          operations.push({
            type: 'REORDER',
            blockId,
            newIndex: index,
          });
          if (!affectedBlockIds.includes(blockId)) {
            affectedBlockIds.push(blockId);
          }
        }
      } else {
        operations.push({
          type: 'INSERT',
          block: { ...newBlock, index },
          index,
        });
        affectedBlockIds.push(blockId);
      }
      index++;
    }
    const contentVersionDelta = operations.filter(
      (op) => op.type === 'INSERT' || op.type === 'UPDATE' || op.type === 'DELETE',
    ).length;
    return {
      documentId,
      affectedBlockIds,
      operations,
      contentVersionDelta,
    };
  }
  mapReplaceStep(
    oldBlocks: ScriptBlock[],
    newBlocks: ScriptBlock[],
    _documentId: string,
  ): BlockOperation[] {
    const operations: BlockOperation[] = [];
    const oldBlockMap = new Map<string, ScriptBlock>();
    for (const block of oldBlocks) {
      oldBlockMap.set(block.id, block);
    }
    for (const blockId of oldBlockMap.keys()) {
      if (!newBlocks.some((b) => b.id === blockId)) {
        operations.push({ type: 'DELETE', blockId });
      }
    }
    let index = 0;
    for (const newBlock of newBlocks) {
      if (oldBlockMap.has(newBlock.id)) {
        const oldBlock = assertDefined(
          oldBlockMap.get(newBlock.id),
          'Expected defined value (oldBlockMap.get(newBlock.id)) in script-transaction-mapper.ts',
        );
        if (this.blockChanged(oldBlock, newBlock)) {
          operations.push({
            type: 'UPDATE',
            blockId: newBlock.id,
            changes: this.computeChanges(oldBlock, newBlock),
          });
        }
        if (oldBlock.index !== index) {
          operations.push({
            type: 'REORDER',
            blockId: newBlock.id,
            newIndex: index,
          });
        }
      } else {
        operations.push({
          type: 'INSERT',
          block: { ...newBlock, index },
          index,
        });
      }
      index++;
    }
    return operations;
  }
  mapNodeInsertion(
    node: ProseMirrorNode,
    index: number,
    documentId: string,
  ): BlockOperation | null {
    const result = this.adapter.proseMirrorNodeToBlock(node, documentId);
    if (!result.success || !result.data) {
      return null;
    }
    return {
      type: 'INSERT',
      block: { ...result.data, index },
      index,
    };
  }
  mapTransactionLegacy(transaction: Transaction, documentId: string): TransactionMappingResult {
    const result = this.mapTransaction(transaction, documentId);
    const changes: AffectedBlockChange[] = [];
    for (const op of result.operations) {
      switch (op.type) {
        case 'INSERT':
          changes.push({ blockId: op.block.id, type: 'insert', block: op.block });
          break;
        case 'UPDATE':
          changes.push({ blockId: op.blockId, type: 'update' });
          break;
        case 'DELETE':
          changes.push({ blockId: op.blockId, type: 'delete' });
          break;
        case 'REORDER':
          changes.push({ blockId: op.blockId, type: 'update' });
          break;
      }
    }
    return { changes };
  }
  private extractBlockSnapshot(doc: ProseMirrorNode, documentId: string): ScriptBlock[] {
    return this.adapter.extractAllBlocks(doc, documentId);
  }
  private blockChanged(oldBlock: ScriptBlock, newBlock: ScriptBlock): boolean {
    return (
      oldBlock.type !== newBlock.type ||
      oldBlock.text !== newBlock.text ||
      oldBlock.sceneId !== newBlock.sceneId ||
      oldBlock.attrsJson !== newBlock.attrsJson ||
      oldBlock.marksJson !== newBlock.marksJson
    );
  }
  private computeChanges(oldBlock: ScriptBlock, newBlock: ScriptBlock): Record<string, unknown> {
    const changes: Record<string, unknown> = {};
    if (oldBlock.type !== newBlock.type) changes['type'] = newBlock.type;
    if (oldBlock.text !== newBlock.text) changes['text'] = newBlock.text;
    if (oldBlock.sceneId !== newBlock.sceneId) changes['sceneId'] = newBlock.sceneId;
    if (oldBlock.index !== newBlock.index) changes['index'] = newBlock.index;
    if (oldBlock.attrsJson !== newBlock.attrsJson) changes['attrsJson'] = newBlock.attrsJson;
    if (oldBlock.marksJson !== newBlock.marksJson) changes['marksJson'] = newBlock.marksJson;
    if (oldBlock.metadataJson !== newBlock.metadataJson)
      changes['metadataJson'] = newBlock.metadataJson;
    return changes;
  }
}
export const scriptTransactionMapper = new ScriptTransactionMapper();
