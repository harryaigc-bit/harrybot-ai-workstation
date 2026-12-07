import { checkWorkspaceSender } from './legacy-ipc-boundary';
import { ipcMain } from 'electron';
import {
  PROMPT_CHANNELS,
  serializeIpcError,
  withRejectionTransport,
} from '@hairuibo/ipc-contracts';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  PromptRequestScope,
  PromptBuildContextRequest,
  PromptGenerateRequest,
  PromptPlanSegmentsRequest,
  PromptPlanCoverageRequest,
  PromptCompileRequest,
  PromptVersionRequest,
  PromptEditRequest,
  PromptClearVersionsRequest,
  PromptExecutionRequest,
  PromptProviderRequest,
  PromptCancelRequest,
  PromptCallLogRequest,
} from '@hairuibo/ipc-contracts';
import type { PromptWorkspaceService } from './prompt-workspace-service';
import { validatePromptRequest } from './prompt-request-guard';
import { getPromptWorkspaceService, disposePromptWorkspaceService } from './prompt-service-factory';
import { registerProjectCloseHook } from './project-close-hooks';
import { readPromptSourceOptions } from './prompt-source-options';

/**
 * Canonical serializer receives a safe registered error; never raw provider/SQL/path text.
 * The one exception: the planning gateway's own Chinese description of a service / network failure
 * (which host, which step, what happened). It is built from fixed text and whitelisted values only,
 * never from what the remote side said, so it may reach the page.
 */
export function promptIpcError(error: unknown): ReturnType<typeof serializeIpcError> {
  const code =
    error instanceof HairuiboError &&
    Object.values(PROMPT_ERROR_CODES).includes(
      error.code as (typeof PROMPT_ERROR_CODES)[keyof typeof PROMPT_ERROR_CODES],
    )
      ? error.code
      : PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE;
  const detailed =
    error instanceof HairuiboError &&
    (code === PROMPT_ERROR_CODES.PROMPT_PROVIDER_UNREACHABLE ||
      code === PROMPT_ERROR_CODES.PROMPT_PROVIDER_TIMEOUT ||
      code === PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED) &&
    /[一-鿿]/.test(error.message)
      ? error.message
      : null;
  return withRejectionTransport(
    serializeIpcError(
      new HairuiboError(code, detailed ?? 'Prompt Workspace operation could not be completed.'),
    ),
  );
}
export function registerPromptHandlers(): () => void {
  const methods: Record<
    keyof typeof PROMPT_CHANNELS,
    (service: PromptWorkspaceService, request: PromptRequestScope) => unknown
  > = {
    LOAD: (s, r) => s.load(r),
    BUILD_CONTEXT: (s, r) => s.context(r as PromptBuildContextRequest),
    GENERATE: (s, r) => s.generate(r as PromptGenerateRequest),
    PLAN_SEGMENTS: (s, r) => s.planSegments(r as PromptPlanSegmentsRequest),
    PLAN_COVERAGE: (s, r) => s.planCoverage(r as PromptPlanCoverageRequest),
    COMPILE: (s, r) => s.compile(r as PromptCompileRequest),
    SAVE: (s, r) => s.save(r),
    SET_ACTIVE: (s, r) => s.active(r as PromptVersionRequest),
    EDIT: (s, r) => s.edit(r as PromptEditRequest),
    CLEAR_VERSIONS: (s, r) => s.clearVersions(r as PromptClearVersionsRequest),
    EVALUATE_STALE: (s, r) => s.stale(r),
    BUILD_EXECUTION: (s, r) => s.execution(r as PromptExecutionRequest),
    RESOLVE_PROVIDER: (s, r) => s.provider(r as PromptProviderRequest),
    MODEL_OPTIONS: (s, r) => s.models(r),
    SOURCE_OPTIONS: (_s, r) => readPromptSourceOptions(r),
    CANCEL: (s, r) => s.cancel(r as PromptCancelRequest),
    CALL_LOG: (s, r) => s.callLog(r as PromptCallLogRequest),
  };
  for (const key of Object.keys(PROMPT_CHANNELS) as (keyof typeof PROMPT_CHANNELS)[]) {
    const channel = PROMPT_CHANNELS[key];
    ipcMain.handle(channel, async (event, value: unknown) => {
      try {
        checkWorkspaceSender(event);
        validatePromptRequest(channel, value);
        return await methods[key](await getPromptWorkspaceService(value), value);
      } catch (error) {
        throw promptIpcError(error);
      }
    });
  }
  const unsubscribe = registerProjectCloseHook(disposePromptWorkspaceService);
  return () => {
    unsubscribe();
    disposePromptWorkspaceService();
  };
}
