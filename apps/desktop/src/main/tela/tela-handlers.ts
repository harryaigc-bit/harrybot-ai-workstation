import { app, dialog, type BrowserWindow } from 'electron';
import {
  TELA_CHANNELS as C,
  TELA_EVENTS,
  invalidIpcRequest,
  IpcRejectionError,
  toIpcRejection,
  type TelaIpcRequestMap,
  type TelaViewMap,
} from '@hairuibo/ipc-contracts';
import { z } from 'zod';
import type { ColabCliService } from '../colab/colab-cli-service';
import { checkWorkspaceSender, legacyIpcMain } from '../ipc/legacy-ipc-boundary';
import { registerProjectCloseHook, registerProjectOpenHook } from '../ipc/project-close-hooks';
import { getActiveProjectRef } from '../ipc/project-session-access';
import { TelaRuntimeManager } from './tela-runtime-manager';
import { TelaVideoRunner } from './tela-video-runner';

const identifier = z.string().regex(/^[a-z0-9_-]{1,128}$/iu);
const path = z
  .string()
  .max(4096)
  .refine((value) => !value.includes('\0'));
const recipe = z.enum(['fast_8s_lora', 'quality_25s']);
const audio = z.enum(['none', 'generate', 'forced']);
const config = z
  .object({
    backend: z.enum(['COLAB', 'LOCAL']),
    colabGpu: z.enum(['L4', 'G4']),
    colabSessionName: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/iu),
    colabDriveRoot: path,
    reuseExistingComfyDriveModels: z.boolean(),
    autoStopColabOnIdle: z.boolean(),
    enableSpark: z.boolean(),
    localBinaryPath: path,
    localModelsDir: path,
    localPort: z.number().int().min(1024).max(65535),
    localVramBudgetGb: z.number().finite().min(3).max(128).nullable(),
    defaultRecipe: recipe,
    defaultAudio: audio,
  })
  .strict();
const project = z.object({ projectId: identifier }).strict();
const job = project.extend({ jobId: identifier }).strict();
const empty = z.object({}).strict();
const family = z.object({ family: z.enum(['fl2va', 'ref2va']) }).strict();
const localInstall = z.object({
  kind: z.enum(['runtime', 'models', 'pika', 'upscale']),
  useMirror: z.boolean(),
}).strict();
const postProcess = z.discriminatedUnion('effect', [
  job.extend({ effect: z.literal('upscale') }),
  job.extend({
    effect: z.literal('face-zoom'),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    zoom: z.union([z.literal(1.5), z.literal(2)]),
  }),
]);
const generate = project
  .extend({
    jobId: identifier.optional(),
    label: z.string().trim().min(1).max(512),
    prompt: z.string().trim().min(1).max(32_768),
    durationSeconds: z.number().finite().min(1).max(30),
    aspectRatio: z.enum(['16:9', '9:16', '21:9', '4:3', '3:4', '1:1']).optional(),
    firstFrameAssetId: identifier.optional(),
    firstFrameAssetVersionId: identifier.optional(),
    lastFrameAssetId: identifier.optional(),
    lastFrameAssetVersionId: identifier.optional(),
    referenceAssets: z
      .array(
        z
          .object({
            assetId: identifier,
            assetVersionId: identifier.optional(),
            label: z.string().max(512),
          })
          .strict(),
      )
      .max(9)
      .optional(),
    preferTurbo: z.boolean().optional(),
    seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    mode: z.enum(['t2v', 'r2v', 'fl2v']),
    audioPolicy: audio.optional(),
    recipe: recipe.optional(),
    sizePreset: z.enum(['preview', 'full']).optional(),
    workId: identifier.optional(),
    divisionId: identifier.optional(),
    segmentIds: z.array(identifier).max(256).optional(),
    shotId: identifier.optional(),
    scope: z.enum(['SEGMENT', 'RANGE', 'SCENE', 'SETUP']).optional(),
  })
  .strict();

type Channel = keyof TelaIpcRequestMap;

function parse<TValue>(schema: z.ZodType<TValue>, channel: Channel, value: unknown): TValue {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw invalidIpcRequest(channel);
  }
  return result.data;
}

