import { Node, mergeAttributes } from '@tiptap/core';
import { SCRIPT_BLOCK_TYPES } from '../../types';
export interface ShotAttrs {
  blockId: string;
  text: string;
}
export const ShotNode = Node.create({
  name: 'shot',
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
    return [{ tag: `div[data-type="${SCRIPT_BLOCK_TYPES[6]}"]` }];
  },
  renderHTML({ HTMLAttributes: htmlAttributes }) {
    return ['div', mergeAttributes(htmlAttributes, { 'data-type': SCRIPT_BLOCK_TYPES[6] }), 0];
  },
  addKeyboardShortcuts() {
    return {};
  },
});
