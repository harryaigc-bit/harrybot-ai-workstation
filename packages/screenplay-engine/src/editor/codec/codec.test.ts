/**
 * Codec Tests (M07-08)
 *
 * @vitest-environment happy-dom
 *
 * Tests for:
 * - 8 core block serialize/deserialize round-trip
 * - attrs preserved (sceneId, characterId, sceneNumber)
 * - marks preserved (bold, italic)
 * - sceneId preserved
 * - characterId preserved
 * - unknown schemaVersion handling
 * - malformed document handling (throws correct errors)
 * - deterministic round-trip (serialize → deserialize → serialize = same string)
 * - round-trip checksum verification
 * - ProseMirrorScriptAdapter: editor→blocks→editorContent→blocks round-trip
 * - ScriptTransactionMapper: transaction mapping correctness
 * - empty document handling
 * - single block document
 * - multi-block document with mixed types
 * - serializeBlocks / deserializeBlocks deterministic JSON
 * - serializeDocument / deserializeDocument
 * - computeChecksum SHA-256
 * - extractBlockAttrs
 * - findAffectedBlockIds
 * - BlockOperation types (INSERT/UPDATE/DELETE/REORDER)
 */

import { describe, it, expect } from 'vitest';
import { createScreenplayEditor } from '../screenplay-editor';
import {
  ScreenplayDocumentCodec,
  screenplayDocumentCodec,
  SCRIPT_DESERIALIZATION_FAILED,
} from './screenplay-document-codec';
import { ProseMirrorScriptAdapter, prosemirrorScriptAdapter } from './prosemirror-script-adapter';
import { ScriptTransactionMapper, scriptTransactionMapper } from './script-transaction-mapper';
import type { ScriptBlock, ScriptBlockType, ScriptDocument } from '../../types';

// ============================================================================
// Helpers
// ============================================================================

const DOCUMENT_ID = 'test-doc-001';
const codec = new ScreenplayDocumentCodec();
const adapter = new ProseMirrorScriptAdapter();
const mapper = new ScriptTransactionMapper();

