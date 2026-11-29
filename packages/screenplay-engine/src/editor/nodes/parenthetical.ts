/**
 * Parenthetical Node — parenthetical direction within dialogue.
 *
 * Represents: (beat), (whispering), etc.
 * Group: screenplayBlock
 * Content: inline*
 */

import { Node, mergeAttributes } from '@tiptap/core';
import { SCRIPT_BLOCK_TYPES } from '../../types';

export interface ParentheticalAttrs {
  blockId: string;
  text: string;
}

export const ParentheticalNode = Node.create({
  name: 'parenthetical',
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
    return [{ tag: `div[data-type="${SCRIPT_BLOCK_TYPES[4]}"]` }];
  },

  renderHTML({ HTMLAttributes: htmlAttributes }) {
    return ['div', mergeAttributes(htmlAttributes, { 'data-type': SCRIPT_BLOCK_TYPES[4] }), 0];
  },

  addKeyboardShortcuts() {
    // M07-07 will implement transition policy
    return {};
  },
});
