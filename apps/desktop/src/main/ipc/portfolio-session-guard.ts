import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { PortfolioRequestScope } from '@hairuibo/ipc-contracts';
export interface PortfolioActiveSession {
  projectId: string;
  sessionId: string;
  readOnly: boolean;
}
/** A request witness over the existing session owner, never another session or cached first token. */
export function portfolioSessionGuard(
  current: () => PortfolioActiveSession | null,
  scope: PortfolioRequestScope,
  write: boolean,
): () => void {
  const { projectId, sessionId } = scope;
  const check = (): void => {
    const active = current();
    if (!active || active.sessionId !== sessionId)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_SESSION,
        'Portfolio request is outside the active session.',
      );
    if (active.projectId !== projectId)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_OWNERSHIP_MISMATCH,
        'Portfolio request belongs to another project.',
      );
    if (write && active.readOnly)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_READ_ONLY,
        'Portfolio project is read-only.',
      );
  };
  check();
  return check;
}
