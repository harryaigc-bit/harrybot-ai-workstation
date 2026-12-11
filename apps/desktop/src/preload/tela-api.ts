import { decodeIpcError, TELA_CHANNELS, TELA_EVENTS } from '@hairuibo/ipc-contracts';
import type {
  IpcChannel,
  TelaApi,
  TelaIpcRequestMap,
  TelaIpcResponseMap,
  TelaJobView,
  TelaRuntimeStateView,
  TelaViewMap,
} from '@hairuibo/ipc-contracts';

export function createTelaApi(
  invokeChannel: (channel: IpcChannel, ...args: unknown[]) => Promise<unknown>,
  subscribeEvent: (channel: string, listener: (payload: unknown) => void) => () => void,
): TelaApi {
  const invoke = async <TChannel extends keyof TelaIpcRequestMap>(
    channel: TChannel,
    request: TelaIpcRequestMap[TChannel],
  ): Promise<TelaViewMap[TChannel]> => {
    let result: TelaIpcResponseMap[TChannel];
    try {
      result = (await invokeChannel(channel, request)) as TelaIpcResponseMap[TChannel];
    } catch (error) {
      const info = decodeIpcError(error);
      throw Object.assign(new Error(info.message), { code: info.code });
    }
    if (!result.ok) {
      throw Object.assign(new Error(result.error.message), { code: result.error.code });
    }
    return result.value;
  };
  return {
    GET_STATE: (request) => invoke(TELA_CHANNELS.GET_STATE, request),
    SAVE_CONFIG: (request) => invoke(TELA_CHANNELS.SAVE_CONFIG, request),
    PICK_LOCAL_PATH: (request) => invoke(TELA_CHANNELS.PICK_LOCAL_PATH, request),
    PROBE_DOCTOR: (request) => invoke(TELA_CHANNELS.PROBE_DOCTOR, request),
    INSTALL_LOCAL: (request) => invoke(TELA_CHANNELS.INSTALL_LOCAL, request),
    CANCEL_LOCAL_INSTALL: (request) => invoke(TELA_CHANNELS.CANCEL_LOCAL_INSTALL, request),
    POST_PROCESS: (request) => invoke(TELA_CHANNELS.POST_PROCESS, request),
    PREPARE_DRIVE_REPO: (request) => invoke(TELA_CHANNELS.PREPARE_DRIVE_REPO, request),
    START_RUNTIME: (request) => invoke(TELA_CHANNELS.START_RUNTIME, request),
    STOP_RUNTIME: (request) => invoke(TELA_CHANNELS.STOP_RUNTIME, request),
    FREE_VRAM: (request) => invoke(TELA_CHANNELS.FREE_VRAM, request),
    CONTINUE_DRIVE_AUTH: (request) => invoke(TELA_CHANNELS.CONTINUE_DRIVE_AUTH, request),
    ENQUEUE_JOB: (request) => invoke(TELA_CHANNELS.ENQUEUE_JOB, request),
    JOB_STATUS: (request) => invoke(TELA_CHANNELS.JOB_STATUS, request),
    LIST_JOBS: (request) => invoke(TELA_CHANNELS.LIST_JOBS, request),
    CANCEL_JOB: (request) => invoke(TELA_CHANNELS.CANCEL_JOB, request),
    RETRY_JOB: (request) => invoke(TELA_CHANNELS.RETRY_JOB, request),
    DELETE_JOB: (request) => invoke(TELA_CHANNELS.DELETE_JOB, request),
    onStateChanged: (listener) =>
      subscribeEvent(TELA_EVENTS.STATE_CHANGED, (payload) =>
        listener(payload as TelaRuntimeStateView),
      ),
    onJobsChanged: (listener) =>
      subscribeEvent(TELA_EVENTS.JOBS_CHANGED, (payload) => listener(payload as TelaJobView)),
  };
}
