import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { GEMINI_CHANNEL, GEMINI_CHANGED, type CodexPageContext } from '../../shared/codex';
import { AGENT_TOOLS } from '../../shared/agent';
import { agentProject } from './desktop-services';
import type { AgentInvoke } from './server';
import { startLocalAgent } from './local-pipe';
import { registerProjectCloseHook } from '../ipc/project-close-hooks';
import { getActiveProjectRef } from '../ipc/project-session-access';
import { AgentError, safeAgentError } from './contracts';
import { commands } from './codex-runtime';
import {
  ConversationStore,
  enrichConversationView,
  handleConversationCommand,
} from './conversation-store';
import { GeminiSession } from './gemini-session';
import { findGeminiCommand, launchGemini } from './gemini-rpc';

export function registerGeminiAssistant(invoke: AgentInvoke): () => Promise<void> {
  let page: CodexPageContext | null = null;
  const directory = join(app.getPath('userData'), 'gemini-assistant');
  const historyFile = join(directory, 'chat.json');
  const fileFor = (projectId: string): string =>
    projectId === 'general-character-library' ? historyFile : join(directory, `${projectId}.json`);
  const store = new ConversationStore(directory, fileFor);
  // The CLI uses a relative subdirectory under ~/.gemini. Isolate policy and CLI
  // conversations per app profile while leaving Google's shared login in its keyring.
  const cliDirectory = `hairuibo-chat-${createHash('sha256').update(directory).digest('hex').slice(0, 12)}`;
  const session = new GeminiSession({
    open: (projectId) => {
      const project = agentProject(projectId);
      const cwd = join(directory, 'workspace');
      mkdirSync(cwd, { recursive: true });
      const cliSettings = join(homedir(), '.gemini', cliDirectory);
      mkdirSync(cliSettings, { recursive: true });
      writeFileSync(
        join(cliSettings, 'settings.json'),
        JSON.stringify({
          toolPermission: 'strict',
          useG1Credits: false,
          allowNonWorkspaceAccess: false,
          permissions: {
            allow: ['mcp(hairuibo/*)'],
            ask: [],
            deny: [
              'read_file(*)',
              'write_file(*)',
              'command(*)',
              'read_url(*)',
              'execute_url(*)',
              'download_url(*)',
            ],
          },
        }),
      );
      return { projectId, cwd, check: project.check };
    },
    tools: async (scope) => {
      const token = randomBytes(32).toString('base64url');
      const principal = {
        id: 'embedded-antigravity',
        projectId: scope.projectId,
        tools: [...AGENT_TOOLS],
      };
      const bridgeProfile = join(directory, 'mcp');
      const close = await startLocalAgent(
        bridgeProfile,
        (matches) => (matches(token) ? principal : null),
        async (owner, tool, args, signal) => {
          scope.check();
          const operation = session.operation();
          const activeSignal = AbortSignal.any([signal, operation.signal]);
          activeSignal.throwIfAborted();
          const execute: AgentInvoke = async (owner, tool, args, activeSignal) => {
            session.toolActivity(tool, 'start', args);
            try {
              const result = await invoke(owner, tool, args, activeSignal);
              session.toolActivity(tool, 'complete', args, result);
              return result;
            } catch (error) {
              session.toolActivity(tool, 'failed', args, undefined, safeAgentError(error).message);
              throw error;
            }
          };
          const currentPage = page?.projectId === scope.projectId ? page : null;
          if (tool === 'query_reference_db' && !args['storyId'] && currentPage?.storyId) {
            return execute(owner, tool, { ...args, storyId: currentPage.storyId }, activeSignal);
          }
          if (tool !== 'agent_context') return execute(owner, tool, args, activeSignal);
          const selection = currentPage
            ? {
                ...(!args['characterId'] && !args['stateId'] && currentPage.characterId
                  ? { characterId: currentPage.characterId }
                  : {}),
                ...(!args['characterId'] && !args['stateId'] && currentPage.stateId
                  ? { stateId: currentPage.stateId }
                  : {}),
                ...(!args['storyId'] && currentPage.storyId
                  ? { storyId: currentPage.storyId }
                  : {}),
                ...(!args['storyId'] && !args['documentId'] && currentPage.documentId
                  ? { documentId: currentPage.documentId }
                  : {}),
              }
            : {};
          const context = await execute(owner, tool, { ...selection, ...args }, activeSignal);
          return {
            ...(context as Record<string, unknown>),
            currentPage,
            operationRequestId: operation.requestId,
          };
        },
      );
      return {
        servers: [
          {
            name: 'hairuibo',
            command: process.execPath,
            args: [
              join(app.getAppPath(), 'dist/main/agent-stdio.cjs'),
              app.isPackaged ? process.execPath : app.getAppPath(),
            ],
            env: [
              { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
              { name: 'HAIRUIBO_AGENT_USER_DATA', value: bridgeProfile },
              { name: 'HAIRUIBO_AGENT_NO_AUTOSTART', value: '1' },
              { name: 'HAIRUIBO_AGENT_TOKEN', value: token },
            ],
          },
        ],
        close,
      };
    },
    launch: (cwd) => launchGemini(cwd, cliDirectory),
    read: (projectId) => store.readActive(projectId).data,
    save: (id, history) => {
      store.saveActive(id, history);
    },
    changed: (view) => {
      const enriched = enrichConversationView(store, view);
      for (const window of BrowserWindow.getAllWindows())
        if (!window.isDestroyed()) window.webContents.send(GEMINI_CHANGED, enriched);
    },
  });
  ipcMain.handle(GEMINI_CHANNEL, async (event, raw: unknown) => {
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
        .union([commands, z.object({ action: z.literal('setup') }).strict()])
        .parse(raw);
      switch (command.action) {
        case 'setup': {
          if (['running', 'stopping', 'connecting'].includes(session.snapshot().status))
            throw new AgentError('GEMINI_BUSY', '请先结束当前 Antigravity 对话。');
          try {
            const cli = findGeminiCommand();
            if (process.platform !== 'win32') {
              await shell.openExternal('https://antigravity.google/docs/install/');
              return session.snapshot();
            }
            const literal = (value: string): string => `'${value.replaceAll("'", "''")}'`;
            const child = spawn(
              'powershell.exe',
              ['-NoProfile', '-NoExit', '-Command', `& ${literal(cli)} acp --login`],
              {
                cwd: app.getPath('home'),
                detached: true,
                stdio: 'ignore',
                windowsHide: false,
                env: {
                  ...process.env,
                  NODE_OPTIONS: undefined,
                  ELECTRON_RUN_AS_NODE: undefined,
                  GEMINI_API_KEY: undefined,
                  GOOGLE_API_KEY: undefined,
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
            if (!(error instanceof AgentError) || error.code !== 'GEMINI_NOT_INSTALLED')
              throw error;
            await shell.openExternal('https://antigravity.google/docs/getting-started/');
            return session.snapshot();
          }
        }
        case 'read':
          return enrichConversationView(store, session.snapshot());
        case 'connect':
          if (
            command.projectId !== 'general-character-library' &&
            getActiveProjectRef()?.projectId !== command.projectId
          )
            throw new AgentError('PROJECT_NOT_OPEN', '请先打开该作品项目。');
          return enrichConversationView(store, await session.connect(command.projectId));
        case 'send':
          if (session.snapshot().status === 'ready') {
            if (command.page && command.page.projectId !== session.snapshot().projectId)
              throw new AgentError('PROJECT_FORBIDDEN', '当前页面与助手范围不一致，请重新连接。');
            page = command.page ?? null;
          }
          return enrichConversationView(store, await session.send(command.requestId, command.text, command.model));
        case 'cancel':
          return enrichConversationView(store, await session.cancel());
        case 'disconnect':
          return enrichConversationView(store, await session.disconnect());
        case 'reset':
          return enrichConversationView(store, await session.reset());
        case 'newConversation':
        case 'selectConversation':
        case 'renameConversation':
        case 'deleteConversation':
          return await handleConversationCommand(store, 'GEMINI_BUSY', command, session);
      }
    } catch (error) {
      const safe = safeAgentError(error);
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`${safe.code}：${safe.message}`);
    }
  });
  const unregisterClose = registerProjectCloseHook(() => {
    if (session.snapshot().projectId !== 'general-character-library')
      void session.disconnect().catch(() => undefined);
  });
  return async () => {
    unregisterClose();
    ipcMain.removeHandler(GEMINI_CHANNEL);
    await session.disconnect();
  };
}
