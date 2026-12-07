/**
 * Legacy IPC boundary — Pre-M14 G-01 / G-01b.
 *
 * The Project, Story, Character, Database Entry / Location and Asset handler modules register
 * through `legacyIpcMain` instead of Electron's `ipcMain`. Handler bodies and their success values
 * are unchanged; this wrapper adds the boundary rules those modules were missing:
 *
 * 1. (G-01) A request argument that is present but not an object (null, string, number, array) is
 *    refused before the handler runs (`IPC_REQUEST_INVALID`).
 * 2. (G-01) Every rejection leaves as an `IpcRejectionError` (JSON payload with code, Chinese
 *    message and bounded context), so the Renderer never sees "[object Object]", a raw database
 *    message or a stack trace. A handler that crashed with a TypeError because its request
 *    argument was missing is reported as an invalid request rather than an internal failure.
 * 3. (G-01b) When a guard is configured (the application does, at startup): the sender must be one
 *    of the application's own windows, and a request that names a `projectId` must name the OPEN
 *    Project. `hairuibo:project:*` channels are exempt from the project-id rule because they
 *    address projects by id on purpose (open, duplicate, export, …). With no guard configured
 *    (unit tests of single handlers) only rules 1 and 2 apply.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { CHARACTER_CHANNELS, GENERAL_LIBRARY_PROJECT_ID, invalidIpcRequest, toIpcRejection } from '@hairuibo/ipc-contracts';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { isGeneralRequest, runInGeneralScope } from './general-library';

type LegacyListener = (event: IpcMainInvokeEvent, ...args: never[]) => unknown;

export interface LegacyIpcGuard {
  isTrustedSender(sender: unknown): boolean;
  /** The open Project's id, or null when none is open. */
  getActiveProjectId(): string | null;
  /** True when the open Project was opened read-only. Optional: without it no write is refused here. */
  isActiveProjectReadOnly?(): boolean;
  /** True for a channel that changes stored data (refused for a read-only Project). */
  isWriteChannel?(channel: string): boolean;
}

let guard: LegacyIpcGuard | null = null;

/** Configure (or clear with null) the pre-dispatch guard for every legacy channel. */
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
  // Only the window's own page may call: a request from a sub-frame of a trusted window is refused too.
  // (typed loosely: unit-test events carry no frame)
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
  // the 通用角色库 is addressed by its own id and answered from its own store; no open project is needed
  if (isGeneralRequest(channel, request)) return;
  const named = (request as Record<string, unknown> | undefined)?.['projectId'];
  const projectChannel = /^hairuibo:(?:asset:|character:|story:|location:|dbentry:workscope-)/.test(channel);
  // Some legacy project requests address the active project implicitly.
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

/** Drop-in replacement for `ipcMain` in the legacy handler modules (handle only). */
export const legacyIpcMain = {
  handle(channel: string, listener: LegacyListener): void {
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
        return await listener(event, ...(args as never[]));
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

/**
 * For handlers that validate their own request and answer with their own response envelope (the
 * FACS domains): only the G-01b rules apply — the sender must be one of the application's windows and
 * a named `projectId` must be the open Project. Request shape checks and the response / error shape are
 * left to the handler, so its documented envelope is unchanged.
 */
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
        return await listener(event, ...(args as never[]));
      } catch (error) {
        // handlers answer with their own envelope; anything that still throws leaves as a readable,
        // bounded rejection — never a raw message, path or stack
        throw toIpcRejection(error);
      }
    });
  },
  removeHandler(channel: string): void {
    ipcMain.removeHandler(channel);
  },
};
