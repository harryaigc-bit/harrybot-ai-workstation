import { app, BrowserWindow } from 'electron';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import { GENERAL_LIBRARY_PROJECT_ID, isGeneralLibraryChannel, localizeIpcErrorMessage } from '@hairuibo/ipc-contracts';
import catalog from '../../shared/creative-actions.json';
import { isWorkScopedCharacterStateAction, validateCharacterStateWorkScope } from '../ipc/character-state-work-scope';
import { AgentError } from './contracts';
import { creativeDefinitions } from './creative-contracts';
import { creativeProfileFieldsSchema, isCharacterProfileAction, validateCreativeCharacterProfile } from './creative-character-profile';
import type { agentProject } from './desktop-services';

function isRead(action: string): boolean {
  const method = action.split('.').at(-1) ?? '';
  return (
    /^(get|list|find|search|count|has|is|query|check|compare|evaluate|validate|resolve|inspect|load)/.test(
      method,
    ) ||
    /^(STATE|LOAD|CONTEXT|SOURCE|SOURCES|DETAIL|LIST|RECORDS|CHECK|INSPECT_TEMPLATE|MODEL_OPTIONS|SOURCE_OPTIONS|CALL_LOG|EVALUATE_STALE|WORKSPACE_LOAD|DRAFT_LOAD|SEGMENT_VIEW|PREPARATION|VIDEO_STATUS)$/.test(
      method,
    ) ||
    ['status', 'catalogList', 'templateList'].includes(method) ||
    action === 'mapEditor.sample' ||
    /^(expressionAuthoringLoad|facsKnowledge|workScope(?:Count|Get)|deleteGuard|dbEntryDeleteGuard|facsExtensionSetDeleteGuard)/.test(method)
  );
}

function characterStateConflictHint(code: string, message: string): string | undefined {
  const duplicate = /^State name (?:"(.+)" )?already exists for this character$/u.exec(message);
  if (!duplicate && code !== CHARACTER_ERROR_CODES.CHARACTER_STATE_NAME_CONFLICT) return undefined;
  const name = duplicate?.[1] ? '「' + duplicate[1].slice(0, 120) + '」' : '';
  return `该角色已有同名造型${name}。请先用 listCharacterStates 回读已有状态，沿用其 stateId。` +
    '需要修改已有状态时使用 updateCharacterState，只提交本次变更。';
}

export function cleanCreativeErrorMessage(code: string, raw: string): string {
  const trimmed = raw.trim();
  const match = /IpcRejectionError:\s*(\{[\s\S]*\})/.exec(trimmed);
  if (match?.[1]) {
    try {
      const parsed = JSON.parse(match[1]) as { code?: unknown; message?: unknown };
      const parsedCode = typeof parsed.code === 'string' ? parsed.code : code;
      const parsedMessage = typeof parsed.message === 'string' ? parsed.message : undefined;
      return characterStateConflictHint(parsedCode, parsedMessage ?? '') ??
        localizeIpcErrorMessage(parsedCode, parsedMessage).slice(0, 1500);
    } catch {
      /* Fall back to prefix stripping below. */
    }
  }
  const stripped = trimmed.replace(/^Error invoking remote method '[^']+':\s*/u, '').trim();
  return characterStateConflictHint(code, stripped) ?? (stripped || '创作操作未完成。').slice(0, 1500);
}

