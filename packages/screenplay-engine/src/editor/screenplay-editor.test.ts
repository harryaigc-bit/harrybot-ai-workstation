/**
 * Screenplay Editor Tests (M07-05 / M07-06)
 *
 * @vitest-environment happy-dom
 *
 * Tests for:
 * - Headless editor creation
 * - Document schema (doc → screenplayBlock+)
 * - All 8 node types can be inserted
 * - blockId preserved in JSON output
 * - sceneId/characterId attrs serializable
 * - Deterministic JSON output
 */

import { describe, it, expect } from 'vitest';
import { createScreenplayEditor } from './screenplay-editor';
import {
  SCREENPLAY_SCHEMA_VERSION,
  SCREENPLAY_NODE_NAMES,
  SCREENPLAY_BLOCK_GROUP,
  BLOCK_TYPE_TO_NODE_NAME,
  NODE_NAME_TO_BLOCK_TYPE,
} from './screenplay-schema';

describe('createScreenplayEditor', () => {
  it('should create a headless editor instance', () => {
    const editor = createScreenplayEditor();
    expect(editor).toBeDefined();
    expect(editor.schema).toBeDefined();
    editor.destroy();
  });

  it('should have doc content spec of screenplayBlock+', () => {
    const editor = createScreenplayEditor();
    const docNodeType = editor.schema.nodes['doc'];
    expect(docNodeType).toBeDefined();
    expect(docNodeType!.contentMatch).toBeDefined();
    editor.destroy();
  });

  it('should register all 8 screenplay block node types in the schema', () => {
    const editor = createScreenplayEditor();
    for (const nodeName of SCREENPLAY_NODE_NAMES) {
      const nodeType = editor.schema.nodes[nodeName];
      expect(nodeType, `Node type "${nodeName}" should be registered`).toBeDefined();
      expect(nodeType!.name).toBe(nodeName);
    }
    editor.destroy();
  });

  it('should have all nodes in the screenplayBlock group', () => {
    const editor = createScreenplayEditor();
    const docNodeType = editor.schema.nodes['doc'];
    expect(docNodeType).toBeDefined();
    for (const nodeName of SCREENPLAY_NODE_NAMES) {
      const nodeType = editor.schema.nodes[nodeName];
      expect(nodeType, `Node type "${nodeName}" should exist`).toBeDefined();
      // Check that the node is in the screenplayBlock group by verifying
      // it's accepted by the doc content spec
      const contentMatch = docNodeType!.contentMatch;
      const isAccepted = contentMatch.matchType(nodeType!);
      expect(isAccepted, `Node "${nodeName}" should be accepted by doc content spec`).toBeTruthy();
    }
    editor.destroy();
  });

  it('should start with initial content (at least one sceneHeading)', () => {
    const editor = createScreenplayEditor();
    const json = editor.getJSON();
    expect(json.type).toBe('doc');
    expect(json.content).toBeDefined();
    expect(json.content!.length).toBeGreaterThanOrEqual(1);
    expect(json.content![0]!.type).toBe('sceneHeading');
    editor.destroy();
  });
});

describe('Node insertion', () => {
  const testCases = [
    {
      type: 'sceneHeading',
      attrs: {
        blockId: 'test-scene-1',
        sceneId: 'scene-uuid-1',
        sceneNumber: '1',
        text: 'INT. OFFICE - DAY',
      },
    },
    {
      type: 'action',
      attrs: { blockId: 'test-action-1', text: 'John enters the room.' },
    },
    {
      type: 'character',
      attrs: { blockId: 'test-char-1', characterId: 'char-uuid-1', text: 'JOHN' },
    },
    {
      type: 'dialogue',
      attrs: { blockId: 'test-dlg-1', text: 'Hello, how are you?' },
    },
    {
      type: 'parenthetical',
      attrs: { blockId: 'test-paren-1', text: 'whispering' },
    },
    {
      type: 'transition',
      attrs: { blockId: 'test-trans-1', text: 'CUT TO:' },
    },
    {
      type: 'shot',
      attrs: { blockId: 'test-shot-1', text: 'CLOSE UP' },
    },
    {
      type: 'note',
      attrs: { blockId: 'test-note-1', text: 'Check continuity' },
    },
  ] as const;

  for (const { type, attrs } of testCases) {
    it(`should insert ${type} node via setContent`, () => {
      const editor = createScreenplayEditor();
      editor.commands.setContent({
        type: 'doc',
        content: [{ type, attrs }],
      });
      const json = editor.getJSON();
      expect(json.content).toBeDefined();
      expect(json.content!.length).toBeGreaterThanOrEqual(1);
      expect(json.content![0]!.type).toBe(type);
      editor.destroy();
    });
  }

  it('should contain all 8 node types in a single document', () => {
    const editor = createScreenplayEditor();
    editor.commands.setContent({
      type: 'doc',
      content: testCases.map(({ type, attrs }) => ({ type, attrs })),
    });

    const json = editor.getJSON();
    expect(json.type).toBe('doc');
    expect(json.content!.length).toBe(8);

    const insertedTypes = json.content!.map((node) => node.type);
    expect(insertedTypes).toEqual([
      'sceneHeading',
      'action',
      'character',
      'dialogue',
      'parenthetical',
      'transition',
      'shot',
      'note',
    ]);

    editor.destroy();
  });
});