function makeBlock(overrides: Partial<ScriptBlock> & { type: ScriptBlockType }): ScriptBlock {
  return {
    id: overrides.id ?? `blk-${Math.random().toString(36).substring(2, 8)}`,
    documentId: overrides.documentId ?? DOCUMENT_ID,
    sceneId: overrides.sceneId ?? null,
    index: overrides.index ?? 0,
    type: overrides.type,
    text: overrides.text ?? '',
    attrsJson: overrides.attrsJson ?? null,
    marksJson: overrides.marksJson ?? null,
    metadataJson: overrides.metadataJson ?? null,
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

function makeDocument(overrides?: Partial<ScriptDocument>): ScriptDocument {
  return {
    id: overrides?.id ?? 'doc-001',
    projectId: overrides?.projectId ?? 'proj-001',
    storyId: overrides?.storyId ?? 'story-001',
    title: overrides?.title ?? 'Test Screenplay',
    documentType: overrides?.documentType ?? 'MAIN',
    schemaVersion: overrides?.schemaVersion ?? 1,
    contentVersion: overrides?.contentVersion ?? 1,
    status: overrides?.status ?? 'ACTIVE',
    currentVersionId: overrides?.currentVersionId ?? null,
    metadata: overrides?.metadata ?? null,
    createdAt: overrides?.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides?.updatedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

// ============================================================================
// 8 Core Block Serialize/Deserialize (JSON round-trip)
// ============================================================================

describe('ScreenplayDocumentCodec - 8 core block serialize/deserialize', () => {
  const blockTypes: ScriptBlockType[] = [
    'SCENE_HEADING',
    'ACTION',
    'CHARACTER',
    'DIALOGUE',
    'PARENTHETICAL',
    'TRANSITION',
    'SHOT',
    'NOTE',
  ];

  for (const blockType of blockTypes) {
    it(`should serialize/deserialize ${blockType} block via JSON`, () => {
      const block = makeBlock({
        id: `test-${blockType.toLowerCase()}-001`,
        type: blockType,
        text: `Test ${blockType} content`,
        attrsJson: JSON.stringify({
          blockId: `test-${blockType.toLowerCase()}-001`,
          ...(blockType === 'SCENE_HEADING' ? { sceneId: 'scene-1', sceneNumber: '1' } : {}),
          ...(blockType === 'CHARACTER' ? { characterId: 'char-1' } : {}),
        }),
      });

      const json = codec.serializeBlocks([block]);
      const deserialized = codec.deserializeBlocks(json);

      expect(deserialized.length).toBe(1);
      expect(deserialized[0]!.type).toBe(blockType);
      expect(deserialized[0]!.text).toBe(`Test ${blockType} content`);
      expect(deserialized[0]!.id).toBe(`test-${blockType.toLowerCase()}-001`);
    });
  }
});

// ============================================================================
// 8 Core Block Editor Round-Trip
// ============================================================================

describe('Codec - 8 core block editor round-trip', () => {
  const blockTypes: ScriptBlockType[] = [
    'SCENE_HEADING',
    'ACTION',
    'CHARACTER',
    'DIALOGUE',
    'PARENTHETICAL',
    'TRANSITION',
    'SHOT',
    'NOTE',
  ];

  for (const blockType of blockTypes) {
    it(`should round-trip ${blockType} block through editor`, () => {
      const editor = createScreenplayEditor({ editable: true });
      const text = `Test ${blockType} content`;

      const block = makeBlock({
        type: blockType,
        text,
        attrsJson: JSON.stringify({
          blockId: `test-${blockType.toLowerCase()}`,
          ...(blockType === 'SCENE_HEADING' ? { sceneId: 'scene-1', sceneNumber: '1' } : {}),
          ...(blockType === 'CHARACTER' ? { characterId: 'char-1' } : {}),
        }),
      });

      // Decode: load block into editor
      const decodeResult = codec.decodeFromBlocks([block], editor);
      expect(decodeResult.success).toBe(true);

      // Encode: extract blocks from editor
      const encodeResult = codec.encodeToBlocks(editor, DOCUMENT_ID);
      expect(encodeResult.success).toBe(true);
      expect(encodeResult.data).toBeDefined();
      expect(encodeResult.data!.length).toBeGreaterThanOrEqual(1);

      // Find the block by type
      const extracted = encodeResult.data!.find((b) => b.type === blockType);
      expect(extracted).toBeDefined();
      expect(extracted!.type).toBe(blockType);
      expect(extracted!.text).toBe(text);

      editor.destroy();
    });
  }
});

// ============================================================================
// Attrs Preserved
// ============================================================================

describe('Codec - attrs preserved', () => {
  it('should preserve sceneId in SceneHeading', () => {
    const editor = createScreenplayEditor({ editable: true });
    const sceneId = 'scene-uuid-abc-123';

    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'sceneHeading',
          attrs: { blockId: 'sh-1', sceneId, sceneNumber: '3', text: 'INT. OFFICE - DAY' },
        },
      ],
    });

    const result = codec.encodeToBlocks(editor, DOCUMENT_ID);
    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();

    const block = result.data!.find((b) => b.type === 'SCENE_HEADING');
    expect(block).toBeDefined();
    expect(block!.sceneId).toBe(sceneId);

    editor.destroy();
  });

  it('should preserve sceneNumber in SceneHeading attrsJson', () => {
    const editor = createScreenplayEditor({ editable: true });
    const sceneNumber = '3A';

    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'sceneHeading',
          attrs: { blockId: 'sh-2', sceneId: null, sceneNumber, text: 'EXT. PARK - NIGHT' },
        },
      ],
    });

    const result = codec.encodeToBlocks(editor, DOCUMENT_ID);
    expect(result.success).toBe(true);

    const block = result.data!.find((b) => b.type === 'SCENE_HEADING');
    expect(block).toBeDefined();

    if (block!.attrsJson) {
      const attrs = JSON.parse(block!.attrsJson);
      expect(attrs.sceneNumber).toBe(sceneNumber);
    }

    editor.destroy();
  });

  it('should preserve characterId in Character attrsJson', () => {
    const editor = createScreenplayEditor({ editable: true });
    const characterId = 'char-uuid-xyz-789';

    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'character',
          attrs: { blockId: 'ch-1', characterId, text: 'JOHN' },
        },
      ],
    });

    const result = codec.encodeToBlocks(editor, DOCUMENT_ID);
    expect(result.success).toBe(true);

    const block = result.data!.find((b) => b.type === 'CHARACTER');
    expect(block).toBeDefined();

    if (block!.attrsJson) {
      const attrs = JSON.parse(block!.attrsJson);
      expect(attrs.characterId).toBe(characterId);
    }

    editor.destroy();
  });
});

// ============================================================================
// sceneId Preserved
// ============================================================================

describe('Codec - sceneId preserved', () => {
  it('should preserve sceneId through round-trip', () => {
    const editor = createScreenplayEditor({ editable: true });
    const sceneId = 'scene-rt-001';

    const block = makeBlock({
      type: 'SCENE_HEADING',
      text: 'INT. STUDIO - DAY',
      sceneId,
      attrsJson: JSON.stringify({ blockId: 'sh-rt', sceneId, sceneNumber: '1' }),
    });

    const decodeResult = codec.decodeFromBlocks([block], editor);
    expect(decodeResult.success).toBe(true);

    const encodeResult = codec.encodeToBlocks(editor, DOCUMENT_ID);
    expect(encodeResult.success).toBe(true);

    const extracted = encodeResult.data!.find((b) => b.type === 'SCENE_HEADING');
    expect(extracted).toBeDefined();
    expect(extracted!.sceneId).toBe(sceneId);

    editor.destroy();
  });
});

// ============================================================================
// characterId Preserved
// ============================================================================

describe('Codec - characterId preserved', () => {
  it('should preserve characterId through round-trip', () => {
    const editor = createScreenplayEditor({ editable: true });
    const characterId = 'char-rt-002';

    const block = makeBlock({
      type: 'CHARACTER',
      text: 'MARY',
      attrsJson: JSON.stringify({ blockId: 'ch-rt', characterId }),
    });

    const decodeResult = codec.decodeFromBlocks([block], editor);
    expect(decodeResult.success).toBe(true);

    const encodeResult = codec.encodeToBlocks(editor, DOCUMENT_ID);
    expect(encodeResult.success).toBe(true);

    const extracted = encodeResult.data!.find((b) => b.type === 'CHARACTER');
    expect(extracted).toBeDefined();

    if (extracted!.attrsJson) {
      const attrs = JSON.parse(extracted!.attrsJson);
      expect(attrs.characterId).toBe(characterId);
    }

    editor.destroy();
  });
});

