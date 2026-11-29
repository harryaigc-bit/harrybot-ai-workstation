/**
 * Asset file IPC handlers — Pre-M14 G-05
 *
 * The five asset channels that touch files: import, replace, relink, create-temporary and
 * promote-temporary. They replace the M04 placeholders, which recorded '' mime, 0 size,
 * '' hash and a Renderer-supplied path without copying anything.
 *
 * Rules:
 * - The Renderer never sends a file path for import / replace / relink: the main process
 *   opens the native file dialog on the requesting window. Cancelling is a typed
 *   { status: 'CANCELLED' } result, not an error.
 * - Every request must come from an application window, name the open project, and the
 *   project must not be read-only. Shapes are validated before any file is touched.
 * - All file work goes through AssetImportService (staged + verified copy, transactional
 *   records, compensation on failure).
 * - A duplicate (same SHA-256) is never decided automatically: the verified staged copy is
 *   kept under a stagingId until the Renderer sends SKIP / KEEP_BOTH / REPLACE, the project
 *   session changes, or the project closes.
 * - Errors reach the Renderer as AssetIpcError: an Error whose message is the JSON
 *   {code, message (Simplified Chinese), context}.
 */

import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { ASSET_CHANNELS } from '@hairuibo/ipc-contracts';
import type { IpcResponseMap } from '@hairuibo/ipc-contracts';
import {
  ASSET_DUPLICATE_DECISIONS,
  ASSET_MEDIA_TYPES,
  AssetImportService,
  type AssetDuplicateDecision,
  type StagedAssetFile,
} from '@hairuibo/asset-core';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { getActiveProjectRef, getSharedProjectSession } from './project-session-access';
import { registerProjectCloseHook } from './project-close-hooks';
import { isGeneralRequest, runInGeneralScope } from './general-library';

type Database = ReturnType<ReturnType<typeof getSharedProjectSession>['getDb']>;

/** The open project as the asset file handlers need it. */
export interface AssetFileActiveProject {
  readonly projectId: string;
  readonly sessionId: string;
  readonly readOnly: boolean;
  readonly projectRoot: string;
}

export interface AssetFileDialogRequest {
  readonly title: string;
  readonly buttonLabel: string;
  /** Offer pictures only (the work poster). */
  readonly imageOnly?: boolean;
}

export interface AssetFileIpcDeps {
  getActiveProject(): AssetFileActiveProject | null;
  getProjectDb(): Database;
  isTrustedSender(sender: unknown): boolean;
  /** Native file selection on the requesting window; null = cancelled. */
  chooseFile(event: IpcMainInvokeEvent, request: AssetFileDialogRequest): Promise<string | null>;
  createService(db: Database, projectRoot: string): AssetImportService;
}

/** Dialog filters built from the import allow-list. */
function dialogFilters(imageOnly = false): Array<{ name: string; extensions: string[] }> {
  const by = (types: string[]): string[] =>
    ASSET_MEDIA_TYPES.filter((m) => types.includes(m.assetType)).map((m) => m.extension);
  if (imageOnly) return [{ name: '图片', extensions: by(['IMAGE']) }];
  const all = ASSET_MEDIA_TYPES.map((m) => m.extension);
  return [
    { name: '全部支持的素材', extensions: all },
    { name: '图片', extensions: by(['IMAGE']) },
    { name: '音频', extensions: by(['AUDIO']) },
    { name: '视频', extensions: by(['VIDEO']) },
    { name: '文档与工作流', extensions: by(['DOCUMENT', 'WORKFLOW']) },
    { name: '3D 源文件', extensions: ['glb', 'gltf', 'obj', 'fbx', 'stl', 'bin', 'mtl'] },
  ];
}

function defaultDeps(): AssetFileIpcDeps {
  return {
    getActiveProject: getActiveProjectRef,
    getProjectDb: () => getSharedProjectSession().getDb(),
    isTrustedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => !window.isDestroyed() && window.webContents === sender,
      ),
    chooseFile: async (event, request) => {
      const owner = BrowserWindow.fromWebContents(event.sender);
      const options = {
        title: request.title,
        buttonLabel: request.buttonLabel,
        properties: ['openFile' as const],
        filters: dialogFilters(request.imageOnly === true),
      };
      const result = owner
        ? await dialog.showOpenDialog(owner, options)
        : await dialog.showOpenDialog(options);
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    createService: (db, projectRoot) => new AssetImportService(db, { projectRoot }),
  };
}

/** What an asset file handler rejects with (typed payload survives Electron's string-only rejection). */
export class AssetIpcError extends Error {
  readonly code: string;
  readonly context: Record<string, unknown> | undefined;