export async function invokeCreative(
  tool: string,
  input: Record<string, unknown>,
  projectId: string,
  signal: AbortSignal,
  openProject: typeof agentProject,
  allow: (action: string, module: string) => boolean = () => true,
  requireStoryForCharacterStates = false,
): Promise<unknown> {
  const available = catalog.filter((item) => allow(item.action, item.module) &&
    (projectId !== GENERAL_LIBRARY_PROJECT_ID || (typeof item.generalChannel === 'string' &&
      isGeneralLibraryChannel(item.generalChannel) && item.parameters.flat().some((field) => field.name === 'projectId'))));
  if (tool === 'list_creative_actions') {
    const r = creativeDefinitions.list_creative_actions.schema.parse(input);
    if (!r.module && !r.query && !r.action)
      return {
        modules: [...new Set(available.map((a) => a.module))].map((module) => ({
          module,
          actions: available.filter((a) => a.module === module).length,
        })),
        total: available.length,
      };
    const actions = available.filter(
      (a) =>
        (!r.module || a.module === r.module) &&
        (!r.query || a.action.toLowerCase().includes(r.query.toLowerCase())) &&
        (!r.action || a.action === r.action),
    );
    return {
      total: actions.length,
      offset: r.offset,
      actions: actions
        .slice(r.offset, r.offset + 20)
        .map((a) => {
          const scope = requireStoryForCharacterStates && isWorkScopedCharacterStateAction(a.action) ? { requiresStoryId: true } : {};
          if (!r.action) return { action: a.action, module: a.module, parameters: a.parameters, ...scope };
          if (!isCharacterProfileAction(a.action)) return { ...a, ...scope };
          return {
            ...a, ...scope,
            requestSchema: { ...a.requestSchema, properties: { ...a.requestSchema?.properties, profileFields: creativeProfileFieldsSchema } },
          };
        }),
      nextOffset: r.offset + 20 < actions.length ? r.offset + 20 : null,
    };
  }
  const r = creativeDefinitions.execute_creative_action.schema.parse(input);
  if (r.projectId !== projectId)
    throw new AgentError('PROJECT_FORBIDDEN', '请求项目不在授权范围内。');
  const action = available.find((a) => a.action === r.action);
  if (!action)
    throw new AgentError(
      'CREATIVE_ACTION_UNAVAILABLE',
      '此操作没有接入创作目录，请先查询可用操作。',
    );
  const project = openProject(projectId);
  project.check();
  signal.throwIfAborted();
  if (project.readOnly && !isRead(r.action))
    throw new AgentError('PROJECT_READ_ONLY', '当前项目只读，不能修改创作内容。');
  const parameters = structuredClone(r.parameters);
  const verifyScope = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(verifyScope);
      return;
    }
    if (value && typeof value === 'object')
      for (const [key, v] of Object.entries(value)) {
        if (key === 'projectId' && v !== projectId)
          throw new AgentError('PROJECT_FORBIDDEN', '参数包含授权范围外的项目。');
        if (/^(apiKey|accessToken|authorization|credential|password|secret)$/i.test(key))
          throw new AgentError('CREATIVE_CREDENTIAL_FORBIDDEN', '创作操作不能设置密钥或登录凭据。');
        verifyScope(v);
      }
  };
  verifyScope(parameters);
  if (requireStoryForCharacterStates && isWorkScopedCharacterStateAction(r.action)) {
    if (!r.storyId) throw new AgentError('CREATIVE_WORK_SCOPE_REQUIRED', '请先用 get_creative_work 核对目标作品，并在调用顶层填写 storyId。');
    const scoped = { ...parameters, storyId: r.storyId };
    validateCharacterStateWorkScope(project.db, projectId, r.action, scoped);
    parameters['storyId'] = r.storyId;
  }
  validateCreativeCharacterProfile(action.action, parameters, project);
  const branches = action.parameters as
    | { name: string; required: boolean; type: string }[]
    | { name: string; required: boolean; type: string }[][];
  const fields = branches.flat();
  const accepted = new Set(fields.map((f) => f.name));
  if (accepted.has('projectId')) parameters['projectId'] = projectId;
  if (accepted.has('sessionId')) parameters['sessionId'] = project.sessionId;
  if (accepted.has('requestId')) parameters['requestId'] = randomUUID();
  if (accepted.has('revision') && parameters['revision'] === undefined && isRead(r.action))
    parameters['revision'] = 0;
  const devUrl = !app.isPackaged && process.env['HAIRUIBO_ELECTRON_DEV_SERVER_URL'];
  const expected =
    devUrl && URL.canParse(devUrl)
      ? new URL(devUrl).href
      : pathToFileURL(join(app.getAppPath(), 'dist/renderer/index.html')).href;
  const window = BrowserWindow.getAllWindows().find((w) => {
    const address = w.isDestroyed() ? '' : w.webContents.getURL();
    if (!URL.canParse(address)) return false;
    const url = new URL(address);
    url.hash = '';
    if (process.platform === 'win32' && url.protocol === 'file:' && expected.startsWith('file:')) {
      return url.href.toLowerCase() === expected.toLowerCase();
    }
    return url.href === expected;
  });
  if (!window) throw new AgentError('CREATIVE_WINDOW_UNAVAILABLE', '请先打开软件主窗口。');
  // All model-provided data is JSON; the only executable path comes from the generated allowlist.
  const FILM_ACTION_PATHS: Readonly<Record<string, readonly string[]>> = {
    getSceneDpLock: ['film', 'getDpLock'],
    saveSceneDpLock: ['film', 'upsertDpLock'],
  };
  const mapEditor = action.module === 'mapEditor';
  const path = JSON.stringify(
    FILM_ACTION_PATHS[r.action] ??
      (mapEditor ? r.action.split('.').slice(1) : r.action.split('.')),
  );
  const data = JSON.stringify(parameters);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(60_000)]);
  deadline.throwIfAborted();
  const output: unknown = await new Promise((resolve, reject) => {
    const onAbort = () => reject(new AgentError('CREATIVE_ACTION_INTERRUPTED', '创作操作已停止等待，请在当前项目中确认结果。'));
    deadline.addEventListener('abort', onAbort, { once: true });
    window.webContents.executeJavaScript(
    `(async()=>{try{const keys=${path};let owner=${mapEditor ? 'window.hairuiboMapCreative' : 'window.hairuiboAPI'};for(const key of keys.slice(0,-1))owner=owner[key];const fn=owner[keys[keys.length-1]];if(typeof fn!=='function')return {error:{code:'CREATIVE_ACTION_UNAVAILABLE',message:'当前安装版没有此功能。'}};const pending=[];window.dispatchEvent(new CustomEvent('hairuibo:agent:prepare-creative',{detail:{module:${JSON.stringify(action.module)},action:${JSON.stringify(r.action)},waitUntil:p=>pending.push(p)}}));await Promise.all(pending);if(${JSON.stringify(projectId)}!=='general-character-library'){const active=await window.hairuiboAPI.getCurrentProjectContext();if(active?.projectId!==${JSON.stringify(projectId)}||active?.sessionId!==${JSON.stringify(project.sessionId)})return {error:{code:'PROJECT_CHANGED',message:'项目已切换，本次操作已停止。'}};}const payload=JSON.parse(${JSON.stringify(data)});if(typeof payload.revision!=='number'&&window.hairuiboAPI?.portfolio){if(${JSON.stringify(r.action)}==='portfolio.MUTATE'){const loaded=await window.hairuiboAPI.portfolio.LOAD({projectId:payload.projectId,sessionId:payload.sessionId,requestId:crypto.randomUUID(),revision:0});payload.revision=loaded?.production?.revision??0;}else if(${JSON.stringify(r.action)}==='portfolio.WORKSPACE_SAVE'){const ws=await window.hairuiboAPI.portfolio.WORKSPACE_LOAD({projectId:payload.projectId,sessionId:payload.sessionId,requestId:crypto.randomUUID(),revision:0,...(payload.state?.workId?{workId:payload.state.workId}:{}),...(payload.state?.actOrEpisodeId?{actOrEpisodeId:payload.state.actOrEpisodeId}:{})});payload.revision=ws?.revision??0;}else if(${JSON.stringify(r.action)}==='portfolio.DRAFT_SAVE'){const dr=await window.hairuiboAPI.portfolio.DRAFT_LOAD({projectId:payload.projectId,sessionId:payload.sessionId,requestId:crypto.randomUUID(),revision:0,workId:payload.workId,actOrEpisodeId:payload.actOrEpisodeId,segmentId:payload.segmentId});payload.revision=dr?.revision??0;}}const value=await fn(payload);return {value};}catch(error){return {error:{code:typeof error?.code==='string'?error.code:'CREATIVE_ACTION_FAILED',message:typeof error?.message==='string'?error.message:'创作操作未完成。'}};}})()`,
    ).then(resolve, reject).finally(() => deadline.removeEventListener('abort', onAbort));
  });
  signal.throwIfAborted();
  project.check();
  const result = output as { value?: unknown; error?: { code: string; message: string } };
  if (result.error) throw new AgentError(result.error.code, cleanCreativeErrorMessage(result.error.code, result.error.message));
  if (
    result.value &&
    typeof result.value === 'object' &&
    'ok' in result.value &&
    result.value.ok === false
  )
    throw new AgentError('CREATIVE_ACTION_FAILED', '功能返回未完成，请查看该模块中的具体错误。');
  const redact = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(redact);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(
            ([key]) =>
              !/(?:api.?key|access.?token|authorization|password|secret|credential)/i.test(key),
          )
          .map(([key, v]) => [key, redact(v)]),
      );
    return value;
  };
  if (!isRead(r.action)) {
    window.webContents.send('hairuibo:agent:assets-changed');
    window.webContents.send('hairuibo:agent:creative-changed', {
      projectId,
      module: action.module,
      action: r.action,
    });
    if (action.module === 'writing') {
      const value = result.value as Record<string, unknown> | null;
      const change = {
        projectId,
        storyId: parameters['storyId'] ?? value?.['storyId'],
        documentId: parameters['documentId'] ?? value?.['documentId'],
      };
      window.webContents.send('hairuibo:agent:writing-changed', change);
    }
  }
  return { action: r.action, completed: true, result: redact(result.value) };
}