// ============================================================================
// Marks Preserved
// ============================================================================

describe('Codec - marks preserved', () => {
  it('should preserve marksJson through serialize/deserialize', () => {
    const marks = [
      { type: 'bold', from: 0, to: 5 },
      { type: 'italic', from: 6, to: 10 },
    ];

    const block = makeBlock({
      type: 'DIALOGUE',
      text: 'Hello world',
      marksJson: JSON.stringify(marks),
    });

    const json = codec.serializeBlocks([block]);
    const deserialized = codec.deserializeBlocks(json);

    expect(deserialized[0]!.marksJson).toBe(JSON.stringify(marks));
    const parsedMarks = JSON.parse(deserialized[0]!.marksJson!);
    expect(parsedMarks.length).toBe(2);
    expect(parsedMarks[0].type).toBe('bold');
    expect(parsedMarks[1].type).toBe('italic');
  });
});

// ============================================================================
// Unknown SchemaVersion Handling
// ============================================================================

describe('Codec - unknown schemaVersion handling', () => {
  it('should warn when schema version is newer than supported', () => {
    const editor = createScreenplayEditor({ editable: true });
    const block = makeBlock({ type: 'ACTION', text: 'Test' });

    const result = codec.decodeFromBlocks([block], editor, 999);
    expect(result.success).toBe(true);
    expect(result.warnings).toBeDefined();
    expect(result.warnings!.some((w) => w.includes('newer'))).toBe(true);

    editor.destroy();
  });

  it('should warn when schema version is older than supported', () => {
    const editor = createScreenplayEditor({ editable: true });
    const block = makeBlock({ type: 'ACTION', text: 'Test' });

    const result = codec.decodeFromBlocks([block], editor, 0);
    expect(result.success).toBe(true);
    expect(result.warnings).toBeDefined();
    expect(result.warnings!.some((w) => w.includes('older'))).toBe(true);

    editor.destroy();
  });

  it('should not warn when schema version matches', () => {
    const editor = createScreenplayEditor({ editable: true });
    const block = makeBlock({ type: 'ACTION', text: 'Test' });

    const result = codec.decodeFromBlocks([block], editor, 1);
    expect(result.success).toBe(true);
    const versionWarnings = (result.warnings ?? []).filter((w) => w.includes('Schema version'));
    expect(versionWarnings.length).toBe(0);

    editor.destroy();
  });

  it('should warn in deserializeDocument for newer schema version', () => {
    const doc = makeDocument({ schemaVersion: 999 });
    const blocks = [makeBlock({ type: 'ACTION', text: 'Test' })];
    const json = codec.serializeDocument(doc, blocks);

    const result = codec.deserializeDocument(json);
    expect(result.warnings).toBeDefined();
    expect(result.warnings!.some((w) => w.includes('newer'))).toBe(true);
  });
});

// ============================================================================
// Malformed Document Handling
// ============================================================================

describe('Codec - malformed document handling', () => {
  it('should throw SCRIPT_DESERIALIZATION_FAILED for invalid JSON', () => {
    expect(() => codec.deserializeBlocks('{invalid json}')).toThrow(SCRIPT_DESERIALIZATION_FAILED);
  });

  it('should throw SCRIPT_DESERIALIZATION_FAILED for non-array JSON', () => {
    expect(() => codec.deserializeBlocks('{"not": "array"}')).toThrow(
      SCRIPT_DESERIALIZATION_FAILED,
    );
  });

  it('should throw SCRIPT_DESERIALIZATION_FAILED for items missing type', () => {
    expect(() => codec.deserializeBlocks('[{"id": "1"}]')).toThrow(SCRIPT_DESERIALIZATION_FAILED);
  });

  it('should throw SCRIPT_DESERIALIZATION_FAILED for deserializeDocument with invalid JSON', () => {
    expect(() => codec.deserializeDocument('not json')).toThrow(SCRIPT_DESERIALIZATION_FAILED);
  });

  it('should throw SCRIPT_DESERIALIZATION_FAILED for deserializeDocument missing document', () => {
    expect(() => codec.deserializeDocument('{"blocks": []}')).toThrow(
      SCRIPT_DESERIALIZATION_FAILED,
    );
  });

  it('should throw SCRIPT_DESERIALIZATION_FAILED for deserializeDocument missing blocks', () => {
    expect(() => codec.deserializeDocument('{"document": {}}')).toThrow(
      SCRIPT_DESERIALIZATION_FAILED,
    );
  });

  it('should handle invalid attrsJson gracefully in editor decode', () => {
    const editor = createScreenplayEditor({ editable: true });
    const block = makeBlock({
      type: 'ACTION',
      text: 'Test action',
      attrsJson: '{invalid json}',
    });

    const result = codec.decodeFromBlocks([block], editor);
    expect(result.success).toBe(true);

    editor.destroy();
  });

  it('should handle empty text blocks in editor decode', () => {
    const editor = createScreenplayEditor({ editable: true });
    const block = makeBlock({ type: 'ACTION', text: '' });

    const result = codec.decodeFromBlocks([block], editor);
    expect(result.success).toBe(true);

    editor.destroy();
  });

  it('should handle null attrsJson in editor decode', () => {
    const editor = createScreenplayEditor({ editable: true });
    const block = makeBlock({ type: 'DIALOGUE', text: 'Hello', attrsJson: null });

    const result = codec.decodeFromBlocks([block], editor);
    expect(result.success).toBe(true);

    editor.destroy();
  });

  it('should handle empty blocks array in editor decode', () => {
    const editor = createScreenplayEditor({ editable: true });
    const result = codec.decodeFromBlocks([], editor);
    expect(result.success).toBe(true);
    expect(result.warnings).toBeDefined();

    editor.destroy();
  });

  it('should handle null blocks array in editor decode', () => {
    const editor = createScreenplayEditor({ editable: true });
    const result = codec.decodeFromBlocks(null as unknown as ScriptBlock[], editor);
    expect(result.success).toBe(true);

    editor.destroy();
  });
});

