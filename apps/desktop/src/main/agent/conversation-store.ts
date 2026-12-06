import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { CodexConversationSummary, CodexMessage, CodexView } from '../../shared/codex';
import { AgentError, projectIdentifier } from './contracts';

const DEFAULT_TITLE = '新对话';
const MAX_HISTORY_BYTES = 32 * 1024 * 1024;
const MAX_CONVERSATIONS = 50;

export const savedConversationSchema = z.object({
  toolsetVersion: z.number().int().optional(),
  threadStartMessageId: z.string().max(200).optional(),
  threadId: z.string().min(1).max(200).nullable(),
  messages: z
    .array(
      z.object({
        id: z.string().max(200),
        role: z.enum(['user', 'assistant', 'activity']),
        text: z.string().max(250_000),
        imageId: z.string().uuid().optional(),
        imagePrompt: z.string().max(12_000).optional(),
      }),
    )
    .transform((messages) => messages.slice(-4000)),
});

export type SavedConversationData = z.infer<typeof savedConversationSchema>;

interface ConversationMeta {
  id: string;
  title: string;
  customTitle?: boolean;
  updatedAt: string;
  messageCount: number;
  threadId: string | null;
}

interface ConversationIndex {
  activeId: string;
  items: ConversationMeta[];
}

const indexSchema = z.object({
  activeId: z.string().uuid(),
  items: z.array(
    z.object({
      id: z.string().uuid(),
      title: z.string().min(1).max(80),
      customTitle: z.boolean().optional(),
      updatedAt: z.string(),
      messageCount: z.number().int().min(0),
      threadId: z.string().min(1).max(200).nullable(),
    }),
  ),
});

