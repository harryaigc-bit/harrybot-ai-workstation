import { app, BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';
import { OLLAMA_CHANNEL, OLLAMA_CHANGED, OLLAMA_HARDWARE_CHANNEL, OLLAMA_IMAGE_CHANNEL } from '../../shared/codex';
import { z } from 'zod';
import type { AgentTool } from '../../shared/agent';
import { registerProjectCloseHook } from '../ipc/project-close-hooks';
import { AgentError, safeAgentError, identifier, projectIdentifier } from './contracts';
import { commands } from './codex-runtime';
import {
  ConversationStore,
  enrichConversationView,
  handleConversationCommand,
} from './conversation-store';
import { createCodexTools } from './codex-tools';
import { agentProject } from './desktop-services';
import { OllamaClient } from './ollama-client';
import { detectOllamaHardware } from './ollama-hardware';
import { OllamaSession } from './ollama-session';
import { registerOllamaPlanningTools } from './ollama-planning';
import { registerOllamaImageTools, type OllamaAssetServices } from './ollama-images';
import type { AgentInvoke } from './server';
import type { CodexPageContext } from '../../shared/codex';
import { writeOllamaScreenplay } from './ollama-screenplay';

const tools: AgentTool[] = [
  'agent_context', 'query_reference_db', 'read_writing', 'write_work',
  'generate_character_voiceprint', 'list_creative_actions', 'execute_creative_action',
];

export function registerOllamaAssistant(invoke: AgentInvoke, services: OllamaAssetServices): () => void {
  const directory = join(app.getPath('userData'), 'ollama-assistant');
  const file = (projectId: string): string => join(directory, projectId + '.json');
  const store = new ConversationStore(directory, file);
  const client = new OllamaClient();
  const writeScreenplay = async (projectId: string, page: CodexPageContext | undefined, model: string,
    request: string, signal: AbortSignal, progress: (message: string) => void, workId?: string) => {
    if (projectId === 'general-character-library')
      throw new AgentError('WRITING_REQUIRES_PROJECT', '请先打开作品项目。');
    const result = await writeOllamaScreenplay(agentProject(projectId), client, model, projectId, request, page, signal, progress, workId);
    for (const window of BrowserWindow.getAllWindows())
      if (!window.isDestroyed()) window.webContents.send('hairuibo:agent:writing-changed', {
        projectId, storyId: result.storyId, documentId: result.documentId,
      });
    return result;
  };
  const session = new OllamaSession({
    client,
    open: agentProject,
    writeScreenplay,
    tools: (projectId, page, check, model, signal, progress) => createCodexTools(
      { id: 'embedded-ollama', projectId, tools },
      (principal, tool, args, signal) => {
        check();
        signal.throwIfAborted();
        const context = tool === 'agent_context' && page
          ? {
              ...(page.storyId && !args['documentId'] ? { storyId: page.storyId } : {}),
              ...(!args['characterId'] && !args['stateId']
                ? { ...(page.characterId ? { characterId: page.characterId } : {}),
                    ...(page.stateId ? { stateId: page.stateId } : {}) }
                : {}),
            }
          : tool === 'query_reference_db' && page?.storyId ? { storyId: page.storyId } : {};
        return invoke(principal, tool, { ...context, ...args }, signal);
      },
      (server) => {
        server.registerTool('write_screenplay', {
          description: '在指定作品的大纲中按场次写新正文。先用 read_writing 了解当前作品和大纲，再传普通写作需求，如“写第一集第一场，突出车票日期的反转”。要分场写入。当前作品可以省略 storyId。不要传项目 ID、文档 ID、版本号或 blocks。只有 saved=true 且有 boundBlocks 时才能报告保存。',
          inputSchema: z.object({ requirement: z.string().trim().min(1).max(12_000), storyId: identifier.optional() }).strict(),
        }, async ({ requirement, storyId }, extra) => {
          try {
            check();
            const result = await writeScreenplay(projectId, page, model, requirement,
              AbortSignal.any([signal, extra.signal]), progress, storyId);
            return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
          } catch (error) {
            return { isError: true, content: [{ type: 'text' as const,
              text: JSON.stringify(safeAgentError(error)) }] };
          }
        });
        registerOllamaImageTools(server, projectId, check, services);
        registerOllamaPlanningTools(server, projectId, check, client, model, signal);
      },
    ),
    read: (projectId) => store.readActive(projectId).data,
    save: (projectId, history) => {
      store.saveActive(projectId, history);
    },
    changed: (view) => {
      const enriched = enrichConversationView(store, view);
      for (const window of BrowserWindow.getAllWindows())
        if (!window.isDestroyed()) window.webContents.send(OLLAMA_CHANGED, enriched);
    },
  });
  const unregister = registerProjectCloseHook(() => { session.disconnect(); });
  const requireSender = (event: import('electron').IpcMainInvokeEvent): void => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || window.isDestroyed() || window.webContents !== event.sender ||
        event.senderFrame !== event.sender.mainFrame)
      throw new AgentError('INVALID_SENDER', '请求来源无效。');
  };
  ipcMain.handle(OLLAMA_HARDWARE_CHANNEL, (event) => {
    requireSender(event);
    return detectOllamaHardware();
  });
  ipcMain.handle(OLLAMA_IMAGE_CHANNEL, async (event, input: unknown) => {
    try {
      requireSender(event);
      const view = session.snapshot();
      const request = z.object({ id: identifier, projectId: projectIdentifier.optional() }).strict().parse(input);
      if (!view.projectId || (request.projectId && request.projectId !== view.projectId) ||
          !view.messages.some((message) => message.imageId === request.id))
        throw new AgentError('OLLAMA_IMAGE_FORBIDDEN', '此图片不在当前对话。');
      const bytes = await services.readProjectImage(view.projectId, request.id, AbortSignal.timeout(15000));
      return 'data:image/png;base64,' + bytes.toString('base64');
    } catch (error) {
      const safe = safeAgentError(error);
      throw new Error(safe.code + '：' + safe.message);
    }
  });
  ipcMain.handle(OLLAMA_CHANNEL, async (event, input: unknown) => {
    try {
      requireSender(event);
      const command = commands.parse(input);
      switch (command.action) {
        case 'read': return enrichConversationView(store, session.snapshot());
        case 'connect': return enrichConversationView(store, await session.connect(command.projectId));
        case 'send': return enrichConversationView(store, await session.send(command.requestId, command.text, command.model, command.page));
        case 'cancel': return enrichConversationView(store, session.cancel());
        case 'reset': return enrichConversationView(store, session.reset());
        case 'disconnect': return enrichConversationView(store, session.disconnect());
        case 'newConversation':
        case 'selectConversation':
        case 'renameConversation':
        case 'deleteConversation':
          return await handleConversationCommand(store, 'OLLAMA_BUSY', command, session);
      }
    } catch (error) {
      const safe = safeAgentError(error);
      throw new Error(`${safe.code}：${safe.message}`);
    }
  });
  return () => {
    unregister();
    ipcMain.removeHandler(OLLAMA_CHANNEL);
    ipcMain.removeHandler(OLLAMA_IMAGE_CHANNEL);
    ipcMain.removeHandler(OLLAMA_HARDWARE_CHANNEL);
    session.disconnect();
  };
}