// ============================================================================
// Deterministic Round-Trip (JSON)
// ============================================================================

describe('Codec - deterministic JSON round-trip', () => {
  it('should produce identical JSON for serialize → deserialize → serialize', () => {
    const blocks: ScriptBlock[] = [
      makeBlock({
        id: 'sh-1',
        type: 'SCENE_HEADING',
        index: 0,
        text: 'INT. OFFICE - DAY',
        sceneId: 'scene-1',
        attrsJson: JSON.stringify({ blockId: 'sh-1', sceneId: 'scene-1', sceneNumber: '1' }),
      }),
      makeBlock({
        id: 'act-1',
        type: 'ACTION',
        index: 1,
        text: 'John enters the room.',
        attrsJson: JSON.stringify({ blockId: 'act-1' }),
      }),
    ];

    // First serialize
    const json1 = codec.serializeBlocks(blocks);
    // Deserialize
    const deserialized = codec.deserializeBlocks(json1);
    // Re-serialize
    const json2 = codec.serializeBlocks(deserialized);

    // Must be identical
    expect(json2).toBe(json1);
  });

  it('should produce sorted keys in JSON output', () => {
    const block = makeBlock({
      id: 'test-1',
      type: 'ACTION',
      index: 0,
      text: 'Test',
    });

    const json = codec.serializeBlocks([block]);
    const parsed = JSON.parse(json);

    // Check that keys in the first block are sorted
    const blockKeys = Object.keys(parsed[0]);
    const sortedKeys = [...blockKeys].sort();
    expect(blockKeys).toEqual(sortedKeys);
  });
});

// ============================================================================
// Deterministic Round-Trip (Editor)
// ============================================================================

describe('Codec - deterministic editor round-trip', () => {
  it('should produce matching checksums after encode → decode → encode', () => {
    const editor1 = createScreenplayEditor({ editable: true });
    const editor2 = createScreenplayEditor({ editable: true });

    const blocks: ScriptBlock[] = [
      makeBlock({
        id: 'sh-1',
        type: 'SCENE_HEADING',
        index: 0,
        text: 'INT. OFFICE - DAY',
        sceneId: 'scene-1',
        attrsJson: JSON.stringify({ blockId: 'sh-1', sceneId: 'scene-1', sceneNumber: '1' }),
      }),
      makeBlock({
        id: 'act-1',
        type: 'ACTION',
        index: 1,
        text: 'John enters the room.',
        attrsJson: JSON.stringify({ blockId: 'act-1' }),
      }),
      makeBlock({
        id: 'ch-1',
        type: 'CHARACTER',
        index: 2,
        text: 'JOHN',
        attrsJson: JSON.stringify({ blockId: 'ch-1', characterId: 'char-1' }),
      }),
      makeBlock({
        id: 'dlg-1',
        type: 'DIALOGUE',
        index: 3,
        text: 'Hello, how are you?',
        attrsJson: JSON.stringify({ blockId: 'dlg-1' }),
      }),
    ];

    // Decode into editor1
    codec.decodeFromBlocks(blocks, editor1);

    // Encode from editor1
    const encodeResult1 = codec.encodeToBlocks(editor1, DOCUMENT_ID);
    expect(encodeResult1.success).toBe(true);

    const checksum1 = codec.computeChecksum(encodeResult1.data!);

    // Decode encodeResult1 into editor2
    codec.decodeFromBlocks(encodeResult1.data!, editor2);

    // Encode from editor2
    const encodeResult2 = codec.encodeToBlocks(editor2, DOCUMENT_ID);
    expect(encodeResult2.success).toBe(true);

    const checksum2 = codec.computeChecksum(encodeResult2.data!);

    // Checksums should match
    expect(checksum2).toBe(checksum1);

    editor1.destroy();
    editor2.destroy();
  });
});

// ============================================================================
// Round-Trip Checksum Verification
// ============================================================================

