/**
 * Dialogue Node — character dialogue text.
 *
 * Represents: spoken dialogue lines.
 * Group: screenplayBlock
 * Content: inline*
 */

import { Node, mergeAttributes } from '@tiptap/core';
import { SCRIPT_BLOCK_TYPES } from '../../types';

export interface DialogueAttrs {
  blockId: string;
  text: string;
}

export const DialogueNode = Node.create({
  name: 'dialogue',
  group: 'screenplayBlock',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
      blockId: { default: '', rendered: false },
      text: { default: '', rendered: false },
    };
  },

  parseHTML() {
    return [{ tag: `div[data-type="${SCRIPT_BLOCK_TYPES[3]}"]` }];
  },

  renderHTML({ HTMLAttributes: htmlAttributes }) {
    return ['div', mergeAttributes(htmlAttributes, { 'data-type': SCRIPT_BLOCK_TYPES[3] }), 0];
  },

  addKeyboardShortcuts() {
    // M07-07 will implement transition policy
    return {};
  },
});
