import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { GeminiMcpActivityLog } from './gemini-mcp-activity';

const cleanupDirs: string[] = [];

afterEach(() => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('GeminiMcpActivityLog persistent history', () => {
  const workspace = useWorkspaceFixture();

  it('retains more than 18 records, persists across restarts, and reads offline project receipts', async () => {
    const { db, projectId } = workspace;
    const { storyId } = new WorkLinkService(db).createWithCategory(projectId, '测试长片', 'MOVIE');
    const auditDir = mkdtempSync(join(tmpdir(), 'gemini-mcp-audit-'));
    cleanupDirs.push(auditDir);

    const ownerId = 'owner-1';
    const principal = { id: ownerId, projectId, tools: ['get_creative_work' as const, 'report_creative_progress' as const, 'save_creative_work' as const] };
    const signal = new AbortController().signal;
    const log1 = new GeminiMcpActivityLog(() => {}, auditDir);

    const tracked = log1.track(async (_p, tool) => {
      if (tool === 'failing_tool') {
        throw new Error('模拟调用失败');
      }
      return { work: { storyId, brief: { title: '测试长片' } } };
    });

    for (let index = 0; index < 15; index++) {
      await tracked(principal, 'get_creative_work', { projectId, storyId }, signal);
    }
    for (let index = 0; index < 10; index++) {
      await tracked(principal, 'report_creative_progress', {
        summary: `进度节点 ${index + 1}`,
        targetScenes: [`第1场`],
        nextStep: `继续第 ${index + 2} 步`,
      }, signal);
    }
    await expect(tracked(principal, 'failing_tool', { projectId, storyId }, signal)).rejects.toThrow(/模拟调用失败/u);

    // Insert 6 persisted SQLite exchange receipts directly to verify DB + audit merge above 18 entries.
    const insertReceipt = db.prepare(`
      INSERT INTO t_gemini_exchange_reply (
        story_id, request_id, reply_id, fingerprint, applied_items_json, applied_sections_json, scene_mapping_json, submission_markdown, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (let index = 0; index < 6; index++) {
      const ts = new Date(Date.now() - (index + 1) * 1000).toISOString();
      insertReceipt.run(
        storyId,
        `mcp:${ownerId}`,
        `op-${index + 1}`,
        randomUUID(),
        JSON.stringify(['outline']),
        JSON.stringify({}),
        JSON.stringify({}),
        null,
        ts,
      );
    }

    const liveEntries = log1.entries(db, projectId, ownerId);
    expect(liveEntries.length).toBe(32);

    // Simulate app restart with a fresh GeminiMcpActivityLog instance pointing at the same auditDir.
    const log2 = new GeminiMcpActivityLog(() => {}, auditDir);
    const reloaded = log2.entries(db, projectId, ownerId);
    expect(reloaded.length).toBe(32);
    expect(reloaded.filter((entry) => entry.status === 'reported')).toHaveLength(10);
    expect(reloaded.filter((entry) => entry.status === 'failed')).toHaveLength(1);
    expect(reloaded.filter((entry) => entry.status === 'saved')).toHaveLength(6);
    expect(reloaded.filter((entry) => entry.status === 'done')).toHaveLength(15);

    // Offline project query without ownerId should still surface all persisted entries and DB receipts.
    const offlineEntries = log2.entriesForProject(db, projectId);
    expect(offlineEntries.length).toBe(32);
  });
});