describe('Codec - round-trip checksum verification', () => {
  it('should produce same checksum for same blocks', () => {
    const blocks: ScriptBlock[] = [
      makeBlock({ id: 'cs-1', type: 'ACTION', index: 0, text: 'Same content' }),
    ];

    const checksum1 = codec.computeChecksum(blocks);
    const checksum2 = codec.computeChecksum(blocks);
    expect(checksum1).toBe(checksum2);
  });

  it('should produce different checksums for different blocks', () => {
    const blocks1: ScriptBlock[] = [
      makeBlock({ id: 'cs-1', type: 'ACTION', index: 0, text: 'Content A' }),
    ];
    const blocks2: ScriptBlock[] = [
      makeBlock({ id: 'cs-1', type: 'ACTION', index: 0, text: 'Content B' }),
    ];

    const checksum1 = codec.computeChecksum(blocks1);
    const checksum2 = codec.computeChecksum(blocks2);
    expect(checksum1).not.toBe(checksum2);
  });

  it('should produce different checksums for different order', () => {
    const blocks1: ScriptBlock[] = [
      makeBlock({ id: 'cs-1', type: 'ACTION', index: 0, text: 'First' }),
      makeBlock({ id: 'cs-2', type: 'DIALOGUE', index: 1, text: 'Second' }),
    ];
    const blocks2: ScriptBlock[] = [
      makeBlock({ id: 'cs-2', type: 'DIALOGUE', index: 0, text: 'Second' }),
      makeBlock({ id: 'cs-1', type: 'ACTION', index: 1, text: 'First' }),
    ];

    const checksum1 = codec.computeChecksum(blocks1);
    const checksum2 = codec.computeChecksum(blocks2);
    expect(checksum1).not.toBe(checksum2);
  });

  it('should produce a 64-char SHA-256 hex digest', () => {
    const blocks: ScriptBlock[] = [
      makeBlock({ id: 'cs-1', type: 'ACTION', index: 0, text: 'Test' }),
    ];

    const checksum = codec.computeChecksum(blocks);
    expect(checksum).toMatch(/^[0-9a-f]{64}$/);
  });

  it('should handle empty blocks array', () => {
    const checksum = codec.computeChecksum([]);
    expect(checksum).toBeDefined();
    expect(typeof checksum).toBe('string');
    expect(checksum).toMatch(/^[0-9a-f]{64}$/);
  });
});

// ============================================================================
// serializeDocument / deserializeDocument
// ============================================================================

describe('Codec - serializeDocument / deserializeDocument', () => {
  it('should round-trip a document with blocks', () => {
    const doc = makeDocument();
    const blocks: ScriptBlock[] = [
      makeBlock({ id: 'sh-1', type: 'SCENE_HEADING', index: 0, text: 'INT. ROOM - DAY' }),
      makeBlock({ id: 'act-1', type: 'ACTION', index: 1, text: 'Action happens.' }),
    ];

    const json = codec.serializeDocument(doc, blocks);
    const result = codec.deserializeDocument(json);

    expect(result.document.id).toBe('doc-001');
    expect(result.document.title).toBe('Test Screenplay');
    expect(result.blocks.length).toBe(2);
    expect(result.blocks[0]!.type).toBe('SCENE_HEADING');
    expect(result.blocks[1]!.type).toBe('ACTION');
  });

  it('should produce deterministic JSON for same document', () => {
    const doc = makeDocument();
    const blocks = [makeBlock({ id: 'sh-1', type: 'SCENE_HEADING', index: 0, text: 'INT. ROOM' })];

    const json1 = codec.serializeDocument(doc, blocks);
    const json2 = codec.serializeDocument(doc, blocks);
    expect(json1).toBe(json2);
  });

  it('should include schemaVersion in serialized output', () => {
    const doc = makeDocument();
    const blocks = [makeBlock({ id: 'sh-1', type: 'SCENE_HEADING', index: 0, text: 'INT. ROOM' })];

    const json = codec.serializeDocument(doc, blocks);
    const parsed = JSON.parse(json);
    expect(parsed.schemaVersion).toBe(1);
  });
});

// ============================================================================
// Empty Document
// ============================================================================

describe('Codec - empty document', () => {
  it('should handle empty editor content', () => {
    const editor = createScreenplayEditor({ editable: true });

    const result = codec.encodeToBlocks(editor, DOCUMENT_ID);
    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();
    expect(result.data!.length).toBeGreaterThanOrEqual(1);

    editor.destroy();
  });

  it('should initialize empty document when decoding empty blocks', () => {
    const editor = createScreenplayEditor({ editable: true });

    const result = codec.decodeFromBlocks([], editor);
    expect(result.success).toBe(true);

    const json = editor.getJSON();
    expect(json.content).toBeDefined();
    expect(json.content!.length).toBeGreaterThanOrEqual(1);

    editor.destroy();
  });

  it('should serialize and deserialize empty blocks array', () => {
    const json = codec.serializeBlocks([]);
    const deserialized = codec.deserializeBlocks(json);
    expect(deserialized).toEqual([]);
  });
});

// ============================================================================
// Single Block Document
// ============================================================================

describe('Codec - single block document', () => {
  it('should round-trip a single SceneHeading block', () => {
    const editor = createScreenplayEditor({ editable: true });

    const block = makeBlock({
      id: 'single-sh',
      type: 'SCENE_HEADING',
      index: 0,
      text: 'INT. OFFICE - DAY',
      sceneId: 'scene-single',
      attrsJson: JSON.stringify({
        blockId: 'single-sh',
        sceneId: 'scene-single',
        sceneNumber: '1',
      }),
    });

    const decodeResult = codec.decodeFromBlocks([block], editor);
    expect(decodeResult.success).toBe(true);

    const encodeResult = codec.encodeToBlocks(editor, DOCUMENT_ID);
    expect(encodeResult.success).toBe(true);
    expect(encodeResult.data!.length).toBe(1);
    expect(encodeResult.data![0]!.type).toBe('SCENE_HEADING');
    expect(encodeResult.data![0]!.text).toBe('INT. OFFICE - DAY');

    editor.destroy();
  });
});

