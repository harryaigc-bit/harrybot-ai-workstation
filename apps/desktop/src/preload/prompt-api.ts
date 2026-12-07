import { PROMPT_CHANNELS } from '@hairuibo/ipc-contracts';
import type {
  PromptWorkspaceApi,
  PromptWorkspaceIpcRequestMap,
  PromptWorkspaceIpcResponseMap,
  IpcChannel,
  IpcResponseMap,
} from '@hairuibo/ipc-contracts';

type Channel = keyof PromptWorkspaceIpcRequestMap;
export function createPromptWorkspaceApi(
  invokeChannel: <TChannel extends IpcChannel>(
    channel: TChannel,
    ...args: unknown[]
  ) => Promise<TChannel extends keyof IpcResponseMap ? IpcResponseMap[TChannel] : unknown>,
): PromptWorkspaceApi {
  const invoke = <TChannel extends Channel>(
    channel: TChannel,
    request: PromptWorkspaceIpcRequestMap[TChannel],
  ): Promise<PromptWorkspaceIpcResponseMap[TChannel]> =>
    invokeChannel(channel, request) as Promise<PromptWorkspaceIpcResponseMap[TChannel]>;
  return {
    LOAD: (request) => invoke(PROMPT_CHANNELS.LOAD, request),
    BUILD_CONTEXT: (request) => invoke(PROMPT_CHANNELS.BUILD_CONTEXT, request),
    GENERATE: (request) => invoke(PROMPT_CHANNELS.GENERATE, request),
    PLAN_SEGMENTS: (request) => invoke(PROMPT_CHANNELS.PLAN_SEGMENTS, request),
    PLAN_COVERAGE: (request) => invoke(PROMPT_CHANNELS.PLAN_COVERAGE, request),
    COMPILE: (request) => invoke(PROMPT_CHANNELS.COMPILE, request),
    SAVE: (request) => invoke(PROMPT_CHANNELS.SAVE, request),
    SET_ACTIVE: (request) => invoke(PROMPT_CHANNELS.SET_ACTIVE, request),
    EDIT: (request) => invoke(PROMPT_CHANNELS.EDIT, request),
    CLEAR_VERSIONS: (request) => invoke(PROMPT_CHANNELS.CLEAR_VERSIONS, request),
    EVALUATE_STALE: (request) => invoke(PROMPT_CHANNELS.EVALUATE_STALE, request),
    BUILD_EXECUTION: (request) => invoke(PROMPT_CHANNELS.BUILD_EXECUTION, request),
    RESOLVE_PROVIDER: (request) => invoke(PROMPT_CHANNELS.RESOLVE_PROVIDER, request),
    MODEL_OPTIONS: (request) => invoke(PROMPT_CHANNELS.MODEL_OPTIONS, request),
    SOURCE_OPTIONS: (request) => invoke(PROMPT_CHANNELS.SOURCE_OPTIONS, request),
    CANCEL: (request) => invoke(PROMPT_CHANNELS.CANCEL, request),
    CALL_LOG: (request) => invoke(PROMPT_CHANNELS.CALL_LOG, request),
  };
}
