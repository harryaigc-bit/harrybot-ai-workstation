export const GEMINI_ACTIVITY_CHANGED = 'hairuibo:agent:gemini-activity-changed';
export interface GeminiMcpActivityEntry {
  readonly id: string;
  readonly status: 'running' | 'done' | 'failed' | 'review' | 'saved' | 'partial' | 'reported';
  readonly title: string;
  readonly updatedAt: string;
  readonly tool?: string;
  readonly storyId?: string;
  readonly candidateId?: string;
  readonly revisionId?: string;
  readonly details: readonly string[];
}
export interface GeminiMcpActivity {
  readonly state: 'offline' | 'waiting-for-link' | 'linked';
  readonly entries: readonly GeminiMcpActivityEntry[];
  readonly totalEntries?: number;
  readonly runs?: readonly GeminiRunStatus[];
}
import type { GeminiRunStatus } from './gemini-creative-run';
