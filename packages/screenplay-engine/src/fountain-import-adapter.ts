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
const SCENE_HEADING_RE = /^(INT\.|EXT\.|INT\.\/EXT\.|I\/E\.)/i;
const TRANSITION_RE =
  /^(CUT TO:|DISSOLVE TO:|FADE OUT\.|FADE IN:|SMASH CUT TO:|MATCH CUT TO:|JUMP CUT TO:|TIME CUT:|END OF .+:)/i;
const PARENTHETICAL_RE = /^\s*\(.+\)\s*$/;
const NOTE_RE = /^\[\[(.+)\]\]$/;
const CHARACTER_RE = /^([A-Z][A-Z0-9 \-']*)(\s*\((V\.O\.|O\.S\.|O\.C\.|CONT'D|BEAT|PAUSE)\))?$/;
const TYPE_OVERRIDE_RE =
  /^!>(SCENE_HEADING|ACTION|CHARACTER|DIALOGUE|PARENTHETICAL|TRANSITION|SHOT|NOTE)$/;
export class FountainImportAdapter implements ImportAdapter {
  readonly format = 'fountain' as const;
  parse(content: string, documentId: string): ImportResult {
    const warnings: ImportWarning[] = [];
    const unboundScenes: UnboundSceneInfo[] = [];
    const blockTypeCounts: Record<string, number> = {};
    for (const type of SCRIPT_BLOCK_TYPES) {
      blockTypeCounts[type] = 0;
    }
    const lines = content.split(/\r?\n/);
    const blocks: CreateScriptBlockInput[] = [];
    let blockIndex = 0;
    let i = 0;
    let currentCharacter: string | null = null;
    let dialogueLines: string[] = [];
    while (i < lines.length) {
      const line = assertDefined(
        lines[i],
        'Expected defined value (lines[i]) in fountain-import-adapter.ts',
      );
      const trimmed = line.trim();
      if (trimmed === '') {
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
      const overrideMatch = trimmed.match(TYPE_OVERRIDE_RE);
      if (overrideMatch) {
        const overrideType = overrideMatch[1] as ScriptBlockType;
        i++;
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
      if (SCENE_HEADING_RE.test(trimmed)) {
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
        unboundScenes.push({
          blockIndex: blockIndex - 1,
          sceneHeading: trimmed.toUpperCase(),
          sceneId: null,
        });
        i++;
        continue;
      }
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
      if (currentCharacter) {
        dialogueLines.push(trimmed);
        i++;
        continue;
      }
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
export class FountainExportAdapter implements ExportAdapter {
  readonly format = 'fountain' as const;
  render(blocks: readonly ScriptBlock[]): string {
    const lines: string[] = [];
    let prevType: ScriptBlockType | null = null;
    for (const block of blocks) {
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
