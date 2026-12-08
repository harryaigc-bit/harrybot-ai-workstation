import { Node, mergeAttributes } from '@tiptap/core';
import { SCRIPT_BLOCK_TYPES } from '../../types';
export interface NoteAttrs {
  blockId: string;
  text: string;
}
export const NoteNode = Node.create({
  name: 'note',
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
    return [{ tag: `div[data-type="${SCRIPT_BLOCK_TYPES[7]}"]` }];
  },
  renderHTML({ HTMLAttributes: htmlAttributes }) {
    return ['div', mergeAttributes(htmlAttributes, { 'data-type': SCRIPT_BLOCK_TYPES[7] }), 0];
  },
  addKeyboardShortcuts() {
    return {};
  },
});
