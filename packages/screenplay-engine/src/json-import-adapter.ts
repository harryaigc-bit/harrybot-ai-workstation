import type {
  ImportAdapter,
  ExportAdapter,
  ImportResult,
  ImportWarning,
  UnboundSceneInfo,
} from './script-import-export';
import type { ScriptBlock, ScriptBlockType, CreateScriptBlockInput } from './types';
import { SCRIPT_BLOCK_TYPES } from './types';
const FORMAT_IDENTIFIER = 'hairuibo-screenplay-json';
const FORMAT_VERSION = 1;
const VALID_BLOCK_TYPES = new Set<string>(SCRIPT_BLOCK_TYPES);
interface JsonScreenplayBlock {
  readonly index: number;
  readonly type: string;
  readonly text: string;
  readonly sceneId?: string | null;
  readonly attrsJson?: string | null;
  readonly marksJson?: string | null;
  readonly metadataJson?: string | null;
}
interface JsonScreenplayDocument {
  readonly format: string;
  readonly version: number;
  readonly blocks: readonly JsonScreenplayBlock[];
}
export class JsonImportAdapter implements ImportAdapter {
  readonly format = 'json' as const;
  parse(content: string, documentId: string): ImportResult {
    const warnings: ImportWarning[] = [];
    const unboundScenes: UnboundSceneInfo[] = [];
    const blockTypeCounts: Record<string, number> = {};
    for (const type of SCRIPT_BLOCK_TYPES) {
      blockTypeCounts[type] = 0;
    }
    let parsed: JsonScreenplayDocument;
    try {
      parsed = JSON.parse(content) as JsonScreenplayDocument;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Expected a screenplay document object');
      }
    } catch (e) {
      return {
        blocks: [],
        report: {
          format: 'json',
          totalBlocks: 0,
          blockTypeCounts: blockTypeCounts,
          unboundScenes: [],
          warnings: [
            {
              severity: 'error',
              code: 'JSON_PARSE_FAILED',
              message: `Failed to parse JSON: ${(e as Error).message}`,
            },
          ],
          hasErrors: true,
        },
      };
    }
    if (parsed.format !== FORMAT_IDENTIFIER) {
      warnings.push({
        severity: 'warning',
        code: 'JSON_FORMAT_MISMATCH',
        message: `Expected format "${FORMAT_IDENTIFIER}", got "${parsed.format}"`,
      });
    }
    if (parsed.version !== FORMAT_VERSION) {
      warnings.push({
        severity: 'warning',
        code: 'JSON_VERSION_MISMATCH',
        message: `Expected version ${FORMAT_VERSION}, got ${parsed.version}`,
      });
    }
    if (!Array.isArray(parsed.blocks)) {
      return {
        blocks: [],
        report: {
          format: 'json',
          totalBlocks: 0,
          blockTypeCounts: blockTypeCounts,
          unboundScenes: [],
          warnings: [
            ...warnings,
            {
              severity: 'error',
              code: 'JSON_INVALID_BLOCKS',
              message: 'Document does not contain a valid blocks array',
            },
          ],
          hasErrors: true,
        },
      };
    }
    const blocks: CreateScriptBlockInput[] = [];
    for (let i = 0; i < parsed.blocks.length; i++) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const block: JsonScreenplayBlock = parsed.blocks[i];
      if (!block || typeof block !== 'object' || Array.isArray(block)) {
        warnings.push({ severity: 'error', code: 'JSON_INVALID_BLOCKS', message: '正文块格式无效', blockIndex: i });
        continue;
      }
      if (!VALID_BLOCK_TYPES.has(block.type)) {
        warnings.push({
          severity: 'warning',
          code: 'JSON_UNKNOWN_BLOCK_TYPE',
          message: `Unknown block type "${block.type}" at index ${i}, defaulting to ACTION`,
          blockIndex: i,
        });
      }
      const type = VALID_BLOCK_TYPES.has(block.type) ? (block.type as ScriptBlockType) : 'ACTION';
      if (type === 'SCENE_HEADING' && block.sceneId) {
        unboundScenes.push({
          blockIndex: i,
          sceneHeading: block.text,
          sceneId: block.sceneId,
        });
      }
      blockTypeCounts[type] = (blockTypeCounts[type] ?? 0) + 1;
      blocks.push({
        documentId,
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        index: block.index ?? i,
        type,
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        text: block.text ?? '',
        sceneId: block.sceneId ?? undefined,
        attrsJson: block.attrsJson ?? undefined,
        marksJson: block.marksJson ?? undefined,
        metadataJson: block.metadataJson ?? undefined,
      });
    }
    const hasErrors = warnings.some((w) => w.severity === 'error');
    return {
      blocks,
      report: {
        format: 'json',
        totalBlocks: blocks.length,
        blockTypeCounts: blockTypeCounts,
        unboundScenes,
        warnings,
        hasErrors,
      },
    };
  }
}
export class JsonExportAdapter implements ExportAdapter {
  readonly format = 'json' as const;
  render(blocks: readonly ScriptBlock[]): string {
    const jsonBlocks: JsonScreenplayBlock[] = blocks.map((block, index) => ({
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      index: block.index ?? index,
      type: block.type,
      text: block.text,
      sceneId: block.sceneId,
      attrsJson: block.attrsJson,
      marksJson: block.marksJson,
      metadataJson: block.metadataJson,
    }));
    const doc: JsonScreenplayDocument = {
      format: FORMAT_IDENTIFIER,
      version: FORMAT_VERSION,
      blocks: jsonBlocks,
    };
    return JSON.stringify(doc, null, 2);
  }
}
