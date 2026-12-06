import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { ConversationStore, deriveConversationTitle } from './conversation-store';

describe('ConversationStore', () => {
  const dirs: string[] = [];

  const setup = () => {
    const dir = mkdtempSync(join(tmpdir(), 'hairuibo-conv-store-'));
    dirs.push(dir);
    const store = new ConversationStore(dir, (projectId) => join(dir, `${projectId}.json`));
    return { dir, store };
  };

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('migrates legacy single-conversation file automatically and switches cleanly between conversations', () => {
    const { dir, store } = setup();
    const projectId = randomUUID();
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, `${projectId}.json`),
      JSON.stringify({
        threadId: 'thread-legacy',
        messages: [
          {
            id: 'u1',
            role: 'user',
            text: '【想创作什么】\n十方烬第一部大纲拆解',
          },
          { id: 'a1', role: 'assistant', text: '已保存大纲。' },
        ],
      }),
    );

    const first = store.readActive(projectId);
    expect(first.data?.threadId).toBe('thread-legacy');
    expect(first.items).toHaveLength(1);
    expect(first.items[0]?.title).toBe('十方烬第一部大纲拆解');

    // Creating a second conversation keeps the migrated conversation intact.
    const second = store.create(projectId);
    expect(second.id).not.toBe(first.id);
    expect(second.items).toHaveLength(2);
    expect(store.readActive(projectId).data?.messages).toEqual([]);

    store.saveActive(projectId, {
      threadId: 'thread-2',
      messages: [{ id: 'u2', role: 'user', text: '细化第1场对白' }],
    });
    expect(store.list(projectId).items.find((i) => i.id === second.id)?.title).toBe('细化第1场对白');

    // Switching back restores thread-legacy + messages cleanly.
    const back = store.select(projectId, first.id);
    expect(back.data?.threadId).toBe('thread-legacy');
    expect(back.data?.messages).toHaveLength(2);
  });

  it('renames and removes conversations while preserving a fallback conversation', () => {
    const { store } = setup();
    const projectId = randomUUID();
    const c1 = store.create(projectId, '世界观线');
    const c2 = store.create(projectId, '对白打磨');

    const renamed = store.rename(projectId, c1.id, '第一部世界观定稿');
    expect(renamed.find((i) => i.id === c1.id)?.title).toBe('第一部世界观定稿');

    const afterDeleteActive = store.remove(projectId, c2.id);
    expect(afterDeleteActive.removedActive).toBe(true);
    expect(afterDeleteActive.items.some((i) => i.id === c1.id)).toBe(true);

    // Deleting every existing conversation creates a fresh fallback empty slot.
    let finalState = afterDeleteActive;
    while (finalState.items.length > 1) {
      finalState = store.remove(projectId, finalState.activeId);
    }
    finalState = store.remove(projectId, finalState.activeId);
    expect(finalState.items).toHaveLength(1);
    expect(finalState.items[0]?.title).toBe('新对话');
    expect(finalState.data?.messages).toEqual([]);
  });

  it('derives clean titles stripping brief boilerplate', () => {
    expect(
      deriveConversationTitle([
        {
          id: '1',
          role: 'user',
          text: '以我填写的内容为优先要求。\n\n【创作平台】电影台\n\n【想创作什么】\n写一个关于钟表匠的悬疑故事',
        },
      ]),
    ).toBe('写一个关于钟表匠的悬疑故事');
  });
});
