import { app, BrowserWindow, ipcMain, nativeImage, shell } from 'electron';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { z } from 'zod';
import { AGENT_TOOLS, type ThreeViewInput } from '../../shared/agent';
import {
  CODEX_CHANNEL,
  CODEX_CHANGED,
  CODEX_IMAGE_CHANNEL,
  type CodexPageContext,
} from '../../shared/codex';
import { CodexImages } from './codex-images';
import { getActiveProjectRef } from '../ipc/project-session-access';
import { registerProjectCloseHook } from '../ipc/project-close-hooks';
import { AgentError, projectIdentifier, safeAgentError } from './contracts';
import {
  ConversationStore,
  enrichConversationView,
  handleConversationCommand,
  savedConversationSchema,
} from './conversation-store';
import { agentProject, type createDesktopAgentServices } from './desktop-services';
import { CodexSession } from './codex-session';
import { findCodexCommand, launchCodex } from './codex-rpc';
import { registerCodexModelPreference } from './codex-model-preference';
import { createCodexTools } from './codex-tools';
import type { AgentInvoke } from './server';
import { listImageTaskFeed } from './workflow-image-tasks';

export const commands = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read') }).strict(),
  z.object({ action: z.literal('connect'), projectId: projectIdentifier }).strict(),
  z
    .object({
      action: z.literal('send'),
      requestId: z.string().uuid(),
      text: z.string().trim().min(1).max(12_000),
      model: z.string().min(1).max(200).optional(),
      page: z
        .object({
          projectId: projectIdentifier,
          module: z.string().max(64),
          section: z.string().max(80).optional(),
          characterId: z.string().uuid().optional(),
          stateId: z.string().uuid().optional(),
          storyId: z.string().uuid().optional(),
          documentId: z.string().uuid().optional(),
          actOrEpisodeId: z.string().uuid().optional(),
          segmentId: z.string().uuid().optional(),
          nodeId: z.string().uuid().optional(),
        })
        .strict()
        .optional(),
    })
    .strict(),
  z.object({ action: z.literal('cancel') }).strict(),
  z.object({ action: z.literal('reset') }).strict(),
  z.object({ action: z.literal('disconnect') }).strict(),
  z
    .object({
      action: z.literal('newConversation'),
      projectId: projectIdentifier.optional(),
      title: z.string().trim().min(1).max(80).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('selectConversation'),
      projectId: projectIdentifier.optional(),
      conversationId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal('renameConversation'),
      projectId: projectIdentifier.optional(),
      conversationId: z.string().uuid(),
      title: z.string().trim().min(1).max(80),
    })
    .strict(),
  z
    .object({
      action: z.literal('deleteConversation'),
      projectId: projectIdentifier.optional(),
      conversationId: z.string().uuid(),
    })
    .strict(),
]);
export const savedConversation = savedConversationSchema;
export function registerCodexAssistant(
  invoke: AgentInvoke,
  services: Pick<
    ReturnType<typeof createDesktopAgentServices>,
    | 'readReference'
    | 'readProjectImage'
    | 'saveGeneratedSheet'
    | 'processExistingSheet'
    | 'saveGeneratedImage'
  > &
    Partial<
      Pick<ReturnType<typeof createDesktopAgentServices>, 'refineSheet' | 'revertRefinedSheet'>
    >,
): () => Promise<void> {
  let page: CodexPageContext | null = null;
  let pendingSheetJob: Promise<unknown> = Promise.resolve();
  function runSheetJob<T>(work: () => Promise<T>): Promise<T> {
    const next = pendingSheetJob.then(work);
    pendingSheetJob = next.catch(() => undefined);
    return next;
  }
  const directory = join(app.getPath('userData'), 'codex-assistant');
  const images = new CodexImages(
    join(directory, 'images'),
    join(process.env['CODEX_HOME'] || join(homedir(), '.codex'), 'generated_images'),
  );
  const fileFor = (projectId: string): string =>
    join(directory, `${projectIdentifier.parse(projectId)}.json`);
  const store = new ConversationStore(directory, fileFor);
  const session: CodexSession = new CodexSession({
    open: (projectId) => {
      const project = agentProject(projectId);
      const cwd = join(directory, 'workspaces', projectIdentifier.parse(projectId));
      mkdirSync(cwd, { recursive: true });
      return { projectId, cwd, check: project.check };
    },
    launch: (cwd) => launchCodex(process.execPath, cwd),
    image: (result, savedPath) => images.capture(result, savedPath),
    tools: (scope) =>
      createCodexTools(
        { id: 'embedded-codex', projectId: scope.projectId, tools: [...AGENT_TOOLS] },
        async (owner, tool, args, signal) => {
          scope.check();
          signal.throwIfAborted();
          if (tool === 'query_reference_db' && !args['storyId'] &&
              page?.projectId === scope.projectId && page.storyId) {
            return invoke(owner, tool, { ...args, storyId: page.storyId }, signal);
          }
          if (tool !== 'agent_context') return invoke(owner, tool, args, signal);
          const selection =
            !args['characterId'] && !args['stateId'] && page?.projectId === scope.projectId
              ? {
                  ...(page.characterId ? { characterId: page.characterId } : {}),
                  ...(page.stateId ? { stateId: page.stateId } : {}),
                }
              : {};
          const writingSelection =
            page?.projectId === scope.projectId
              ? {
                  ...(!args['storyId'] && page.storyId ? { storyId: page.storyId } : {}),
                  ...(!args['storyId'] && !args['documentId'] && page.documentId
                    ? { documentId: page.documentId }
                    : {}),
                }
              : {};
          const context = await invoke(
            owner,
            tool,
            { ...selection, ...writingSelection, ...args },
            signal,
          );
          return {
            ...(context as Record<string, unknown>),
            currentPage: page?.projectId === scope.projectId ? page : null,
            operationRequestId: session
              .snapshot()
              .messages.slice()
              .reverse()
              .find((message) => message.role === 'user')?.id,
            generatedImages: session
              .snapshot()
              .messages.filter((message) => message.imageId)
              .map((message, index) => ({
                sequence: index + 1,
                imageId: message.imageId,
                description: message.imagePrompt ?? '',
              })),
          };
        },
        (server) => {
          server.registerTool(
            'read_project_image',
            {
              description:
                'View an existing image asset in the active project, by its assetId from a project lookup. Use it for posters, scene or prop references, and other managed images.',
              inputSchema: z.object({ assetId: z.string().uuid() }).strict(),
              annotations: { readOnlyHint: true, destructiveHint: false },
            },
            async ({ assetId }, extra) => {
              try {
                scope.check();
                const bytes = await services.readProjectImage(
                  scope.projectId,
                  assetId,
                  extra.signal,
                );
                return {
                  content: [
                    {
                      type: 'image' as const,
                      mimeType: 'image/png',
                      data: bytes.toString('base64'),
                    },
                  ],
                };
              } catch (error) {
                return {
                  isError: true,
                  content: [{ type: 'text' as const, text: JSON.stringify(safeAgentError(error)) }],
                };
              }
            },
          );
          server.registerTool(
            'save_generated_image',
            {
              description:
                'Import one image generated in this Codex conversation directly into the active project. Pass imageId from agent_context, or the exec-UUID.png basename displayed by image generation for this current thread. When setting a work cover, pass storyId; when binding a reference image to a database Scene/Prop/Costume work entry, pass workEntryId. Without storyId/workEntryId, returns an assetId for attachment to another project target. No file picker.',
              inputSchema: z
                .object({
                  source: z.union([
                    z.object({ imageId: z.string().uuid() }).strict(),
                    z.object({ fileName: z.string().max(64) }).strict(),
                  ]),
                  name: z.string().trim().min(1).max(200).optional(),
                  storyId: z.string().uuid().optional(),
                  workEntryId: z.string().uuid().optional(),
                })
                .strict(),
              annotations: { readOnlyHint: false },
            },
            async ({ source, name, storyId, workEntryId }, extra) => {
              try {
                scope.check();
                extra.signal.throwIfAborted();
                const view = session.snapshot();
                if ('imageId' in source && !view.messages.some((m) => m.imageId === source.imageId))
                  throw new AgentError('CODEX_IMAGE_FORBIDDEN', '图片必须来自当前对话。');
                const image =
                  'imageId' in source
                    ? images.readBytes(source.imageId)
                    : images.readThreadImage(view.threadId ?? '', source.fileName);
                const result = await services.saveGeneratedImage(
                  scope.projectId,
                  image,
                  { name, storyId, ...(workEntryId ? { workEntryId } : {}) },
                  extra.signal,
                );
                return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
              } catch (error) {
                return {
                  isError: true,
                  content: [{ type: 'text' as const, text: JSON.stringify(safeAgentError(error)) }],
                };
              }
            },
          );
          server.registerTool(
            'read_character_reference',
            {
              description:
                'Read an image actually bound to a character state as visible image content. Use assetId/stateId from agent_context before matching existing character identity.',
              inputSchema: z.object({ stateId: z.string().uuid(), assetId: z.string().uuid() }),
              annotations: { readOnlyHint: true, destructiveHint: false },
            },
            async (args, extra) => {
              try {
                scope.check();
                const bytes = await services.readReference(
                  scope.projectId,
                  args.stateId,
                  args.assetId,
                  extra.signal,
                );
                return {
                  content: [
                    {
                      type: 'image' as const,
                      mimeType: 'image/png',
                      data: bytes.toString('base64'),
                    },
                  ],
                };
              } catch (error) {
                return {
                  isError: true,
                  content: [{ type: 'text' as const, text: JSON.stringify(safeAgentError(error)) }],
                };
              }
            },
          );
          const rect = z
            .object({
              x: z.number().min(0).max(1),
              y: z.number().min(0).max(1),
              width: z.number().positive().max(1),
              height: z.number().positive().max(1),
            })
            .strict();
          const regions = z
            .object({ closeup: rect, front: rect, side: rect, back: rect })
            .strict()
            .optional();
          const request = (stateId: string, description: string): ThreeViewInput => {
            const lastUserMessage = session
              .snapshot()
              .messages.slice()
              .reverse()
              .find((message) => message.role === 'user');
            const turnId = z.string().uuid().parse(lastUserMessage?.id);
            // One turn can save multiple sheets. The same operation within that turn still replays.
            const id = createHash('sha256')
              .update(JSON.stringify([turnId, scope.projectId, stateId, description]))
              .digest('hex');
            const requestId = [
              id.slice(0, 8),
              id.slice(8, 12),
              `8${id.slice(13, 16)}`,
              `8${id.slice(17, 20)}`,
              id.slice(20, 32),
            ].join('-');
            return { projectId: scope.projectId, stateId, requestId, description };
          };
          server.registerTool(
            'save_character_sheet',
            {
              description:
                'Save ONE complete four-view character sheet generated by image_gen. Imports the unchanged sheet as TURNAROUND, then crops face close-up/front/side/back from that SAME image and runs installed ComfyUI super-resolution on the crops if connected. Optional normalized non-overlapping regions may follow the actual whitespace boundaries; defaults are 43% left and three equal right columns. Never accepts three separately generated images. Returns sheetAssetId, four crop asset IDs and an explicit complete/pending upscale status. Do not claim SR success when pending.',
              inputSchema: z.object({
                stateId: z.string().uuid(),
                sheetImageId: z.string().uuid(),
                regions,
              }),
              annotations: { readOnlyHint: false, destructiveHint: false },
            },
            async (args, extra) => {
              try {
                scope.check();
                if (
                  !session
                    .snapshot()
                    .messages.some((message) => message.imageId === args.sheetImageId)
                )
                  throw new AgentError('CODEX_IMAGE_FORBIDDEN', '总图必须来自当前对话。');
                const input = request(
                  args.stateId,
                  JSON.stringify({
                    source: 'Codex single-sheet image_gen',
                    imageId: args.sheetImageId,
                    regions: args.regions,
                  }),
                );
                const result = await runSheetJob(async () => {
                  extra.signal.throwIfAborted();
                  scope.check();
                  const master = nativeImage.createFromDataURL(images.read(args.sheetImageId));
                  if (master.isEmpty())
                    throw new AgentError('CODEX_IMAGE_INVALID', '总图无法解码。');
                  return services.saveGeneratedSheet(
                    input,
                    master.toPNG(),
                    extra.signal,
                    args.regions,
                  );
                });
                return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
              } catch (error) {
                return {
                  isError: true,
                  content: [{ type: 'text' as const, text: JSON.stringify(safeAgentError(error)) }],
                };
              }
            },
          );
          server.registerTool(
            'process_character_sheet',
            {
              description:
                'Crop and super-resolve an existing TURNAROUND sheet actually bound to this character. Makes ZERO image-generation calls and preserves the master asset. Use on a later user request to retry pending SR or adjust crop rectangles, never regenerate the character. Returns explicit upscale status.',
              inputSchema: z.object({
                stateId: z.string().uuid(),
                sheetAssetId: z.string().uuid(),
                regions,
              }),
              annotations: { readOnlyHint: false, destructiveHint: false },
            },
            async (args, extra) => {
              try {
                scope.check();
                const input = request(
                  args.stateId,
                  JSON.stringify({
                    source: 'existing-sheet',
                    sheetAssetId: args.sheetAssetId,
                    regions: args.regions,
                  }),
                );
                const result = await runSheetJob(async () => {
                  extra.signal.throwIfAborted();
                  scope.check();
                  return services.processExistingSheet(
                    input,
                    args.sheetAssetId,
                    extra.signal,
                    args.regions,
                  );
                });
                return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
              } catch (error) {
                return {
                  isError: true,
                  content: [{ type: 'text' as const, text: JSON.stringify(safeAgentError(error)) }],
                };
              }
            },
          );
          server.registerTool(
            'refine_character_sheet',
            {
              description:
                'Refine an existing bound character four-view sheet into realistic live-action film photography lookdev using local Antigravity Nano CLI (zero API key, zero ComfyUI). Preserves facial identity, outfit and layout while removing AI/CG sandpaper skin texture and keeping the original GPT sheet for 1-click rollback. Modes: sheet_and_closeup (default, ~40s) or all_views (~90s).',
              inputSchema: z.object({
                stateId: z.string().uuid(),
                mode: z.enum(['sheet_and_closeup', 'all_views']).optional(),
                guidance: z.string().trim().max(2000).optional(),
              }),
              annotations: { readOnlyHint: false, destructiveHint: false },
            },
            async (args, extra) => {
              try {
                scope.check();
                if (!services.refineSheet)
                  throw new AgentError('NANO_REFINE_UNAVAILABLE', '当前未启用 Nano 真人精修服务。');
                const refine = services.refineSheet;
                const result = await runSheetJob(async () => {
                  extra.signal.throwIfAborted();
                  scope.check();
                  return refine(
                    {
                      projectId: scope.projectId,
                      stateId: args.stateId,
                      ...(args.mode ? { mode: args.mode } : {}),
                      ...(args.guidance ? { guidance: args.guidance } : {}),
                    },
                    extra.signal,
                  );
                });
                return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
              } catch (error) {
                return {
                  isError: true,
                  content: [{ type: 'text' as const, text: JSON.stringify(safeAgentError(error)) }],
                };
              }
            },
          );
        },
      ),
    read: (projectId) => store.readActive(projectId).data,
    save: (projectId, state) => {
      store.saveActive(projectId, state);
    },
    changed: (view) => {
      const enriched = enrichConversationView(store, view);
      for (const window of BrowserWindow.getAllWindows())
        if (!window.isDestroyed()) window.webContents.send(CODEX_CHANGED, enriched);
    },
  });
  const unregisterModel = registerCodexModelPreference(() => session.snapshot().model);
  const unregisterClose = registerProjectCloseHook(() => {
    if (session.snapshot().projectId !== 'general-character-library')
      void session.disconnect().catch(() => undefined);
  });
  ipcMain.handle(CODEX_IMAGE_CHANNEL, async (event, raw: unknown) => {
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (
        !window ||
        window.isDestroyed() ||
        window.webContents !== event.sender ||
        event.senderFrame !== event.sender.mainFrame
      )
        throw new AgentError('CODEX_IMAGE_FORBIDDEN', '当前对话无法访问这张图片。');
      if (typeof raw === 'string') {
        const id = z.string().uuid().parse(raw);
        if (!session.snapshot().messages.some((message) => message.imageId === id))
          throw new AgentError('CODEX_IMAGE_FORBIDDEN', '当前对话无法访问这张图片。');
        return images.read(id);
      }
      const { id, projectId } = z.object({ id: z.string().uuid(), projectId: projectIdentifier })
        .strict()
        .parse(raw);
      const project = getActiveProjectRef();
      if (project?.projectId !== projectId)
        throw new AgentError('CODEX_IMAGE_FORBIDDEN', '当前项目无法访问这张图片。');
      const tasks = await listImageTaskFeed(projectId, app.getPath('userData'));
      if (
        getActiveProjectRef()?.sessionId !== project.sessionId ||
        !tasks.some((task) => task.status === 'done' && task.imageId === id)
      )
        throw new AgentError('CODEX_IMAGE_FORBIDDEN', '当前项目无法访问这张图片。');
      return images.read(id);
    } catch {
      throw new AgentError('CODEX_IMAGE_UNAVAILABLE', '图片无法读取。');
    }
  });
  ipcMain.handle(CODEX_CHANNEL, async (event, raw: unknown) => {
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (
        !window ||
        window.isDestroyed() ||
        window.webContents !== event.sender ||
        event.senderFrame !== event.sender.mainFrame
      )
        throw new AgentError('INVALID_SENDER', '请求来源无效。');
      const command = z
        .union([
          commands,
          z.object({ action: z.literal('setup') }).strict(),
          z.object({ action: z.literal('newThread') }).strict(),
        ])
        .parse(raw);
      switch (command.action) {
        case 'setup': {
          if (['running', 'stopping', 'connecting'].includes(session.snapshot().status))
            throw new AgentError('CODEX_BUSY', '请先停止当前 Codex 任务。');
          await session.disconnect();
          try {
            const invocation = findCodexCommand(process.execPath);
            if (process.platform !== 'win32') {
              await shell.openExternal('https://developers.openai.com/codex/cli/');
              return session.snapshot();
            }
            const literal = (value: string): string => `'${value.replaceAll("'", "''")}'`;
            const commandText = `& ${[invocation.command, ...invocation.args].map(literal).join(' ')} login`;
            const child = spawn(
              'powershell.exe',
              ['-NoProfile', '-NoExit', '-Command', commandText],
              {
                cwd: app.getPath('home'),
                detached: true,
                stdio: 'ignore',
                windowsHide: false,
                env: {
                  ...invocation.env,
                  NODE_OPTIONS: undefined,
                },
              },
            );
            await new Promise<void>((resolve, reject) => {
              child.once('spawn', resolve);
              child.once('error', reject);
            });
            child.unref();
            return session.snapshot();
          } catch (error) {
            if (!(error instanceof AgentError) || error.code !== 'CODEX_NOT_INSTALLED')
              throw error;
            await shell.openExternal('https://developers.openai.com/codex/cli/');
            return session.snapshot();
          }
        }
        case 'read':
          return enrichConversationView(store, session.snapshot());
        case 'connect': {
          if (
            command.projectId !== 'general-character-library' &&
            getActiveProjectRef()?.projectId !== command.projectId
          )
            throw new AgentError('PROJECT_NOT_OPEN', '请先打开该作品项目。');
          return enrichConversationView(store, await session.connect(command.projectId));
        }
        case 'send': {
          if (session.snapshot().status === 'ready') {
            if (command.page && command.page.projectId !== session.snapshot().projectId)
              throw new AgentError('PROJECT_FORBIDDEN', '当前页面与助手范围不一致，请重新连接。');
            page = command.page ?? null;
          }
          return enrichConversationView(store, await session.send(command.requestId, command.text, command.model));
        }
        case 'cancel':
          return enrichConversationView(store, await session.cancel());
        case 'reset':
          return enrichConversationView(store, session.reset());
        case 'newThread':
          return enrichConversationView(store, session.newThread());
        case 'disconnect':
          return enrichConversationView(store, await session.disconnect());
        case 'newConversation':
        case 'selectConversation':
        case 'renameConversation':
        case 'deleteConversation':
          return await handleConversationCommand(store, 'CODEX_BUSY', command, session);
      }
    } catch (error) {
      const safe = safeAgentError(error);
      // Do not attach account/provider error payloads to renderer exceptions.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`${safe.code}：${safe.message}`);
    }
  });
  return async () => {
    unregisterModel();
    unregisterClose();
    ipcMain.removeHandler(CODEX_CHANNEL);
    ipcMain.removeHandler(CODEX_IMAGE_CHANNEL);
    await session.disconnect();
  };
}
