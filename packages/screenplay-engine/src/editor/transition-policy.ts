/**
 * Transition Policy (M07-07)
 *
 * Pure-logic transition policy for screenplay block navigation.
 * Defines Enter, Tab/Shift+Tab, and Backspace behavior per block type.
 *
 * This module provides:
 * - TransitionPolicy class: pure logic, no Tiptap Editor dependency
 * - TransitionPolicyExtension: Tiptap Extension that wires keyboard shortcuts
 *
 * Design principles:
 * - Deterministic state machine for Enter key transitions
 * - Tab/Shift+Tab cycle through allowed transition targets
 * - Backspace on empty blocks falls back to a safe predecessor type
 * - SceneHeading deletion guarded by scene-binding callback
 * - No orphan ScriptReference production
 */

import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';

import { NODE_NAME_TO_BLOCK_TYPE, BLOCK_TYPE_TO_NODE_NAME } from './screenplay-schema';
import type { ScreenplayNodeName } from './screenplay-schema';
import type { ScriptBlockType } from '../types';
import { assertDefined } from '@hairuibo/shared-types';

// ============================================================================
// Types
// ============================================================================

/**
 * Backspace behavior descriptor returned by getBackspaceBehavior().
 */
export interface BackspaceBehavior {
  /** What action to take */
  action: 'delete' | 'fallback' | 'block' | 'confirm';
  /** Target block type for fallback, or new type after delete */
  fallbackType?: ScriptBlockType;
  /** Reason for the behavior (for UI feedback) */
  reason: string;
}

/**
 * Callback invoked before deleting a SceneHeading that has a scene binding.
 * Returns true to allow deletion, false to block it.
 */
export type OnSceneHeadingDelete = (blockId: string, sceneId: string) => boolean;

/**
 * Options for the TransitionPolicyExtension.
 */
export interface TransitionPolicyOptions {
  /** Callback for SceneHeading deletion with scene binding */
  onSceneHeadingDelete?: OnSceneHeadingDelete;
}

// ============================================================================
// Enter Transition Map
// ============================================================================

/**
 * Enter key transition map: current block type → next block type.
 *
 * SceneHeading → Action
 * Action → Action
 * Character → Dialogue
 * Parenthetical → Dialogue
 * Dialogue → Dialogue
 * Transition → SceneHeading
 * Shot → Action
 * Note → Note (if non-empty) / Action (if empty)
 */
const ENTER_TRANSITION_MAP: Record<ScriptBlockType, ScriptBlockType> = {
  SCENE_HEADING: 'ACTION',
  ACTION: 'ACTION',
  CHARACTER: 'DIALOGUE',
  DIALOGUE: 'DIALOGUE',
  PARENTHETICAL: 'DIALOGUE',
  TRANSITION: 'SCENE_HEADING',
  SHOT: 'ACTION',
  NOTE: 'NOTE', // Special case: if empty, falls back to ACTION
};

// ============================================================================
// Tab Transition Cycles
// ============================================================================

/**
 * Allowed transition targets for Tab/Shift+Tab cycling per block type.
 * Tab cycles forward, Shift+Tab cycles backward through the list.
 */
const TAB_TRANSITION_CYCLES: Record<ScriptBlockType, ScriptBlockType[]> = {
  SCENE_HEADING: ['SCENE_HEADING', 'ACTION', 'CHARACTER', 'TRANSITION'],
  ACTION: ['ACTION', 'CHARACTER', 'SHOT', 'SCENE_HEADING'],
  CHARACTER: ['CHARACTER', 'PARENTHETICAL', 'DIALOGUE', 'ACTION'],
  DIALOGUE: ['DIALOGUE', 'PARENTHETICAL', 'CHARACTER', 'ACTION'],
  PARENTHETICAL: ['CHARACTER', 'PARENTHETICAL', 'DIALOGUE', 'ACTION'],
  TRANSITION: ['TRANSITION', 'SCENE_HEADING', 'ACTION'],
  SHOT: ['SHOT', 'ACTION', 'SCENE_HEADING'],
  NOTE: ['NOTE', 'ACTION'],
};

