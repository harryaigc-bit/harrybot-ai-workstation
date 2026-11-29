/**
 * Script Transaction Mapper (M07-08)
 *
 * Maps ProseMirror transactions to normalized Script operations.
 * Enables incremental sync: when the editor changes, we can
 * determine exactly which blocks were inserted, updated, or deleted.
 *
 * Key responsibilities:
 * - mapTransaction: Convert a ProseMirror Transaction to ScriptTransactionResult
 * - mapReplaceStep: Map a replace step to BlockOperation[]
 * - mapNodeInsertion: Map a node insertion to a BlockOperation
 *
 * Operation types:
 * - INSERT: A new block was added
 * - UPDATE: An existing block was modified
 * - DELETE: A block was removed
 * - REORDER: A block changed position
 */

import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { ScriptBlock } from '../../types';
import { ProseMirrorScriptAdapter, prosemirrorScriptAdapter } from './prosemirror-script-adapter';
import { assertDefined } from '@hairuibo/shared-types';

// ============================================================================
// Types
// ============================================================================

/**
 * Normalized block operation from a ProseMirror transaction.
 */
export type BlockOperation =
  | { readonly type: 'INSERT'; readonly block: ScriptBlock; readonly index: number }
  | { readonly type: 'UPDATE'; readonly blockId: string; readonly changes: Record<string, unknown> }
  | { readonly type: 'DELETE'; readonly blockId: string }
  | { readonly type: 'REORDER'; readonly blockId: string; readonly newIndex: number };

/**
 * Result of mapping a ProseMirror transaction to Script operations.
 */
export interface ScriptTransactionResult {
  /** The document ID this transaction applies to */
  readonly documentId: string;
  /** Block IDs affected by this transaction */
  readonly affectedBlockIds: string[];
  /** Normalized block operations */
  readonly operations: BlockOperation[];
  /** Content version delta (increment for each change) */
  readonly contentVersionDelta: number;
}

/**
 * Describes a change to a specific block in a transaction.
 * @deprecated Use BlockOperation instead for new code.
 */
export interface AffectedBlockChange {
  /** The block ID that was affected */
  blockId: string;
  /** The type of change */
  type: 'insert' | 'update' | 'delete';
  /** The block data (present for insert and update, absent for delete) */
  block?: ScriptBlock;
}

/**
 * Result of mapping a transaction.
 * @deprecated Use ScriptTransactionResult instead for new code.
 */
export interface TransactionMappingResult {
  readonly changes: AffectedBlockChange[];
  readonly errors?: string[];
}

// ============================================================================
// ScriptTransactionMapper Class
// ============================================================================

/**
 * Maps ProseMirror transactions to normalized Script operations.
 */
export class ScriptTransactionMapper {
  private adapter: ProseMirrorScriptAdapter;

  constructor(adapter?: ProseMirrorScriptAdapter) {
    this.adapter = adapter ?? prosemirrorScriptAdapter;
  }

