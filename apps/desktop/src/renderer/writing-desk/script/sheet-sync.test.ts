/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScriptBlockDto } from '@hairuibo/ipc-contracts';
import { SheetSync, attrsFor, planSync, savedOf } from './sheet-sync';
import type { ScriptWriteApi, SyncState } from './sheet-sync';
import { newBlock } from './sheet-model';
import type { SheetBlock } from './sheet-model';

function engine(): {
  api: ScriptWriteApi;
  rows: Map<string, ScriptBlockDto>;
  calls: string[];
  failNext: { on: string | null };
} {
  const rows = new Map<string, ScriptBlockDto>();
  const calls: string[] = [];
  const failNext = { on: null as string | null };
  let sequence = 0;
  const guard = (name: string): void => {
    calls.push(name);
    if (failNext.on === name) {
      failNext.on = null;
      throw new Error(`${name} failed`);
    }
  };
  const api: ScriptWriteApi = {
    addScriptBlock: vi.fn(async (request: Parameters<ScriptWriteApi['addScriptBlock']>[0]) => {
      guard('add');
      sequence += 1;
      const block: ScriptBlockDto = {
        id: `e${sequence}`,
        documentId: request.documentId,
        sceneId: request.sceneId ?? null,
        index: request.index,
        type: request.type,
        text: request.text ?? '',
        attrsJson: request.attrsJson ?? null,
        marksJson: null,
        metadataJson: null,
        createdAt: '',
        updatedAt: '',
      };
      rows.set(block.id, block);
      return block;
    }),
    updateScriptBlock: vi.fn(
      async (request: Parameters<ScriptWriteApi['updateScriptBlock']>[0]) => {
        guard('update');
        const found = rows.get(request.blockId);
        if (!found) throw new Error('missing');
        const next: ScriptBlockDto = {
          ...found,
          ...(request.type !== undefined ? { type: request.type } : {}),
          ...(request.text !== undefined ? { text: request.text } : {}),
          ...(request.sceneId !== undefined ? { sceneId: request.sceneId } : {}),
          ...(request.attrsJson !== undefined ? { attrsJson: request.attrsJson } : {}),
        };
        rows.set(next.id, next);
        return next;
      },
    ),
    removeScriptBlock: vi.fn(
      async (request: Parameters<ScriptWriteApi['removeScriptBlock']>[0]) => {
        guard('remove');
        rows.delete(request.blockId);
        return { removed: true };
      },
    ),
    reorderScriptBlocks: vi.fn(
      async (request: Parameters<ScriptWriteApi['reorderScriptBlocks']>[0]) => {
        guard('reorder');
        request.orderedBlockIds.forEach((id, index) => {
          const found = rows.get(id);
          if (found) rows.set(id, { ...found, index });
        });
        return { blocks: [...rows.values()].sort((a, b) => a.index - b.index) };
      },
    ),
  };
  return { api, rows, calls, failNext };
}

describe('planSync', () => {
  const saved = (blocks: ScriptBlockDto[]): Map<string, ReturnType<typeof savedOf>> =>
    new Map(blocks.map((block) => [block.id, savedOf(block)]));
  const row = (
    patch: Partial<ScriptBlockDto> & Pick<ScriptBlockDto, 'id' | 'index'>,
  ): ScriptBlockDto => ({
    documentId: 'd',
    sceneId: null,
    type: 'ACTION',
    text: '',
    attrsJson: null,
    marksJson: null,
    metadataJson: null,
    createdAt: '',
    updatedAt: '',
    ...patch,
  });

  it('plans nothing when nothing changed', () => {
    const blocks: SheetBlock[] = [{ ...newBlock('action', '字'), id: 'a' }];
    expect(planSync(saved([row({ id: 'a', index: 0, text: '字' })]), blocks)).toEqual({
      removes: [],
      updates: [],
      adds: [],
    });
  });

  it('plans a text update, a type update and the scene of the group', () => {
    const heading = { ...newBlock('heading', '1', 's1'), id: 'h' };
    const body = { ...newBlock('action', '新字'), id: 'a' };
    const plan = planSync(
      saved([
        row({ id: 'h', index: 0, type: 'ACTION', text: '1' }),
        row({ id: 'a', index: 1, text: '旧字' }),
      ]),
      [heading, body],
    );
    expect(plan.updates).toEqual([
      {
        id: 'h',
        fields: { type: 'SCENE_HEADING', sceneId: 's1', attrsJson: '{"sceneId":"s1"}' },
      },
      { id: 'a', fields: { text: '新字', sceneId: 's1' } },
    ]);
  });

  it('plans removes for blocks that are gone and adds for new or stale ones', () => {
    const plan = planSync(saved([row({ id: 'a', index: 0 }), row({ id: 'gone', index: 1 })]), [
      { ...newBlock('action', 'x'), id: 'a' },
      newBlock('char', '阿岚'),
      { ...newBlock('action', 'y'), id: 'resurrected-by-undo' },
    ]);
    expect(plan.removes).toEqual(['gone']);
    expect(plan.adds.map((add) => [add.index, add.type, add.text])).toEqual([
      [1, 'CHARACTER', '阿岚'],
      [2, 'ACTION', 'y'],
    ]);
  });

  it('keeps other heading attributes and drops the scene when a heading is retyped', () => {
    expect(attrsFor({ ...newBlock('heading', '', 's1'), attrsJson: '{"sceneNumber":"3"}' })).toBe(
      '{"sceneNumber":"3","sceneId":"s1"}',
    );
    expect(attrsFor({ ...newBlock('action'), attrsJson: '{"sceneId":"s1"}' })).toBeNull();
    expect(attrsFor({ ...newBlock('action'), attrsJson: '{"x":1}' })).toBe('{"x":1}');
    expect(attrsFor({ ...newBlock('action'), attrsJson: 'not json' })).toBeNull();
  });
});

