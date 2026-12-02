/**
 * IPC registration for the M12 ComfyUI page.
 *
 * - COMFYUI_CHANNELS are accepted only from the main window's renderer.
 * - COMFYUI_OVERLAY_CHANNELS are accepted only from the overlay view.
 * - The mirror (remote ComfyUI) has no preload and can reach neither.
 */
import { app, dialog, ipcMain, shell } from 'electron';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import {
  COMFYUI_CHANNELS,
  COMFYUI_EVENTS,
  COMFYUI_OVERLAY_CHANNELS,
  serializeIpcError,
} from '@hairuibo/ipc-contracts';
import type {
  ComfyLayoutRequest,
  ComfyOverlayFrameRequest,
  ComfyOverlayRequestMap,
  ComfyUiRequestMap,
  ComfyVideoGenerateRequest,
} from '@hairuibo/ipc-contracts';
import { COMFYUI_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  WorkflowContractError,
  comfyEndpointFromEnvironment,
  normalizeComfyEndpoint,
} from '@hairuibo/workflow-domain';
import type { ComfyConnectionView, ComfyRect } from '@hairuibo/workflow-domain';
import { registerProjectCloseHook } from '../ipc/project-close-hooks';
import { getSharedProjectSession } from '../ipc/project-session-access';
import { ColabCliService } from '../colab/colab-cli-service';
import { parseColabRequest } from '../colab/colab-parsers';
import { ComfyVideoRunner } from '../colab/colab-video-runner';
import { ComfyConnection } from './comfy-connection';
import { buildVideoWorkflowLoadScript } from './comfy-frontend-bridge';
import { registerComfySheetUpscaler } from './character-sheet-upscaler';
import { registerLocalComfyConnection } from './local-comfy-image';
import { assertDirectLocalVideo, registerLocalVideoOperations } from './local-comfy-video';
import { ComfyImportService } from './comfy-import-service';
import { ComfyViewHost } from './comfy-views';
import { sendVideoPromptOnce } from './comfy-video-submit';
import { ComfyRuntimeAdapter } from './comfy-runtime-adapter';
import { ComfyTasksError } from './comfy-overlay-tasks';
import type { ComfyOverlayTasksBridge } from './comfy-overlay-tasks';
import type { ComfyViewHostOptions } from './comfy-views';

