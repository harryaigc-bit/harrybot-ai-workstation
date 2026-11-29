import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { z } from 'zod';
import type { WorkflowImageTask } from '../../shared/workflow-image-task';

const projects = new Map<string, Map<string, WorkflowImageTask>>();
const listeners = new Set<(projectId: string) => void>();
const historySchema = z
  .array(
    z.object({
      id: z.string().max(512),
      title: z.string().max(100),
      provider: z.string().max(100),
      status: z.enum(['running', 'done', 'failed', 'cancelled']),
      updatedAt: z.string().max(40),
      imageId: z.string().uuid().optional(),
      assetId: z.string().uuid().optional(),
    }),
  )
  .max(200);
let historyDirectory: string | null = null;
const legacyImages = new Map<string, Promise<WorkflowImageTask[]>>();

export function configureImageTaskHistory(directory: string): void {
  historyDirectory = directory;
}

function historyFile(projectId: string): string | null {
  return historyDirectory && /^[a-z0-9-]{1,64}$/iu.test(projectId)
    ? join(historyDirectory, `${projectId}.json`)
    : null;
}

function projectTasks(projectId: string): Map<string, WorkflowImageTask> {
  const existing = projects.get(projectId);
  if (existing) return existing;
  const tasks = new Map<string, WorkflowImageTask>();
  const file = historyFile(projectId);
  if (file) {
    try {
      if (statSync(file).size <= 128 * 1024) {
        const items = historySchema.parse(JSON.parse(readFileSync(file, 'utf8')));
        for (const row of items) {
          const { imageId, assetId, ...fields } = row;
          tasks.set(row.id, {
            ...fields,
            status: row.status === 'running' ? 'failed' : row.status,
            ...(imageId ? { imageId } : {}),
            ...(assetId ? { assetId } : {}),
          });
        }
      }
    } catch {
      // Old or unavailable history does not affect a live generation.
    }
  }
  projects.set(projectId, tasks);
  return tasks;
}

export function listImageTasks(projectId: string): WorkflowImageTask[] {
  return [...projectTasks(projectId).values()];
}

/** Retain existing successful GPT Image results from the project's saved conversation. */
export async function listImageTaskFeed(
  projectId: string,
  userData: string,
): Promise<WorkflowImageTask[]> {
  let legacy = legacyImages.get(projectId);
  if (!legacy && /^[a-z0-9-]{1,64}$/iu.test(projectId)) {
    legacy = readCodexImages(join(userData, 'codex-assistant', `${projectId}.json`));
    legacyImages.set(projectId, legacy);
  }
  const oldImages = (await legacy) ?? [];
  const current = listImageTasks(projectId);
  const captured = new Set(current.map((item) => item.imageId));
  return [...current, ...oldImages.filter((item) => !captured.has(item.imageId))];
}

async function readCodexImages(file: string): Promise<WorkflowImageTask[]> {
  try {
    if ((await stat(file)).size > 4 * 1024 * 1024) return [];
    const value: unknown = JSON.parse(await readFile(file, 'utf8'));
    const parsed = z.object({ messages: z.array(z.unknown()) }).safeParse(value);
    if (!parsed.success) return [];
    const idSchema = z.object({ imageId: z.string().uuid() });
    const ids = new Set<string>();
    for (const row of parsed.data.messages.slice().reverse()) {
      const result = idSchema.safeParse(row);
      if (result.success) ids.add(result.data.imageId);
      if (ids.size === 60) break;
    }
    return [...ids].map((imageId) => ({
      id: `saved-codex:${imageId}`,
      title: '生成图片',
      provider: 'GPT Image',
      status: 'done',
      updatedAt: '',
      imageId,
    }));
  } catch {
    return [];
  }
}

export function onImageTasksChanged(listener: (projectId: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function recordImageTask(
  projectId: string,
  task: Omit<WorkflowImageTask, 'updatedAt'>,
): void {
  const tasks = projectTasks(projectId);
  const previous = tasks.get(task.id);
  if (previous && (previous.status === task.status || task.status === 'running')) return;
  tasks.delete(task.id);
  tasks.set(task.id, { ...task, updatedAt: new Date().toISOString() });
  for (const entry of tasks.values()) {
    if (tasks.size <= 80) break;
    if (entry.status !== 'running') tasks.delete(entry.id);
  }
  const file = historyFile(projectId);
  if (file && historyDirectory) {
    try {
      mkdirSync(historyDirectory, { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify([...tasks.values()].slice(-200)), 'utf8');
      renameSync(`${file}.tmp`, file);
    } catch {
      // The current task remains visible when device history cannot be written.
    }
  }
  for (const listener of listeners) {
    try {
      listener(projectId);
    } catch {
      // A renderer may close while an image is being generated.
    }
  }
}

export async function trackImageWork<T extends { sheetAssetId?: string; assetId?: string }>(
  projectId: string,
  title: string,
  provider: string,
  signal: AbortSignal,
  run: () => Promise<T>,
): Promise<T> {
  const base = { id: randomUUID(), title, provider };
  recordImageTask(projectId, { ...base, status: 'running' });
  try {
    const result = await run();
    recordImageTask(projectId, {
      ...base,
      status: 'done',
      assetId: result.assetId ?? result.sheetAssetId,
    });
    return result;
  } catch (error) {
    recordImageTask(projectId, { ...base, status: signal.aborted ? 'cancelled' : 'failed' });
    throw error;
  }
}
