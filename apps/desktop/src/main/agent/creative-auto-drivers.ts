import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createAntigravityPlanningAdapter } from './antigravity-planning';
import { preferredCodexModel } from './codex-model-preference';
import { createCodexPlanningAdapter } from './codex-planning';
import { launchCodex } from './codex-rpc';
import { AgentError } from './contracts';
import type { CreativeAutoInference } from './creative-auto-runner';
import { launchGemini } from './gemini-rpc';
import type { AgentSettings } from './settings';
const MAX_API_JSON_BYTES = 4 * 1024 * 1024;
const MAX_API_ERROR_BYTES = 64 * 1024;
async function readApiText(response: Response, limit: number): Promise<string> {
  const tooLarge = () => new AgentError('CREATIVE_AUTO_API', `创作接口响应超过 ${limit} 字节上限。`);
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw tooLarge();
      chunks.push(value);
    }
    return Buffer.concat(chunks, size).toString('utf8');
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally { reader.releaseLock(); }
}
type Connection = ReturnType<AgentSettings['assistantApiConnection']>;
export async function inferCreativeWithApi(
  connection: Connection, request: CreativeAutoInference, send: typeof fetch = fetch,
): Promise<string> {
  const anthropic = connection.provider === 'anthropic';
  const endpoint = connection.baseUrl.replace(/\/+$/u, '') + (anthropic ? '/messages' : '/chat/completions');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (anthropic) {
    headers['anthropic-version'] = '2023-06-01';
    if (connection.secret) headers['x-api-key'] = connection.secret;
  } else if (connection.secret) headers['Authorization'] = 'Bearer ' + connection.secret;
  const user = { role: 'user', content: request.prompt };
  const body = anthropic
    ? { model: connection.model, system: request.systemPrompt, max_tokens: 8192, messages: [user] }
    : { model: connection.model, messages: [{ role: 'system', content: request.systemPrompt }, user] };
  const post = (jsonMode: boolean) => send(endpoint, {
    method: 'POST', headers, redirect: 'error', signal: request.signal,
    body: JSON.stringify({ ...body, ...(jsonMode ? { response_format: { type: 'json_object' } } : {}) }),
  });
  let response = await post(!anthropic);
  if (!anthropic && [400, 422].includes(response.status) &&
      /response.format|json.object|json mode/iu.test(await readApiText(response, MAX_API_ERROR_BYTES))) response = await post(false);
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    const code = response.status === 401 || response.status === 403 ? 'CREATIVE_AUTO_AUTH' :
      response.status === 402 || response.status === 429 ? 'CREATIVE_AUTO_QUOTA' : 'CREATIVE_AUTO_API';
    throw new AgentError(code, '创作接口未完成请求。');
  }
  const content = JSON.parse(await readApiText(response, MAX_API_JSON_BYTES)) as {
    content?: { type?: string; text?: string }[];
    choices?: { message?: { content?: string } }[];
  };
  const reply = anthropic ? content.content?.filter((block) => block.type === 'text').map((block) => block.text).join('') :
    content.choices?.[0]?.message?.content;
  return typeof reply === 'string' ? reply : '';
}
export function createCreativeAutoInference(settings: AgentSettings, userData: string): (request: CreativeAutoInference) => Promise<string> {
  const antigravityProfile = 'hairuibo-creative-auto-' + createHash('sha256').update(userData).digest('hex').slice(0, 12);
  return async (request) => {
    if (request.driver === 'assistant_api') return inferCreativeWithApi(settings.assistantApiConnection(), request);
    request.signal.throwIfAborted();
    const temp = resolve(tmpdir());
    const prefix = 'harrybot-creative-step-';
    const cwd = await mkdtemp(join(temp, prefix));
    let adapter: Awaited<ReturnType<typeof createCodexPlanningAdapter>> | undefined;
    try {
      const { signal, systemPrompt, prompt } = request;
      adapter = request.driver === 'codex' ? await createCodexPlanningAdapter({
        cwd, signal, preferredModel: preferredCodexModel(), launch: () => launchCodex(process.execPath, cwd, true),
      }) : await createAntigravityPlanningAdapter({
        cwd, signal, launch: () => {
          const profile = join(homedir(), '.gemini', antigravityProfile);
          mkdirSync(profile, { recursive: true });
          writeFileSync(join(profile, 'settings.json'), JSON.stringify({
            toolPermission: 'strict', useG1Credits: false, allowNonWorkspaceAccess: false,
            permissions: {
              allow: [], ask: [],
              deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)', 'mcp(*)'],
            },
          }));
          return launchGemini(cwd, antigravityProfile);
        },
      });
      const response = await adapter.generate({ purpose: 'quick_generate', responseFormat: 'json', systemPrompt, prompt });
      return response.text ?? '';
    } finally {
      adapter?.dispose();
      if (dirname(cwd) === temp && basename(cwd).startsWith(prefix))
        await rm(cwd, { recursive: true, force: true }).catch(() => undefined);
    }
  };
}