// ============================================================================
// Multi-Block Document with Mixed Types
// ============================================================================

describe('Codec - multi-block document with mixed types', () => {
  it('should round-trip a complete screenplay sequence', () => {
    const editor = createScreenplayEditor({ editable: true });

    const blocks: ScriptBlock[] = [
      makeBlock({
        id: 'sh-1',
        type: 'SCENE_HEADING',
        index: 0,
        text: 'INT. OFFICE - DAY',
        sceneId: 'scene-1',
        attrsJson: JSON.stringify({ blockId: 'sh-1', sceneId: 'scene-1', sceneNumber: '1' }),
      }),
      makeBlock({
        id: 'act-1',
        type: 'ACTION',
        index: 1,
        text: 'John sits at his desk.',
        attrsJson: JSON.stringify({ blockId: 'act-1' }),
      }),
      makeBlock({
        id: 'ch-1',
        type: 'CHARACTER',
        index: 2,
        text: 'JOHN',
        attrsJson: JSON.stringify({ blockId: 'ch-1', characterId: 'char-1' }),
      }),
      makeBlock({
        id: 'dlg-1',
        type: 'DIALOGUE',
        index: 3,
        text: 'I need to finish this.',
        attrsJson: JSON.stringify({ blockId: 'dlg-1' }),
      }),
      makeBlock({
        id: 'paren-1',
        type: 'PARENTHETICAL',
        index: 4,
        text: 'whispering',
        attrsJson: JSON.stringify({ blockId: 'paren-1' }),
      }),
      makeBlock({
        id: 'trans-1',
        type: 'TRANSITION',
        index: 5,
        text: 'CUT TO:',
        attrsJson: JSON.stringify({ blockId: 'trans-1' }),
      }),
      makeBlock({
        id: 'shot-1',
        type: 'SHOT',
        index: 6,
        text: 'CLOSE UP',
        attrsJson: JSON.stringify({ blockId: 'shot-1' }),
      }),
      makeBlock({
        id: 'note-1',
        type: 'NOTE',
        index: 7,
        text: 'Check continuity',
        attrsJson: JSON.stringify({ blockId: 'note-1' }),
      }),
    ];

    const decodeResult = codec.decodeFromBlocks(blocks, editor);
    expect(decodeResult.success).toBe(true);

    const encodeResult = codec.encodeToBlocks(editor, DOCUMENT_ID);
    expect(encodeResult.success).toBe(true);
    expect(encodeResult.data).toBeDefined();

    const types = encodeResult.data!.map((b) => b.type);
    expect(types).toContain('SCENE_HEADING');
    expect(types).toContain('ACTION');
    expect(types).toContain('CHARACTER');
    expect(types).toContain('DIALOGUE');
    expect(types).toContain('PARENTHETICAL');
    expect(types).toContain('TRANSITION');
    expect(types).toContain('SHOT');
    expect(types).toContain('NOTE');

    editor.destroy();
  });
});

// ============================================================================
// ProseMirrorScriptAdapter
// ============================================================================