describe('blockId preservation', () => {
  it('should preserve blockId in JSON output for sceneHeading', () => {
    const editor = createScreenplayEditor();
    const blockId = 'uuid-scene-001';
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'sceneHeading',
          attrs: { blockId, sceneId: null, sceneNumber: '1', text: 'INT. OFFICE - DAY' },
        },
      ],
    });

    const json = editor.getJSON();
    // Debug: verify setContent actually replaced the document
    expect(json.content).toBeDefined();
    expect(json.content!.length).toBe(1);
    expect(json.content![0]!.type).toBe('sceneHeading');
    expect(json.content![0]!.attrs).toBeDefined();
    // Check blockId directly on first node
    expect(json.content![0]!.attrs!['blockId']).toBe(blockId);
    editor.destroy();
  });

  it('should preserve blockId in JSON output for all node types', () => {
    const editor = createScreenplayEditor();
    const nodes = [
      { type: 'action' as const, attrs: { blockId: 'bid-action', text: 'Action text' } },
      {
        type: 'character' as const,
        attrs: { blockId: 'bid-char', characterId: null, text: 'JOHN' },
      },
      { type: 'dialogue' as const, attrs: { blockId: 'bid-dlg', text: 'Dialogue text' } },
      { type: 'parenthetical' as const, attrs: { blockId: 'bid-paren', text: 'beat' } },
      { type: 'transition' as const, attrs: { blockId: 'bid-trans', text: 'CUT TO:' } },
      { type: 'shot' as const, attrs: { blockId: 'bid-shot', text: 'WIDE' } },
      { type: 'note' as const, attrs: { blockId: 'bid-note', text: 'Note text' } },
    ];

    editor.commands.setContent({
      type: 'doc',
      content: nodes.map(({ type, attrs }) => ({ type, attrs })),
    });

    const json = editor.getJSON();
    for (const { type, attrs } of nodes) {
      const found = json.content!.find(
        (n) => n.type === type && n.attrs?.['blockId'] === attrs.blockId,
      );
      expect(found, `blockId for ${type} should be preserved`).toBeDefined();
      expect(found!.attrs!['blockId']).toBe(attrs.blockId);
    }

    editor.destroy();
  });
});

describe('sceneId / characterId serialization', () => {
  it('should serialize sceneId as string in sceneHeading', () => {
    const editor = createScreenplayEditor();
    const sceneId = 'scene-uuid-abc';
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'sceneHeading',
          attrs: { blockId: 'bid-1', sceneId, sceneNumber: '3', text: 'EXT. PARK - NIGHT' },
        },
      ],
    });

    const json = editor.getJSON();
    const node = json.content!.find((n) => n.attrs?.['blockId'] === 'bid-1');
    expect(node).toBeDefined();
    expect(node!.attrs!['sceneId']).toBe(sceneId);
    editor.destroy();
  });

  it('should serialize sceneId as null when not provided', () => {
    const editor = createScreenplayEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'sceneHeading',
          attrs: { blockId: 'bid-2', sceneId: null, sceneNumber: '', text: 'INT. ROOM - DAY' },
        },
      ],
    });

    const json = editor.getJSON();
    const node = json.content!.find((n) => n.attrs?.['blockId'] === 'bid-2');
    expect(node).toBeDefined();
    expect(node!.attrs!['sceneId']).toBeNull();
    editor.destroy();
  });

  it('should serialize characterId as string in character node', () => {
    const editor = createScreenplayEditor();
    const characterId = 'char-uuid-xyz';
    editor.commands.setContent({
      type: 'doc',
      content: [{ type: 'character', attrs: { blockId: 'bid-3', characterId, text: 'MARY' } }],
    });

    const json = editor.getJSON();
    const node = json.content!.find((n) => n.attrs?.['blockId'] === 'bid-3');
    expect(node).toBeDefined();
    expect(node!.attrs!['characterId']).toBe(characterId);
    editor.destroy();
  });

  it('should serialize characterId as null when not provided', () => {
    const editor = createScreenplayEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [
        { type: 'character', attrs: { blockId: 'bid-4', characterId: null, text: 'JOHN' } },
      ],
    });

    const json = editor.getJSON();
    const node = json.content!.find((n) => n.attrs?.['blockId'] === 'bid-4');
    expect(node).toBeDefined();
    expect(node!.attrs!['characterId']).toBeNull();
    editor.destroy();
  });
});