// ============================================================================
// Backspace Fallback Map
// ============================================================================

/**
 * Safe fallback type when Backspace is pressed on an empty block.
 * This is the type the block should convert to (or what replaces it).
 */
const BACKSPACE_FALLBACK_MAP: Record<ScriptBlockType, ScriptBlockType> = {
  SCENE_HEADING: 'ACTION', // SceneHeading → Action (requires scene binding check)
  ACTION: 'ACTION', // Action stays Action (or merges with previous)
  CHARACTER: 'ACTION', // Character → Action
  DIALOGUE: 'ACTION', // Dialogue → Action
  PARENTHETICAL: 'CHARACTER', // Parenthetical → Character
  TRANSITION: 'ACTION', // Transition → Action
  SHOT: 'ACTION', // Shot → Action
  NOTE: 'ACTION', // Note → Action
};

// ============================================================================
// TransitionPolicy Class
// ============================================================================

/**
 * Pure-logic transition policy for screenplay block navigation.
 * No dependency on Tiptap Editor instance.
 */
export class TransitionPolicy {
  /**
   * Get the block type to transition to when Enter is pressed.
   *
   * @param currentType - Current block type
   * @param isCurrentEmpty - Whether the current block is empty (affects Note behavior)
   * @returns The next block type after Enter
   */
  getEnterTransition(currentType: ScriptBlockType, isCurrentEmpty?: boolean): ScriptBlockType {
    if (currentType === 'NOTE' && isCurrentEmpty) {
      // Empty Note on Enter → Action
      return 'ACTION';
    }
    return ENTER_TRANSITION_MAP[currentType];
  }

  /**
   * Get the block type to transition to when Tab/Shift+Tab is pressed.
   *
   * @param currentType - Current block type
   * @param direction - 'forward' for Tab, 'backward' for Shift+Tab
   * @returns The cycled block type
   */
  getTabTransition(
    currentType: ScriptBlockType,
    direction: 'forward' | 'backward',
  ): ScriptBlockType {
    const cycle = TAB_TRANSITION_CYCLES[currentType];
    const currentIndex = cycle.indexOf(currentType);
    if (currentIndex === -1) {
      // Should not happen, but fallback to current type
      return currentType;
    }

    if (direction === 'forward') {
      const nextIndex = (currentIndex + 1) % cycle.length;
      return assertDefined(
        cycle[nextIndex],
        'Expected defined value (cycle[nextIndex]) in transition-policy.ts',
      );
    } else {
      const prevIndex = (currentIndex - 1 + cycle.length) % cycle.length;
      return assertDefined(
        cycle[prevIndex],
        'Expected defined value (cycle[prevIndex]) in transition-policy.ts',
      );
    }
  }

  /**
   * Get the backspace behavior for a block.
   *
   * @param currentType - Current block type
   * @param isEmpty - Whether the block is empty
   * @param hasSceneBinding - Whether the block has a scene binding (SceneHeading only)
   * @returns BackspaceBehavior describing what to do
   */
  getBackspaceBehavior(
    currentType: ScriptBlockType,
    isEmpty: boolean,
    hasSceneBinding: boolean = false,
  ): BackspaceBehavior {
    // Non-empty block: normal delete behavior
    if (!isEmpty) {
      return {
        action: 'delete',
        reason: 'Block has content; perform normal backspace deletion',
      };
    }

    // Empty block handling
    if (currentType === 'SCENE_HEADING') {
      if (hasSceneBinding) {
        return {
          action: 'confirm',
          reason: 'SceneHeading has scene binding; requires confirmation before deletion',
        };
      }
      return {
        action: 'fallback',
        fallbackType: BACKSPACE_FALLBACK_MAP[currentType],
        reason: 'Empty SceneHeading without scene binding; falls back to Action',
      };
    }

    // For the first/only block in the document, we should block deletion
    // (this is handled at the editor level, but we provide the hint)
    if (currentType === 'ACTION') {
      return {
        action: 'fallback',
        fallbackType: 'ACTION',
        reason: 'Empty Action block; merge with previous or remain as Action',
      };
    }

    return {
      action: 'fallback',
      fallbackType: BACKSPACE_FALLBACK_MAP[currentType],
      reason: `Empty ${currentType} block; falls back to ${BACKSPACE_FALLBACK_MAP[currentType]}`,
    };
  }