describe('SheetSync', () => {
  let eng: ReturnType<typeof engine>;
  let blocks: SheetBlock[];
  let states: SyncState[];
  let sync: SheetSync;
  const write = async (): Promise<void> => {
    sync.markDirty();
    await sync.flush();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    eng = engine();
    blocks = [newBlock('heading', '1　渡轮站', 's1'), newBlock('action', '她抵达。')];
    states = [];
    sync = new SheetSync({
      projectId: 'p',
      api: eng.api,
      getBlocks: () => blocks,
      ensureDocument: () => Promise.resolve('d'),
      onState: (state) => states.push(state),
    });
  });
  afterEach(() => {
    sync.dispose();
    vi.useRealTimers();
  });

  it('writes new blocks with their scene and assigns the engine ids', async () => {
    sync.markDirty();
    await vi.advanceTimersByTimeAsync(700);
    expect(blocks.map((block) => block.id)).toEqual(['e1', 'e2']);
    expect([...eng.rows.values()].map((row) => [row.index, row.type, row.sceneId])).toEqual([
      [0, 'SCENE_HEADING', 's1'],
      [1, 'ACTION', 's1'],
    ]);
    expect(states.at(-1)).toBe('idle');
  });

  it('waits for the delay and writes once for a burst of edits', async () => {
    sync.markDirty();
    await vi.advanceTimersByTimeAsync(300);
    expect(eng.calls).toHaveLength(0);
    sync.markDirty();
    await vi.advanceTimersByTimeAsync(300);
    expect(eng.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(eng.calls).toEqual(['add', 'add']);
  });

  it('updates, inserts in the middle and reorders so the engine order matches', async () => {
    await write();
    const [heading, action] = blocks;
    const inserted = newBlock('char', '阿岚');
    blocks.splice(1, 0, inserted);
    if (action) action.text = '她抵达雾港。';
    expect(heading?.id).toBe('e1');
    await write();
    expect(
      [...eng.rows.values()].sort((a, b) => a.index - b.index).map((row) => [row.index, row.text]),
    ).toEqual([
      [0, '1　渡轮站'],
      [1, '阿岚'],
      [2, '她抵达雾港。'],
    ]);
    expect(eng.calls).toContain('reorder');
  });

  it('removes deleted blocks and does not reorder when the order already matches', async () => {
    await write();
    blocks.pop();
    eng.calls.length = 0;
    await write();
    expect(eng.calls).toEqual(['remove']);
    expect(eng.rows.size).toBe(1);
  });

  it('reports a failure, keeps the edit pending and writes it on the next flush', async () => {
    eng.failNext.on = 'add';
    sync.markDirty();
    await expect(sync.flush()).rejects.toThrow('add failed');
    expect(states.at(-1)).toBe('failed');
    expect(sync.hasPending()).toBe(true);
    await sync.flush();
    expect(states.at(-1)).toBe('idle');
    expect(eng.rows.size).toBe(2);
  });

  it('picks up edits made while a pass is running', async () => {
    sync.markDirty();
    const running = sync.flush();
    blocks.push(newBlock('action', '之后写的'));
    sync.markDirty();
    await running;
    await sync.flush();
    expect(eng.rows.size).toBe(3);
  });

  it('removes a block that was deleted while it was being added', async () => {
    sync.markDirty();
    const running = sync.flush();
    blocks.pop();
    await running;
    await sync.flush();
    expect(eng.rows.size).toBe(1);
  });
});
