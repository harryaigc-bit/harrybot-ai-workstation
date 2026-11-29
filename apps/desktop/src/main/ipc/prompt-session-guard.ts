import { assertPromptSourceId } from '@hairuibo/prompt-domain';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { PromptRequestScope } from '@hairuibo/ipc-contracts';

export interface PromptActiveSession {
  projectId: string;
  sessionId: string;
  readOnly: boolean;
}
export interface PromptOperationToken {
  scope: PromptRequestScope;
  controller: AbortController;
  exclusive: boolean;
  epoch: number;
}

/** Reads the existing shared owner; never owns or creates a ProjectSessionService. */
export class PromptSessionGuard {
  private pending: PromptOperationToken | null = null;
  private epoch = 0;
  constructor(private readonly current: () => PromptActiveSession | null) {}

  begin(scope: PromptRequestScope, write: boolean): PromptOperationToken {
    assertPromptSourceId(scope.projectId, 'projectId');
    assertPromptSourceId(scope.requestId, 'requestId');
    if (
      typeof scope.sessionId !== 'string' ||
      scope.sessionId.length > 128 ||
      !Number.isSafeInteger(scope.revision) ||
      scope.revision < 0
    )
      this.stale();
    this.assertScope(scope, write);
    const token = {
      scope: {
        projectId: scope.projectId,
        sessionId: scope.sessionId,
        requestId: scope.requestId,
        revision: scope.revision,
      },
      controller: new AbortController(),
      exclusive: write,
      epoch: this.epoch,
    };
    if (write) {
      this.pending?.controller.abort();
      this.pending = token;
    }
    return token;
  }

  check(token: PromptOperationToken): void {
    this.assertScope(token.scope, token.exclusive);
    if (
      token.epoch !== this.epoch ||
      token.controller.signal.aborted ||
      (token.exclusive && this.pending !== token)
    )
      this.stale();
  }
  cancel(requestId: string): boolean {
    assertPromptSourceId(requestId, 'cancelledRequestId');
    if (this.pending?.scope.requestId !== requestId) return false;
    this.pending.controller.abort();
    this.pending = null;
    return true;
  }
  dispose(): void {
    this.epoch++;
    this.pending?.controller.abort();
    this.pending = null;
  }

  private assertScope(scope: PromptRequestScope, write: boolean): void {
    const active = this.current();
    if (!active || active.sessionId !== scope.sessionId) this.stale();
    if (active.projectId !== scope.projectId)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Prompt request belongs to another Project.',
      );
    if (write && active.readOnly)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_READ_ONLY,
        'Prompt Workspace is read-only.',
      );
  }
  private stale(): never {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
      'Prompt request no longer belongs to the active session.',
    );
  }
}
