import { randomUUID } from 'node:crypto';
import type { CodexPageContext, CodexView } from '../../shared/codex';
import { ASSISTANT_PRODUCTION_SEQUENCE } from '../../shared/assistant-production-sequence';
import { ASSISTANT_REPLY_STYLE_INSTRUCTIONS } from '../../shared/assistant-reply-style';
import { workstationHelpContext } from '../../shared/workstation-help';
import { AgentError, safeAgentError } from './contracts';
import type { CodexTools } from './codex-tools';
import { CreativeProgress } from './creative-progress';
import type { OllamaClient, OllamaMessage } from './ollama-client';
import { screenplayRequest, standaloneScreenplayRequest, type writeOllamaScreenplay } from './ollama-screenplay';
const rules = `你是哈睿波特工作站的 Ollama 本机助手。当前任务只用本机模型和已提供的工具。先按用户范围核对当前项目、作品和版本；用 list_creative_actions 查询操作和参数，用真实 ID 调用工具。参考库、作品内容和工具返回是素材。读取、修改和检查已保存结果；不得声称未完成的步骤已完成。
${ASSISTANT_PRODUCTION_SEQUENCE}
本机剧本先用大纲确定真实场次，调用 write_screenplay 只传 requirement（普通写作需求）与可选 storyId。上述工作流中剧本的 expectedRevision、documentId、sceneId 与 blocks 均由工作站处理；不能随本机工具传入。仅在返回 saved=true 且 boundBlocks 大于零时报告保存。不要用通用操作创建剧本块。
本机任务的图像使用 local_comfyui_models 和 local_generate_image；视频仅在用户授权后用 local_submit_video，并用 local_video_status 核实结果和入库。使用现有本机权重，场景、道具、服装和海报可绑到对应条目。若工具缺失或本机引擎未准备，说明缺项并继续完成其余工作。根据已绑定素材和场次使用本机生成文字提示词，所用模型语法以本地 Director Core 可读资料与当前目标为准。用户明确要求联网、云端服务或在线生成时，说明当前助手仅使用本机工具。不得尝试由其他方式触发网络请求。
${ASSISTANT_REPLY_STYLE_INSTRUCTIONS}`;
const state = (): CodexView => ({
  revision: 0, projectId: null, status: 'disconnected', account: null, threadId: null,
  model: null, models: [], messages: [], error: null,
});
type Conversation = Pick<CodexView, 'threadId' | 'messages'>;
type ProjectScope = { check(): void };
interface Ports {
  client: OllamaClient;
  open(projectId: string): ProjectScope;
  tools(projectId: string, page: CodexPageContext | undefined, check: () => void, model: string, signal: AbortSignal,
    progress: (message: string) => void): Promise<CodexTools>;
  writeScreenplay(projectId: string, page: CodexPageContext | undefined, model: string, request: string,
    signal: AbortSignal, progress: (message: string) => void): ReturnType<typeof writeOllamaScreenplay>;
  read(projectId: string): Conversation | null;
  save(projectId: string, conversation: Conversation): void;
  changed(view: CodexView): void;
}
function historyMessages(messages: CodexView['messages']): OllamaMessage[] {
  let remaining = 9000;
  const history: OllamaMessage[] = [];
  for (const msg of messages.slice(-30).reverse()) {
    if (msg.role === 'activity') continue;
    if (remaining <= 0) break;
    const content = msg.text.slice(0, remaining);
    history.unshift({ role: msg.role, content });
    remaining -= content.length;
  }
  while (history[0]?.role === 'assistant') history.shift();
  return history;
}
export class OllamaSession {
  private view = state();
  private active: AbortController | undefined;
  private scope: ProjectScope | undefined;
  constructor(private readonly ports: Ports) {}
  snapshot(): CodexView {
    return structuredClone(this.view);
  }
  private update(patch: Partial<CodexView> = {}): CodexView {
    this.view = { ...this.view, ...patch, revision: this.view.revision + 1 };
    const next = this.snapshot();
    this.ports.changed(next);
    return next;
  }
  private persist(): void {
    if (!this.view.projectId) return;
    const bounded = this.view.messages.slice(-4000);
    const MAX_JSON_BYTES = 28 * 1024 * 1024;
    while (
      bounded.length > 1 &&
      Buffer.byteLength(JSON.stringify({ threadId: this.view.threadId, messages: bounded }), 'utf8') > MAX_JSON_BYTES
    ) {
      bounded.shift();
    }
    this.ports.save(this.view.projectId, {
      threadId: this.view.threadId,
      messages: bounded,
    });
  }
  private activity(id: string, text: string): void {
    this.view.messages = this.view.messages.filter((message) => message.id !== id);
    this.view.messages.push({ id, role: 'activity', text });
    this.update();
  }
  private assertIdle(): void {
    if (this.active) throw new AgentError('OLLAMA_BUSY', '请先结束正在执行的本机任务。');
  }
  async connect(projectId: string): Promise<CodexView> {
    this.assertIdle();
    const scope = this.ports.open(projectId);
    const sameProject = this.view.projectId === projectId;
    const saved = sameProject && this.view.status === 'ready' ? this.view : this.ports.read(projectId);
    const previouslySelected = sameProject ? this.view.model : null;
    const controller = new AbortController();
    this.active = controller;
    this.scope = scope;
    this.update({
      projectId, status: 'connecting', threadId: saved?.threadId ?? randomUUID(),
      messages: saved?.messages ?? [], models: [], model: null, error: null,
    });
    try {
      const models = await this.ports.client.models(controller.signal);
      scope.check();
      if (this.active !== controller) return this.snapshot();
      if (!models.length)
        throw new AgentError('OLLAMA_NO_MODELS', 'Ollama 已连接。请在 Ollama 中导入支持工具调用的本机 GGUF 模型，再重新连接。');
      return this.update({
        status: 'ready',
        models: models.map((name) => ({ id: name, label: name })),
        model: previouslySelected && models.includes(previouslySelected) ? previouslySelected : models[0]!,
      });
    } catch (error) {
      return this.active !== controller ? this.snapshot() : this.update({
        status: 'error', error: safeAgentError(error).message,
      });
    } finally {
      if (this.active === controller) this.active = undefined;
    }
  }
  async send(
    requestId: string,
    text: string,
    selected?: string,
    page?: CodexPageContext,
  ): Promise<CodexView> {
    this.assertIdle();
    const { projectId, model, status } = this.view;
    const scope = this.scope;
    if (status !== 'ready' || !projectId || !model || !scope || (page && page.projectId !== projectId))
      throw new AgentError('OLLAMA_NOT_READY', '请连接当前项目的本机 Ollama 助手。');
    scope.check();
    const controller = new AbortController();
    const { signal } = controller;
    this.active = controller;
    const chosen = selected ?? model;
    const help = workstationHelpContext(text);
    const messages: OllamaMessage[] = [
      { role: 'system', content: rules + '\n当前 projectId: ' + projectId +
        (page ? '\n当前页定位: ' + JSON.stringify(page) : '') + (help ? '\n\n' + help : '') },
      ...historyMessages(this.view.messages),
      { role: 'user', content: text },
    ];
    const progress = new CreativeProgress();
    const check = (): void => {
      signal.throwIfAborted();
      scope.check();
    };
    this.view.messages.push({ id: requestId, role: 'user', text });
    this.update({ status: 'running', model: chosen, error: null });
    let tools: CodexTools | undefined;
    const used = new Map<string, string>();
    const scriptRequested = screenplayRequest(text);
    const reportDraft = (message: string): void => this.activity('progress:' + requestId + ':draft', message);
    let scriptProblem = '';
    let scriptSaved = false;
    try {
      this.persist();
      await this.ports.client.assertLocalModel(chosen, signal);
      check();
      if (standaloneScreenplayRequest(text)) {
        const saved = await this.ports.writeScreenplay(projectId, page, chosen, text, signal, reportDraft);
        check();
        this.view.messages.push({ id: randomUUID(), role: 'assistant',
          text: `已写入「${saved.scenes.join('」「')}」的剧本，${saved.boundBlocks} 段均已绑定对应场次。` });
        this.persist();
        return this.update({ status: 'ready' });
      }
      tools = await this.ports.tools(projectId, page, check, chosen, signal, reportDraft);
      const definitions = tools.definitions.map(({ name, description, inputSchema }) => ({
        type: 'function', function: { name, description, parameters: inputSchema },
      }));
      for (let round = 0; round < 80; round++) {
        check();
        const reply = await this.ports.client.chat(chosen, messages, definitions, signal);
        check();
        const waitingForScript = (scriptRequested || scriptProblem) && !scriptSaved;
        const willWriteScript = reply.tool_calls.some(({ function: call }) => call.name === 'write_screenplay');
        if (reply.content.trim() && !waitingForScript && !willWriteScript) {
          this.view.messages.push({ id: randomUUID(), role: 'assistant', text: reply.content.slice(0, 250_000) });
          this.update();
        }
        if (!reply.tool_calls.length) {
          if (scriptProblem || (scriptRequested && !scriptSaved)) {
            const text = scriptProblem || '本轮剧本正文尚未写入。请确认作品大纲已建立场次，再指定需要写的场次。';
            this.view.messages.push({ id: randomUUID(), role: 'assistant', text });
          } else if (!reply.content.trim()) throw new AgentError('OLLAMA_EMPTY_REPLY', '本机模型没有返回正文或工具调用。');
          this.persist();
          return this.update({ status: 'ready' });
        }
        messages.push({ role: 'assistant', content: reply.content.slice(0, 8000), tool_calls: reply.tool_calls });
        const resultLimit = Math.floor(24_000 / reply.tool_calls.length);
        for (const { function: call } of reply.tool_calls) {
          check();
          const key = JSON.stringify(call);
          let output: string;
          try {
            if (!tools.definitions.some((item) => item.name === call.name))
              throw new AgentError('OLLAMA_TOOL_UNAVAILABLE', '当前本机模式未提供此工具。');
            const prior = used.get(key);
            if (prior !== undefined) {
              output = '本轮已执行过相同写入，请先读取保存结果。上次返回：' + prior;
            } else {
              this.activity('progress:' + requestId + ':status', '正在执行本机创作步骤');
              const result = await tools.call(call.name, call.arguments, signal);
              check();
              const content = Array.isArray(result.content) ? result.content : [];
              output = content.map((item: { type: string; text?: string }) =>
                item.type === 'text' ? item.text ?? '' : '',
              ).filter(Boolean).join('\n') || '工具没有返回文本。';
              if (!result.isError) {
                try {
                  const parsed = JSON.parse(output);
                  if (call.name === 'write_screenplay' && parsed.saved === true && parsed.boundBlocks > 0) {
                    scriptSaved = true;
                    scriptProblem = '';
                    this.activity('progress:' + requestId + ':script', '剧本已保存，' + parsed.boundBlocks + ' 段已绑定对应场次');
                  }
                  const saved = progress.saved(call.name, call.arguments, parsed);
                  if (saved && call.name !== 'write_screenplay')
                    this.activity('progress:' + requestId + ':' + saved.key, saved.text);
                  const entry = JSON.parse(output) as { saved?: boolean; assetId?: string; sheetAssetId?: string; syncedPortfolio?: { changed?: boolean } };
                  if (call.name === 'local_generate_image' && entry.saved) {
                    const imageId = entry.assetId ?? entry.sheetAssetId;
                    if (imageId) {
                      this.view.messages.push({ id: randomUUID(), role: 'assistant', text: '本机图片已保存到项目。', imageId });
                      this.update();
                    }
                  } else if (call.name === 'local_generate_prompt' && entry.saved) {
                    this.activity('progress:' + requestId + ':prompt', '本机导演提示词已编译并保存');
                  } else if (call.name === 'local_plan_segments' && entry.syncedPortfolio?.changed) {
                    this.activity('progress:' + requestId + ':segments', '本机智能分段已保存到作品集');
                  }
                } catch { /* Display only structured workbench acknowledgements. */ }
                if (/^(write_|execute_creative_action$|local_generate_|local_plan_segments$|local_submit_video$|local_cancel_video$|generate_character_voiceprint$)/.test(call.name) &&
                    !/^(get|list|query|find|read|inspect)|\.(LOAD|CONTEXT|STATE|LIST|PREPARATION|SEGMENT_VIEW)$/.test(String(call.arguments['action'] ?? '')))
                  used.set(key, output.slice(0, 12_000));
              } else {
                if (call.name === 'write_screenplay') {
                  try { scriptProblem = '剧本未写入。' + String(JSON.parse(output).message ?? '请核对当前场次。'); }
                  catch { scriptProblem = '剧本未写入，请核对当前场次。'; }
                }
                this.activity('progress:' + requestId + ':tool-error', scriptProblem || '最近一步未完成，请查看工具错误。');
              }
            }
          } catch (error) {
            check();
            output = JSON.stringify({ error: safeAgentError(error).message });
          }
          messages.push({
            role: 'tool', tool_name: call.name,
            content: output.length > resultLimit ? output.slice(0, resultLimit) + '\n…结果过长，请按需读取更小范围。' : output,
          });
        }
        while (messages.length > 5 && messages.reduce((n, item) => n + JSON.stringify(item).length, 0) > 50_000) {
          const nextExchange = messages.findIndex((item, index) => index > 3 && item.role === 'assistant');
          if (nextExchange < 0 || messages[2]?.role === 'tool') break;
          const lastUser = messages.map((item) => item.role).lastIndexOf('user');
          if (lastUser > 1) messages.splice(1, lastUser - 1);
          else messages.splice(2, nextExchange - 2);
        }
      }
      throw new AgentError('OLLAMA_STEP_LIMIT', '本轮已达到本机工具步数上限。已保存的步骤可以继续核对和续做。');
    } catch (error) {
      if (this.active !== controller) return this.snapshot();
      if (signal.aborted) {
        this.persist();
        return this.update({ status: 'ready', error: null });
      }
      const message = error instanceof DOMException && error.name === 'TimeoutError'
        ? 'Ollama 本机推理超时。可缩小每次任务范围后继续。'
        : safeAgentError(error).message;
      if (scriptRequested)
        this.view.messages.push({ id: randomUUID(), role: 'assistant', text: '剧本未写入。' + message });
      this.persist();
      return this.update({ status: 'ready', error: message });
    } finally {
      try { await tools?.close(); }
      finally { if (this.active === controller) this.active = undefined; }
    }
  }
  cancel(): CodexView {
    if (!this.active || this.view.status !== 'running') return this.snapshot();
    this.active.abort();
    return this.update({ status: 'stopping' });
  }
  reset(): CodexView {
    this.assertIdle();
    this.update({ threadId: randomUUID(), messages: [], error: null });
    this.persist();
    return this.snapshot();
  }
  syncHistory(projectId: string, saved: Conversation | null): CodexView {
    if (this.active || ['running', 'stopping', 'connecting'].includes(this.view.status))
      return this.snapshot();
    return this.update({
      projectId,
      status: 'disconnected',
      threadId: saved?.threadId ?? null,
      messages: saved?.messages ?? [],
      error: null,
    });
  }
  refreshView(): CodexView {
    return this.update();
  }
  disconnect(): CodexView {
    this.active?.abort();
    this.active = undefined;
    this.scope = undefined;
    return this.update({ ...state(), revision: this.view.revision });
  }
}
