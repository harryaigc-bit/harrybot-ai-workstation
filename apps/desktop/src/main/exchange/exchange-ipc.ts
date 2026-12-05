import { app, BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { closeSync, fstatSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs';
import { z } from 'zod';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { toIpcRejection } from '@hairuibo/ipc-contracts';
import { EXCHANGE_PROTOCOL, EXCHANGE_SOP_VERSION, exchangeTaskSchema, type ExchangeRequestManifest } from '@hairuibo/shared-types';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { EXCHANGE_CHANNELS } from '../../shared/gemini-exchange';
import { CREATIVE_STAGES, type CreativeStageId } from '../../shared/creative-flow';
import { checkWorkspaceSender } from '../ipc/legacy-ipc-boundary';
import { getReferenceLibraryHost } from '../ipc/reference-library-handlers';
import { getSharedProjectSession } from '../ipc/project-session-access';
import { registerProjectCloseHook } from '../ipc/project-close-hooks';
import {
  exchangeReferenceSlice,
  readExchangeSnapshot,
  scopeCreativeSnapshot,
  writeExchangeRequest,
  writeNewExchangeTemplate,
} from './export-creative-pack';
import {
  applyReviewedExchange,
  applySavedCreativeCandidate,
  exchangeRevision,
  loadExchangeBaseline,
  previewSavedCreativeCandidate,
  reviewExchangeReply,
  saveExchangeBaseline,
  type ExchangeReview,
} from './exchange-review';
import { readReplyArchive } from './reply-archive';
import { allowsNewResumeCharacters, allowsResumeOverwrite, resolveExchangeResume } from './exchange-resume';
import { readBreakpointCursor } from './sop-evidence';
import { CreativeFlowService } from './creative-flow-service';
import { createAgyRunner } from './creative-runner';
import { creativeEntityRevisions } from './creative-pack-contract';
import { listCreativeCandidates, undoCreativeCandidate } from './creative-candidates';

const storyId = z.string().min(1).max(200);
const exportInput = z.object({
  storyId,
  task: exchangeTaskSchema,
  taskBrief: z.string().max(250_000).optional(),
  selectMaterials: z.boolean().optional(),
  creativeProtocol: z.boolean().optional(),
  resumeContext: z.object({
    checkpointLabel: z.string().max(1000).optional(),
    checkpointSceneId: storyId.optional(),
    targetLabel: z.string().max(1000).optional(),
  }).strict().optional(),
}).strict();
const previewInput = z.object({
  storyId: storyId.optional(),
  path: z.string().min(1).max(32_768).refine(isAbsolute).optional(),
}).strict();
const templateInput = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  formatTrack: z.enum(['MOVIE', 'SHORT_DRAMA']).default('SHORT_DRAMA'),
  taskBrief: z.string().trim().max(20_000).optional(),
}).strict();
const resumeInput = z.object({
  projectId: storyId,
  request: z.string().trim().min(1).max(20_000),
  currentStoryId: storyId.optional(),
}).strict();
const uuid = z.string().uuid();
const undoInput = z.object({ storyId, candidateId: uuid }).strict();
const applyInput = z.object({
  previewId: uuid,
  selectedPatchIds: z.array(z.string().min(1).max(64)).max(100),
  conflictStrategy: z.enum(['non-conflicting', 'keep-local', 'overwrite']),
  applyCreativeResult: z.boolean().optional(),
}).strict();
const showInput = z.object({ requestId: z.string().min(1).max(100) }).strict();
const flowInput = z.object({ storyId }).strict();
const runFlowInput = flowInput.extend({
  stage: z.custom<CreativeStageId>((value) => CREATIVE_STAGES.some(([id]) => id === value)),
}).strict();

function session() {
  const owner = getSharedProjectSession();
  const context = owner.getCurrentContext();
  if (!context) throw new Error('请先打开作品项目。');
  return { db: owner.getDb(), context };
}

function assertSameSession(sessionId: string) {
  const active = session();
  if (active.context.sessionId !== sessionId) throw new Error('当前项目已经切换，请重新操作。');
  return active;
}

function on<T extends z.ZodTypeAny>(
  channel: string,
  schema: T,
  listener: (event: IpcMainInvokeEvent, input: z.infer<T>) => unknown,
): void {
  ipcMain.handle(channel, async (event, input: unknown) => {
    try {
      checkWorkspaceSender(event);
      const result = schema.safeParse(input);
      if (!result.success) throw new Error('创作包参数不完整或格式不正确。');
      return await listener(event, result.data);
    } catch (error) {
      if (error instanceof HairuiboError) throw toIpcRejection(error);
      const message = error instanceof Error &&
        /[\p{Script=Han}]/u.test(error.message) &&
        !/^(?:Error|TypeError|SyntaxError|RangeError|SQLITE_|SqliteError|ENOENT|EACCES|EPERM)/u.test(error.message)
        ? error.message.slice(0, 500)
        : '无法处理该创作包，请确认文件完整且可以读取。';
      throw toIpcRejection(new HairuiboError(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID, message));
    }
  });
}

