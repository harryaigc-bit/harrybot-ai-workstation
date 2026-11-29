/**
 * Plain Text Import/Export Adapter (M07-18)
 *
 * Minimal plain-text format for screenplay content.
 * All blocks are treated as ACTION type by default.
 * Scene headings are detected by INT./EXT. prefix.
 *
 * Import Rules:
 * - Lines starting with INT. or EXT. → SCENE_HEADING
 * - Empty lines separate blocks
 * - Everything else → ACTION
 * - All scene headings are UNBOUND (sceneId: null)
 *
 * Export Rules:
 * - SCENE_HEADING → uppercase line
 * - All other types → plain text
 * - Blank line between blocks
 */

import type {
  ImportAdapter,
  ExportAdapter,
  ImportResult,
  ImportWarning,
  UnboundSceneInfo,
} from './script-import-export';
import type { ScriptBlock, ScriptBlockType, CreateScriptBlockInput } from './types';
import { SCRIPT_BLOCK_TYPES } from './types';
import { assertDefined } from '@hairuibo/shared-types';

// ============================================================================
// Constants
// ============================================================================

/** Regex for scene heading: starts with INT. or EXT. (case-insensitive) */
const SCENE_HEADING_RE = /^(INT\.|EXT\.|INT\.\/EXT\.|I\/E\.)/i;

// ============================================================================
// Import Adapter
// ============================================================================

export class PlainTextImportAdapter implements ImportAdapter {
  readonly format = 'plain_text' as const;

  parse(content: string, documentId: string): ImportResult {
    const warnings: ImportWarning[] = [];
    const unboundScenes: UnboundSceneInfo[] = [];
    const blockTypeCounts: Record<string, number> = {};

    // Initialize counts
    for (const type of SCRIPT_BLOCK_TYPES) {
      blockTypeCounts[type] = 0;
    }

    const lines = content.split(/\r?\n/);
    const blocks: CreateScriptBlockInput[] = [];
    let blockIndex = 0;

    // Group non-empty lines into paragraphs (separated by blank lines)
    let currentParagraph: string[] = [];

    for (let i = 0; i <= lines.length; i++) {
      const line =
        i < lines.length
          ? assertDefined(
              lines[i],
              'Expected defined value (lines[i]) in plain-text-import-adapter.ts',
            )
          : '';
      const trimmed = line.trim();

      if (trimmed === '') {
        // End of paragraph
        if (currentParagraph.length > 0) {
          const text = currentParagraph.join('\n');

          // Check if this is a scene heading
          if (SCENE_HEADING_RE.test(text)) {
            const type: ScriptBlockType = 'SCENE_HEADING';
            blockTypeCounts[type] = (blockTypeCounts[type] ?? 0) + 1;
            blocks.push({
              documentId,
              index: blockIndex++,
              type,
              text: text.toUpperCase(),
            });
            unboundScenes.push({
              blockIndex: blockIndex - 1,
              sceneHeading: text.toUpperCase(),
              sceneId: null,
            });
          } else {
            const type: ScriptBlockType = 'ACTION';
            blockTypeCounts[type] = (blockTypeCounts[type] ?? 0) + 1;
            blocks.push({
              documentId,
              index: blockIndex++,
              type,
              text,
            });
          }
          currentParagraph = [];
        }
      } else {
        currentParagraph.push(trimmed);
      }
    }

    return {
      blocks,
      report: {
        format: 'plain_text',
        totalBlocks: blocks.length,
        blockTypeCounts: blockTypeCounts,
        unboundScenes,
        warnings,
        hasErrors: false,
      },
    };
  }
}

// ============================================================================
// Export Adapter
// ============================================================================

export class PlainTextExportAdapter implements ExportAdapter {
  readonly format = 'plain_text' as const;

  render(blocks: readonly ScriptBlock[]): string {
    const paragraphs: { readonly text: string; readonly isSceneBreak: boolean }[] = [];

    for (let index = 0; index < blocks.length; index++) {
      const block = assertDefined(
        blocks[index],
        'Expected defined value (blocks[index]) in plain-text-import-adapter.ts',
      );
      let rendered: string;
      switch (block.type) {
        case 'SCENE_HEADING':
          rendered = block.text.toUpperCase();
          break;
        case 'CHARACTER':
          rendered = block.text.toUpperCase();
          break;
        case 'TRANSITION':
          rendered = block.text.toUpperCase();
          break;
        default:
          rendered = block.text;
      }
      paragraphs.push({
        text: rendered,
        isSceneBreak: index > 0 && block.type === 'SCENE_HEADING',
      });
    }

    return paragraphs
      .map((item, index) => (index === 0 ? item.text : `${item.isSceneBreak ? '\n\n\n\n\n\n' : '\n\n'}${item.text}`))
      .join('');
  }
}