type ComfyErrorCode = (typeof COMFYUI_ERROR_CODES)[keyof typeof COMFYUI_ERROR_CODES];
class ComfyRequestError extends Error {
  constructor(
    readonly code: ComfyErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const invalid = (): never => {
  throw new ComfyRequestError(COMFYUI_ERROR_CODES.COMFYUI_CONTRACT, 'ComfyUI 请求无效。');
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
function expectKeys(value: unknown, keys: string[]): Record<string, unknown> {
  if (!isRecord(value)) return invalid();
  if (Object.keys(value).some((key) => !keys.includes(key))) invalid();
  return value;
}
export function parseRect(value: unknown): ComfyRect {
  const rect = expectKeys(value, ['x', 'y', 'width', 'height']);
  const numbers = ['x', 'y', 'width', 'height'].map((key) => rect[key]);
  if (
    numbers.some(
      (item) => typeof item !== 'number' || !Number.isFinite(item) || Math.abs(item) > 100000,
    ) ||
    (rect['width'] as number) < 0 ||
    (rect['height'] as number) < 0
  )
    invalid();
  return {
    x: Math.round(rect['x'] as number),
    y: Math.round(rect['y'] as number),
    width: Math.round(rect['width'] as number),
    height: Math.round(rect['height'] as number),
  };
}
export function parseLayout(value: unknown): ComfyLayoutRequest {
  const request = expectKeys(value, ['visible', 'rect', 'theme', 'overlayOnly']);
  if (typeof request['visible'] !== 'boolean') invalid();
  const theme = request['theme'];
  if (theme !== undefined && theme !== 'light' && theme !== 'dark') invalid();
  const overlayOnly = request['overlayOnly'];
  if (overlayOnly !== undefined && typeof overlayOnly !== 'boolean') invalid();
  return {
    visible: request['visible'] as boolean,
    rect: request['rect'] === null ? null : parseRect(request['rect']),
    ...(theme === 'light' || theme === 'dark' ? { theme } : {}),
    ...(typeof overlayOnly === 'boolean' ? { overlayOnly } : {}),
  };
}
export function parseFrame(value: unknown): ComfyOverlayFrameRequest {
  const request = expectKeys(value, ['mode', 'rect']);
  if (request['mode'] === 'EXPANDED' && request['rect'] === undefined) return { mode: 'EXPANDED' };
  if (request['mode'] === 'RECT') return { mode: 'RECT', rect: parseRect(request['rect']) };
  return invalid();
}
export function parseConnect(
  value: unknown,
): ComfyUiRequestMap['hairuibo:workflow:comfyui-connect'] {
  const request = expectKeys(value, ['address']);
  if (typeof request['address'] !== 'string' || request['address'].length > 2048) invalid();
  return { address: request['address'] as string };
}
const VIDEO_ASPECT_RATIOS = new Set(['16:9', '9:16', '21:9', '4:3', '3:4', '1:1']);
function optionalBoundedString(value: unknown, maxLen: number): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > maxLen) invalid();
  const trimmed = (value as string).trim();
  return trimmed || undefined;
}
export function parseGenerateVideo(value: unknown): ComfyVideoGenerateRequest {
  const request = expectKeys(value, [
    'projectId',
    'jobId',
    'label',
    'prompt',
    'durationSeconds',
    'aspectRatio',
    'firstFrameAssetId',
    'firstFrameAssetVersionId',
    'lastFrameAssetId',
    'lastFrameAssetVersionId',
    'referenceAssets',
    'preferTurbo',
    'seed',
  ]);
  const projectId = optionalBoundedString(request['projectId'], 128);
  const label = optionalBoundedString(request['label'], 200);
  const jobId = request['jobId'];
  if (jobId !== undefined && (typeof jobId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu.test(jobId))) invalid();
  if (!projectId || !label) invalid();
  if (typeof request['prompt'] !== 'string' || request['prompt'].length > 8000) invalid();
  const durationSeconds = request['durationSeconds'];
  if (
    typeof durationSeconds !== 'number' ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds < 1 ||
    durationSeconds > 60
  ) {
    invalid();
  }
  const aspectRatio = request['aspectRatio'];
  if (
    aspectRatio !== undefined &&
    (typeof aspectRatio !== 'string' || !VIDEO_ASPECT_RATIOS.has(aspectRatio))
  ) {
    invalid();
  }
  const preferTurbo = request['preferTurbo'];
  if (preferTurbo !== undefined && typeof preferTurbo !== 'boolean') invalid();
  const seed = request['seed'];
  if (seed !== undefined && (typeof seed !== 'number' || !Number.isFinite(seed))) invalid();

  const firstFrameAssetId = optionalBoundedString(request['firstFrameAssetId'], 128);
  const firstFrameAssetVersionId = optionalBoundedString(request['firstFrameAssetVersionId'], 128);
  const lastFrameAssetId = optionalBoundedString(request['lastFrameAssetId'], 128);
  const lastFrameAssetVersionId = optionalBoundedString(request['lastFrameAssetVersionId'], 128);

  const rawReferences = request['referenceAssets'];
  if (rawReferences !== undefined && (!Array.isArray(rawReferences) || rawReferences.length > 15))
    invalid();
  const referenceAssets = (rawReferences as unknown[] | undefined)?.map((item) => {
    const reference = expectKeys(item, ['assetId', 'assetVersionId', 'label']);
    const assetId = optionalBoundedString(reference['assetId'], 128) ?? invalid();
    const label = optionalBoundedString(reference['label'], 160) ?? invalid();
    const assetVersionId = optionalBoundedString(reference['assetVersionId'], 128);
    return { assetId, label, ...(assetVersionId ? { assetVersionId } : {}) };
  });

  return {
    projectId: projectId as string,
    ...(typeof jobId === 'string' ? { jobId } : {}),
    label: label as string,
    prompt: request['prompt'] as string,
    durationSeconds: durationSeconds as number,
    ...(aspectRatio
      ? { aspectRatio: aspectRatio as ComfyVideoGenerateRequest['aspectRatio'] }
      : {}),
    ...(firstFrameAssetId ? { firstFrameAssetId } : {}),
    ...(firstFrameAssetVersionId ? { firstFrameAssetVersionId } : {}),
    ...(lastFrameAssetId ? { lastFrameAssetId } : {}),
    ...(lastFrameAssetVersionId ? { lastFrameAssetVersionId } : {}),
    ...(referenceAssets?.length ? { referenceAssets } : {}),
    ...(typeof preferTurbo === 'boolean' ? { preferTurbo } : {}),
    ...(typeof seed === 'number' ? { seed } : {}),
  };
}
function parseVideoJobId(value: unknown): { jobId: string } {
  const request = expectKeys(value, ['jobId', 'projectId']);
  const jobId = optionalBoundedString(request['jobId'], 128);
  if (!jobId) invalid();
  const projectId = optionalBoundedString(request['projectId'], 128);
  if (projectId && getSharedProjectSession().getCurrentContext()?.projectId !== projectId)
    throw new ComfyRequestError(COMFYUI_ERROR_CODES.COMFYUI_CONTRACT, '请切回原项目再查询云端任务。');
  return { jobId: jobId as string };
}
function parseEmpty(value: unknown): Record<string, never> {
  expectKeys(value ?? {}, []);
  return {};
}

function ipcError(error: unknown): { code: string; message: string } {
  if (error instanceof ComfyTasksError) return error.payload;
  if (error instanceof ComfyRequestError)
    return serializeIpcError(new HairuiboError(error.code, error.message));
  if (error instanceof HairuiboError && error.code.startsWith('HAIRUIBO_CFY_'))
    return serializeIpcError(error);
  if (error instanceof WorkflowContractError && error.code === 'COMFY_ENDPOINT')
    return serializeIpcError(
      new HairuiboError(COMFYUI_ERROR_CODES.COMFYUI_ENDPOINT_INVALID, error.message),
    );
  return serializeIpcError(
    new HairuiboError(COMFYUI_ERROR_CODES.COMFYUI_OPERATION_FAILED, 'ComfyUI 操作未完成，请重试。'),
  );
}

export function registerComfyHandlers(
  window: BrowserWindow,
  options: ComfyViewHostOptions,
  /**
   * M13: receives the runtime adapter that executes tasks through this window's ComfyUI, and (M14)
   * the bridge through which the unified panel in the overlay reaches the same task service.
   */
  onRuntime?: (runtime: ComfyRuntimeAdapter, overlay: ComfyOverlayTasksBridge) => void,
): () => void {
  const connection = new ComfyConnection();
  const host = new ComfyViewHost(window, connection, options);
  const removeSheetUpscaler = registerComfySheetUpscaler(connection, (url, init) =>
    host.mirrorSession.fetch(url, init),
  );
  const service = new ComfyImportService({
    connection,
    executeInMirror: (script) => host.executeInMirror(script),
    mirrorUrl: () => host.mirrorUrl(),
    fetcher: (url, init) => host.mirrorSession.fetch(url, init),
    chooseJsonFile: async () => {
      const result = await dialog.showOpenDialog(window, {
        title: '导入工作流 JSON',
        buttonLabel: '导入',
        properties: ['openFile'],
        filters: [{ name: 'ComfyUI 工作流 JSON', extensions: ['json'] }],
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    chooseDirectory: async () => {
      const result = await dialog.showOpenDialog(window, {
        title: '导入完整工作流包（选择工作流导出文件夹）',
        buttonLabel: '导入',
        properties: ['openDirectory'],
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    onProgress: (progress) => {
      host.sendProgress(progress);
      if (!window.isDestroyed()) window.webContents.send(COMFYUI_EVENTS.IMPORT_PROGRESS, progress);
    },
    onBusyChange: (busy) => host.setImporting(busy),
  });

  let tasksHandler: Parameters<ComfyOverlayTasksBridge['setHandler']>[0] = null;
  onRuntime?.(
    new ComfyRuntimeAdapter({
      connection,
      executeInMirror: (script) => host.executeInMirror(script),
      mirrorUrl: () => host.mirrorUrl(),
      fetcher: (url, init) => host.mirrorSession.fetch(url, init),
    }),
    {
      setHandler: (handler) => {
        tasksHandler = handler;
      },
      notify: (event) => host.sendTasksChanged(event),
    },
  );

  const unsubscribe = connection.subscribe((view) => {
    if (!window.isDestroyed()) window.webContents.send(COMFYUI_EVENTS.STATE_CHANGED, view);
  });

  try {
    const fromEnvironment = comfyEndpointFromEnvironment(
      process.env['HAIRUIBO_COMFYUI_HOST'],
      process.env['HAIRUIBO_COMFYUI_PORT'],
    );
    if (fromEnvironment) {
      connection.setEndpoint(fromEnvironment, 'ENVIRONMENT');
      host.load();
    }
  } catch {
    connection.markUnconfigured('环境变量中的 ComfyUI 地址无效，请重新输入。');
  }

  const fromWindow = (event: IpcMainInvokeEvent): void => {
    if (event.sender !== window.webContents)
      throw new ComfyRequestError(COMFYUI_ERROR_CODES.COMFYUI_SENDER_REJECTED, '请求来源无效。');
  };
  const fromOverlay = (event: IpcMainInvokeEvent): void => {
    if (event.sender !== host.overlay.webContents)
      throw new ComfyRequestError(COMFYUI_ERROR_CODES.COMFYUI_SENDER_REJECTED, '请求来源无效。');
  };

  const connectToAddress = (address: string): ComfyConnectionView => {
    const endpoint = normalizeComfyEndpoint(address);
    service.cancel();
    connection.setEndpoint(endpoint, 'SESSION');
    host.load();
    return connection.view();
  };

  const colabUserDataDir = (() => {
    try {
      const electronApp = app as { getPath?: (name: 'userData') => string };
      return typeof electronApp.getPath === 'function' ? electronApp.getPath('userData') : '';
    } catch {
      return '';
    }
  })();

  const colabService = new ColabCliService({
    userDataDir: colabUserDataDir,
    confirmCustomConfig: async (kind, value) => {
      const result = await dialog.showMessageBox(window, {
        type: 'question',
        message: kind === 'cli' ? '允许工作站运行这个 Colab CLI？' : '允许在云端执行此启动脚本？',
        detail: value,
        buttons: ['取消', '允许'],
        defaultId: 0,
        cancelId: 0,
      });
      return result.response === 1;
    },
    connectMirror: (url) => {
      connectToAddress(url);
    },
    onStateChanged: (state) => {
      host.sendColabChanged(state);
      if (!window.isDestroyed()) window.webContents.send(COMFYUI_EVENTS.COLAB_CHANGED, state);
    },
    openExternal: (url) => shell.openExternal(url),
  });

  const removeLocalImageConnection = registerLocalComfyConnection(() => {
    const { tunnel } = colabService.view();
    return { endpoint: connection.endpoint, tunnelUrl: tunnel.active ? tunnel.mappedUrl : null };
  });

  const videoRunner = new ComfyVideoRunner({
    connection,
    fetcher: (url, init) => host.mirrorSession.fetch(url, init),
    submitFetcher: (url, init) => sendVideoPromptOnce(host.mirrorSession, url, init),
    getActiveProject: () => {
      const ctx = getSharedProjectSession().getCurrentContext();
      return ctx
        ? {
            projectId: ctx.projectId,
            sessionId: ctx.sessionId,
            projectRoot: ctx.projectRoot,
            readOnly: ctx.readOnly,
          }
        : null;
    },
    getDb: () => getSharedProjectSession().getDb(),
    getRuntimeIdentity: () => {
      const { tunnel, sessions } = colabService.view();
      if (!tunnel.active || !tunnel.mappedUrl || !connection.endpoint ||
          new URL(tunnel.mappedUrl).origin !== connection.endpoint.origin) return null;
      const runtime = sessions.find((entry) => entry.name === tunnel.sessionName && !entry.orphaned);
      return runtime ? `colab:${runtime.endpoint}` : null;
    },
    ensureColabModelsReady: () => colabService.ensureVideoModelsReadyIfConnected(),
    presentWorkflow: async ({ endpoint, name, prompt }) => {
      if (connection.endpoint !== endpoint) throw new Error('ComfyUI 连接已改变，请重新生成。');
      const data = await host.executeInMirror(buildVideoWorkflowLoadScript(name, prompt));
      if (
        !isRecord(data) ||
        data['ready'] !== true ||
        !isRecord(data['workflow']) ||
        !Array.isArray(data['workflow']['nodes']) ||
        connection.endpoint !== endpoint
      ) {
        const reason = isRecord(data) && data['reason'];
        const detail =
          reason === 'frontend-not-ready'
            ? '镜像页面加载超时。'
            : reason === 'node-readback-mismatch'
              ? '镜像节点与提交的工作流不一致。'
              : '镜像连接已变化或工作流加载被中止。';
        throw new Error(`ComfyUI 镜像无法打开本次工作流：${detail}请重新连接后重试。`);
      }
      const clientId = data['clientId'];
      return {
        workflow: data['workflow'],
        ...(typeof clientId === 'string' && /^[\w-]{1,128}$/u.test(clientId) ? { clientId } : {}),
      };
    },
  });

  const requireLocalVideo = (): void => {
    const { tunnel } = colabService.view();
    assertDirectLocalVideo(connection.endpoint, tunnel.active ? tunnel.mappedUrl : null);
  };
  const removeLocalVideoOperations = registerLocalVideoOperations({
    submit(input) {
      requireLocalVideo();
      return videoRunner.startJob(parseGenerateVideo(input), true);
    },
    status(jobId) {
      requireLocalVideo();
      return videoRunner.getJob(jobId, true);
    },
    cancel(jobId) {
      requireLocalVideo();
      return videoRunner.cancelJob(jobId, true);
    },
  });

  const rendererHandlers: { [Channel in keyof ComfyUiRequestMap]: (input: unknown) => unknown } = {
    'hairuibo:workflow:comfyui-state': (input) => (parseEmpty(input), connection.view()),
    'hairuibo:workflow:comfyui-connect': (input) => connectToAddress(parseConnect(input).address),
    'hairuibo:workflow:comfyui-reconnect': (input) => {
      parseEmpty(input);
      if (!connection.endpoint)
        throw new ComfyRequestError(COMFYUI_ERROR_CODES.COMFYUI_CONTRACT, '尚未配置 ComfyUI。');
      service.cancel();
      host.load();
      return connection.view();
    },
    'hairuibo:workflow:comfyui-layout': (input) => {
      host.layout(parseLayout(input));
      return { applied: true };
    },
    'hairuibo:workflow:comfyui-generate-video': (input) =>
      videoRunner.startJob(parseGenerateVideo(input)),
    'hairuibo:workflow:comfyui-video-status': (input) =>
      videoRunner.getJob(parseVideoJobId(input).jobId),
    'hairuibo:workflow:comfyui-cancel-video': (input) =>
      videoRunner.cancelJob(parseVideoJobId(input).jobId),
    'hairuibo:workflow:comfyui-window-import-json': (input) => (
      parseEmpty(input),
      service.importJson()
    ),
    'hairuibo:workflow:comfyui-window-import-package': (input) => (
      parseEmpty(input),
      service.importPackage()
    ),
    'hairuibo:workflow:comfyui-window-cancel-import': (input) => (
      parseEmpty(input),
      { cancelled: service.cancel() }
    ),
    'hairuibo:workflow:comfyui-window-colab': (input) =>
      colabService.handle(parseColabRequest(input)),
  };
  const overlayHandlers: {
    [Channel in keyof ComfyOverlayRequestMap]: (input: unknown) => unknown;
  } = {
    'hairuibo:workflow:comfyui-overlay-context': (input) => (
      parseEmpty(input),
      host.overlayContext()
    ),
    'hairuibo:workflow:comfyui-overlay-frame': (input) => host.setOverlayFrame(parseFrame(input)),
    'hairuibo:workflow:comfyui-import-json': (input) => (parseEmpty(input), service.importJson()),
    'hairuibo:workflow:comfyui-import-package': (input) => (
      parseEmpty(input),
      service.importPackage()
    ),
    'hairuibo:workflow:comfyui-cancel-import': (input) => (
      parseEmpty(input),
      { cancelled: service.cancel() }
    ),
    'hairuibo:workflow:comfyui-overlay-tasks': (input) => {
      if (!tasksHandler)
        throw new ComfyRequestError(COMFYUI_ERROR_CODES.COMFYUI_CONTRACT, '生成任务暂时不可用。');
      return tasksHandler(input);
    },
    'hairuibo:workflow:comfyui-overlay-colab': (input) =>
      colabService.handle(parseColabRequest(input)),
  };

  for (const [channel, handler] of Object.entries(rendererHandlers))
    ipcMain.handle(channel, async (event, input: unknown) => {
      try {
        fromWindow(event);
        return { ok: true, value: await handler(globalThis.structuredClone(input)) };
      } catch (error) {
        return { ok: false, error: ipcError(error) };
      }
    });
  for (const [channel, handler] of Object.entries(overlayHandlers))
    ipcMain.handle(channel, async (event, input: unknown) => {
      try {
        fromOverlay(event);
        return { ok: true, value: await handler(globalThis.structuredClone(input)) };
      } catch (error) {
        return { ok: false, error: ipcError(error) };
      }
    });

  const removeCloseHook = registerProjectCloseHook(() => {
    service.cancel();
    videoRunner.suspend();
  });
  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    colabService.dispose();
    videoRunner.dispose();
    removeSheetUpscaler();
    removeLocalImageConnection();
    removeLocalVideoOperations();
    service.cancel();
    removeCloseHook();
    unsubscribe();
    for (const channel of [
      ...Object.values(COMFYUI_CHANNELS),
      ...Object.values(COMFYUI_OVERLAY_CHANNELS),
    ])
      ipcMain.removeHandler(channel);
    host.dispose();
  };
  window.on('closed', dispose);
  return dispose;
}