  /**
   * Get the list of allowed transition targets for a given block type.
   *
   * @param currentType - Current block type
   * @returns Array of allowed transition target types
   */
  getAllowedTransitions(currentType: ScriptBlockType): ScriptBlockType[] {
    return [...TAB_TRANSITION_CYCLES[currentType]];
  }

  /**
   * Check if a transition from one type to another is allowed.
   *
   * @param fromType - Source block type
   * @param toType - Target block type
   * @returns True if the transition is allowed
   */
  isTransitionAllowed(fromType: ScriptBlockType, toType: ScriptBlockType): boolean {
    return TAB_TRANSITION_CYCLES[fromType].includes(toType);
  }

  /**
   * Get the node name for a given block type.
   */
  getNodeName(blockType: ScriptBlockType): ScreenplayNodeName {
    return BLOCK_TYPE_TO_NODE_NAME[blockType];
  }

  /**
   * Get the block type for a given node name.
   */
  getBlockType(nodeName: ScreenplayNodeName): ScriptBlockType {
    return NODE_NAME_TO_BLOCK_TYPE[nodeName];
  }
}

// ============================================================================
// Singleton instance
// ============================================================================

/** Shared TransitionPolicy instance */
export const transitionPolicy = new TransitionPolicy();

// ============================================================================
// Tiptap Extension
// ============================================================================

/**
 * Tiptap Extension that integrates TransitionPolicy keyboard shortcuts
 * into the screenplay editor.
 *
 * Handles:
 * - Enter: create new block of the transition-target type
 * - Tab: cycle forward through allowed transitions
 * - Shift+Tab: cycle backward through allowed transitions
 * - Backspace: safe fallback with scene-binding guard
 */
export const TransitionPolicyExtension = Extension.create<TransitionPolicyOptions>({
  name: 'transitionPolicy',

  addOptions() {
    return {
      onSceneHeadingDelete: undefined as OnSceneHeadingDelete | undefined,
    };
  },

  addKeyboardShortcuts() {
    const policy = transitionPolicy;

    return {
      // Enter key: insert new block after current with transition type
      'Enter': ({ editor }) => {
        return handleEnter(editor, policy);
      },

      // Tab key: cycle forward through allowed transitions
      'Tab': ({ editor }) => {
        return handleTab(editor, policy, 'forward');
      },

      // Shift+Tab: cycle backward through allowed transitions
      'Shift-Tab': ({ editor }) => {
        return handleTab(editor, policy, 'backward');
      },

      // Backspace: safe fallback on empty blocks
      'Backspace': ({ editor }) => {
        return handleBackspace(editor, policy, this.options.onSceneHeadingDelete);
      },
    };
  },
});

// ============================================================================
// Keyboard Handlers
// ============================================================================

/**
 * Get the current block type at the cursor position.
 */
function getCurrentBlockType(editor: Editor): ScriptBlockType | null {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    const nodeName = node.type.name as ScreenplayNodeName;
    if (nodeName in NODE_NAME_TO_BLOCK_TYPE) {
      return NODE_NAME_TO_BLOCK_TYPE[nodeName];
    }
  }
  return null;
}

/**
 * Check if the current block is empty (no text content).
 */
function isCurrentBlockEmpty(editor: Editor): boolean {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    const nodeName = node.type.name as ScreenplayNodeName;
    if (nodeName in NODE_NAME_TO_BLOCK_TYPE) {
      return node.content.size === 0;
    }
  }
  return false;
}

/**
 * Get the blockId of the current block.
 */
