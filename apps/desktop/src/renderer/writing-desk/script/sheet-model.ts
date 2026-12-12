import type { ScriptBlockDto } from '@hairuibo/ipc-contracts';
import { isShotDirection } from '../../../shared/screenplay-shot';
import { kindOfEngineType } from './script-kinds';
import type { BlockKind } from './script-kinds';
export interface SheetBlock {
  uid: string;
  id: string | null;
  kind: BlockKind;
  text: string;
  sceneId: string | null;
  attrsJson: string | null;
}
let counter = 0;
export function newUid(): string {
  counter += 1;
  return `b${counter}`;
}
export function newBlock(kind: BlockKind, text = '', sceneId: string | null = null): SheetBlock {
  return { uid: newUid(), id: null, kind, text, sceneId, attrsJson: null };
}
export function blankSheet(): SheetBlock[] {
  return [newBlock('heading'), newBlock('action')];
}
function readAttr(block: ScriptBlockDto, key: string): unknown {
  if (!block.attrsJson) return undefined;
  try {
    const attrs: unknown = JSON.parse(block.attrsJson);
    if (typeof attrs === 'object' && attrs !== null) {
      return (attrs as Record<string, unknown>)[key];
    }
  } catch {
    return undefined;
  }
  return undefined;
}
function headingScene(block: ScriptBlockDto): string | null {
  if (block.sceneId) return block.sceneId;
  const value = readAttr(block, 'sceneId');
  return typeof value === 'string' && value !== '' ? value : null;
}
export function sheetFromBlocks(blocks: readonly ScriptBlockDto[]): SheetBlock[] {
  return [...blocks]
    .sort((left, right) => left.index - right.index)
    .map((block) => {
      // Old imports stored explicit shot cues as actions. Respect a later manual override.
      const kind = block.type === 'ACTION' && isShotDirection(block.text) &&
          readAttr(block, 'manualAction') !== true
        ? 'shot'
        : kindOfEngineType(block.type);
      return {
        uid: newUid(),
        id: block.id,
        kind,
        text: block.text,
        sceneId: kind === 'heading' ? headingScene(block) : null,
        attrsJson: block.attrsJson,
      };
    });
}
export function scenesOf(blocks: readonly SheetBlock[]): (string | null)[] {
  let current: string | null = null;
  return blocks.map((block) => {
    if (block.kind === 'heading') current = block.sceneId;
    return current;
  });
}
export function sceneAt(blocks: readonly SheetBlock[], index: number): string | null {
  return scenesOf(blocks)[index] ?? null;
}
export function groupHasBody(blocks: readonly SheetBlock[], headingIndex: number): boolean {
  for (let index = headingIndex + 1; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (!block) break;
    if (block.kind === 'heading') break;
    if (block.text.trim() !== '') return true;
  }
  return false;
}
export interface WrittenScene {
  readonly index: number;
  readonly heading: string;
  readonly end: number;
  readonly hasBody: boolean;
}
export interface SceneState {
  readonly written: ReadonlyMap<string, WrittenScene>;
  readonly orphans: readonly { readonly index: number; readonly title: string }[];
}
export function sceneState(
  blocks: readonly SheetBlock[],
  knownScenes: ReadonlySet<string>,
): SceneState {
  const written = new Map<string, WrittenScene>();
  const orphans: { index: number; title: string }[] = [];
  const headings: number[] = [];
  blocks.forEach((block, index) => {
    if (block.kind === 'heading') headings.push(index);
  });
  for (const index of headings) {
    const block = blocks[index];
    if (!block) continue;
    const sceneId = block.sceneId;
    if (sceneId && knownScenes.has(sceneId) && !written.has(sceneId)) {
      const next = headings.find((candidate) => candidate > index);
      const end = (next ?? blocks.length) - 1;
      written.set(sceneId, {
        index,
        heading: block.text.trim(),
        end,
        hasBody: groupHasBody(blocks, index),
      });
    } else {
      orphans.push({ index, title: block.text.trim() });
    }
  }
  return { written, orphans };
}
export function characterCount(blocks: readonly SheetBlock[]): number {
  return blocks.reduce((total, block) => total + block.text.replace(/\s+/g, '').length, 0);
}
