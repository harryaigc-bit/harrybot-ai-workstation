export type GeminiRunPhase =
  | 'foundation'
  | 'cast'
  | 'cast_skeleton'
  | 'character_deepen'
  | 'outline'
  | 'scene'
  | 'audit'
  | 'complete';
export const CREATIVE_AUTO_DRIVERS = ['assistant_api', 'antigravity', 'codex'] as const;
export type CreativeAutoDriver = (typeof CREATIVE_AUTO_DRIVERS)[number];
export type CreativeRunDriver = 'gemini_mcp' | CreativeAutoDriver;
export const GEMINI_STEP_WAIT_NOTICE_MS = 5 * 60 * 1000;
export interface CreativeRunBrief {
  title: string;
  platform: 'MOVIE' | 'SHORT_DRAMA';
  requirements: string;
  characterCount: number;
  sceneCount: number;
}
export interface GeminiRunStatus {
  readonly id: string;
  readonly title: string;
  readonly storyId: string | null;
  readonly status: 'active' | 'paused' | 'stopped' | 'done' | 'discarded';
  readonly phase: GeminiRunPhase;
  readonly sceneCount: number;
  readonly completedScenes: number;
  readonly stepLabel?: string;
  /** When the current unfinished web step was last issued to Gemini. */
  readonly waitingSince?: number;
  readonly auditNote?: string;
  readonly queuedNotes: number;
  readonly pendingNotes?: readonly string[];
  readonly batchPaused?: boolean;
  readonly driver?: CreativeRunDriver;
  readonly autoRunning?: boolean;
  readonly lastError?: string;
  readonly recovery?: { readonly outlinedScenes: number; readonly writtenScenes: number; readonly revision?: number };
  readonly scenes: readonly { id: string; title: string; written: boolean }[];
}
export type GeminiRunControl =
  | { action: 'pause' | 'resume' | 'discard' | 'dismiss'; jobId: string }
  | { action: 'note'; jobId: string; text: string }
  | { action: 'redo'; jobId: string; sceneId: string }
  | { action: 'reconcile'; jobId: string; expectedRevision: number };