export function registerTelaHandlers(window: BrowserWindow, colab: ColabCliService): () => void {
  const lifetime = new AbortController();
  const publish = (channel: string, payload: unknown): void => {
    if (!window.isDestroyed() && !lifetime.signal.aborted) {
      window.webContents.send(channel, payload);
    }
  };
  const runtime = new TelaRuntimeManager(app.getPath('userData'), colab, (state) => {
    publish(TELA_EVENTS.STATE_CHANGED, state);
  });
  const runner = new TelaVideoRunner(runtime, (view) => publish(TELA_EVENTS.JOBS_CHANGED, view));
  const approvedBinaries = new Set<string>();
  const requireIdle = (): void => {
    if (runner.isBusy()) {
      throw new IpcRejectionError({
        code: 'TELA_QUEUE_BUSY',
        message: 'Tela 队列仍在处理任务。请等待任务结束或取消任务。',
      });
    }
  };
  const handlers: {
    [TChannel in Channel]: (
      value: unknown,
    ) => TelaViewMap[TChannel] | Promise<TelaViewMap[TChannel]>;
  } = {
    [C.GET_STATE]: (value) => {
      parse(empty, C.GET_STATE, value);
      return runtime.state();
    },
    [C.SAVE_CONFIG]: (value) => {
      const next = parse(config, C.SAVE_CONFIG, value);
      if (!runner.canSaveConfig(next)) {
        throw new IpcRejectionError({
          code: 'TELA_QUEUE_BUSY',
          message: 'Tela 正在处理队列。若要恢复未结算的任务，请保留该任务原来的连接设置。',
        });
      }
      if (
        next.localBinaryPath &&
        next.localBinaryPath !== runtime.state().config.localBinaryPath &&
        !approvedBinaries.has(next.localBinaryPath)
      ) {
        throw new IpcRejectionError({
          code: 'TELA_BINARY_NOT_APPROVED',
          message: '请使用文件选择器确认本机 Tela 程序。',
        });
      }
      return runtime.saveConfig(next);
    },
    [C.PICK_LOCAL_PATH]: async (value) => {
      const { kind } = parse(
        z.object({ kind: z.enum(['binary', 'models']) }).strict(),
        C.PICK_LOCAL_PATH,
        value,
      );
      const isBinary = kind === 'binary';
      const picked = await dialog.showOpenDialog(window, {
        title: isBinary ? '选择 Tela 程序' : '选择 Tela 模型目录',
        properties: isBinary ? ['openFile'] : ['openDirectory'],
        ...(isBinary && process.platform === 'win32'
          ? { filters: [{ name: 'Tela', extensions: ['exe'] }] }
          : {}),
      });
      const selected = picked.canceled ? null : (picked.filePaths[0] ?? null);
      if (selected && isBinary) {
        approvedBinaries.add(selected);
      }
      return { path: selected };
    },
    [C.PROBE_DOCTOR]: (value) => {
      parse(empty, C.PROBE_DOCTOR, value);
      requireIdle();
      return runtime.probeDoctor();
    },
    [C.INSTALL_LOCAL]: (value) => {
      const request = parse(localInstall, C.INSTALL_LOCAL, value);
      requireIdle();
      return runtime.installLocal(request);
    },
    [C.CANCEL_LOCAL_INSTALL]: (value) => {
      parse(empty, C.CANCEL_LOCAL_INSTALL, value);
      return runtime.cancelLocalInstall();
    },
    [C.POST_PROCESS]: (value) => {
      const request = parse(postProcess, C.POST_PROCESS, value);
      requireIdle();
      return runtime.withLocalVideoTools((tools) => runner.postProcess(request, tools));
    },
    [C.PREPARE_DRIVE_REPO]: (value) => {
      const request = parse(family, C.PREPARE_DRIVE_REPO, value);
      requireIdle();
      return runtime.prepareDriveRepo(request.family);
    },
    [C.START_RUNTIME]: async (value) => {
      const request = parse(family, C.START_RUNTIME, value);
      requireIdle();
      await runtime.ensureReady(request.family, lifetime.signal);
      return runtime.state();
    },
    [C.STOP_RUNTIME]: (value) => {
      parse(empty, C.STOP_RUNTIME, value);
      requireIdle();
      return runtime.stop();
    },
    [C.FREE_VRAM]: (value) => {
      parse(empty, C.FREE_VRAM, value);
      requireIdle();
      return runtime.freeVram();
    },
    [C.CONTINUE_DRIVE_AUTH]: (value) => {
      parse(empty, C.CONTINUE_DRIVE_AUTH, value);
      return runtime.continueDriveAuth();
    },
    [C.ENQUEUE_JOB]: (value) => runner.enqueue(parse(generate, C.ENQUEUE_JOB, value)),
    [C.JOB_STATUS]: (value) => runner.status(parse(job, C.JOB_STATUS, value)),
    [C.LIST_JOBS]: (value) => runner.list(parse(project, C.LIST_JOBS, value)),
    [C.CANCEL_JOB]: (value) => runner.cancel(parse(job, C.CANCEL_JOB, value)),
    [C.RETRY_JOB]: (value) => runner.retry(parse(job, C.RETRY_JOB, value)),
    [C.DELETE_JOB]: (value) => runner.delete(parse(job, C.DELETE_JOB, value)),
  };
  for (const channel of Object.values(C)) {
    legacyIpcMain.handle(channel, async (event, value: unknown) => {
      checkWorkspaceSender(event);
      if (event.sender !== window.webContents) {
        throw invalidIpcRequest(channel);
      }
      try {
        await runtime.ready();
        lifetime.signal.throwIfAborted();
        return { ok: true, value: await handlers[channel](value) };
      } catch (error) {
        return { ok: false, error: toIpcRejection(error).payload };
      }
    }, channel === C.POST_PROCESS ? { deferWrite: true } : undefined);
  }
  const resumeProject = (projectId: string): void => {
    void runtime
      .ready()
      .then(() => {
        if (!lifetime.signal.aborted) {
          runner.resume(projectId);
        }
      })
      .catch(() => {
        console.warn('[Tela] 恢复项目队列失败。');
      });
  };
  const removeProjectOpenHook = registerProjectOpenHook(resumeProject);
  const removeProjectCloseHook = registerProjectCloseHook(() => runner.pauseProject());
  const activeProject = getActiveProjectRef();
  if (activeProject && !activeProject.readOnly) {
    resumeProject(activeProject.projectId);
  }
  const dispose = (): void => {
    if (lifetime.signal.aborted) {
      return;
    }
    lifetime.abort();
    removeProjectCloseHook();
    removeProjectOpenHook();
    app.removeListener('before-quit', dispose);
    window.removeListener('closed', dispose);
    for (const channel of Object.values(C)) {
      legacyIpcMain.removeHandler(channel);
    }
    runner.dispose();
    runtime.dispose();
  };
  app.once('before-quit', dispose);
  window.once('closed', dispose);
  return dispose;
}