function defaultFileName(title: string, taskType: string): string {
  const slug = title.replace(/[<>:"/\\|?*\x00-\x1f]/gu, '-').trim().slice(0, 70) || 'harrybot';
  return `${slug}-${taskType}-request.hbpack.zip`;
}

function selectedMaterials(paths: readonly string[]) {
  if (paths.length > 12) throw new Error('最多可选 12 个参考素材。');
  let total = 0;
  return paths.map((path, index) => {
    const fd = openSync(path, 'r');
    try {
      const stat = fstatSync(fd);
      total += stat.size;
      if (!stat.isFile() || stat.size < 12 || stat.size > 8 * 1024 * 1024 || total > 20 * 1024 * 1024)
        throw new Error('参考素材单个上限为 8 MiB，总共不超过 20 MiB。');
      const bytes = Buffer.allocUnsafe(stat.size);
      for (let offset = 0; offset < bytes.length;) {
        const read = readSync(fd, bytes, offset, bytes.length - offset, null);
        if (!read) throw new Error('参考素材在读取时发生变化。');
        offset += read;
      }
      const format = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png' :
        bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'jpg' :
        bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp' :
        bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE' ? 'wav' :
        bytes.toString('ascii', 4, 8) === 'ftyp' ? 'mp4' : null;
      if (!format) throw new Error('参考素材仅支持 PNG、JPEG、WebP、WAV 和 MP4。');
      return { name: 'materials/reference-' + (index + 1) + '.' + format, bytes };
    } finally {
      closeSync(fd);
    }
  });
}

export function registerGeminiExchange(): void {
  const exports = new WeakMap<WebContents, { requestId: string; file: string }>();
  const reviews = new WeakMap<WebContents, { sessionId: string; value: ExchangeReview }>();
  const userData = () => app.getPath('userData');
  let flow: CreativeFlowService | undefined;
  const flowService = () => flow ??= new CreativeFlowService(join(userData(), 'creative-flow'));
  registerProjectCloseHook(() => {
    flow?.cancelAll();
  });
  function flowSource(id: string) {
    const { db, context } = session();
    return { context, snapshot: readExchangeSnapshot(db, context.projectId, id).snapshot };
  }
  on(EXCHANGE_CHANNELS.flowStatus, flowInput, (_event, input) => {
    const { context, snapshot } = flowSource(input.storyId);
    return flowService().status(context.projectRoot, snapshot);
  });
  on(EXCHANGE_CHANNELS.runFlow, runFlowInput, async (event, input) => {
    const { context, snapshot } = flowSource(input.storyId);
    const cancel = () => flowService().cancel(context.projectRoot, snapshot);
    event.sender.once('destroyed', cancel);
    try {
      return await flowService().run(context.projectRoot, snapshot, input.stage);
    } finally {
      event.sender.removeListener('destroyed', cancel);
    }
  });
  on(EXCHANGE_CHANNELS.cancelFlow, flowInput, (_event, input) => {
    const { context } = session();
    flowService().cancelByIds(context.projectRoot, context.projectId, input.storyId);
  });
  on(EXCHANGE_CHANNELS.probeCreativeCli, z.object({}).strict(), async (event) => {
    const controller = new AbortController();
    const parent = resolve(app.getPath('temp'));
    const cwd = mkdtempSync(join(parent, 'harrybot-agy-probe-'));
    const cancel = () => controller.abort();
    event.sender.once('destroyed', cancel);
    try {
      return await createAgyRunner().probe!(cwd, controller.signal);
    } finally {
      event.sender.removeListener('destroyed', cancel);
      if (dirname(cwd) === parent) rmSync(cwd, { recursive: true, force: true });
    }
  });
  on(EXCHANGE_CHANNELS.undoCandidate, undoInput, (_event, input) => {
    const { context, db } = session();
    if (context.readOnly) throw new Error('当前作品以只读方式打开，无法撤销候选。');
    const removed = undoCreativeCandidate(db, context.projectId, input.storyId, input.candidateId);
    if (removed) for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed()) continue;
      window.webContents.send('hairuibo:agent:creative-changed', {
        projectId: context.projectId, module: 'writing', action: 'removeCreativeCandidate', storyId: input.storyId,
      });
    }
    return removed;
  });
  on(EXCHANGE_CHANNELS.listCandidates, flowInput, (_event, input) => {
    const { context, db } = session();
    return listCreativeCandidates(db, context.projectId, input.storyId);
  });
  on(EXCHANGE_CHANNELS.previewCandidate, undoInput, (_event, input) => {
    const { context, db } = session();
    return previewSavedCreativeCandidate(db, context.projectId, input.storyId, input.candidateId);
  });
  on(EXCHANGE_CHANNELS.exportTemplate, templateInput, async (event, input) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) throw new Error('工作站窗口已经关闭。');
    const name = defaultFileName(input.title ?? '新作品', 'full_pipeline');
    const choice = await dialog.showSaveDialog(owner, {
      title: '导出 Gemini 新作品创作包', defaultPath: name,
      filters: [{ name: 'Harrybot 创作请求 ZIP', extensions: ['zip'] }],
    });
    if (choice.canceled || !choice.filePath) return null;
    const file = choice.filePath;
    if (!/\.hbpack\.zip$/iu.test(file)) throw new Error('文件名需以 .hbpack.zip 结尾。');
    const template = writeNewExchangeTemplate(file, {
      workstationVersion: app.getVersion(),
      formatTrack: input.formatTrack,
      title: input.title,
      taskBrief: input.taskBrief,
      referenceLibrary: getReferenceLibraryHost().library(),
    });
    const { requestId } = template;
    exports.set(event.sender, { requestId, file });
    return { fileName: file.split(/[\\/]/u).at(-1) ?? name, requestId, baseRevision: 0 };
  });

  on(EXCHANGE_CHANNELS.resolveResume, resumeInput, (_event, input) => {
    const { db, context } = session();
    if (context.projectId !== input.projectId) throw new Error('当前项目已切换，请重新导出创作包。');
    return resolveExchangeResume(db, input);
  });

  on(EXCHANGE_CHANNELS.exportRequest, exportInput, async (event, input) => {
    const start = session();
    const first = readExchangeSnapshot(start.db, start.context.projectId, input.storyId);
    const name = defaultFileName(first.title, input.task.taskType);
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) throw new Error('工作站窗口已经关闭。');
    let materials: ReturnType<typeof selectedMaterials> = [];
    if (input.selectMaterials) {
      const selection = await dialog.showOpenDialog(owner, {
        title: '选择随创作包分享的参考素材',
        filters: [{ name: '图片、音频与视频', extensions: ['png', 'jpg', 'jpeg', 'webp', 'wav', 'mp4'] }],
        properties: ['openFile', 'multiSelections'],
      });
      if (selection.canceled) return null;
      materials = selectedMaterials(selection.filePaths);
      assertSameSession(start.context.sessionId);
    }
    const choice = await dialog.showSaveDialog(owner, {
      title: '导出 Gemini 创作请求', defaultPath: name,
      filters: [{ name: 'Harrybot 创作请求 ZIP', extensions: ['zip'] }],
    });
    if (choice.canceled || !choice.filePath) return null;
    const active = assertSameSession(start.context.sessionId);
    const { context, db } = active;
    const captured = readExchangeSnapshot(db, context.projectId, input.storyId);
    const reference = getReferenceLibraryHost().library();
    const requestId = 'req_' + randomUUID();
    const baseRevision = exchangeRevision(captured.snapshot);
    const manifest: ExchangeRequestManifest = {
      protocol: EXCHANGE_PROTOCOL,
      sopVersion: EXCHANGE_SOP_VERSION,
      packageType: 'creative_request',
      requestId,
      exportedAt: new Date().toISOString(),
      workstationVersion: app.getVersion(),
      referenceDbVersion: reference?.manifest?.version ?? 'unavailable',
      project: { id: context.projectId, title: captured.title, formatTrack: captured.formatTrack, baseRevision },
      task: input.task,
    };
    const file = choice.filePath;
    if (!/\.hbpack\.zip$/iu.test(file)) throw new Error('文件名需以 .hbpack.zip 结尾。');
    const slice = exchangeReferenceSlice(reference, manifest, captured.snapshot);
    const creative = input.creativeProtocol || input.selectMaterials;
    const work = creative ? scopeCreativeSnapshot(captured.snapshot, manifest) : null;
    const revisions = creative ? creativeEntityRevisions(captured.snapshot) : {};
    const breakpoint = readBreakpointCursor(db, context.projectId, input.storyId, input.resumeContext);
    writeExchangeRequest(file, manifest, captured.snapshot, slice, input.taskBrief, input.resumeContext, breakpoint,
      creative ? { materials } : undefined);
    saveExchangeBaseline(userData(), {
      requestId, storyId: input.storyId, projectId: context.projectId, formatTrack: captured.formatTrack, baseRevision,
      ...(work ? { creativeRevisions: Object.fromEntries(
        Object.keys(creativeEntityRevisions(work)).map((id) => [id, revisions[id]!]),
      ) } : {}),
      ...(work && Object.values(input.task.targetScope).some((ids) => ids.length) ? {
        creativeScope: input.task.targetScope,
        allowNewCharacters: allowsNewResumeCharacters(input.task.userPrompt),
      } : {}),
      ...(input.resumeContext ? {
        resumeScope: input.task.targetScope,
        allowNewCharacters: allowsNewResumeCharacters(input.task.userPrompt),
        protectSavedScenes: !allowsResumeOverwrite(input.task.userPrompt),
      } : {}),
    }, captured.snapshot);
    exports.set(event.sender, { requestId, file });
    return { fileName: file.split(/[\\/]/u).at(-1) ?? name, requestId, baseRevision, breakpoint };
  });

  on(EXCHANGE_CHANNELS.showExport, showInput, (event, { requestId }) => {
    const exported = exports.get(event.sender);
    if (!exported || exported.requestId !== requestId) throw new Error('请先导出创作包。');
    shell.showItemInFolder(exported.file);
  });

  on(EXCHANGE_CHANNELS.previewReply, previewInput, async (event, input) => {
    const start = session();
    let path = input.path;
    if (!path) {
      const owner = BrowserWindow.fromWebContents(event.sender);
      if (!owner) throw new Error('工作站窗口已经关闭。');
      const choice = await dialog.showOpenDialog(owner, {
        title: '打开 Gemini 创作回执',
        filters: [{ name: 'Harrybot 创作回执', extensions: ['zip', 'json'] }],
        properties: ['openFile'],
      });
      if (choice.canceled || !choice.filePaths[0]) return null;
      path = choice.filePaths[0];
    }
    const { context, db } = assertSameSession(start.context.sessionId);
    reviews.delete(event.sender);
    const reply = readReplyArchive(path);
    if (reply.manifest.project.id !== context.projectId && reply.manifest.project.id !== 'new_project')
      throw new Error('该回执属于其他项目，请打开原项目后重试。');
    const baseline = reply.manifest.project.id === 'new_project'
      ? null : loadExchangeBaseline(userData(), reply.manifest.inReplyTo);
    const review = reviewExchangeReply(db, context.projectId, input.storyId, reply, baseline);
    reviews.set(event.sender, { sessionId: context.sessionId, value: review });
    return review.preview;
  });

  on(EXCHANGE_CHANNELS.applyReply, applyInput, (event, input) => {
    const preview = reviews.get(event.sender);
    if (!preview) throw new Error('请先预览要导入的回执。');
    const { context, db } = assertSameSession(preview.sessionId);
    if (context.readOnly) throw new Error('当前项目以只读方式打开，无法导入回执。');
    const result = applyReviewedExchange(db, preview.value, input, getReferenceLibraryHost().library());
    reviews.delete(event.sender);
    publishWritingChange(db, context.projectId, result);
    return result;
  });
  on(EXCHANGE_CHANNELS.applyCandidate, undoInput, (_event, input) => {
    const { context, db } = session();
    if (context.readOnly) throw new Error('当前项目以只读方式打开，无法写入候选稿。');
    const result = applySavedCreativeCandidate(db, context.projectId, input.storyId, input.candidateId, getReferenceLibraryHost().library());
    publishWritingChange(db, context.projectId, result);
    return result;
  });

  function publishWritingChange(db: ReturnType<typeof session>['db'], projectId: string,
    result: ReturnType<typeof applyReviewedExchange>): void {
    if (result.saved && result.storyId && !result.candidateId) {
      const { storyId } = result;
      const documentId = result.appliedPatchIds.includes('screenplay')
        ? new ScriptService(db).listDocumentsByStory(projectId, storyId)
            .find((item) => item.documentType === 'MAIN' && item.status === 'ACTIVE')?.id
        : undefined;
      for (const window of BrowserWindow.getAllWindows()) {
        if (window.isDestroyed()) continue;
        window.webContents.send('hairuibo:agent:writing-changed', { projectId, storyId, documentId });
        window.webContents.send('hairuibo:agent:creative-changed', { projectId, module: 'writing', action: 'importGeminiReply' });
      }
    }
  }
}
