export const OPEN_TELA_SHOT_EVENT = 'hairuibo:open-tela-shot';

export interface TelaShotHandoffRequest {
  readonly handoffId: string;
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly segmentId: string;
  readonly shotId?: string | null;
}

export interface PortfolioTelaLaunchRecord {
  readonly launchId: string;
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly segmentId: string;
  readonly shotId?: string | null;
  readonly jobId: string;
}

export type TelaShotHandoffInput = Omit<TelaShotHandoffRequest, 'handoffId'> & {
  readonly handoffId?: string;
};

let pendingRequest: TelaShotHandoffRequest | null = null;
let pendingLaunch: PortfolioTelaLaunchRecord | null = null;
const consumedHandoffIds = new Set<string>();
let fallbackSeq = 0;

function nextHandoffId(): string {
  fallbackSeq += 1;
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `tela-handoff-${Date.now()}-${fallbackSeq}`;
}

function rememberConsumed(handoffId: string): void {
  consumedHandoffIds.add(handoffId);
  if (consumedHandoffIds.size > 50) {
    const oldest = consumedHandoffIds.values().next().value;
    if (oldest !== undefined) consumedHandoffIds.delete(oldest);
  }
}

export function requestOpenTelaShot(input: TelaShotHandoffInput): TelaShotHandoffRequest {
  const req: TelaShotHandoffRequest = {
    ...input,
    handoffId: input.handoffId?.trim() || nextHandoffId(),
  };
  pendingRequest = req;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<TelaShotHandoffRequest>(OPEN_TELA_SHOT_EVENT, { detail: req }),
    );
  }
  return req;
}

export function peekPendingTelaShot(): TelaShotHandoffRequest | null {
  return pendingRequest;
}

export function markTelaShotConsumed(handoffId: string): boolean {
  if (!handoffId || consumedHandoffIds.has(handoffId)) {
    return false;
  }
  rememberConsumed(handoffId);
  if (pendingRequest?.handoffId === handoffId) {
    pendingRequest = null;
  }
  return true;
}

export function consumePendingTelaShot(
  expectedProjectId?: string,
): TelaShotHandoffRequest | null {
  const next = pendingRequest;
  if (!next) return null;
  if (expectedProjectId && next.projectId !== expectedProjectId) {
    return null;
  }
  if (!markTelaShotConsumed(next.handoffId)) {
    pendingRequest = null;
    return null;
  }
  return next;
}

export function onOpenTelaShot(listener: (req: TelaShotHandoffRequest) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event): void => {
    const detail = (event as CustomEvent<TelaShotHandoffRequest | undefined>).detail;
    if (detail?.segmentId && detail.divisionId && detail.workId) {
      listener(detail);
    }
  };
  window.addEventListener(OPEN_TELA_SHOT_EVENT, handler);
  return () => window.removeEventListener(OPEN_TELA_SHOT_EVENT, handler);
}

export function rememberPortfolioTelaLaunch(
  input: Omit<PortfolioTelaLaunchRecord, 'launchId'>,
): PortfolioTelaLaunchRecord {
  const record: PortfolioTelaLaunchRecord = {
    ...input,
    launchId: nextHandoffId(),
  };
  pendingLaunch = record;
  return record;
}

export function consumePortfolioTelaLaunch(
  expectedProjectId?: string,
): PortfolioTelaLaunchRecord | null {
  const next = pendingLaunch;
  if (!next) return null;
  if (expectedProjectId && next.projectId !== expectedProjectId) {
    return null;
  }
  pendingLaunch = null;
  return next;
}
