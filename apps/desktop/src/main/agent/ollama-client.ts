import { request } from 'node:http';
import { z } from 'zod';
import { AgentError } from './contracts';

const localFields = z.object({
  remote_host: z.string().nullish(),
  remote_model: z.string().nullish(),
});
const installedModel = localFields.extend({
  name: z.string().min(1).max(200),
  size: z.number().positive(),
  details: z.object({ format: z.string() }),
});
const localModel = localFields.extend({
  details: z.object({ format: z.string() }),
  model_info: z.record(z.unknown()),
  capabilities: z.array(z.string()).optional(),
});
const modelIsRemote = (model: { remote_host?: string | null; remote_model?: string | null }) =>
  Boolean(model.remote_host || model.remote_model);
const cloudName = /(?:[/:.-]cloud(?:[/:.-]|$)|^cloud[/:.-])/i;

const toolCall = z.object({
  function: z.object({
    name: z.string().max(100),
    arguments: z.record(z.unknown()),
  }),
});
const reply = z.object({
  message: z.object({
    content: z.string().default(''),
    tool_calls: z.array(toolCall).max(12).default([]),
  }),
  done_reason: z.string().optional(),
});

export type OllamaToolCall = z.infer<typeof toolCall>;
export type OllamaMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_name?: string;
  tool_calls?: OllamaToolCall[];
};

export type OllamaRequest = (
  path: 'api/tags' | 'api/show' | 'api/chat',
  body: object | undefined,
  signal: AbortSignal,
) => Promise<unknown>;

/** A direct IPv4 loopback socket. No proxy, DNS, redirect, credentials or remote URL. */
export function requestOllama(port = 11434): OllamaRequest {
  return (path, value, signal) => new Promise((resolve, reject) => {
    const body = value ? JSON.stringify(value) : undefined;
    const req = request({
      hostname: '127.0.0.1',
      port,
      agent: false,
      path: '/' + path,
      method: body ? 'POST' : 'GET',
      ...(body ? { headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } } : {}),
      signal,
    }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new AgentError(
          'OLLAMA_REQUEST_FAILED',
          res.statusCode === 404
            ? '本机模型已不可用，请刷新模型列表。'
            : 'Ollama 请求未完成。请检查本机模型是否支持工具调用，以及可用内存。',
        ));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 4 * 1024 * 1024) {
          reject(new AgentError('OLLAMA_REPLY_TOO_LARGE', '本机模型返回过大，请缩小本次任务。'));
          req.destroy();
        } else chunks.push(chunk);
      });
      res.on('error', (error) => reject(signal.aborted ? signal.reason : error));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown); }
        catch { reject(new AgentError('OLLAMA_REPLY_INVALID', 'Ollama 返回了无效数据。')); }
      });
    });
    req.on('error', () => {
      reject(signal.aborted
        ? signal.reason
        : new AgentError(
            'OLLAMA_UNAVAILABLE',
            '无法连接本机 Ollama。请启动 Ollama，并确保本机的 11434 端口可用。',
          ));
    });
    req.end(body);
  });
}

export class OllamaClient {
  constructor(private readonly requestLocal: OllamaRequest = requestOllama()) {}

  async models(signal: AbortSignal): Promise<string[]> {
    const result = z.object({ models: z.array(z.unknown()) }).safeParse(
      await this.requestLocal('api/tags', undefined, AbortSignal.any([signal, AbortSignal.timeout(5000)])),
    );
    if (!result.success) throw new AgentError('OLLAMA_REPLY_INVALID', '无法读取 Ollama 本机模型列表。');
    return [...new Set(result.data.models.flatMap((entry) => {
      const parsed = installedModel.safeParse(entry);
      if (!parsed.success) return [];
      const model = parsed.data;
      return model.details.format.toLowerCase() === 'gguf' && !cloudName.test(model.name) && !modelIsRemote(model)
        ? [model.name]
        : [];
    }))].sort();
  }

  async assertLocalModel(model: string, signal: AbortSignal): Promise<void> {
    if (!(await this.models(signal)).includes(model))
      throw new AgentError('OLLAMA_MODEL_MISSING', '请选择已安装的本机模型。');
    const metadata = localModel.safeParse(await this.requestLocal(
      'api/show', { model }, AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    ));
    if (!metadata.success || modelIsRemote(metadata.data) ||
        metadata.data.details.format.toLowerCase() !== 'gguf' ||
        typeof metadata.data.model_info['general.architecture'] !== 'string')
      throw new AgentError('OLLAMA_LOCAL_MODEL_REQUIRED', '所选模型没有可验证的本机权重。请选择已安装的本机 GGUF 模型。');
    if (metadata.data.capabilities && !metadata.data.capabilities.includes('tools'))
      throw new AgentError('OLLAMA_TOOLS_UNSUPPORTED', '所选模型不支持工具调用，请换一个本机模型。');
  }

  async chat(model: string, messages: readonly OllamaMessage[], tools: readonly object[], signal: AbortSignal, json: boolean | object = false) {
    const response = reply.safeParse(await this.requestLocal('api/chat', {
      model, messages, ...(tools.length ? { tools } : {}), stream: false, think: false,
      ...(json ? { format: json === true ? 'json' : json } : {}),
      options: { num_ctx: 16384, num_predict: 6144, temperature: 0.3 },
    }, AbortSignal.any([signal, AbortSignal.timeout(300_000)])));
    if (!response.success || response.data.done_reason === 'length')
      throw new AgentError('OLLAMA_REPLY_INVALID', '本机模型未返回完整响应。请缩小本次范围，或换用支持工具调用的模型。');
    return response.data.message;
  }
}
