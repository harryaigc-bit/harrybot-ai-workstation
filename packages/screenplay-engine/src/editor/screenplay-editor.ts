/**
 * Screenplay Editor — headless Tiptap Editor factory (M07-05)
 *
 * Creates a headless Tiptap Editor instance configured with all 8
 * screenplay block node extensions and the screenplay document schema.
 *
 * No DOM, React, or UI dependencies — purely for programmatic
 * document manipulation and serialization.
 *
 * Usage:
 *   const editor = createScreenplayEditor();
 *   editor.commands.insertContent(...);
 *   const json = editor.getJSON();
 */

import { Editor, Node } from '@tiptap/core';
import type { EditorOptions } from '@tiptap/core';

import {
  SceneHeadingNode,
  ActionNode,
  CharacterNode,
  DialogueNode,
  ParentheticalNode,
  TransitionNode,
  ShotNode,
  NoteNode,
} from './nodes';

import { DOC_CONTENT_SPEC } from './screenplay-schema';

/**
 * Custom Document node that overrides the default doc content spec.
 * Default Tiptap Document uses 'block+'; we need 'screenplayBlock+'.
 */
const ScreenplayDocument = Node.create({
  name: 'doc',
  topNode: true,
  content: DOC_CONTENT_SPEC,
});

/**
 * Inline text node required by ProseMirror schema.
 * Tiptap's Editor does not auto-include default extensions (Document, Text, Paragraph)
 * when custom extensions are provided. We must explicitly add a 'text' node
 * because our screenplay blocks use `content: 'inline*'`.
 */
const ScreenplayText = Node.create({
  name: 'text',
  group: 'inline',
});

/**
 * All 8 screenplay block node extensions in canonical order.
 */
export const SCREENPLAY_NODE_EXTENSIONS = [
  SceneHeadingNode,
  ActionNode,
  CharacterNode,
  DialogueNode,
  ParentheticalNode,
  TransitionNode,
  ShotNode,
  NoteNode,
] as const;

/**
 * Create a headless Tiptap Editor configured for screenplay documents.
 *
 * @param options - Optional partial EditorOptions to override defaults.
 *                  Note: `extensions` is merged, not replaced.
 * @returns A Tiptap Editor instance (headless, no DOM).
 *
 * The editor schema: doc → screenplayBlock+
 * All 8 block types are registered with stable blockId attrs.
 */
export function createScreenplayEditor(options?: Partial<EditorOptions>): Editor {
  const editor = new Editor({
    // No element — headless mode
    extensions: [ScreenplayDocument, ScreenplayText, ...SCREENPLAY_NODE_EXTENSIONS],
    // Start with an empty scene heading so the doc has at least one block
    content: {
      type: 'doc',
      content: [
        {
          type: 'sceneHeading',
          attrs: {
            blockId: '',
            sceneId: null,
            sceneNumber: '',
            text: '',
          },
        },
      ],
    },
    // EditorOptions — disable editable by default (headless)
    editable: false,
    ...options,
  });

  // Position cursor at end of document so programmatic insertContent
  // appends after existing blocks (headless mode has no initial selection).
  editor.commands.setTextSelection(editor.state.doc.content.size);

  return editor;
}
