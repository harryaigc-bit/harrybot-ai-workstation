/**
 * Fountain Import/Export Adapter (M07-18)
 *
 * Implements the Fountain screenplay markup format.
 * Fountain is a plain-text markup language for screenwriting.
 *
 * Import Rules:
 * - Lines starting with INT. or EXT. (case-insensitive) → SCENE_HEADING
 * - ALL-CAPS lines (not preceded by INT./EXT.) → CHARACTER
 * - Text in (parentheses) after CHARACTER → PARENTHETICAL
 * - Lines after CHARACTER (until next blank/type change) → DIALOGUE
 * - Lines starting with CUT TO:, DISSOLVE TO:, etc. → TRANSITION
 * - Lines in [[double brackets]] → NOTE
 * - Everything else → ACTION
 * - UNBOUND scenes: all scene headings have null sceneId
 *
 * Export Rules:
 * - SCENE_HEADING → uppercase line with blank line before
 * - ACTION → plain text
 * - CHARACTER → ALL CAPS line
 * - PARENTHETICAL → (text) indented
 * - DIALOGUE → text indented
 * - TRANSITION → RIGHT-ALIGNED: line
 * - NOTE → [[text]]
 * - Blank line between blocks of different types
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

/** Regex for transition: ends with TO: or starts with common transitions */
const TRANSITION_RE =
  /^(CUT TO:|DISSOLVE TO:|FADE OUT\.|FADE IN:|SMASH CUT TO:|MATCH CUT TO:|JUMP CUT TO:|TIME CUT:|END OF .+:)/i;

/** Regex for parenthetical: starts with ( and ends with ) */
const PARENTHETICAL_RE = /^\s*\(.+\)\s*$/;

/** Regex for note: [[text]] */
const NOTE_RE = /^\[\[(.+)\]\]$/;

/** Regex for character name: ALL CAPS, possibly with (V.O.) or (O.S.) or (CONT'D) */
const CHARACTER_RE = /^([A-Z][A-Z0-9 \-']*)(\s*\((V\.O\.|O\.S\.|O\.C\.|CONT'D|BEAT|PAUSE)\))?$/;

/** Regex for forced type override: !>TYPE */
const TYPE_OVERRIDE_RE =
  /^!>(SCENE_HEADING|ACTION|CHARACTER|DIALOGUE|PARENTHETICAL|TRANSITION|SHOT|NOTE)$/;

// ============================================================================
// Import Adapter
// ============================================================================

export class FountainImportAdapter implements ImportAdapter {
  readonly format = 'fountain' as const;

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
    let i = 0;

    // State machine for parsing
    let currentCharacter: string | null = null;
    let dialogueLines: string[] = [];