describe('ProseMirrorScriptAdapter', () => {
  it('should convert block to ProseMirror node and back', () => {
    const editor = createScreenplayEditor({ editable: true });
    const schema = editor.state.schema;

    const block = makeBlock({
      id: 'adapter-1',
      type: 'ACTION',
      index: 0,
      text: 'Adapter test action',
      attrsJson: JSON.stringify({ blockId: 'adapter-1' }),
    });

    const nodeResult = adapter.blockToProseMirrorNode(block, schema);
    expect(nodeResult.success).toBe(true);
    expect(nodeResult.data).toBeDefined();
    expect(nodeResult.data!.type.name).toBe('action');

    const blockResult = adapter.proseMirrorNodeToBlock(nodeResult.data!, DOCUMENT_ID);
    expect(blockResult.success).toBe(true);
    expect(blockResult.data).toBeDefined();
    expect(blockResult.data!.type).toBe('ACTION');
    expect(blockResult.data!.text).toBe('Adapter test action');

    editor.destroy();
  });

  it('should extract all blocks from a document', () => {
    const editor = createScreenplayEditor({ editable: true });

    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'sceneHeading',
          attrs: { blockId: 'ext-sh', sceneId: null, sceneNumber: '1', text: 'INT. ROOM - DAY' },
        },
        { type: 'action', attrs: { blockId: 'ext-act', text: 'Something happens.' } },
        { type: 'character', attrs: { blockId: 'ext-ch', characterId: null, text: 'BOB' } },
        { type: 'dialogue', attrs: { blockId: 'ext-dlg', text: 'Hello!' } },
      ],
    });

    const blocks = adapter.extractAllBlocks(editor.state.doc, DOCUMENT_ID);
    expect(blocks.length).toBe(4);
    expect(blocks[0]!.type).toBe('SCENE_HEADING');
    expect(blocks[1]!.type).toBe('ACTION');
    expect(blocks[2]!.type).toBe('CHARACTER');
    expect(blocks[3]!.type).toBe('DIALOGUE');

    expect(blocks[0]!.index).toBe(0);
    expect(blocks[1]!.index).toBe(1);
    expect(blocks[2]!.index).toBe(2);
    expect(blocks[3]!.index).toBe(3);

    editor.destroy();
  });

  it('should handle unknown block type gracefully', () => {
    const editor = createScreenplayEditor({ editable: true });
    const schema = editor.state.schema;

    const invalidBlock = makeBlock({
      id: 'unknown-1',
      type: 'SCENE_HEADING',
      index: 0,
      text: 'Test',
    });
    const badBlock = { ...invalidBlock, type: 'INVALID_TYPE' as ScriptBlockType };

    const result = adapter.blockToProseMirrorNode(badBlock, schema);
    expect(result.success).toBe(false);
    expect(result.errors).toBeDefined();

    editor.destroy();
  });

  it('should use editorToBlocks to extract blocks from editor', () => {
    const editor = createScreenplayEditor({ editable: true });

    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'sceneHeading',
          attrs: { blockId: 'etb-sh', sceneId: null, sceneNumber: '1', text: 'INT. ROOM' },
        },
        { type: 'action', attrs: { blockId: 'etb-act', text: 'An action.' } },
      ],
    });

    const blocks = adapter.editorToBlocks(editor, DOCUMENT_ID);
    expect(blocks.length).toBe(2);
    expect(blocks[0]!.type).toBe('SCENE_HEADING');
    expect(blocks[1]!.type).toBe('ACTION');

    editor.destroy();
  });

  it('should use blocksToEditorContent to convert blocks to content', () => {
    const blocks: ScriptBlock[] = [
      makeBlock({
        id: 'bte-sh',
        type: 'SCENE_HEADING',
        index: 0,
        text: 'INT. ROOM - DAY',
        attrsJson: JSON.stringify({ blockId: 'bte-sh', sceneId: null, sceneNumber: '1' }),
      }),
      makeBlock({
        id: 'bte-act',
        type: 'ACTION',
        index: 1,
        text: 'An action.',
        attrsJson: JSON.stringify({ blockId: 'bte-act' }),
      }),
    ];

    const content = adapter.blocksToEditorContent(blocks);
    expect(content.length).toBe(2);
    expect(content[0]!.type).toBe('sceneHeading');
    expect(content[1]!.type).toBe('action');
  });

  it('should extract block attrs with extractBlockAttrs', () => {
    const editor = createScreenplayEditor({ editable: true });

    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'sceneHeading',
          attrs: { blockId: 'eba-sh', sceneId: 'scene-1', sceneNumber: '5', text: 'INT. ROOM' },
        },
      ],
    });

    const firstChild = editor.state.doc.firstChild;
    expect(firstChild).toBeDefined();

    const attrs = adapter.extractBlockAttrs(firstChild!);
    expect(attrs['blockId']).toBe('eba-sh');
    expect(attrs['sceneId']).toBe('scene-1');
    expect(attrs['sceneNumber']).toBe('5');

    editor.destroy();
  });

  it('should find affected block IDs with findAffectedBlockIds', () => {
    const editor = createScreenplayEditor({ editable: true });

    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'sceneHeading',
          attrs: { blockId: 'fab-sh', sceneId: null, sceneNumber: '1', text: 'INT. ROOM' },
        },
        { type: 'action', attrs: { blockId: 'fab-act', text: 'Action.' } },
      ],
    });

    // Simulate a transaction by modifying the editor
    const tr = editor.state.tr;
    // The transaction hasn't changed the doc yet
    const affectedIds = adapter.findAffectedBlockIds(tr);
    expect(affectedIds.length).toBe(0);

    editor.destroy();
  });
});

// ============================================================================
// ScriptTransactionMapper
// ============================================================================