  constructor(payload: { code: string; message: string; context?: Record<string, unknown> }) {
    super(JSON.stringify(payload));
    this.name = 'AssetIpcError';
    this.code = payload.code;
    this.context = payload.context;
  }
}

function toAssetIpcError(error: unknown): AssetIpcError {
  if (error instanceof AssetIpcError) return error;
  if (error instanceof HairuiboError) {
    return new AssetIpcError({ code: error.code, message: error.message, context: error.context });
  }
  return new AssetIpcError({
    code: ASSET_ERROR_CODES.ASSET_IMPORT_FAILED,
    message: '素材文件操作失败，请重试',
  });
}

function invalid(message: string, field?: string): HairuiboError {
  return new HairuiboError(
    ASSET_ERROR_CODES.ASSET_REQUEST_INVALID,
    message,
    field ? { field } : {},
  );
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalid('请求无效：必须是对象');
  }
  return value as Record<string, unknown>;
}

function requiredString(r: Record<string, unknown>, field: string): string {
  const value = r[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalid(`请求无效：缺少字段 ${field}`, field);
  }
  return value;
}

function optionalString(r: Record<string, unknown>, field: string): string | undefined {
  const value = r[field];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw invalid(`请求无效：字段 ${field} 必须是字符串`, field);
  return value;
}

function optionalTags(r: Record<string, unknown>): readonly string[] | undefined {
  const value = r['tags'];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((t) => typeof t === 'string')) {
    throw invalid('请求无效：tags 必须是字符串数组', 'tags');
  }
  return value;
}

function optionalAccept(r: Record<string, unknown>): 'IMAGE' | undefined {
  const value = r['accept'];
  if (value === undefined) return undefined;
  if (value !== 'IMAGE') throw invalid('请求无效：accept 只能是 IMAGE', 'accept');
  return 'IMAGE';
}

function optionalDecision(r: Record<string, unknown>): AssetDuplicateDecision | undefined {
  const value = r['duplicateDecision'];
  if (value === undefined) return undefined;
  if (!(ASSET_DUPLICATE_DECISIONS as readonly unknown[]).includes(value)) {
    throw invalid(
      '请求无效：重复文件的处理方式只能是 SKIP、KEEP_BOTH 或 REPLACE',
      'duplicateDecision',
    );
  }
  return value as AssetDuplicateDecision;
}

