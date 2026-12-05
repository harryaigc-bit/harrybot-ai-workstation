export type GeminiRunPhase = 'foundation' | 'cast' | 'outline' | 'scene' | 'audit' | 'complete';
export interface GeminiRunStatus {
  readonly id: string;
  readonly title: string;
  readonly storyId: string | null;
  readonly status: 'active' | 'paused' | 'stopped' | 'done' | 'discarded';
  readonly phase: GeminiRunPhase;
  readonly sceneCount: number;
  readonly completedScenes: number;
  readonly stepLabel?: string;
  readonly auditNote?: string;
  readonly queuedNotes: number;
  readonly batchPaused?: boolean;
  readonly recovery?: { readonly outlinedScenes: number; readonly writtenScenes: number; readonly revision?: number };
  readonly scenes: readonly { id: string; title: string; written: boolean }[];
}
export type GeminiRunControl =
  | { action: 'pause' | 'resume' | 'discard'; jobId: string }
  | { action: 'note'; jobId: string; text: string }
  | { action: 'redo'; jobId: string; sceneId: string }
  | { action: 'reconcile'; jobId: string; expectedRevision: number };