function writeJsonAtomic(filePath: string, value: unknown): void {
  const tmp = `${filePath}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value));
  renameSync(tmp, filePath);
}

/** Derive a concise human-readable title from the first user prompt in a conversation. */
export function deriveConversationTitle(messages: readonly CodexMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.text.trim().length > 0);
  if (!firstUser) return DEFAULT_TITLE;
  const raw = firstUser.text.trim();
  const marker = '【想创作什么】';
  const markerIdx = raw.indexOf(marker);
  const focus = markerIdx >= 0 ? raw.slice(markerIdx + marker.length).trim() : raw;
  const line =
    focus
      .split(/\r?\n/u)
      .map((item) => item.trim())
      .find((item) => item.length > 0 && !item.startsWith('【')) ?? focus;
  const clean = line.replace(/\s+/gu, ' ').trim();
  if (!clean) return DEFAULT_TITLE;
  return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean;
}

function toSummary(item: ConversationMeta): CodexConversationSummary {
  return {
    id: item.id,
    title: item.title,
    updatedAt: item.updatedAt,
    messageCount: item.messageCount,
    threadId: item.threadId,
  };
}

/**
 * Stores multiple named conversations per project and engine while seamlessly migrating any
 * existing single-conversation legacy file on first read or save.
 */
export class ConversationStore {
  constructor(
    private readonly baseDirectory: string,
    private readonly legacyFileFor: (projectId: string) => string,
  ) {}

  private scopeDir(projectId: string): string {
    const safeProject = projectIdentifier.parse(projectId);
    return join(this.baseDirectory, 'conversations', safeProject);
  }

  private indexFile(projectId: string): string {
    return join(this.scopeDir(projectId), 'index.json');
  }

  private itemFile(projectId: string, conversationId: string): string {
    const safeId = z.string().uuid().parse(conversationId);
    return join(this.scopeDir(projectId), `${safeId}.json`);
  }

  private readConversationFile(filePath: string): SavedConversationData | null {
    if (!existsSync(filePath)) return null;
    if (statSync(filePath).size > MAX_HISTORY_BYTES) {
      throw new AgentError('HISTORY_TOO_LARGE', '对话记录过大，请检查本机记录。');
    }
    return savedConversationSchema.parse(JSON.parse(readFileSync(filePath, 'utf8')));
  }

  private ensureIndex(projectId: string): ConversationIndex {
    const dir = this.scopeDir(projectId);
    const idxFile = this.indexFile(projectId);
    if (existsSync(idxFile)) {
      const parsed = indexSchema.parse(JSON.parse(readFileSync(idxFile, 'utf8')));
      if (parsed.items.length > 0) {
        if (!parsed.items.some((item) => item.id === parsed.activeId)) {
          parsed.activeId = parsed.items[0]!.id;
          writeJsonAtomic(idxFile, parsed);
        }
        return parsed;
      }
    }

    mkdirSync(dir, { recursive: true });
    const legacy = this.readConversationFile(this.legacyFileFor(projectId));
    const id = randomUUID();
    const now = new Date().toISOString();
    const data: SavedConversationData = legacy ?? { threadId: null, messages: [] };
    const count = data.messages.filter((m) => m.role !== 'activity').length;
    const meta: ConversationMeta = {
      id,
      title: deriveConversationTitle(data.messages),
      updatedAt: now,
      messageCount: count,
      threadId: data.threadId,
    };
    const index: ConversationIndex = { activeId: id, items: [meta] };
    writeJsonAtomic(this.itemFile(projectId, id), data);
    writeJsonAtomic(idxFile, index);
    return index;
  }

  private sortedSummaries(index: ConversationIndex): CodexConversationSummary[] {
    return [...index.items]
      .sort((a, b) => {
        if (a.id === index.activeId && b.updatedAt === a.updatedAt) return -1;
        return b.updatedAt.localeCompare(a.updatedAt);
      })
      .map(toSummary);
  }

  list(projectId: string): { activeId: string; items: CodexConversationSummary[] } {
    const index = this.ensureIndex(projectId);
    return { activeId: index.activeId, items: this.sortedSummaries(index) };
  }

  readActive(projectId: string): {
    id: string;
    data: SavedConversationData | null;
    items: CodexConversationSummary[];
  } {
    const index = this.ensureIndex(projectId);
    const data = this.readConversationFile(this.itemFile(projectId, index.activeId));
    return { id: index.activeId, data, items: this.sortedSummaries(index) };
  }

  saveActive(
    projectId: string,
    data: SavedConversationData,
  ): { id: string; items: CodexConversationSummary[] } {
    const index = this.ensureIndex(projectId);
    const parsed = savedConversationSchema.parse(data);
    const target = index.items.find((item) => item.id === index.activeId);
    const now = new Date().toISOString();
    const messageCount = parsed.messages.filter((m) => m.role !== 'activity').length;
    if (target) {
      target.threadId = parsed.threadId;
      target.messageCount = messageCount;
      target.updatedAt = now;
      if (!target.customTitle && (target.title === DEFAULT_TITLE || target.title === '默认对话')) {
        const derived = deriveConversationTitle(parsed.messages);
        if (derived !== DEFAULT_TITLE) target.title = derived;
      }
    }
    mkdirSync(this.scopeDir(projectId), { recursive: true });
    writeJsonAtomic(this.itemFile(projectId, index.activeId), parsed);
    writeJsonAtomic(this.indexFile(projectId), index);
    return { id: index.activeId, items: this.sortedSummaries(index) };
  }

  create(
    projectId: string,
    title?: string,
  ): { id: string; items: CodexConversationSummary[] } {
    const index = this.ensureIndex(projectId);
    const cleanTitle = title?.trim().slice(0, 80) || DEFAULT_TITLE;
    const id = randomUUID();
    const now = new Date().toISOString();
    const meta: ConversationMeta = {
      id,
      title: cleanTitle,
      ...(title?.trim() ? { customTitle: true } : {}),
      updatedAt: now,
      messageCount: 0,
      threadId: null,
    };
    index.items.unshift(meta);
    if (index.items.length > MAX_CONVERSATIONS) {
      // Drop the oldest empty/least-used item beyond MAX_CONVERSATIONS.
      const sorted = [...index.items].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
      const victim = sorted.find((item) => item.id !== id && item.messageCount === 0) ?? sorted[0];
      if (victim && victim.id !== id) {
        index.items = index.items.filter((item) => item.id !== victim.id);
        rmSync(this.itemFile(projectId, victim.id), { force: true });
      }
    }
    index.activeId = id;
    mkdirSync(this.scopeDir(projectId), { recursive: true });
    writeJsonAtomic(this.itemFile(projectId, id), { threadId: null, messages: [] });
    writeJsonAtomic(this.indexFile(projectId), index);
    return { id, items: this.sortedSummaries(index) };
  }

  select(
    projectId: string,
    conversationId: string,
  ): {
    id: string;
    data: SavedConversationData | null;
    items: CodexConversationSummary[];
  } {
    const index = this.ensureIndex(projectId);
    const target = index.items.find((item) => item.id === conversationId);
    if (!target) {
      throw new AgentError('CONVERSATION_NOT_FOUND', '未找到所选对话。');
    }
    index.activeId = target.id;
    writeJsonAtomic(this.indexFile(projectId), index);
    const data = this.readConversationFile(this.itemFile(projectId, target.id));
    return { id: target.id, data, items: this.sortedSummaries(index) };
  }

  rename(
    projectId: string,
    conversationId: string,
    title: string,
  ): CodexConversationSummary[] {
    const clean = title.trim().slice(0, 80);
    if (!clean) {
      throw new AgentError('CONVERSATION_TITLE_INVALID', '对话名称不能为空。');
    }
    const index = this.ensureIndex(projectId);
    const target = index.items.find((item) => item.id === conversationId);
    if (!target) {
      throw new AgentError('CONVERSATION_NOT_FOUND', '未找到所选对话。');
    }
    target.title = clean;
    target.customTitle = true;
    writeJsonAtomic(this.indexFile(projectId), index);
    return this.sortedSummaries(index);
  }

  remove(
    projectId: string,
    conversationId: string,
  ): {
    activeId: string;
    removedActive: boolean;
    data: SavedConversationData | null;
    items: CodexConversationSummary[];
  } {
    const index = this.ensureIndex(projectId);
    const exists = index.items.some((item) => item.id === conversationId);
    if (!exists) {
      throw new AgentError('CONVERSATION_NOT_FOUND', '未找到所选对话。');
    }
    const removedActive = index.activeId === conversationId;
    index.items = index.items.filter((item) => item.id !== conversationId);
    rmSync(this.itemFile(projectId, conversationId), { force: true });

    if (index.items.length === 0) {
      const freshId = randomUUID();
      const now = new Date().toISOString();
      index.items.push({
        id: freshId,
        title: DEFAULT_TITLE,
        updatedAt: now,
        messageCount: 0,
        threadId: null,
      });
      index.activeId = freshId;
      writeJsonAtomic(this.itemFile(projectId, freshId), { threadId: null, messages: [] });
    } else if (removedActive) {
      const next = [...index.items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]!;
      index.activeId = next.id;
    }

    writeJsonAtomic(this.indexFile(projectId), index);
    const data = this.readConversationFile(this.itemFile(projectId, index.activeId));
    return {
      activeId: index.activeId,
      removedActive,
      data,
      items: this.sortedSummaries(index),
    };
  }
}

export function enrichConversationView(store: ConversationStore, view: CodexView): CodexView {
  if (!view.projectId) return view;
  const { activeId, items } = store.list(view.projectId);
  return { ...view, conversationId: activeId, conversations: items };
}

export type ConversationCommand =
  | { action: 'newConversation'; projectId?: string; title?: string }
  | { action: 'selectConversation'; projectId?: string; conversationId: string }
  | { action: 'renameConversation'; projectId?: string; conversationId: string; title: string }
  | { action: 'deleteConversation'; projectId?: string; conversationId: string };

export async function handleConversationCommand(
  store: ConversationStore,
  engineBusyCode: string,
  command: ConversationCommand,
  session: {
    snapshot(): CodexView;
    connect(projectId: string): Promise<CodexView>;
    disconnect(): CodexView | Promise<CodexView>;
    syncHistory(projectId: string, saved: SavedConversationData | null): CodexView;
    refreshView(): CodexView;
  },
): Promise<CodexView> {
  const snap = session.snapshot();
  if (['running', 'stopping', 'connecting'].includes(snap.status)) {
    throw new AgentError(engineBusyCode, '请先停止当前任务后再切换或管理对话。');
  }
  const projectId = command.projectId ?? snap.projectId;
  if (!projectId) {
    throw new AgentError('PROJECT_NOT_OPEN', '请先连接或打开项目。');
  }
  const isConnectedHere =
    snap.projectId === projectId && ['ready', 'error'].includes(snap.status);

  const loadHistory = async (data: SavedConversationData | null): Promise<CodexView> => {
    // Reconnecting can persist the in-memory view to the newly active conversation.
    const view = session.syncHistory(projectId, data);
    return enrichConversationView(store, isConnectedHere ? await session.connect(projectId) : view);
  };

  switch (command.action) {
    case 'newConversation': {
      if (isConnectedHere) await session.disconnect();
      store.create(projectId, command.title);
      return loadHistory(null);
    }
    case 'selectConversation': {
      if (isConnectedHere) await session.disconnect();
      const selected = store.select(projectId, command.conversationId);
      return loadHistory(selected.data);
    }
    case 'renameConversation': {
      store.rename(projectId, command.conversationId, command.title);
      if (snap.projectId === projectId) {
        return enrichConversationView(store, session.refreshView());
      }
      if (snap.status === 'disconnected') {
        return enrichConversationView(
          store,
          session.syncHistory(projectId, store.readActive(projectId).data),
        );
      }
      return enrichConversationView(store, snap);
    }
    case 'deleteConversation': {
      const targetBefore = store.readActive(projectId);
      const deletingActive = targetBefore.id === command.conversationId;
      if (isConnectedHere && deletingActive) await session.disconnect();
      const removed = store.remove(projectId, command.conversationId);
      if (removed.removedActive) {
        return loadHistory(removed.data);
      }
      if (snap.projectId === projectId) {
        return enrichConversationView(store, session.refreshView());
      }
      return enrichConversationView(store, snap);
    }
  }
}
