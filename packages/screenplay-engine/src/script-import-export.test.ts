/**
 * Script Import/Export Service Tests (M07-18)
 *
 * Tests for:
 * - JsonImportAdapter / JsonExportAdapter (roundtrip)
 * - FountainImportAdapter / FountainExportAdapter
 * - PlainTextImportAdapter / PlainTextExportAdapter
 * - ScriptImportExportService (coordinator)
 * - ImportReport (stats, warnings, UNBOUND scenes)
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from './test-helpers/sqlite-adapter';
import {
  runProjectMigrations,
  insertProjectRow,
  insertStoryRow,
  insertActRow,
  insertSequenceRow,
  insertSceneRow,
  insertScriptDocumentRow,
  insertScriptBlockRow,
} from './test-helpers/migration-setup';
import type { BetterSqlite3Database } from './test-helpers/sqlite-adapter';
import { ScriptImportExportService } from './script-import-export';
import type { ImportExportFormat } from './script-import-export';
import { JsonImportAdapter, JsonExportAdapter } from './json-import-adapter';
import { FountainImportAdapter, FountainExportAdapter } from './fountain-import-adapter';
import { PlainTextImportAdapter, PlainTextExportAdapter } from './plain-text-import-adapter';
import { ScriptBlockRepository } from './script-block-repository';
import { ScriptDocumentRepository } from './script-document-repository';
import { ScriptVersionService } from './script-version-service';
import { ScriptVersionRepository } from './script-version-repository';
import { ScriptReferenceRepository } from './script-reference-repository';
import type { VersionCodec } from './script-version-service';
import type { ScriptBlock } from './types';
import { HairuiboError } from '@hairuibo/error-codes';

// ============================================================================
// Test Codec (for version service)
// ============================================================================

const testCodec: VersionCodec = {
  serializeBlocks(blocks: ScriptBlock[]): string {
    return JSON.stringify(blocks);
  },
  computeChecksum(data: string): string {
    let hash = 0;
    for (let i = 0; i < data.length; i++) {
      const char = data.charCodeAt(i);
      hash = ((hash << 5) - hash + char) | 0;
    }
    return Math.abs(hash).toString(16).padStart(8, '0');
  },
};

// ============================================================================
// Test IDs
// ============================================================================

const PROJECT_ID = 'proj-001';
const STORY_ID = 'story-001';
const ACT_ID = 'act-001';
const SEQ_ID = 'seq-001';
const SCENE_1 = 'scene-001';
const DOC_ID = 'doc-001';

// ============================================================================
// Setup
// ============================================================================

let db: BetterSqlite3Database;
let blockRepo: ScriptBlockRepository;
let docRepo: ScriptDocumentRepository;
let importExportService: ScriptImportExportService;

function setupTestData(): void {
  insertProjectRow(db, PROJECT_ID);
  insertStoryRow(db, STORY_ID, PROJECT_ID);
  insertActRow(db, ACT_ID, PROJECT_ID, STORY_ID);
  insertSequenceRow(db, SEQ_ID, PROJECT_ID, ACT_ID);
  insertSceneRow(db, SCENE_1, PROJECT_ID, SEQ_ID, 'Scene 1');
  insertScriptDocumentRow(db, DOC_ID, PROJECT_ID, STORY_ID);
}

function addBlocks(): void {
  insertScriptBlockRow(db, 'blk-1', DOC_ID, 0, 'SCENE_HEADING', 'INT. OFFICE - DAY', SCENE_1);
  insertScriptBlockRow(db, 'blk-2', DOC_ID, 1, 'ACTION', 'John enters the room.');
  insertScriptBlockRow(db, 'blk-3', DOC_ID, 2, 'CHARACTER', 'JOHN');
  insertScriptBlockRow(db, 'blk-4', DOC_ID, 3, 'DIALOGUE', 'Hello, world.');
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  db = createTestDatabase();
  runProjectMigrations(db);
  setupTestData();
  addBlocks();

  blockRepo = new ScriptBlockRepository(db as unknown as import('better-sqlite3').Database);
  docRepo = new ScriptDocumentRepository(db as unknown as import('better-sqlite3').Database);
  const versionRepo = new ScriptVersionRepository(
    db as unknown as import('better-sqlite3').Database,
  );
  const refRepo = new ScriptReferenceRepository(db as unknown as import('better-sqlite3').Database);
  const versionService = new ScriptVersionService(
    versionRepo,
    docRepo,
    blockRepo,
    refRepo,
    testCodec,
  );

  importExportService = new ScriptImportExportService(
    blockRepo,
    docRepo,
    [new JsonImportAdapter(), new FountainImportAdapter(), new PlainTextImportAdapter()],
    [new JsonExportAdapter(), new FountainExportAdapter(), new PlainTextExportAdapter()],
    versionService,
  );
});

// ============================================================================
// JSON Adapter Tests
// ============================================================================

describe('JsonImportAdapter', () => {
  const adapter = new JsonImportAdapter();

  it('should parse valid JSON screenplay', () => {
    const content = JSON.stringify({
      format: 'hairuibo-screenplay-json',
      version: 1,
      blocks: [
        { index: 0, type: 'SCENE_HEADING', text: 'INT. OFFICE - DAY' },
        { index: 1, type: 'ACTION', text: 'John enters.' },
        { index: 2, type: 'CHARACTER', text: 'JOHN' },
        { index: 3, type: 'DIALOGUE', text: 'Hello.' },
      ],
    });

    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks.length).toBe(4);
    expect(result.report.totalBlocks).toBe(4);
    expect(result.report.hasErrors).toBe(false);
  });

  it('should report error for invalid JSON', () => {
    const result = adapter.parse('{ invalid json }', 'doc-1');
    expect(result.blocks.length).toBe(0);
    expect(result.report.hasErrors).toBe(true);
    expect(result.report.warnings[0]!.code).toBe('JSON_PARSE_FAILED');
  });

  it('should report error for missing blocks array', () => {
    const content = JSON.stringify({ format: 'hairuibo-screenplay-json', version: 1 });
    const result = adapter.parse(content, 'doc-1');
    expect(result.report.hasErrors).toBe(true);
    expect(result.report.warnings.some((w) => w.code === 'JSON_INVALID_BLOCKS')).toBe(true);
  });

  it('should warn on format mismatch', () => {
    const content = JSON.stringify({
      format: 'other-format',
      version: 1,
      blocks: [{ index: 0, type: 'ACTION', text: 'Test' }],
    });

    const result = adapter.parse(content, 'doc-1');
    expect(result.report.warnings.some((w) => w.code === 'JSON_FORMAT_MISMATCH')).toBe(true);
  });

  it('should warn on version mismatch', () => {
    const content = JSON.stringify({
      format: 'hairuibo-screenplay-json',
      version: 99,
      blocks: [{ index: 0, type: 'ACTION', text: 'Test' }],
    });

    const result = adapter.parse(content, 'doc-1');
    expect(result.report.warnings.some((w) => w.code === 'JSON_VERSION_MISMATCH')).toBe(true);
  });

  it('should default unknown block types to ACTION', () => {
    const content = JSON.stringify({
      format: 'hairuibo-screenplay-json',
      version: 1,
      blocks: [{ index: 0, type: 'UNKNOWN_TYPE', text: 'Test' }],
    });

    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('ACTION');
    expect(result.report.warnings.some((w) => w.code === 'JSON_UNKNOWN_BLOCK_TYPE')).toBe(true);
  });

  it('should track UNBOUND scenes', () => {
    const content = JSON.stringify({
      format: 'hairuibo-screenplay-json',
      version: 1,
      blocks: [
        { index: 0, type: 'SCENE_HEADING', text: 'INT. OFFICE - DAY', sceneId: 'scene-001' },
      ],
    });

    const result = adapter.parse(content, 'doc-1');
    expect(result.report.unboundScenes.length).toBe(1);
    expect(result.report.unboundScenes[0]!.sceneHeading).toBe('INT. OFFICE - DAY');
    expect(result.report.unboundScenes[0]!.sceneId).toBe('scene-001');
  });

  it('should count block types correctly', () => {
    const content = JSON.stringify({
      format: 'hairuibo-screenplay-json',
      version: 1,
      blocks: [
        { index: 0, type: 'SCENE_HEADING', text: 'INT. OFFICE - DAY' },
        { index: 1, type: 'ACTION', text: 'Action 1' },
        { index: 2, type: 'ACTION', text: 'Action 2' },
        { index: 3, type: 'DIALOGUE', text: 'Hello' },
      ],
    });

    const result = adapter.parse(content, 'doc-1');
    expect(result.report.blockTypeCounts['SCENE_HEADING']).toBe(1);
    expect(result.report.blockTypeCounts['ACTION']).toBe(2);
    expect(result.report.blockTypeCounts['DIALOGUE']).toBe(1);
  });
});

describe('JsonExportAdapter', () => {
  const adapter = new JsonExportAdapter();

  it('should render blocks to JSON', () => {
    const blocks: ScriptBlock[] = [
      {
        id: 'b1',
        documentId: 'd1',
        sceneId: null,
        index: 0,
        type: 'SCENE_HEADING',
        text: 'INT. OFFICE - DAY',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b2',
        documentId: 'd1',
        sceneId: null,
        index: 1,
        type: 'ACTION',
        text: 'John enters.',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const output = adapter.render(blocks);
    const parsed = JSON.parse(output);
    expect(parsed.format).toBe('hairuibo-screenplay-json');
    expect(parsed.version).toBe(1);
    expect(parsed.blocks.length).toBe(2);
  });
});

describe('JSON roundtrip', () => {
  const importAdapter = new JsonImportAdapter();
  const exportAdapter = new JsonExportAdapter();

  it('should preserve data through export → import', () => {
    const blocks: ScriptBlock[] = [
      {
        id: 'b1',
        documentId: 'd1',
        sceneId: null,
        index: 0,
        type: 'SCENE_HEADING',
        text: 'INT. OFFICE - DAY',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b2',
        documentId: 'd1',
        sceneId: null,
        index: 1,
        type: 'ACTION',
        text: 'John enters.',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b3',
        documentId: 'd1',
        sceneId: null,
        index: 2,
        type: 'CHARACTER',
        text: 'JOHN',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b4',
        documentId: 'd1',
        sceneId: null,
        index: 3,
        type: 'DIALOGUE',
        text: 'Hello.',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const exported = exportAdapter.render(blocks);
    const result = importAdapter.parse(exported, 'd1');

    expect(result.blocks.length).toBe(4);
    expect(result.blocks[0]!.type).toBe('SCENE_HEADING');
    expect(result.blocks[0]!.text).toBe('INT. OFFICE - DAY');
    expect(result.blocks[1]!.type).toBe('ACTION');
    expect(result.blocks[2]!.type).toBe('CHARACTER');
    expect(result.blocks[3]!.type).toBe('DIALOGUE');
  });
});

// ============================================================================
// Fountain Adapter Tests
// ============================================================================

describe('FountainImportAdapter', () => {
  const adapter = new FountainImportAdapter();

  it('should parse scene headings', () => {
    const content = 'INT. OFFICE - DAY\n\nJohn enters the room.';
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('SCENE_HEADING');
    expect(result.blocks[0]!.text).toBe('INT. OFFICE - DAY');
  });

  it('should parse character and dialogue', () => {
    const content = 'JOHN\nHello, world.';
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('CHARACTER');
    expect(result.blocks[0]!.text).toBe('JOHN');
    expect(result.blocks[1]!.type).toBe('DIALOGUE');
    expect(result.blocks[1]!.text).toBe('Hello, world.');
  });

  it('should parse parenthetical', () => {
    const content = 'JOHN\n(whispering)\nHello.';
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('CHARACTER');
    expect(result.blocks[1]!.type).toBe('PARENTHETICAL');
    expect(result.blocks[2]!.type).toBe('DIALOGUE');
  });

  it('should parse transitions', () => {
    const content = 'CUT TO:\n\nINT. OFFICE - DAY';
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('TRANSITION');
    expect(result.blocks[0]!.text).toBe('CUT TO:');
  });

  it('should parse notes', () => {
    const content = '[[This is a note]]\n\nSome action.';
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('NOTE');
    expect(result.blocks[0]!.text).toBe('This is a note');
  });

  it('should parse action as default', () => {
    const content = 'John walks across the room.';
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('ACTION');
  });

  it('should track UNBOUND scenes for all scene headings', () => {
    const content = 'INT. OFFICE - DAY\n\nAction.\n\nEXT. PARK - NIGHT\n\nMore action.';
    const result = adapter.parse(content, 'doc-1');
    expect(result.report.unboundScenes.length).toBe(2);
    expect(result.report.unboundScenes[0]!.sceneId).toBeNull();
    expect(result.report.unboundScenes[1]!.sceneId).toBeNull();
  });

  it('should parse type overrides', () => {
    const content = '!>SHOT\nCLOSE UP on the phone';
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('SHOT');
    expect(result.blocks[0]!.text).toBe('CLOSE UP on the phone');
  });

  it('should parse character with extension', () => {
    const content = "JOHN (V.O.)\nI can't believe it.";
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('CHARACTER');
    expect(result.blocks[1]!.type).toBe('DIALOGUE');
  });

  it('should handle multi-line dialogue', () => {
    const content = 'JOHN\nHello.\nHow are you?';
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('CHARACTER');
    expect(result.blocks[1]!.type).toBe('DIALOGUE');
    expect(result.blocks[1]!.text).toBe('Hello.\nHow are you?');
  });
});

describe('FountainExportAdapter', () => {
  const adapter = new FountainExportAdapter();

  it('should render scene headings in uppercase', () => {
    const blocks: ScriptBlock[] = [
      {
        id: 'b1',
        documentId: 'd1',
        sceneId: null,
        index: 0,
        type: 'SCENE_HEADING',
        text: 'int. office - day',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const output = adapter.render(blocks);
    expect(output).toContain('INT. OFFICE - DAY');
  });

  it('should render notes in double brackets', () => {
    const blocks: ScriptBlock[] = [
      {
        id: 'b1',
        documentId: 'd1',
        sceneId: null,
        index: 0,
        type: 'NOTE',
        text: 'This is a note',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const output = adapter.render(blocks);
    expect(output).toContain('[[This is a note]]');
  });

  it('should add blank lines between different block types', () => {
    const blocks: ScriptBlock[] = [
      {
        id: 'b1',
        documentId: 'd1',
        sceneId: null,
        index: 0,
        type: 'SCENE_HEADING',
        text: 'INT. OFFICE - DAY',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b2',
        documentId: 'd1',
        sceneId: null,
        index: 1,
        type: 'ACTION',
        text: 'Action.',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const output = adapter.render(blocks);
    expect(output).toContain('\n\n');
  });

  it('should insert 5 blank lines before non-first scene headings and roundtrip cleanly', () => {
    const blocks: ScriptBlock[] = [
      {
        id: 'b1',
        documentId: 'd1',
        sceneId: null,
        index: 0,
        type: 'SCENE_HEADING',
        text: 'INT. OFFICE - DAY',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b2',
        documentId: 'd1',
        sceneId: null,
        index: 1,
        type: 'ACTION',
        text: 'First action.',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b3',
        documentId: 'd1',
        sceneId: null,
        index: 2,
        type: 'SCENE_HEADING',
        text: 'EXT. PARK - NIGHT',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b4',
        documentId: 'd1',
        sceneId: null,
        index: 3,
        type: 'ACTION',
        text: 'Second action.',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const output = adapter.render(blocks);
    expect(output).toBe('INT. OFFICE - DAY\n\nFirst action.\n\n\n\n\n\nEXT. PARK - NIGHT\n\nSecond action.');
    const reparsed = new FountainImportAdapter().parse(output, 'd1');
    expect(reparsed.blocks.map((b) => [b.type, b.text])).toEqual([
      ['SCENE_HEADING', 'INT. OFFICE - DAY'],
      ['ACTION', 'First action.'],
      ['SCENE_HEADING', 'EXT. PARK - NIGHT'],
      ['ACTION', 'Second action.'],
    ]);
  });
});

// ============================================================================
// Plain Text Adapter Tests
// ============================================================================

describe('PlainTextImportAdapter', () => {
  const adapter = new PlainTextImportAdapter();

  it('should parse paragraphs as ACTION blocks', () => {
    const content = 'This is action.\n\nMore action here.';
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks.length).toBe(2);
    expect(result.blocks[0]!.type).toBe('ACTION');
    expect(result.blocks[1]!.type).toBe('ACTION');
  });

  it('should detect scene headings', () => {
    const content = 'INT. OFFICE - DAY\n\nSome action.';
    const result = adapter.parse(content, 'doc-1');
    expect(result.blocks[0]!.type).toBe('SCENE_HEADING');
    expect(result.blocks[1]!.type).toBe('ACTION');
  });

  it('should track UNBOUND scenes', () => {
    const content = 'INT. OFFICE - DAY\n\nEXT. PARK - NIGHT';
    const result = adapter.parse(content, 'doc-1');
    expect(result.report.unboundScenes.length).toBe(2);
  });

  it('should handle empty content', () => {
    const result = adapter.parse('', 'doc-1');
    expect(result.blocks.length).toBe(0);
    expect(result.report.totalBlocks).toBe(0);
  });
});

describe('PlainTextExportAdapter', () => {
  const adapter = new PlainTextExportAdapter();

  it('should render blocks separated by blank lines', () => {
    const blocks: ScriptBlock[] = [
      {
        id: 'b1',
        documentId: 'd1',
        sceneId: null,
        index: 0,
        type: 'SCENE_HEADING',
        text: 'INT. OFFICE - DAY',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b2',
        documentId: 'd1',
        sceneId: null,
        index: 1,
        type: 'ACTION',
        text: 'Action.',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const output = adapter.render(blocks);
    expect(output).toBe('INT. OFFICE - DAY\n\nAction.');
  });

  it('should separate consecutive scenes with 5 blank lines and roundtrip cleanly', () => {
    const blocks: ScriptBlock[] = [
      {
        id: 'b1',
        documentId: 'd1',
        sceneId: null,
        index: 0,
        type: 'SCENE_HEADING',
        text: 'INT. OFFICE - DAY',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b2',
        documentId: 'd1',
        sceneId: null,
        index: 1,
        type: 'ACTION',
        text: 'First action.',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b3',
        documentId: 'd1',
        sceneId: null,
        index: 2,
        type: 'SCENE_HEADING',
        text: 'EXT. PARK - NIGHT',
        attrsJson: null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const output = adapter.render(blocks);
    expect(output).toBe('INT. OFFICE - DAY\n\nFirst action.\n\n\n\n\n\nEXT. PARK - NIGHT');
    const reparsed = new PlainTextImportAdapter().parse(output, 'd1');
    expect(reparsed.blocks.map((b) => [b.type, b.text])).toEqual([
      ['SCENE_HEADING', 'INT. OFFICE - DAY'],
      ['ACTION', 'First action.'],
      ['SCENE_HEADING', 'EXT. PARK - NIGHT'],
    ]);
  });
});

// ============================================================================
// ScriptImportExportService Tests
// ============================================================================

describe('ScriptImportExportService', () => {
  describe('importDocument', () => {
    it('should import JSON content and replace blocks', () => {
      const content = JSON.stringify({
        format: 'hairuibo-screenplay-json',
        version: 1,
        blocks: [
          { index: 0, type: 'SCENE_HEADING', text: 'EXT. PARK - DAY' },
          { index: 1, type: 'ACTION', text: 'Birds fly overhead.' },
        ],
      });

      const report = importExportService.importDocument(DOC_ID, PROJECT_ID, content, 'json');
      expect(report.totalBlocks).toBe(2);
      expect(report.format).toBe('json');

      // Verify blocks were replaced
      const blocks = blockRepo.listByDocument(DOC_ID);
      expect(blocks.length).toBe(2);
      expect(blocks[0]!.text).toBe('EXT. PARK - DAY');
    });

    it('should throw for non-existent document', () => {
      const content = JSON.stringify({
        format: 'hairuibo-screenplay-json',
        version: 1,
        blocks: [],
      });

      expect(() =>
        importExportService.importDocument('nonexistent', PROJECT_ID, content, 'json'),
      ).toThrow(HairuiboError);
    });

    it('should throw for unsupported format', () => {
      expect(() =>
        importExportService.importDocument(DOC_ID, PROJECT_ID, 'test', 'xml' as ImportExportFormat),
      ).toThrow();
    });

    it('should update contentVersion after import', () => {
      const docBefore = docRepo.findById(DOC_ID, PROJECT_ID)!;
      const content = JSON.stringify({
        format: 'hairuibo-screenplay-json',
        version: 1,
        blocks: [{ index: 0, type: 'ACTION', text: 'New content.' }],
      });

      importExportService.importDocument(DOC_ID, PROJECT_ID, content, 'json');
      const docAfter = docRepo.findById(DOC_ID, PROJECT_ID)!;
      expect(docAfter.contentVersion).toBe(docBefore.contentVersion + 1);
    });

    it('should create version checkpoint by default', () => {
      const content = JSON.stringify({
        format: 'hairuibo-screenplay-json',
        version: 1,
        blocks: [{ index: 0, type: 'ACTION', text: 'Imported.' }],
      });

      importExportService.importDocument(DOC_ID, PROJECT_ID, content, 'json');

      // A version checkpoint should have been created
      const versionRepo = new ScriptVersionRepository(
        db as unknown as import('better-sqlite3').Database,
      );
      const versions = versionRepo.listByDocument(DOC_ID);
      const importVersion = versions.find((v) => v.label?.includes('Before import'));
      expect(importVersion).toBeDefined();
    });

    it('should import Fountain content', () => {
      const content = 'INT. OFFICE - DAY\n\nJohn enters the room.\n\nJOHN\nHello.';
      const report = importExportService.importDocument(DOC_ID, PROJECT_ID, content, 'fountain');
      expect(report.format).toBe('fountain');
      expect(report.totalBlocks).toBeGreaterThanOrEqual(3);
    });

    it('should import plain text content', () => {
      const content = 'INT. OFFICE - DAY\n\nSome action text.';
      const report = importExportService.importDocument(DOC_ID, PROJECT_ID, content, 'plain_text');
      expect(report.format).toBe('plain_text');
      expect(report.totalBlocks).toBe(2);
    });
  });

  describe('exportDocument', () => {
    it('should export document as JSON', () => {
      const output = importExportService.exportDocument(DOC_ID, PROJECT_ID, 'json');
      const parsed = JSON.parse(output);
      expect(parsed.format).toBe('hairuibo-screenplay-json');
      expect(parsed.blocks.length).toBe(4);
    });

    it('should export document as Fountain', () => {
      const output = importExportService.exportDocument(DOC_ID, PROJECT_ID, 'fountain');
      expect(output).toContain('INT. OFFICE - DAY');
    });

    it('should export document as plain text', () => {
      const output = importExportService.exportDocument(DOC_ID, PROJECT_ID, 'plain_text');
      expect(output).toContain('INT. OFFICE - DAY');
    });

    it('should throw for non-existent document', () => {
      expect(() => importExportService.exportDocument('nonexistent', PROJECT_ID, 'json')).toThrow(
        HairuiboError,
      );
    });

    it('should throw for unsupported format', () => {
      expect(() =>
        importExportService.exportDocument(DOC_ID, PROJECT_ID, 'xml' as ImportExportFormat),
      ).toThrow();
    });
  });

  describe('previewImport', () => {
    it('should parse content without modifying document', () => {
      const content = JSON.stringify({
        format: 'hairuibo-screenplay-json',
        version: 1,
        blocks: [{ index: 0, type: 'ACTION', text: 'Preview test.' }],
      });

      const result = importExportService.previewImport(content, 'json');
      expect(result.blocks.length).toBe(1);
      expect(result.report.totalBlocks).toBe(1);

      // Document should not be modified
      const blocks = blockRepo.listByDocument(DOC_ID);
      expect(blocks.length).toBe(4); // Original 4 blocks
    });
  });

  describe('exportBlocks', () => {
    it('should export blocks directly without document lookup', () => {
      const blocks = blockRepo.listByDocument(DOC_ID);
      const output = importExportService.exportBlocks(blocks, 'json');
      const parsed = JSON.parse(output);
      expect(parsed.blocks.length).toBe(4);
    });
  });

  describe('format support', () => {
    it('should report supported import formats', () => {
      const formats = importExportService.getSupportedImportFormats();
      expect(formats).toContain('json');
      expect(formats).toContain('fountain');
      expect(formats).toContain('plain_text');
    });

    it('should report supported export formats', () => {
      const formats = importExportService.getSupportedExportFormats();
      expect(formats).toContain('json');
      expect(formats).toContain('fountain');
      expect(formats).toContain('plain_text');
    });

    it('should check format support', () => {
      expect(importExportService.isImportSupported('json')).toBe(true);
      expect(importExportService.isImportSupported('xml' as ImportExportFormat)).toBe(false);
      expect(importExportService.isExportSupported('fountain')).toBe(true);
      expect(importExportService.isExportSupported('pdf' as ImportExportFormat)).toBe(false);
    });
  });
});
