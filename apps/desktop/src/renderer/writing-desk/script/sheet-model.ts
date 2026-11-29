/**
 * The screenplay as an ordered list of blocks. Only a scene heading carries a scene (`sceneId`);
 * every other block belongs to the scene of the nearest heading above it, so the engine's per-block
 * binding is always derived (`engineSceneOf`), never edited by hand. A block with no `id` has not
 * been written to the engine yet.
 */
import type { ScriptBlockDto } from '@hairuibo/ipc-contracts';
import { kindOfEngineType } from './script-kinds';
import type { BlockKind } from './script-kinds';

export interface SheetBlock {
  /** Local identity (DOM `data-uid`); stable for the life of the editor. */
  uid: string;
  /** The engine block id, or null until the block has been written. */
  id: string | null;
  kind: BlockKind;
  text: string;
  /** Headings only: the outline scene this heading starts. */
  sceneId: string | null;
  /** Engine attributes of the block, kept as they are (a heading's `sceneId` is merged in on write). */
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

/** A new, untouched script: an empty scene heading and an empty action line. */
export function blankSheet(): SheetBlock[] {
  return [newBlock('heading'), newBlock('action')];
}

/** The scene a heading starts: the engine's per-block `sceneId`, else the heading's own attribute. */
function headingScene(block: ScriptBlockDto): string | null {
  if (block.sceneId) return block.sceneId;
  if (!block.attrsJson) return null;
  try {
    const attrs: unknown = JSON.parse(block.attrsJson);
    if (typeof attrs === 'object' && attrs !== null) {
      const value: unknown = Object.entries(attrs).find(([key]) => key === 'sceneId')?.[1];
      return typeof value === 'string' && value !== '' ? value : null;
    }
  } catch {
    return null;
  }
  return null;
}

export function sheetFromBlocks(blocks: readonly ScriptBlockDto[]): SheetBlock[] {
  return [...blocks]
    .sort((left, right) => left.index - right.index)
    .map((block) => {
      const kind = kindOfEngineType(block.type);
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

/** The scene each block belongs to: a heading's own scene, otherwise that of the heading above. */
export function scenesOf(blocks: readonly SheetBlock[]): (string | null)[] {
  let current: string | null = null;
  return blocks.map((block) => {
    if (block.kind === 'heading') current = block.sceneId;
    return current;
  });
}

/** The scene (if any) the block at `index` belongs to. */
export function sceneAt(blocks: readonly SheetBlock[], index: number): string | null {
  return scenesOf(blocks)[index] ?? null;
}

/** True when the scene group that `heading` starts has any written text below it. */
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
  /** Index of the heading that starts the scene (the first heading that carries it). */
  readonly index: number;
  readonly heading: string;
  /** Index of the last block of the scene's group. */
  readonly end: number;
  readonly hasBody: boolean;
}

export interface SceneState {
  readonly written: ReadonlyMap<string, WrittenScene>;
  /** Headings that carry no scene, or a scene another heading already carries (未关联场景). */
  readonly orphans: readonly { readonly index: number; readonly title: string }[];
}

/** Which outline scenes have a heading, and which headings are not linked to a (known) scene. */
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

/** Characters of the script without whitespace (the 字数 shown in the status bar). */
export function characterCount(blocks: readonly SheetBlock[]): number {
  return blocks.reduce((total, block) => total + block.text.replace(/\s+/g, '').length, 0);
}
