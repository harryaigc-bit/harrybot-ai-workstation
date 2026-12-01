import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { OllamaClient, requestOllama } from './ollama-client';
import { offlineAction } from './ollama-offline-tools';

const local = { name: 'local-test:latest', size: 1024, details: { format: 'gguf' } };
const cloud = { ...local, name: 'remote:latest', remote_host: 'https://example.invalid' };
const cloudTag = { ...local, name: 'remote:cloud' };
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
});

async function fixture(metadata: object) {
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    requests.push(req.url ?? '');
    for await (const _ of req) { /* Drain request body. */ }
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/tags') res.end(JSON.stringify({ models: [local, cloud, cloudTag] }));
    else if (req.url === '/api/show') res.end(JSON.stringify(metadata));
    else if (req.url === '/api/chat') {
      res.end(JSON.stringify({ message: { content: '本机结果' } }));
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  await new Promise<void>((accept) => server.listen(0, '127.0.0.1', accept));
  cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return {
    requests,
    client: new OllamaClient(requestOllama((server.address() as AddressInfo).port)),
  };
}

describe('Ollama offline transport', () => {
  it('lists installed local weights and prevents remote model aliases from reaching chat', async () => {
    const { client, requests } = await fixture({
      ...cloud, model_info: { 'general.architecture': 'qwen3' }, capabilities: ['tools'],
    });
    const signal = new AbortController().signal;
    expect(await client.models(signal)).toEqual(['local-test:latest']);
    await expect(client.assertLocalModel('remote:cloud', signal)).rejects.toMatchObject({ code: 'OLLAMA_MODEL_MISSING' });
    await expect(client.assertLocalModel('local-test:latest', signal)).rejects.toMatchObject({ code: 'OLLAMA_LOCAL_MODEL_REQUIRED' });
    expect(requests).not.toContain('/api/chat');
  });

  it('checks tool support and uses the local chat API', async () => {
    const { client, requests } = await fixture({
      ...local, model_info: { 'general.architecture': 'qwen3' }, capabilities: ['tools'],
    });
    const signal = new AbortController().signal;
    await client.assertLocalModel('local-test:latest', signal);
    await expect(client.chat('local-test:latest', [{ role: 'user', content: '剧本' }], [], signal))
      .resolves.toMatchObject({ content: '本机结果' });
    expect(requests).toEqual(['/api/tags', '/api/show', '/api/chat']);
  });

  it('exposes project work while refusing cloud and unknown transport actions', () => {
    expect(offlineAction('createScene', 'writing')).toBe(true);
    expect(offlineAction('portfolio.MUTATE', 'portfolio')).toBe(true);
    expect(offlineAction('comfyui.COLAB', 'comfyui')).toBe(false);
    expect(offlineAction('comfyui.VIDEO_STATUS', 'comfyui')).toBe(false);
    expect(offlineAction('promptWorkspace.GENERATE', 'promptWorkspace')).toBe(false);
    expect(offlineAction('newUnknown', 'external')).toBe(false);
  });
});