/** Register the five asset file channels. Returns a teardown (drops pending staged files). */
export function registerAssetFileHandlers(deps: AssetFileIpcDeps = defaultDeps()): () => void {
  /** Pending duplicate decisions, owned by one project session. */
  const pending = new Map<
    string,
    {
      readonly sessionId: string;
      readonly projectId: string;
      readonly staged: StagedAssetFile;
      readonly service: AssetImportService;
    }
  >();
  let cleanedSession: string | null = null;

  const discardPending = async (keepSession: string | null): Promise<void> => {
    for (const [id, entry] of pending) {
      if (entry.sessionId === keepSession) continue;
      pending.delete(id);
      await entry.service.discardStaged(entry.staged).catch(() => undefined);
    }
  };

  const handle = <TChannel extends keyof IpcResponseMap & string>(
    channel: TChannel,
    write: boolean,
    run: (
      request: Record<string, unknown>,
      context: {
        readonly event: IpcMainInvokeEvent;
        readonly project: AssetFileActiveProject;
        readonly service: AssetImportService;
      },
    ) => Promise<IpcResponseMap[TChannel]>,
  ): void => {
    ipcMain.handle(channel, async (event, raw: unknown) => {
      // a request for the 通用角色库 is answered from its own store (same checks, its own project context)
      const answer = async (): Promise<IpcResponseMap[TChannel]> => {
        try {
          if (!deps.isTrustedSender(event.sender)) {
            throw new HairuiboError(ASSET_ERROR_CODES.ASSET_IPC_SENDER_INVALID, '请求来源无效', {
              channel,
            });
          }
          const request = record(raw);
          const projectId = requiredString(request, 'projectId');
          const project = deps.getActiveProject();
          if (project === null) throw invalid('当前没有打开的项目');
          if (project.projectId !== projectId) {
            throw new HairuiboError(
              ASSET_ERROR_CODES.ASSET_PROJECT_MISMATCH,
              '请求的项目不是当前打开的项目',
              { channel },
            );
          }
          if (write && project.readOnly) {
            throw new HairuiboError(
              ASSET_ERROR_CODES.ASSET_READ_ONLY,
              '当前项目为只读，无法修改素材',
              {
                channel,
              },
            );
          }
          await discardPending(project.sessionId);
          const service = deps.createService(deps.getProjectDb(), project.projectRoot);
          if (cleanedSession !== project.sessionId) {
            cleanedSession = project.sessionId;
            await service.cleanupStaging();
          }
          return await run(request, { event, project, service });
        } catch (error) {
          throw toAssetIpcError(error);
        }
      };
      return isGeneralRequest(channel, raw) ? runInGeneralScope(answer) : answer();
    });
  };

  // ---- Import (dialog, or resolve a pending duplicate) ----
  handle(ASSET_CHANNELS.IMPORT, true, async (r, { event, project, service }) => {
    const options = {
      name: optionalString(r, 'name'),
      description: optionalString(r, 'description'),
      tags: optionalTags(r),
      duplicateDecision: optionalDecision(r),
    };
    const stagingId = optionalString(r, 'stagingId');
    let staged: StagedAssetFile;
    if (stagingId !== undefined) {
      const entry = pending.get(stagingId);
      if (
        entry === undefined ||
        entry.sessionId !== project.sessionId ||
        entry.projectId !== project.projectId
      ) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_IMPORT_STAGING_NOT_FOUND,
          '待确认的导入已失效，请重新选择文件',
          { stagingId },
        );
      }
      if (options.duplicateDecision === undefined) {
        throw invalid('请求无效：确认重复文件时必须提供 duplicateDecision', 'duplicateDecision');
      }
      pending.delete(stagingId);
      staged = entry.staged;
    } else {
      const imageOnly = optionalAccept(r) === 'IMAGE';
      const chosen = await deps.chooseFile(
        event,
        imageOnly
          ? { title: '选择作品海报', buttonLabel: '选择', imageOnly: true }
          : { title: '导入素材', buttonLabel: '导入' },
      );
      if (chosen === null) return { status: 'CANCELLED' } as const;
      staged = await service.stageExternalFile(chosen);
    }
    try {
      const outcome = await service.importStaged(project.projectId, staged, options);
      if (outcome.status === 'DUPLICATE_DECISION_REQUIRED') {
        pending.set(staged.stagingId, {
          sessionId: project.sessionId,
          projectId: project.projectId,
          staged,
          service,
        });
      }
      return outcome;
    } catch (error) {
      await service.discardStaged(staged).catch(() => undefined);
      throw error;
    }
  });

  // ---- Replace (new version from a chosen file) ----
  handle(ASSET_CHANNELS.REPLACE, true, async (r, { event, project, service }) => {
    const assetId = requiredString(r, 'assetId');
    const chosen = await deps.chooseFile(event, { title: '替换素材文件', buttonLabel: '替换' });
    if (chosen === null) return { status: 'CANCELLED' } as const;
    return service.replaceFromFile(project.projectId, assetId, chosen);
  });

  // ---- Relink (re-attach the identical file) ----
  handle(ASSET_CHANNELS.RELINK, true, async (r, { event, project, service }) => {
    const assetId = requiredString(r, 'assetId');
    const chosen = await deps.chooseFile(event, {
      title: '重新链接素材文件（必须是同一文件）',
      buttonLabel: '链接',
    });
    if (chosen === null) return { status: 'CANCELLED' } as const;
    return {
      status: 'RELINKED' as const,
      ...(await service.relinkFromFile(project.projectId, assetId, chosen)),
    };
  });

  // ---- Temporary results (files already inside the project's temp/ folder) ----
  handle(ASSET_CHANNELS.CREATE_TEMPORARY, true, async (r, { project, service }) => {
    const provenance = r['provenanceDraft'];
    if (provenance !== undefined && (typeof provenance !== 'object' || provenance === null)) {
      throw invalid('请求无效：provenanceDraft 必须是对象', 'provenanceDraft');
    }
    return service.registerTemporaryFile(
      project.projectId,
      requiredString(r, 'tempPath'),
      requiredString(r, 'type'),
      optionalString(r, 'mime'),
      optionalString(r, 'expiresAt'),
      provenance as Record<string, unknown> | undefined,
    );
  });

  handle(ASSET_CHANNELS.PROMOTE_TEMPORARY, true, async (r, { project, service }) => {
    return service.promoteTemporary(
      project.projectId,
      requiredString(r, 'tempResultId'),
      requiredString(r, 'name'),
      optionalString(r, 'description'),
      optionalTags(r),
    );
  });

  const unsubscribe = registerProjectCloseHook(() => {
    void discardPending(null);
  });
  return () => {
    unsubscribe();
    void discardPending(null);
  };
}
