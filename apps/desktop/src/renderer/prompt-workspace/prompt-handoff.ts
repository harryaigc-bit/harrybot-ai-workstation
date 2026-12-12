import type { PortfolioApi, PortfolioLoadView } from '@hairuibo/ipc-contracts';

export async function loadPromptPortfolio(
  portfolio: PortfolioApi | undefined,
  projectId: string,
  sessionId: string,
): Promise<PortfolioLoadView | null> {
  if (typeof portfolio?.LOAD !== 'function') return null;
  return portfolio
    .LOAD({ projectId, sessionId, revision: 0, requestId: crypto.randomUUID() })
    .catch(() => null);
}

export interface PromptTargetHandoff {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly divisionKind: 'SCENE' | 'EPISODE';
  readonly startSmartSegmentation?: boolean;
  readonly segmentId?: string;
}
export const PROMPT_WORKSPACE_EXTERNAL_EVENT = 'hairuibo:prompt-workspace-external';
export const PORTFOLIO_PROMPT_IMPORTED_EVENT = 'hairuibo:portfolio-prompt-imported';
let pendingHandoff: PromptTargetHandoff | null = null;
export function requestPromptTargetHandoff(target: PromptTargetHandoff): string {
  pendingHandoff = target;
  return `target/${target.divisionId}/${Date.now()}`;
}
export function consumePromptTargetHandoff(projectId: string): PromptTargetHandoff | null {
  if (!pendingHandoff || pendingHandoff.projectId !== projectId) return null;
  const taken = pendingHandoff;
  pendingHandoff = null;
  return taken;
}
export type PortfolioTargetHandoff = {
  readonly projectId: string;
  readonly segmentId?: string;
  readonly shotId?: string;
  readonly openDailies?: boolean;
} & (
  | { readonly workId: string; readonly divisionId?: string }
  | { readonly workId?: never; readonly divisionId: string }
);
export interface PortfolioPromptImportedDetail {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId?: string;
  readonly divisionTitle?: string;
  readonly segmentId?: string;
  readonly segmentCount?: number;
}
let pendingPortfolioHandoff: PortfolioTargetHandoff | null = null;
export function requestPortfolioTargetHandoff(target: PortfolioTargetHandoff): string {
  pendingPortfolioHandoff = target;
  return `scene/${target.divisionId ?? target.workId}/${Date.now()}`;
}
export function consumePortfolioTargetHandoff(projectId: string): PortfolioTargetHandoff | null {
  if (!pendingPortfolioHandoff || pendingPortfolioHandoff.projectId !== projectId) return null;
  const taken = pendingPortfolioHandoff;
  pendingPortfolioHandoff = null;
  return taken;
}
export function emitPortfolioPromptImported(detail: PortfolioPromptImportedDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<PortfolioPromptImportedDetail>(PORTFOLIO_PROMPT_IMPORTED_EVENT, { detail }),
  );
}
