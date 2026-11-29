/** Native assistant transport identities, not persisted API model profiles. */
export const CODEX_PLANNING_MODEL_ID = 'c0de0000-0000-5000-8000-000000000001';
export const CODEX_PLANNING_PROVIDER_ID = 'c0de0000-0000-5000-8000-000000000002';
export const ANTIGRAVITY_PLANNING_MODEL_ID = 'c0de0000-0000-5000-8000-000000000003';
export const ANTIGRAVITY_PLANNING_PROVIDER_ID = 'c0de0000-0000-5000-8000-000000000004';
export const DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID = 'gemini-4-neon-medium';

export interface AntigravityPlanningModelOption {
  readonly id: string;
  readonly label: string;
}

export const FALLBACK_ANTIGRAVITY_PLANNING_MODELS: readonly AntigravityPlanningModelOption[] = [
  { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
  { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)' },
  { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
  { id: 'gemini-3.8-flash-medium', label: 'Gemini 3.8 Flash (Medium)' },
  { id: 'gemini-3.8-flash-low', label: 'Gemini 3.8 Flash (Low)' },
  { id: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash (High)' },
  { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
  { id: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)' },
  { id: 'gemini-pro-orchestrator-argon', label: 'Orchestrator (Argon)' },
  { id: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)' },
  { id: 'gemini-4-argon-medium', label: 'Gemini 4 Argon (Medium)' },
  { id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)' },
  { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
  { id: 'claude-sonnet-5-5-low', label: 'Claude Sonnet 5.5 (Low)' },
  { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
];

export function isCliPlanning(id: string): boolean {
  return id === CODEX_PLANNING_MODEL_ID || id === ANTIGRAVITY_PLANNING_MODEL_ID;
}