describe('Deterministic JSON output', () => {
  it('should produce identical JSON for identical editor content', () => {
    const createContent = () => {
      const editor = createScreenplayEditor();
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'sceneHeading',
            attrs: { blockId: 'sh-1', sceneId: 's-1', sceneNumber: '1', text: 'INT. OFFICE - DAY' },
          },
          {
            type: 'action',
            attrs: { blockId: 'a-1', text: 'John sits at his desk.' },
          },
          {
            type: 'character',
            attrs: { blockId: 'c-1', characterId: 'ch-1', text: 'JOHN' },
          },
          {
            type: 'dialogue',
            attrs: { blockId: 'd-1', text: 'I need to finish this.' },
          },
        ],
      });
      const json = JSON.stringify(editor.getJSON());
      editor.destroy();
      return json;
    };

    const json1 = createContent();
    const json2 = createContent();
    expect(json1).toBe(json2);
  });
});

describe('Schema constants', () => {
  it('should have SCREENPLAY_SCHEMA_VERSION = 1', () => {
    expect(SCREENPLAY_SCHEMA_VERSION).toBe(1);
  });

  it('should have 8 node names in SCREENPLAY_NODE_NAMES', () => {
    expect(SCREENPLAY_NODE_NAMES).toHaveLength(8);
    expect(SCREENPLAY_NODE_NAMES).toContain('sceneHeading');
    expect(SCREENPLAY_NODE_NAMES).toContain('action');
    expect(SCREENPLAY_NODE_NAMES).toContain('character');
    expect(SCREENPLAY_NODE_NAMES).toContain('dialogue');
    expect(SCREENPLAY_NODE_NAMES).toContain('parenthetical');
    expect(SCREENPLAY_NODE_NAMES).toContain('transition');
    expect(SCREENPLAY_NODE_NAMES).toContain('shot');
    expect(SCREENPLAY_NODE_NAMES).toContain('note');
  });

  it('should have correct BLOCK_TYPE_TO_NODE_NAME mapping', () => {
    expect(BLOCK_TYPE_TO_NODE_NAME['SCENE_HEADING']).toBe('sceneHeading');
    expect(BLOCK_TYPE_TO_NODE_NAME['ACTION']).toBe('action');
    expect(BLOCK_TYPE_TO_NODE_NAME['CHARACTER']).toBe('character');
    expect(BLOCK_TYPE_TO_NODE_NAME['DIALOGUE']).toBe('dialogue');
    expect(BLOCK_TYPE_TO_NODE_NAME['PARENTHETICAL']).toBe('parenthetical');
    expect(BLOCK_TYPE_TO_NODE_NAME['TRANSITION']).toBe('transition');
    expect(BLOCK_TYPE_TO_NODE_NAME['SHOT']).toBe('shot');
    expect(BLOCK_TYPE_TO_NODE_NAME['NOTE']).toBe('note');
  });

  it('should have correct NODE_NAME_TO_BLOCK_TYPE mapping', () => {
    expect(NODE_NAME_TO_BLOCK_TYPE['sceneHeading']).toBe('SCENE_HEADING');
    expect(NODE_NAME_TO_BLOCK_TYPE['action']).toBe('ACTION');
    expect(NODE_NAME_TO_BLOCK_TYPE['character']).toBe('CHARACTER');
    expect(NODE_NAME_TO_BLOCK_TYPE['dialogue']).toBe('DIALOGUE');
    expect(NODE_NAME_TO_BLOCK_TYPE['parenthetical']).toBe('PARENTHETICAL');
    expect(NODE_NAME_TO_BLOCK_TYPE['transition']).toBe('TRANSITION');
    expect(NODE_NAME_TO_BLOCK_TYPE['shot']).toBe('SHOT');
    expect(NODE_NAME_TO_BLOCK_TYPE['note']).toBe('NOTE');
  });

  it('BLOCK_TYPE_TO_NODE_NAME and NODE_NAME_TO_BLOCK_TYPE should be inverses', () => {
    const blockTypes = [
      'SCENE_HEADING',
      'ACTION',
      'CHARACTER',
      'DIALOGUE',
      'PARENTHETICAL',
      'TRANSITION',
      'SHOT',
      'NOTE',
    ] as const;
    for (const blockType of blockTypes) {
      const nodeName = BLOCK_TYPE_TO_NODE_NAME[blockType];
      expect(NODE_NAME_TO_BLOCK_TYPE[nodeName]).toBe(blockType);
    }
  });

  it('SCREENPLAY_BLOCK_GROUP should be "screenplayBlock"', () => {
    expect(SCREENPLAY_BLOCK_GROUP).toBe('screenplayBlock');
  });
});
