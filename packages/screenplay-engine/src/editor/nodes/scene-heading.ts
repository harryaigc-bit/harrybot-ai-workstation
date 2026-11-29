/**
 * SceneHeading Node — screenplay scene heading block.
 *
 * Represents: INT./EXT., location, time of day.
 * Group: screenplayBlock
 * Content: inline*
 */

import { Node, mergeAttributes } from '@tiptap/core';
import { SCRIPT_BLOCK_TYPES } from '../../types';

export interface SceneHeadingAttrs {
  blockId: string;
  sceneId: string | null;
  sceneNumber: string;
  text: string;
}

export const SceneHeadingNode = Node.create({
  name: 'sceneHeading',
  group: 'screenplayBlock',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
      blockId: { default: '', rendered: false },
      sceneId: { default: null, rendered: false },
      sceneNumber: { default: '', rendered: false },
      text: { default: '', rendered: false },
    };
  },

  parseHTML() {
    return [{ tag: `div[data-type="${SCRIPT_BLOCK_TYPES[0]}"]` }];
  },

  renderHTML({ HTMLAttributes: htmlAttributes }) {
    return ['div', mergeAttributes(htmlAttributes, { 'data-type': SCRIPT_BLOCK_TYPES[0] }), 0];
  },

  addKeyboardShortcuts() {
    // M07-07 will implement transition policy
    return {};
  },
});