    while (i < lines.length) {
      const line = assertDefined(
        lines[i],
        'Expected defined value (lines[i]) in fountain-import-adapter.ts',
      );
      const trimmed = line.trim();

      // Skip empty lines
      if (trimmed === '') {
        // If we were collecting dialogue, flush it
        if (dialogueLines.length > 0 && currentCharacter) {
          const type: ScriptBlockType = 'DIALOGUE';
          blockTypeCounts[type] = (blockTypeCounts[type] ?? 0) + 1;
          blocks.push({
            documentId,
            index: blockIndex++,
            type,
            text: dialogueLines.join('\n'),
          });
          dialogueLines = [];
        }
        currentCharacter = null;
        i++;
        continue;
      }

      // Check for type override
      const overrideMatch = trimmed.match(TYPE_OVERRIDE_RE);
      if (overrideMatch) {
        const overrideType = overrideMatch[1] as ScriptBlockType;
        i++; // skip the override line
        // Collect subsequent non-empty lines as the content
        const contentLines: string[] = [];
        while (
          i < lines.length &&
          assertDefined(
            lines[i],
            'Expected defined value (lines[i]) in fountain-import-adapter.ts',
          ).trim() !== ''
        ) {
          contentLines.push(
            assertDefined(
              lines[i],
              'Expected defined value (lines[i]) in fountain-import-adapter.ts',
            ).trim(),
          );
          i++;
        }
        blockTypeCounts[overrideType] = (blockTypeCounts[overrideType] ?? 0) + 1;
        blocks.push({
          documentId,
          index: blockIndex++,
          type: overrideType,
          text: contentLines.join('\n'),
        });
        continue;
      }

      // Scene heading
      if (SCENE_HEADING_RE.test(trimmed)) {
        // Flush any pending dialogue
        if (dialogueLines.length > 0 && currentCharacter) {
          blockTypeCounts['DIALOGUE'] = (blockTypeCounts['DIALOGUE'] ?? 0) + 1;
          blocks.push({
            documentId,
            index: blockIndex++,
            type: 'DIALOGUE',
            text: dialogueLines.join('\n'),
          });
          dialogueLines = [];
        }
        currentCharacter = null;

        const type: ScriptBlockType = 'SCENE_HEADING';
        blockTypeCounts[type] = (blockTypeCounts[type] ?? 0) + 1;
        blocks.push({
          documentId,
          index: blockIndex++,
          type,
          text: trimmed.toUpperCase(),
        });
        // All Fountain scene headings are UNBOUND
        unboundScenes.push({
          blockIndex: blockIndex - 1,
          sceneHeading: trimmed.toUpperCase(),
          sceneId: null,
        });
        i++;
        continue;
      }

      // Transition
      if (TRANSITION_RE.test(trimmed)) {
        if (dialogueLines.length > 0 && currentCharacter) {
          blockTypeCounts['DIALOGUE'] = (blockTypeCounts['DIALOGUE'] ?? 0) + 1;
          blocks.push({
            documentId,
            index: blockIndex++,
            type: 'DIALOGUE',
            text: dialogueLines.join('\n'),
          });
          dialogueLines = [];
        }
        currentCharacter = null;

        const type: ScriptBlockType = 'TRANSITION';
        blockTypeCounts[type] = (blockTypeCounts[type] ?? 0) + 1;
        blocks.push({
          documentId,
          index: blockIndex++,
          type,
          text: trimmed.toUpperCase(),
        });
        i++;
        continue;
      }

      // Note
      const noteMatch = trimmed.match(NOTE_RE);
      if (noteMatch) {
        if (dialogueLines.length > 0 && currentCharacter) {
          blockTypeCounts['DIALOGUE'] = (blockTypeCounts['DIALOGUE'] ?? 0) + 1;
          blocks.push({
            documentId,
            index: blockIndex++,
            type: 'DIALOGUE',
            text: dialogueLines.join('\n'),
          });
          dialogueLines = [];
        }
        currentCharacter = null;

        const type: ScriptBlockType = 'NOTE';
        blockTypeCounts[type] = (blockTypeCounts[type] ?? 0) + 1;
        blocks.push({
          documentId,
          index: blockIndex++,
          type,
          text: noteMatch[1],
        });
        i++;
        continue;
      }

      // Character name
      if (CHARACTER_RE.test(trimmed) && !currentCharacter) {
        const type: ScriptBlockType = 'CHARACTER';
        blockTypeCounts[type] = (blockTypeCounts[type] ?? 0) + 1;
        blocks.push({
          documentId,
          index: blockIndex++,
          type,
          text: trimmed,
        });
        currentCharacter = trimmed;
        i++;
        continue;
      }

      // Parenthetical (after character, before dialogue)
      if (currentCharacter && PARENTHETICAL_RE.test(trimmed)) {
        const type: ScriptBlockType = 'PARENTHETICAL';
        blockTypeCounts[type] = (blockTypeCounts[type] ?? 0) + 1;
        blocks.push({
          documentId,
          index: blockIndex++,
          type,
          text: trimmed,
        });
        i++;
        continue;
      }

      // Dialogue (after character)
      if (currentCharacter) {
        dialogueLines.push(trimmed);
        i++;
        continue;
      }

      // Default: ACTION
      const type: ScriptBlockType = 'ACTION';
      blockTypeCounts[type] = (blockTypeCounts[type] ?? 0) + 1;
      blocks.push({
        documentId,
        index: blockIndex++,
        type,
        text: trimmed,
      });
      i++;
    }

    // Flush any remaining dialogue
    if (dialogueLines.length > 0 && currentCharacter) {
      blockTypeCounts['DIALOGUE'] = (blockTypeCounts['DIALOGUE'] ?? 0) + 1;
      blocks.push({
        documentId,
        // eslint-disable-next-line no-useless-assignment
        index: blockIndex++,
        type: 'DIALOGUE',
        text: dialogueLines.join('\n'),
      });
    }

    return {
      blocks,
      report: {
        format: 'fountain',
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

export class FountainExportAdapter implements ExportAdapter {
  readonly format = 'fountain' as const;

  render(blocks: readonly ScriptBlock[]): string {
    const lines: string[] = [];
    let prevType: ScriptBlockType | null = null;

    for (const block of blocks) {
      // Keep 5 blank lines between consecutive scenes; single blank line between other different block types
      if (prevType !== null) {
        if (block.type === 'SCENE_HEADING') {
          lines.push('', '', '', '', '');
        } else if (prevType !== block.type) {
          lines.push('');
        }
      }

      switch (block.type) {
        case 'SCENE_HEADING':
          lines.push(block.text.toUpperCase());
          break;

        case 'ACTION':
          lines.push(block.text);
          break;

        case 'CHARACTER':
          lines.push(block.text.toUpperCase());
          break;

        case 'PARENTHETICAL':
          lines.push(block.text.startsWith('(') ? block.text : `(${block.text})`);
          break;

        case 'DIALOGUE':
          lines.push(block.text);
          break;

        case 'TRANSITION':
          lines.push(block.text.toUpperCase());
          break;

        case 'SHOT':
          lines.push(block.text.toUpperCase());
          break;

        case 'NOTE':
          lines.push(`[[${block.text}]]`);
          break;

        default:
          lines.push(block.text);
      }

      prevType = block.type;
    }

    return lines.join('\n');
  }
}