function getCurrentBlockId(editor: Editor): string {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    const nodeName = node.type.name as ScreenplayNodeName;
    if (nodeName in NODE_NAME_TO_BLOCK_TYPE) {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      return ((node.attrs as Record<string, unknown>)['blockId'] as string) ?? '';
    }
  }
  return '';
}

/**
 * Get the sceneId of the current block (for SceneHeading).
 */
function getCurrentSceneId(editor: Editor): string | null {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === 'sceneHeading') {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      return ((node.attrs as Record<string, unknown>)['sceneId'] as string) ?? null;
    }
  }
  return null;
}

/**
 * Generate a simple unique ID for new blocks.
 */
function generateBlockId(): string {
  return `blk-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Handle Enter key: insert new block of the transition-target type after current.
 */
function handleEnter(editor: Editor, policy: TransitionPolicy): boolean {
  const currentType = getCurrentBlockType(editor);
  if (!currentType) return false;

  const isEmpty = isCurrentBlockEmpty(editor);
  const nextType = policy.getEnterTransition(currentType, isEmpty);
  const nodeName = policy.getNodeName(nextType);

  // Build attrs for the new block
  const attrs: Record<string, unknown> = {
    blockId: generateBlockId(),
    text: '',
  };

  // Add type-specific default attrs
  if (nextType === 'SCENE_HEADING') {
    attrs['sceneId'] = null;
    attrs['sceneNumber'] = '';
  } else if (nextType === 'CHARACTER') {
    attrs['characterId'] = null;
  }

  // Insert a new block after the current one
  const { $from } = editor.state.selection;
  const currentPos = $from.after($from.depth - 1);

  editor
    .chain()
    .command(({ tr, state }) => {
      const nodeType = state.schema.nodes[nodeName];
      if (!nodeType) return false;
      const node = nodeType.create(attrs);
      tr.insert(currentPos, node);
      return true;
    })
    .run();

  return true;
}

/**
 * Handle Tab/Shift+Tab: convert current block to the cycled type.
 */
function handleTab(
  editor: Editor,
  policy: TransitionPolicy,
  direction: 'forward' | 'backward',
): boolean {
  const currentType = getCurrentBlockType(editor);
  if (!currentType) return false;

  const targetType = policy.getTabTransition(currentType, direction);

  // If same type, no-op
  if (targetType === currentType) return true;

  const targetNodeName = policy.getNodeName(targetType);

  // Replace current block node with new type, preserving text content
  const { $from } = editor.state.selection;
  const { state } = editor;

  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    const nodeName = node.type.name as ScreenplayNodeName;
    if (nodeName in NODE_NAME_TO_BLOCK_TYPE) {
      const pos = $from.before(d);
      const targetNodeType = state.schema.nodes[targetNodeName];
      if (!targetNodeType) return false;

      // Preserve existing attrs but update type-specific ones
      const existingAttrs = { ...(node.attrs as Record<string, unknown>) };

      // Ensure required attrs for the target type
      if (targetType === 'SCENE_HEADING' && !('sceneId' in existingAttrs)) {
        existingAttrs['sceneId'] = null;
        existingAttrs['sceneNumber'] = '';
      }
      if (targetType === 'CHARACTER' && !('characterId' in existingAttrs)) {
        existingAttrs['characterId'] = null;
      }
      // Remove type-specific attrs that don't belong to the target type
      if (targetType !== 'SCENE_HEADING') {
        delete existingAttrs['sceneId'];
        delete existingAttrs['sceneNumber'];
      }
      if (targetType !== 'CHARACTER') {
        delete existingAttrs['characterId'];
      }

      // Create new node with target type and preserved content
      const newNode = targetNodeType.create(existingAttrs, node.content);

      editor
        .chain()
        .command(({ tr }) => {
          tr.replaceWith(pos, pos + node.nodeSize, newNode);
          return true;
        })
        .run();

      return true;
    }
  }

  return false;
}

/**
 * Handle Backspace: safe fallback on empty blocks.
 */
function handleBackspace(
  editor: Editor,
  policy: TransitionPolicy,
  onSceneHeadingDelete?: OnSceneHeadingDelete,
): boolean {
  const currentType = getCurrentBlockType(editor);
  if (!currentType) return false;

  const isEmpty = isCurrentBlockEmpty(editor);
  const hasSceneBinding = currentType === 'SCENE_HEADING' && getCurrentSceneId(editor) !== null;

  const behavior = policy.getBackspaceBehavior(currentType, isEmpty, hasSceneBinding);

  switch (behavior.action) {
    case 'delete': {
      // Normal backspace — let Tiptap handle it
      return false;
    }

    case 'block': {
      // Block deletion entirely
      return true;
    }

    case 'confirm': {
      // SceneHeading with scene binding — require confirmation
      if (onSceneHeadingDelete) {
        const blockId = getCurrentBlockId(editor);
        const sceneId = getCurrentSceneId(editor);
        if (sceneId && !onSceneHeadingDelete(blockId, sceneId)) {
          // User rejected deletion
          return true;
        }
      }
      // If no callback or user confirmed, fall through to fallback
      return performFallback(editor, policy, currentType);
    }

    case 'fallback': {
      return performFallback(editor, policy, currentType);
    }

    default:
      return false;
  }
}

/**
 * Perform the fallback: convert empty block to the fallback type
 * or delete it if it's not the only block.
 */
function performFallback(
  editor: Editor,
  policy: TransitionPolicy,
  currentType: ScriptBlockType,
): boolean {
  const fallbackType = BACKSPACE_FALLBACK_MAP[currentType];

  // If same type (e.g., Action → Action), try to delete the block or merge
  if (fallbackType === currentType) {
    // Check if this is the only block in the document
    const { doc } = editor.state;
    if (doc.content.size <= 1) {
      // Only block — can't delete
      return true;
    }

    // Delete the current empty block node
    const { $from } = editor.state.selection;
    for (let d = $from.depth; d > 0; d--) {
      const node = $from.node(d);
      const nodeName = node.type.name as ScreenplayNodeName;
      if (nodeName in NODE_NAME_TO_BLOCK_TYPE) {
        const pos = $from.before(d);
        editor
          .chain()
          .command(({ tr }) => {
            tr.delete(pos, pos + node.nodeSize);
            return true;
          })
          .run();
        return true;
      }
    }
    return true;
  }

  // Convert to fallback type using Tab-like logic
  const targetNodeName = policy.getNodeName(fallbackType);
  const { $from } = editor.state.selection;
  const { state } = editor;

  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    const nodeName = node.type.name as ScreenplayNodeName;
    if (nodeName in NODE_NAME_TO_BLOCK_TYPE) {
      const pos = $from.before(d);
      const targetNodeType = state.schema.nodes[targetNodeName];
      if (!targetNodeType) return false;

      // Build attrs for fallback type
      const existingAttrs = { ...(node.attrs as Record<string, unknown>) };

      // Ensure required attrs for the target type
      if (fallbackType === 'SCENE_HEADING') {
        if (!('sceneId' in existingAttrs)) existingAttrs['sceneId'] = null;
        if (!('sceneNumber' in existingAttrs)) existingAttrs['sceneNumber'] = '';
      }
      if (fallbackType === 'CHARACTER') {
        if (!('characterId' in existingAttrs)) existingAttrs['characterId'] = null;
      }
      // Remove type-specific attrs that don't belong to the target type
      if (fallbackType !== 'SCENE_HEADING') {
        delete existingAttrs['sceneId'];
        delete existingAttrs['sceneNumber'];
      }
      if (fallbackType !== 'CHARACTER') {
        delete existingAttrs['characterId'];
      }

      const newNode = targetNodeType.create(
        existingAttrs,
        node.content.size > 0 ? node.content : undefined,
      );

      editor
        .chain()
        .command(({ tr }) => {
          tr.replaceWith(pos, pos + node.nodeSize, newNode);
          return true;
        })
        .run();

      return true;
    }
  }

  return false;
}
