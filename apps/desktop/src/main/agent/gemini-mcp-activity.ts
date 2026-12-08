import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import type { CreativeReplyPatches } from '@hairuibo/shared-types';
import { AGENT_TOOL_LABELS } from '../../shared/agent';
import type { GeminiMcpActivityEntry } from '../../shared/gemini-mcp-activity';
import { CREATIVE_PATCH_LABELS } from '../exchange/exchange-review';
import { safeAgentError } from './contracts';
import type { AgentInvoke } from './server';
import { z } from 'zod';
export const geminiProgressSchema = z.object({
  summary: z.string().trim().min(1).max(500),
  targetScenes: z.array(z.string().trim().min(1).max(100)).max(3),
  nextStep: z.string().trim().min(1).max(300),
}).strict();
const MAX_AUDIT_ENTRIES = 1000;
const MAX_DB_RECEIPTS = 1000;
const MAX_MEMORY_ENTRIES = 1000;
const MAX_WRITTEN_DETAILS = 500;
const PERSISTED_STATUSES = new Set<GeminiMcpActivityEntry['status']>([
  'done', 'failed', 'reported', 'saved', 'partial', 'review',
]);
const stringField = (value: unknown, maxLen = 256): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, maxLen) : undefined;
function extractStoryId(input: unknown, response?: unknown): string | undefined {
  const inp = object(input);
  const res = object(response);
  return stringField(inp['storyId']) ??
    stringField(res['storyId']) ??
    stringField(object(res['work'])['storyId']) ??
    stringField(object(res['story'])['id']);
}
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
function shortNames(values: readonly string[]): string {
  const names = [...new Set(values.map((name) => name.trim().slice(0, 70)).filter(Boolean))];
  return names.length > 4 ? names.slice(0, 4).join('、') + '等 ' + names.length + ' 项' : names.join('、');
}
function patchDetails(patches: CreativeReplyPatches): string[] {
  const scenes = patches.screenplayPatches ?? [];
  const characters = patches.characterPatches ?? [];
  const places = patches.assetPlanPatches?.scenes ?? [];
  const props = patches.assetPlanPatches?.props ?? [];
  return [
    scenes.length ? `正文 ${scenes.length} 场 · ${shortNames(scenes.map(({ slugline }) => slugline))}` : '',
    characters.length ? `人物 · ${shortNames(characters.map(({ name }) => name))}` : '',
    places.length ? `场景设计 · ${shortNames(places.map(({ name }) => name))}` : '',
    props.length ? `道具设计 · ${shortNames(props.map(({ name }) => name))}` : '',
  ].filter(Boolean);
}
function savedLabels(json: string | null): string[] {
  if (!json) return [];
  try {
    const ids: unknown = JSON.parse(json);
    return Array.isArray(ids) ? ids.flatMap((id) =>
      typeof id === 'string' && Object.hasOwn(CREATIVE_PATCH_LABELS, id)
        ? [CREATIVE_PATCH_LABELS[id as keyof typeof CREATIVE_PATCH_LABELS]] : []) : [];
  } catch {
    return [];
  }
}
function unboundNames(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const rows: unknown = JSON.parse(json);
    return Array.isArray(rows) ? rows.flatMap((row: unknown) => {
      const names = object(row)['names'];
      return Array.isArray(names) ? names.filter((name): name is string => typeof name === 'string') : [];
    }) : [];
  } catch {
    return [];
  }
}
interface Receipt {
  readonly storyId: string;
  readonly operationId: string;
  readonly candidateId: string | null;
  readonly revisionId: string | null;
  readonly workTitle: string;
  readonly updatedAt: string;
  readonly patchIds: string | null;
  readonly summary: string | null;
  readonly noChanges: string | null;
  readonly unboundCast: string | null;
  readonly reviewState: string | null;
}
const receiptId = (storyId: string, operationId: string) => `${storyId}:${operationId}`;
export class GeminiMcpActivityLog {
  private readonly recent = new Map<string, GeminiMcpActivityEntry>();
  private readonly writtenDetails = new Map<string, readonly string[]>();
  constructor(private readonly changed: () => void, private readonly auditDirectory?: string) {}
  reportRunFailure(reason: unknown, projectId?: string, ownerId?: string): void {
    this.persistEntry({
      id: randomUUID(), title: '网页创作任务', status: 'failed',
      updatedAt: new Date().toISOString(), details: [safeAgentError(reason).message],
    }, projectId, ownerId);
  }
  reportToolFailure(tool: string, reason: unknown, projectId?: string, ownerId?: string): void {
    const title = AGENT_TOOL_LABELS[tool as keyof typeof AGENT_TOOL_LABELS] ?? '调用工作站';
    const message = reason instanceof z.ZodError
      ? '参数校验失败：' + reason.issues.slice(0, 2)
          .map((issue) => `${issue.path.join('.') || 'root'}：${issue.message}`)
          .join('；')
      : safeAgentError(reason).message;
    this.persistEntry({
      id: randomUUID(), title, status: 'failed', tool,
      updatedAt: new Date().toISOString(), details: [message],
    }, projectId, ownerId);
  }
  private auditFile(projectId?: string, ownerId?: string): string | undefined {
    const identifier = /^[a-z0-9_-]{1,128}$/iu;
    return this.auditDirectory && projectId && ownerId && identifier.test(projectId) && identifier.test(ownerId)
      ? join(this.auditDirectory, `${projectId}.${ownerId}.json`) : undefined;
  }
  private projectAuditFiles(projectId: string): string[] {
    const identifier = /^[a-z0-9_-]{1,128}$/iu;
    if (!this.auditDirectory || !identifier.test(projectId)) return [];
    const prefix = `${projectId}.`;
    try {
      return readdirSync(this.auditDirectory)
        .filter((name) => name.startsWith(prefix) && name.endsWith('.json'))
        .map((name) => join(this.auditDirectory!, name));
    } catch {
      return [];
    }
  }
  private retainedEntries(file: string | undefined): GeminiMcpActivityEntry[] {
    if (!file) return [];
    try {
      const rows: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (!Array.isArray(rows)) return [];
      const valid: GeminiMcpActivityEntry[] = [];
      for (const raw of rows) {
        const row = object(raw);
        const status = row['status'] as GeminiMcpActivityEntry['status'];
        if (!PERSISTED_STATUSES.has(status)) continue;
        if (typeof row['id'] !== 'string' || typeof row['title'] !== 'string' ||
            typeof row['updatedAt'] !== 'string' || !Number.isFinite(Date.parse(row['updatedAt'])) ||
            !Array.isArray(row['details']) || !row['details'].every((item: unknown) => typeof item === 'string')) {
          continue;
        }
        const tool = stringField(row['tool'], 128);
        const storyId = stringField(row['storyId'], 128);
        const candidateId = stringField(row['candidateId'], 128);
        const revisionId = stringField(row['revisionId'], 128);
        valid.push({
          id: row['id'],
          status,
          title: row['title'],
          updatedAt: row['updatedAt'],
          ...(tool ? { tool } : {}),
          ...(storyId ? { storyId } : {}),
          ...(candidateId ? { candidateId } : {}),
          ...(revisionId ? { revisionId } : {}),
          details: row['details'],
        });
        if (valid.length >= MAX_AUDIT_ENTRIES) break;
      }
      return valid;
    } catch {
      return [];
    }
  }
  private persistEntry(entry: GeminiMcpActivityEntry, projectId?: string, ownerId?: string): void {
    const file = this.auditFile(projectId, ownerId);
    if (file && this.auditDirectory) {
      const temporary = file + '.' + randomUUID() + '.tmp';
      try {
        mkdirSync(this.auditDirectory, { recursive: true });
        const details = entry.details.map((message) => message.slice(0, 500));
        const sanitized: GeminiMcpActivityEntry = { ...entry, details };
        const existing = this.retainedEntries(file).filter((item) => item.id !== entry.id);
        writeFileSync(temporary, JSON.stringify([sanitized, ...existing].slice(0, MAX_AUDIT_ENTRIES)), 'utf8');
        renameSync(temporary, file);
      } catch {
        try { rmSync(temporary, { force: true }); } catch { /* An audit error must not hide the tool event. */ }
      }
    }
    this.put(entry);
  }
  private put(entry: GeminiMcpActivityEntry): void {
    this.recent.set(entry.id, entry);
    if (this.recent.size > MAX_MEMORY_ENTRIES) {
      const oldest = [...this.recent.values()].find((item) => item.status !== 'running');
      if (oldest) this.recent.delete(oldest.id);
    }
    this.changed();
  }
  track(invoke: AgentInvoke): AgentInvoke {
    return async (principal, tool, input, signal) => {
      if (tool === 'report_creative_progress') {
        signal.throwIfAborted();
        const { summary, targetScenes, nextStep } = geminiProgressSchema.parse(input);
        const storyId = extractStoryId(input);
        this.persistEntry({
          id: randomUUID(), status: 'reported', title: 'Gemini 进度上报', tool,
          updatedAt: new Date().toISOString(),
          ...(storyId ? { storyId } : {}),
          details: [summary, ...(targetScenes.length ? ['目标场次：' + targetScenes.join('、')] : []), '下一步：' + nextStep],
        }, principal.projectId, principal.id);
        return { reported: true };
      }
      const title = AGENT_TOOL_LABELS[tool as keyof typeof AGENT_TOOL_LABELS] ?? '调用工作站';
      const initialStoryId = extractStoryId(input);
      const started: GeminiMcpActivityEntry = {
        id: randomUUID(), status: 'running', title, tool,
        ...(initialStoryId ? { storyId: initialStoryId } : {}),
        updatedAt: new Date().toISOString(), details: [],
      };
      this.put(started);
      try {
        const result = await invoke(principal, tool, input, signal);
        const response = object(result);
        const updatedAt = new Date().toISOString();
        if (tool === 'save_creative_work' && (response['saved'] === true || response['pendingReview'] === true ||
            response['noChanges'] === true) &&
          typeof response['storyId'] === 'string' && typeof input['operationId'] === 'string') {
          this.recent.delete(started.id);
          if (response['saved'] === true && response['pendingReview'] !== true)
            this.writtenDetails.set(receiptId(response['storyId'], input['operationId']),
              patchDetails(input['patches'] as CreativeReplyPatches));
          if (this.writtenDetails.size > MAX_WRITTEN_DETAILS) this.writtenDetails.delete(this.writtenDetails.keys().next().value!);
          this.changed();
        } else {
          const workTitle = object(object(response['work'])['brief'])['title'];
          const storyId = extractStoryId(input, response);
          const details = typeof workTitle === 'string' ? [workTitle.slice(0, 200)] : [];
          this.persistEntry({
            ...started, updatedAt, status: 'done', tool,
            ...(storyId ? { storyId } : {}),
            details,
          }, principal.projectId, principal.id);
        }
        return result;
      } catch (error) {
        const details = [safeAgentError(error).message];
        this.persistEntry({
          ...started, updatedAt: new Date().toISOString(), status: 'failed', tool, details,
        }, principal.projectId, principal.id);
        throw error;
      }
    };
  }
  entries(db: Database.Database, projectId: string, ownerId: string): GeminiMcpActivityEntry[] {
    return this.entriesForProject(db, projectId, ownerId);
  }
  entriesForProject(db: Database.Database, projectId: string, ownerId?: string): GeminiMcpActivityEntry[] {
    const rows = (ownerId
      ? db.prepare(`
        SELECT r.story_id AS storyId, r.reply_id AS operationId, NULL AS candidateId, s.title AS workTitle,
          r.updated_at AS updatedAt, r.applied_items_json AS patchIds, NULL AS summary,
          json_extract(r.applied_sections_json, '$.mcpNoChanges') AS noChanges,
          json_extract(r.applied_sections_json, '$.mcpUnboundCast') AS unboundCast,
          json_extract(r.applied_sections_json, '$.mcpReview') AS reviewState,
          json_extract(r.applied_sections_json, '$.mcpRevisionId') AS revisionId
        FROM t_gemini_exchange_reply r JOIN t_story s ON s.id = r.story_id
        WHERE s.project_id = @projectId AND s.deleted_at IS NULL AND r.request_id = @namespace
          AND json_extract(r.applied_sections_json, '$.mcpReview') IS NOT 'superseded'
        UNION ALL
        SELECT c.story_id, c.reply_id, c.id, s.title, c.created_at,
          json_extract(c.payload_json, '$.patchIds'), json_extract(c.payload_json, '$.summary'), NULL, NULL, NULL, NULL
        FROM t_creative_exchange_candidate c JOIN t_story s ON s.id = c.story_id
        WHERE s.project_id = @projectId AND s.deleted_at IS NULL AND c.request_id = @namespace
        ORDER BY updatedAt DESC LIMIT @limit
      `).all({ projectId, namespace: 'mcp:' + ownerId, limit: MAX_DB_RECEIPTS })
      : db.prepare(`
        SELECT r.story_id AS storyId, r.reply_id AS operationId, NULL AS candidateId, s.title AS workTitle,
          r.updated_at AS updatedAt, r.applied_items_json AS patchIds, NULL AS summary,
          json_extract(r.applied_sections_json, '$.mcpNoChanges') AS noChanges,
          json_extract(r.applied_sections_json, '$.mcpUnboundCast') AS unboundCast,
          json_extract(r.applied_sections_json, '$.mcpReview') AS reviewState,
          json_extract(r.applied_sections_json, '$.mcpRevisionId') AS revisionId
        FROM t_gemini_exchange_reply r JOIN t_story s ON s.id = r.story_id
        WHERE s.project_id = @projectId AND s.deleted_at IS NULL AND r.request_id LIKE 'mcp:%'
          AND json_extract(r.applied_sections_json, '$.mcpReview') IS NOT 'superseded'
        UNION ALL
        SELECT c.story_id, c.reply_id, c.id, s.title, c.created_at,
          json_extract(c.payload_json, '$.patchIds'), json_extract(c.payload_json, '$.summary'), NULL, NULL, NULL, NULL
        FROM t_creative_exchange_candidate c JOIN t_story s ON s.id = c.story_id
        WHERE s.project_id = @projectId AND s.deleted_at IS NULL AND c.request_id LIKE 'mcp:%'
        ORDER BY updatedAt DESC LIMIT @limit
      `).all({ projectId, limit: MAX_DB_RECEIPTS })) as Receipt[];
    const byOperation = new Map<string, Receipt[]>();
    for (const row of rows) {
      const id = receiptId(row.storyId, row.operationId);
      const group = byOperation.get(id) ?? [];
      group.push(row);
      byOperation.set(id, group);
    }
    const saved: GeminiMcpActivityEntry[] = [...byOperation].map(([id, group]) => {
      const pending = group.find(({ candidateId }) => candidateId);
      const receipt = group.find(({ candidateId }) => !candidateId);
      const applied = savedLabels(receipt?.patchIds ?? null);
      const accepted = receipt && !receipt.noChanges && (applied.length > 0 || (!pending && !receipt.reviewState));
      const row = group[0]!;
      const labels = savedLabels((pending ?? row).patchIds);
      const unbound = unboundNames(receipt?.unboundCast);
      return {
        id,
        status: pending ? accepted ? 'partial' : 'review' : accepted ? 'saved' : 'done',
        title: row.workTitle,
        updatedAt: row.updatedAt,
        tool: 'save_creative_work',
        storyId: row.storyId,
        ...(pending?.candidateId ? { candidateId: pending.candidateId } : {}),
        ...(receipt?.revisionId ? { revisionId: receipt.revisionId } : {}),
        details: [
          ...(accepted && pending
            ? ['已写入 ' + applied.join('、'), '待审核 ' + labels.join('、')]
            : receipt?.noChanges ? ['内容已相同，无需写入']
              : labels.length ? [labels.join(' · ')] : !pending && receipt?.reviewState === 'pending' ? ['候选已撤回']
                : ['旧回执无字段明细']),
          ...(this.writtenDetails.get(id) ?? []),
          ...(unbound.length ? ['未关联角色 ' + shortNames(unbound)] : []),
          ...(pending?.summary ? [pending.summary.slice(0, 300)] : []),
        ],
      };
    });
    const entries = new Map<string, GeminiMcpActivityEntry>();
    const auditFiles = ownerId
      ? [this.auditFile(projectId, ownerId)].filter((f): f is string => Boolean(f))
      : this.projectAuditFiles(projectId);
    for (const file of auditFiles) {
      for (const entry of this.retainedEntries(file)) entries.set(entry.id, entry);
    }
    for (const entry of [...this.recent.values(), ...saved]) entries.set(entry.id, entry);
    return [...entries.values()]
      .sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running') || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, MAX_AUDIT_ENTRIES);
  }
}
