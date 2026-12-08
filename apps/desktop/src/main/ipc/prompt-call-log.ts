import type { PromptCallLogEntry, PromptCallLogView } from '@hairuibo/ipc-contracts';
export type PromptCallEvent = Pick<PromptCallLogEntry, 'level' | 'text'>;
interface Run {
  status: PromptCallLogView['status'];
  entries: PromptCallLogEntry[];
}
const MAX_RUNS = 8;
const MAX_ENTRIES = 300;
const MAX_TEXT = 600;
export class PromptCallLog {
  private readonly runs = new Map<string, Run>();
  begin(requestId: string): void {
    this.runs.delete(requestId);
    this.runs.set(requestId, { status: 'running', entries: [] });
    for (const oldest of [...this.runs.keys()].slice(0, Math.max(0, this.runs.size - MAX_RUNS)))
      this.runs.delete(oldest);
  }
  add(requestId: string, event: PromptCallEvent): void {
    const run = this.runs.get(requestId);
    if (run === undefined || run.entries.length >= MAX_ENTRIES) return;
    run.entries.push({
      at: new Date().toISOString(),
      level: event.level,
      text: event.text.slice(0, MAX_TEXT),
    });
  }
  finish(requestId: string, status: 'done' | 'failed' | 'cancelled'): void {
    const run = this.runs.get(requestId);
    if (run !== undefined) run.status = status;
  }
  read(requestId: string): PromptCallLogView {
    const run = this.runs.get(requestId);
    return run === undefined
      ? { requestId, status: 'unknown', entries: [] }
      : { requestId, status: run.status, entries: run.entries.map((entry) => ({ ...entry })) };
  }
  clear(): void {
    this.runs.clear();
  }
}
