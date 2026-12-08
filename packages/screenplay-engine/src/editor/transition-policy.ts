import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { NODE_NAME_TO_BLOCK_TYPE, BLOCK_TYPE_TO_NODE_NAME } from './screenplay-schema';
import type { ScreenplayNodeName } from './screenplay-schema';
import type { ScriptBlockType } from '../types';
import { assertDefined } from '@hairuibo/shared-types';
export interface BackspaceBehavior {
  action: 'delete' | 'fallback' | 'block' | 'confirm';
  fallbackType?: ScriptBlockType;
  reason: string;
}
export type OnSceneHeadingDelete = (blockId: string, sceneId: string) => boolean;
export interface TransitionPolicyOptions {
  onSceneHeadingDelete?: OnSceneHeadingDelete;
}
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
export class TransitionPolicy {
  getEnterTransition(currentType: ScriptBlockType, isCurrentEmpty?: boolean): ScriptBlockType {
    if (currentType === 'NOTE' && isCurrentEmpty) {
      return 'ACTION';
    }
    return ENTER_TRANSITION_MAP[currentType];
  }
  getTabTransition(
    currentType: ScriptBlockType,
    direction: 'forward' | 'backward',
  ): ScriptBlockType {
    const cycle = TAB_TRANSITION_CYCLES[currentType];
    const currentIndex = cycle.indexOf(currentType);
    if (currentIndex === -1) {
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
  getBackspaceBehavior(
    currentType: ScriptBlockType,
    isEmpty: boolean,
    hasSceneBinding: boolean = false,
  ): BackspaceBehavior {
    if (!isEmpty) {
      return {
        action: 'delete',
        reason: 'Block has content; perform normal backspace deletion',
      };
    }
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
  getAllowedTransitions(currentType: ScriptBlockType): ScriptBlockType[] {
    return [...TAB_TRANSITION_CYCLES[currentType]];
  }
  isTransitionAllowed(fromType: ScriptBlockType, toType: ScriptBlockType): boolean {
    return TAB_TRANSITION_CYCLES[fromType].includes(toType);
  }
  getNodeName(blockType: ScriptBlockType): ScreenplayNodeName {
    return BLOCK_TYPE_TO_NODE_NAME[blockType];
  }
  getBlockType(nodeName: ScreenplayNodeName): ScriptBlockType {
    return NODE_NAME_TO_BLOCK_TYPE[nodeName];
  }
}
export const transitionPolicy = new TransitionPolicy();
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
      'Enter': ({ editor }) => {
        return handleEnter(editor, policy);
      },
      'Tab': ({ editor }) => {
        return handleTab(editor, policy, 'forward');
      },
      'Shift-Tab': ({ editor }) => {
        return handleTab(editor, policy, 'backward');
      },
      'Backspace': ({ editor }) => {
        return handleBackspace(editor, policy, this.options.onSceneHeadingDelete);
      },
    };
  },
});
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
function generateBlockId(): string {
  return `blk-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}
function handleEnter(editor: Editor, policy: TransitionPolicy): boolean {
  const currentType = getCurrentBlockType(editor);
  if (!currentType) return false;
  const isEmpty = isCurrentBlockEmpty(editor);
  const nextType = policy.getEnterTransition(currentType, isEmpty);
  const nodeName = policy.getNodeName(nextType);
  const attrs: Record<string, unknown> = {
    blockId: generateBlockId(),
    text: '',
  };
  if (nextType === 'SCENE_HEADING') {
    attrs['sceneId'] = null;
    attrs['sceneNumber'] = '';
  } else if (nextType === 'CHARACTER') {
    attrs['characterId'] = null;
  }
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
function handleTab(
  editor: Editor,
  policy: TransitionPolicy,
  direction: 'forward' | 'backward',
): boolean {
  const currentType = getCurrentBlockType(editor);
  if (!currentType) return false;
  const targetType = policy.getTabTransition(currentType, direction);
  if (targetType === currentType) return true;
  const targetNodeName = policy.getNodeName(targetType);
  const { $from } = editor.state.selection;
  const { state } = editor;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    const nodeName = node.type.name as ScreenplayNodeName;
    if (nodeName in NODE_NAME_TO_BLOCK_TYPE) {
      const pos = $from.before(d);
      const targetNodeType = state.schema.nodes[targetNodeName];
      if (!targetNodeType) return false;
      const existingAttrs = { ...(node.attrs as Record<string, unknown>) };
      if (targetType === 'SCENE_HEADING' && !('sceneId' in existingAttrs)) {
        existingAttrs['sceneId'] = null;
        existingAttrs['sceneNumber'] = '';
      }
      if (targetType === 'CHARACTER' && !('characterId' in existingAttrs)) {
        existingAttrs['characterId'] = null;
      }
      if (targetType !== 'SCENE_HEADING') {
        delete existingAttrs['sceneId'];
        delete existingAttrs['sceneNumber'];
      }
      if (targetType !== 'CHARACTER') {
        delete existingAttrs['characterId'];
      }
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
      return false;
    }
    case 'block': {
      return true;
    }
    case 'confirm': {
      if (onSceneHeadingDelete) {
        const blockId = getCurrentBlockId(editor);
        const sceneId = getCurrentSceneId(editor);
        if (sceneId && !onSceneHeadingDelete(blockId, sceneId)) {
          return true;
        }
      }
      return performFallback(editor, policy, currentType);
    }
    case 'fallback': {
      return performFallback(editor, policy, currentType);
    }
    default:
      return false;
  }
}
function performFallback(
  editor: Editor,
  policy: TransitionPolicy,
  currentType: ScriptBlockType,
): boolean {
  const fallbackType = BACKSPACE_FALLBACK_MAP[currentType];
  if (fallbackType === currentType) {
    const { doc } = editor.state;
    if (doc.content.size <= 1) {
      return true;
    }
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
      const existingAttrs = { ...(node.attrs as Record<string, unknown>) };
      if (fallbackType === 'SCENE_HEADING') {
        if (!('sceneId' in existingAttrs)) existingAttrs['sceneId'] = null;
        if (!('sceneNumber' in existingAttrs)) existingAttrs['sceneNumber'] = '';
      }
      if (fallbackType === 'CHARACTER') {
        if (!('characterId' in existingAttrs)) existingAttrs['characterId'] = null;
      }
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