  /**
   * Map a ProseMirror transaction to a ScriptTransactionResult.
   *
   * This analyzes the transaction's before/after documents to determine
   * which blocks were inserted, updated, deleted, or reordered.
   *
   * @param transaction - The ProseMirror transaction to map
   * @param documentId - The document ID for created ScriptBlocks
   * @returns ScriptTransactionResult with normalized operations
   */
  mapTransaction(transaction: Transaction, documentId: string): ScriptTransactionResult {
    const operations: BlockOperation[] = [];
    const affectedBlockIds: string[] = [];

    // If the transaction didn't change the doc, return empty
    if (!transaction.docChanged) {
      return {
        documentId,
        affectedBlockIds: [],
        operations: [],
        contentVersionDelta: 0,
      };
    }

    // Compare the pre-transaction and post-transaction documents
    const oldDoc = transaction.before;
    const newDoc = transaction.doc;

    // Extract old blocks
    const oldBlocks = this.extractBlockSnapshot(oldDoc, documentId);
    const oldBlockMap = new Map<string, ScriptBlock>();
    for (const block of oldBlocks) {
      oldBlockMap.set(block.id, block);
    }

    // Extract new blocks
    const newBlocks = this.extractBlockSnapshot(newDoc, documentId);
    const newBlockMap = new Map<string, ScriptBlock>();
    for (const block of newBlocks) {
      newBlockMap.set(block.id, block);
    }

    // Detect deletes: blocks in old but not in new
    for (const blockId of oldBlockMap.keys()) {
      if (!newBlockMap.has(blockId)) {
        operations.push({ type: 'DELETE', blockId });
        affectedBlockIds.push(blockId);
      }
    }

    // Detect inserts, updates, and reorders
    let index = 0;
    for (const newBlock of newBlocks) {
      const blockId = newBlock.id;

      if (oldBlockMap.has(blockId)) {
        // Block existed before — check if it changed
        const oldBlock = assertDefined(
          oldBlockMap.get(blockId),
          'Expected defined value (oldBlockMap.get(blockId)) in script-transaction-mapper.ts',
        );

        // Check for content changes
        if (this.blockChanged(oldBlock, newBlock)) {
          operations.push({
            type: 'UPDATE',
            blockId,
            changes: this.computeChanges(oldBlock, newBlock),
          });
          affectedBlockIds.push(blockId);
        }

        // Check for position changes (reorder)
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
        // New block — insert
        operations.push({
          type: 'INSERT',
          block: { ...newBlock, index },
          index,
        });
        affectedBlockIds.push(blockId);
      }
      index++;
    }

    // Content version delta = number of operations that change content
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

  /**
   * Map a replace step to BlockOperation[].
   *
   * This is a lower-level API for step-by-step analysis.
   * Typically, mapTransaction is preferred for whole-transaction analysis.
   *
   * @param oldBlocks - Blocks before the replace
   * @param newBlocks - Blocks after the replace
   * @param documentId - The document ID
   * @returns Array of BlockOperations
   */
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

    // Detect deletes
    for (const blockId of oldBlockMap.keys()) {
      if (!newBlocks.some((b) => b.id === blockId)) {
        operations.push({ type: 'DELETE', blockId });
      }
    }

    // Detect inserts and updates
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

  /**
   * Map a node insertion to a BlockOperation.
   *
   * @param node - The ProseMirror node being inserted
   * @param index - The position/index where the node is inserted
   * @param documentId - The document ID
   * @returns INSERT BlockOperation or null if the node is not a screenplay block
   */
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

  // -----------------------------------------------------------------------
  // Legacy API (backward compat)
  // -----------------------------------------------------------------------

  /**
   * Map a ProseMirror transaction to AffectedBlockChange[].
   *
   * @deprecated Use mapTransaction() instead, which returns ScriptTransactionResult.
   */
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
          // Reorder is a type of update in the legacy API
          changes.push({ blockId: op.blockId, type: 'update' });
          break;
      }
    }

    return { changes };
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  /**
   * Extract a snapshot of blocks from a ProseMirror document.
   */
  private extractBlockSnapshot(doc: ProseMirrorNode, documentId: string): ScriptBlock[] {
    return this.adapter.extractAllBlocks(doc, documentId);
  }

  /**
   * Check if a block has changed between two versions.
   */
  private blockChanged(oldBlock: ScriptBlock, newBlock: ScriptBlock): boolean {
    return (
      oldBlock.type !== newBlock.type ||
      oldBlock.text !== newBlock.text ||
      oldBlock.sceneId !== newBlock.sceneId ||
      oldBlock.attrsJson !== newBlock.attrsJson ||
      oldBlock.marksJson !== newBlock.marksJson
    );
  }

  /**
   * Compute the changes between two block versions.
   */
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

// ============================================================================
// Singleton
// ============================================================================

/** Shared ScriptTransactionMapper instance */
export const scriptTransactionMapper = new ScriptTransactionMapper();
