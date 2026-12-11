import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { CHARACTER_CHANNELS, GENERAL_LIBRARY_PROJECT_ID, invalidIpcRequest, toIpcRejection } from '@hairuibo/ipc-contracts';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { isGeneralRequest, runInGeneralScope } from './general-library';
import { queueProjectMutation } from './project-mutation-queue';
type LegacyListener = (event: IpcMainInvokeEvent, ...args: never[]) => unknown;
export interface LegacyIpcGuard {
  isTrustedSender(sender: unknown): boolean;
  getActiveProjectId(): string | null;
  isActiveProjectReadOnly?(): boolean;
  isWriteChannel?(channel: string): boolean;
}
let guard: LegacyIpcGuard | null = null;
export function configureLegacyIpcGuard(next: LegacyIpcGuard | null): void {
  guard = next;
}
export function checkWorkspaceSender(event: IpcMainInvokeEvent): void {
  if (guard && (!guard.isTrustedSender(event.sender) || !event.senderFrame || event.senderFrame !== event.sender.mainFrame)) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID, '请求来源无效');
  }
}
const PROJECT_LIFECYCLE_PREFIX = 'hairuibo:project:';
function isPlainObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function enforceGuard(
  active: LegacyIpcGuard,
  channel: string,
  event: IpcMainInvokeEvent,
  request: unknown,
): void {
  const frame: unknown = event.senderFrame;
  const subFrame =
    frame !== undefined &&
    frame !== null &&
    frame !== (event.sender as { mainFrame?: unknown }).mainFrame;
  if (subFrame || !active.isTrustedSender(event.sender)) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID, '请求来源无效', {
      channel: channel.slice(0, 64),
    });
  }
  if (channel.startsWith(PROJECT_LIFECYCLE_PREFIX)) return;
  if (
    channel === CHARACTER_CHANNELS.CHARACTER_IP_CROSS_PROJECT_APPEARANCES &&
    (request as Record<string, unknown> | undefined)?.['projectId'] === GENERAL_LIBRARY_PROJECT_ID
  ) {
    return;
  }
  if (isGeneralRequest(channel, request)) return;
  const named = (request as Record<string, unknown> | undefined)?.['projectId'];
  const projectChannel = /^hairuibo:(?:asset:|character:|story:|location:|dbentry:workscope-)/.test(channel);
  if (named === undefined && !projectChannel) return;
  const open = active.getActiveProjectId();
  if (open === null) {
    if (named === undefined && channel === 'hairuibo:asset:read-model') return;
    throw new HairuiboError(
      PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
      '当前没有打开的项目，请先打开项目',
    );
  }
  if (named !== undefined && named !== open) {
    throw new HairuiboError(
      PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
      '请求的项目与当前打开的项目不一致',
      { channel: channel.slice(0, 64) },
    );
  }
  const writesToGeneralIp =
    (channel === CHARACTER_CHANNELS.LOOK_REUSE &&
      (request as Record<string, unknown> | undefined)?.['target'] === 'ip') ||
    (channel === CHARACTER_CHANNELS.CHARACTER_IP_SYNC_APPEARANCE &&
      (request as Record<string, unknown> | undefined)?.['direction'] === 'work_to_master');
  if (!writesToGeneralIp && active.isWriteChannel?.(channel) === true && active.isActiveProjectReadOnly?.() === true) {
    throw new HairuiboError(
      PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
      '当前项目以只读方式打开，不能修改',
      { channel: channel.slice(0, 64) },
    );
  }
}
function runListener(channel: string, event: IpcMainInvokeEvent, args: unknown[], listener: LegacyListener, write = false): unknown {
  const active = guard;
  const projectId = active?.getActiveProjectId();
  if (active && projectId && (write || active.isWriteChannel?.(channel))) {
    return queueProjectMutation(projectId, () => {
      enforceGuard(active, channel, event, args[0]);
      if (active.getActiveProjectId() !== projectId) {
        throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '排队期间当前项目已切换');
      }
      return listener(event, ...(args as never[]));
    });
  }
  return listener(event, ...(args as never[]));
}
export const legacyIpcMain = {
  handle(channel: string, listener: LegacyListener, options?: { readonly write?: boolean; readonly deferWrite?: boolean }): void {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      const request = args[0];
      try {
        if (request !== undefined && !isPlainObject(request)) {
          throw invalidIpcRequest(channel);
        }
        if (guard !== null) enforceGuard(guard, channel, event, request);
        if (isGeneralRequest(channel, request)) {
          return await runInGeneralScope(() => listener(event, ...(args as never[])));
        }
        if (options?.deferWrite) return await listener(event, ...(args as never[]));
        return await runListener(channel, event, args, listener, options?.write);
      } catch (error) {
        const rejection = toIpcRejection(error);
        if (request === undefined && listener.length >= 2 && rejection.cause instanceof TypeError) {
          throw invalidIpcRequest(channel);
        }
        throw rejection;
      }
    });
  },
  removeHandler(channel: string): void {
    ipcMain.removeHandler(channel);
  },
};
export const guardedIpcMain = {
  handle(channel: string, listener: LegacyListener): void {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (guard !== null) {
        try {
          enforceGuard(guard, channel, event, args[0]);
        } catch (error) {
          throw toIpcRejection(error);
        }
      }
      try {
        return await runListener(channel, event, args, listener);
      } catch (error) {
        throw toIpcRejection(error);
      }
    });
  },
  removeHandler(channel: string): void {
    ipcMain.removeHandler(channel);
  },
};
