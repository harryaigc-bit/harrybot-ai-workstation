/**
 * Project-scoped IPC registrar — Pre-M14.
 *
 * One place for the checks every Project-bound channel needs, in this order:
 *   1. the sender is one of the application's own windows;
 *   2. the request matches its exact schema (a `projectId` field is always required);
 *   3. a Project is open (PROJECT_NOT_OPEN) and it is the Project the request names;
 *   4. write channels are refused for a read-only Project.
 * Failures leave as IpcRejectionError (code + Chinese message). Handlers receive the open
 * Project's database and its ref; they never see a request that failed a check.
 */

import { BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { toIpcRejection } from '@hairuibo/ipc-contracts';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import type { DatabaseClient } from '@hairuibo/database';
import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import { getActiveProjectRef, getSharedProjectSession } from './project-session-access';
import { isGeneralRequest, runInGeneralScope } from './general-library';
import { id as idCheck, validateRequest, type Schema } from './request-schema';

export type ProjectDatabase = ReturnType<DatabaseClient['getDb']>;

export interface ActiveProject {
  readonly projectId: string;
  readonly sessionId: string;
  readonly readOnly: boolean;
  readonly projectRoot: string;
}

export interface ProjectScopedDeps {
  isTrustedSender(sender: unknown): boolean;
  getActiveProject(): ActiveProject | null;
  getProjectDb(): ProjectDatabase;
}

export function defaultProjectScopedDeps(): ProjectScopedDeps {
  return {
    isTrustedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => !window.isDestroyed() && window.webContents === sender,
      ),
    getActiveProject: getActiveProjectRef,
    getProjectDb: () => getSharedProjectSession().getDb(),
  };
}

export interface ProjectCall<TRequest> {
  readonly request: TRequest & { readonly projectId: string };
  readonly db: ProjectDatabase;
  readonly project: ActiveProject;
}

/** Registers handlers with the shared checks. Returns `handle` and a disposer. */
export function createProjectScopedRegistrar(deps: ProjectScopedDeps): {
  handle: <TRequest, TResponse>(
    channel: string,
    schema: Schema,
    options: { write: boolean },
    run: (call: ProjectCall<TRequest>) => Promise<TResponse> | TResponse,
  ) => void;
  dispose: () => void;
} {
  const channels: string[] = [];
  return {
    handle(channel, schema, options, run) {
      channels.push(channel);
      ipcMain.handle(channel, async (event: IpcMainInvokeEvent, rawRequest: unknown) => {
        const answer = async (): Promise<unknown> => {
          try {
            if (!deps.isTrustedSender(event.sender)) {
              throw new HairuiboError(
                PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
                '请求来源无效',
              );
            }
            const request = validateRequest(rawRequest, {
              required: { projectId: idCheck, ...schema.required },
              ...(schema.optional !== undefined ? { optional: schema.optional } : {}),
            });
            const project = deps.getActiveProject();
            if (project === null) {
              throw new HairuiboError(
                PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
                '当前没有打开的项目，请先打开项目',
              );
            }
            if (request['projectId'] !== project.projectId) {
              throw new HairuiboError(
                PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
                '请求的项目与当前打开的项目不一致',
                { channel: channel.slice(0, 64) },
              );
            }
            if (options.write && project.readOnly) {
              throw new HairuiboError(
                PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
                '当前项目以只读方式打开，不能修改',
                { channel: channel.slice(0, 64) },
              );
            }
            return await run({
              request: request as unknown as ProjectCall<never>['request'],
              db: deps.getProjectDb(),
              project,
            });
          } catch (error) {
            throw toIpcRejection(error);
          }
        };
        // a request for the 通用角色库 is answered from its own store (same checks, its own project context)
        return isGeneralRequest(channel, rawRequest) ? runInGeneralScope(answer) : answer();
      });
    },
    dispose() {
      for (const channel of channels) ipcMain.removeHandler(channel);
    },
  };
}
