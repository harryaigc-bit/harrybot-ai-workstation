export type LocalTaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled';

export interface PromptActivity {
  readonly id: string;
  readonly title: string;
  readonly status: LocalTaskStatus;
  readonly updatedAt: string;
  readonly detail: string;
}

const events = new EventTarget();
const promptActivities = new Map<string, Map<string, PromptActivity>>();
const historyKey = (projectId: string): string => `hairuibo.workflow.prompts.${projectId}.recent`;

function projectPrompts(projectId: string): Map<string, PromptActivity> {
  const existing = promptActivities.get(projectId);
  if (existing) return existing;
  const items = new Map<string, PromptActivity>();
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(historyKey(projectId)) ?? '[]');
    if (Array.isArray(saved)) {
      for (const item of saved.slice(-60)) {
        if (
          item &&
          typeof item.id === 'string' &&
          typeof item.title === 'string' &&
          typeof item.detail === 'string' &&
          typeof item.updatedAt === 'string' &&
          ['done', 'failed', 'cancelled'].includes(item.status)
        ) {
          items.set(item.id, item as PromptActivity);
        }
      }
    }
  } catch {
    // Task history is optional when device storage is unavailable.
  }
  promptActivities.set(projectId, items);
  return items;
}

export function notifyWorkflowTasks(projectId: string): void {
  events.dispatchEvent(new CustomEvent<string>('change', { detail: projectId }));
}

export function onWorkflowTasks(projectId: string, listener: () => void): () => void {
  const update = (event: Event): void => {
    if ((event as CustomEvent<string>).detail === projectId) listener();
  };
  events.addEventListener('change', update);
  return () => events.removeEventListener('change', update);
}

export function taskStorageScopes(prefix: string): string[] {
  try {
    return Object.keys(window.localStorage)
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length));
  } catch {
    return [];
  }
}

export function publishPromptActivity(projectId: string, task: PromptActivity): void {
  const items = projectPrompts(projectId);
  const previous = items.get(task.id);
  if (previous?.status === task.status && previous.detail === task.detail) return;
  items.delete(task.id);
  items.set(task.id, task);
  for (const item of items.values()) {
    if (items.size <= 60) break;
    if (item.status !== 'running') items.delete(item.id);
  }
  if (task.status !== 'running') {
    try {
      window.localStorage.setItem(
        historyKey(projectId),
        JSON.stringify([...items.values()].filter((item) => item.status !== 'running')),
      );
    } catch {
      // Active task reporting continues without device history.
    }
  }
  notifyWorkflowTasks(projectId);
}

export function readPromptActivities(projectId: string): PromptActivity[] {
  return [...projectPrompts(projectId).values()];
}
