/**
 * Transition Node — scene transition element.
 *
 * Represents: CUT TO, DISSOLVE TO, FADE OUT, etc.
 * Group: screenplayBlock
 * Content: inline*
 */

import { Node, mergeAttributes } from '@tiptap/core';
import { SCRIPT_BLOCK_TYPES } from '../../types';

export interface TransitionAttrs {
  blockId: string;
  text: string;
}

export const TransitionNode = Node.create({
  name: 'transition',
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
    return [{ tag: `div[data-type="${SCRIPT_BLOCK_TYPES[5]}"]` }];
  },

  renderHTML({ HTMLAttributes: htmlAttributes }) {
    return ['div', mergeAttributes(htmlAttributes, { 'data-type': SCRIPT_BLOCK_TYPES[5] }), 0];
  },

  addKeyboardShortcuts() {
    // M07-07 will implement transition policy
    return {};
  },
});
