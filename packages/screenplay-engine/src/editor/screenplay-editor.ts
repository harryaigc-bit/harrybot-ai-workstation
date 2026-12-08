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
const ScreenplayDocument = Node.create({
  name: 'doc',
  topNode: true,
  content: DOC_CONTENT_SPEC,
});
const ScreenplayText = Node.create({
  name: 'text',
  group: 'inline',
});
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
export function createScreenplayEditor(options?: Partial<EditorOptions>): Editor {
  const editor = new Editor({
    extensions: [ScreenplayDocument, ScreenplayText, ...SCREENPLAY_NODE_EXTENSIONS],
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
    editable: false,
    ...options,
  });
  editor.commands.setTextSelection(editor.state.doc.content.size);
  return editor;
}