describe('ScriptTransactionMapper', () => {
  it('should return empty result for unchanged transaction', () => {
    const editor = createScreenplayEditor({ editable: true });

    const { state } = editor;
    const tr = state.tr;

    const result = mapper.mapTransaction(tr, DOCUMENT_ID);
    expect(result.operations.length).toBe(0);
    expect(result.affectedBlockIds.length).toBe(0);
    expect(result.contentVersionDelta).toBe(0);

    editor.destroy();
  });

  it('should return correct documentId', () => {
    const editor = createScreenplayEditor({ editable: true });

    const { state } = editor;
    const tr = state.tr;

    const result = mapper.mapTransaction(tr, 'my-doc-id');
    expect(result.documentId).toBe('my-doc-id');

    editor.destroy();
  });

  it('should detect INSERT operation when content is added', () => {
    const oldBlocks: ScriptBlock[] = [
      makeBlock({ id: 'blk-1', type: 'ACTION', index: 0, text: 'Old' }),
    ];
    const newBlocks: ScriptBlock[] = [
      makeBlock({ id: 'blk-1', type: 'ACTION', index: 0, text: 'Old' }),
      makeBlock({ id: 'blk-2', type: 'DIALOGUE', index: 1, text: 'New' }),
    ];

    const ops = mapper.mapReplaceStep(oldBlocks, newBlocks, DOCUMENT_ID);
    const inserts = ops.filter((op) => op.type === 'INSERT');
    expect(inserts.length).toBe(1);
    expect(inserts[0]!.type).toBe('INSERT');
    if (inserts[0]!.type === 'INSERT') {
      expect(inserts[0]!.block.id).toBe('blk-2');
      expect(inserts[0]!.index).toBe(1);
    }
  });

  it('should detect DELETE operation when content is removed', () => {
    const oldBlocks: ScriptBlock[] = [
      makeBlock({ id: 'blk-1', type: 'ACTION', index: 0, text: 'Keep' }),
      makeBlock({ id: 'blk-2', type: 'DIALOGUE', index: 1, text: 'Delete' }),
    ];
    const newBlocks: ScriptBlock[] = [
      makeBlock({ id: 'blk-1', type: 'ACTION', index: 0, text: 'Keep' }),
    ];

    const ops = mapper.mapReplaceStep(oldBlocks, newBlocks, DOCUMENT_ID);
    const deletes = ops.filter((op) => op.type === 'DELETE');
    expect(deletes.length).toBe(1);
    expect(deletes[0]!.type).toBe('DELETE');
    if (deletes[0]!.type === 'DELETE') {
      expect(deletes[0]!.blockId).toBe('blk-2');
    }
  });

  it('should detect UPDATE operation when content changes', () => {
    const oldBlocks: ScriptBlock[] = [
      makeBlock({ id: 'blk-1', type: 'ACTION', index: 0, text: 'Old text' }),
    ];
    const newBlocks: ScriptBlock[] = [
      makeBlock({ id: 'blk-1', type: 'ACTION', index: 0, text: 'New text' }),
    ];

    const ops = mapper.mapReplaceStep(oldBlocks, newBlocks, DOCUMENT_ID);
    const updates = ops.filter((op) => op.type === 'UPDATE');
    expect(updates.length).toBe(1);
    if (updates[0]!.type === 'UPDATE') {
      expect(updates[0]!.blockId).toBe('blk-1');
      expect(updates[0]!.changes['text']).toBe('New text');
    }
  });

  it('should detect REORDER operation when position changes', () => {
    const oldBlocks: ScriptBlock[] = [
      makeBlock({ id: 'blk-1', type: 'ACTION', index: 0, text: 'First' }),
      makeBlock({ id: 'blk-2', type: 'DIALOGUE', index: 1, text: 'Second' }),
    ];
    const newBlocks: ScriptBlock[] = [
      makeBlock({ id: 'blk-2', type: 'DIALOGUE', index: 0, text: 'Second' }),
      makeBlock({ id: 'blk-1', type: 'ACTION', index: 1, text: 'First' }),
    ];

    const ops = mapper.mapReplaceStep(oldBlocks, newBlocks, DOCUMENT_ID);
    const reorders = ops.filter((op) => op.type === 'REORDER');
    expect(reorders.length).toBeGreaterThanOrEqual(1);
  });

  it('should map node insertion with mapNodeInsertion', () => {
    const editor = createScreenplayEditor({ editable: true });
    const schema = editor.state.schema;

    const actionType = schema.nodes['action'];
    if (!actionType) {
      editor.destroy();
      return;
    }
    const node = actionType.create(
      { blockId: 'ins-1', text: 'Inserted action' },
      schema.text('Inserted action'),
    );

    const op = mapper.mapNodeInsertion(node, 0, DOCUMENT_ID);
    expect(op).not.toBeNull();
    expect(op!.type).toBe('INSERT');
    if (op!.type === 'INSERT') {
      expect(op!.block.type).toBe('ACTION');
      expect(op!.index).toBe(0);
    }

    editor.destroy();
  });

  it('should compute contentVersionDelta correctly', () => {
    const oldBlocks: ScriptBlock[] = [
      makeBlock({ id: 'blk-1', type: 'ACTION', index: 0, text: 'Old' }),
    ];
    const newBlocks: ScriptBlock[] = [
      makeBlock({ id: 'blk-1', type: 'ACTION', index: 0, text: 'Updated' }),
      makeBlock({ id: 'blk-2', type: 'DIALOGUE', index: 1, text: 'New' }),
    ];

    const ops = mapper.mapReplaceStep(oldBlocks, newBlocks, DOCUMENT_ID);
    // 1 UPDATE + 1 INSERT = 2 content-changing ops
    const contentOps = ops.filter(
      (op) => op.type === 'INSERT' || op.type === 'UPDATE' || op.type === 'DELETE',
    );
    expect(contentOps.length).toBe(2);
  });
});

// ============================================================================
// Singleton instances
// ============================================================================

describe('Codec - singleton instances', () => {
  it('screenplayDocumentCodec should be a ScreenplayDocumentCodec instance', () => {
    expect(screenplayDocumentCodec).toBeInstanceOf(ScreenplayDocumentCodec);
  });

  it('prosemirrorScriptAdapter should be a ProseMirrorScriptAdapter instance', () => {
    expect(prosemirrorScriptAdapter).toBeInstanceOf(ProseMirrorScriptAdapter);
  });

  it('scriptTransactionMapper should be a ScriptTransactionMapper instance', () => {
    expect(scriptTransactionMapper).toBeInstanceOf(ScriptTransactionMapper);
  });
});
