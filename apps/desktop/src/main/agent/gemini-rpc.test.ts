import { describe, expect, it, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GeminiProcess, findGeminiCommand } from './gemini-rpc';

function child() {
  const emitter = new EventEmitter();
  return Object.assign(emitter, {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: () => true,
  }) as unknown as ChildProcessWithoutNullStreams;
}
describe('Gemini local process', () => {
  it('allows active prompts beyond 15 minutes, then stops after 15 minutes of inactivity', async () => {
    vi.useFakeTimers();
    const c = child();
    const rpc = new GeminiProcess(c);
    try {
      const outcome = rpc.call('session/prompt', { sessionId: 'active' }).catch((error) => error);
      for (let i = 0; i < 4; i++) {
        await vi.advanceTimersByTimeAsync(600_000);
        c.stdout.emit(
          'data',
          `${JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'active', update: { sessionUpdate: 'agent_message_chunk' } } })}\n`,
        );
      }
      await vi.advanceTimersByTimeAsync(899_999);
      expect(rpc['closed']).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await outcome).toMatchObject({
        code: 'GEMINI_TIMEOUT',
        message: expect.stringContaining('连续15分钟'),
      });
    } finally {
      rpc.close();
      vi.useRealTimers();
    }
  });
  it('does not let unrelated sessions or stderr extend a prompt, and keeps setup requests at 60 seconds', async () => {
    vi.useFakeTimers();
    const c = child();
    const rpc = new GeminiProcess(c);
    try {
      const outcome = rpc.call('session/prompt', { sessionId: 'active' }).catch((error) => error);
      await vi.advanceTimersByTimeAsync(600_000);
      c.stdout.emit(
        'data',
        '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"other"}}\n',
      );
      c.stderr.emit('data', 'diagnostic only');
      await vi.advanceTimersByTimeAsync(300_000);
      expect(await outcome).toMatchObject({ code: 'GEMINI_TIMEOUT' });
      const setup = new GeminiProcess(child());
      const initialize = setup.call('initialize', {}).catch((error) => error);
      await vi.advanceTimersByTimeAsync(59_999);
      setup.activity();
      await vi.advanceTimersByTimeAsync(1);
      expect(await initialize).toMatchObject({ code: 'GEMINI_TIMEOUT' });
      setup.close();
    } finally {
      rpc.close();
      vi.useRealTimers();
    }
  });
  it('counts authorized business activity and still allows the caller to close', async () => {
    vi.useFakeTimers();
    const rpc = new GeminiProcess(child());
    try {
      const outcome = rpc.call('session/prompt', { sessionId: 'active' }).catch((error) => error);
      await vi.advanceTimersByTimeAsync(899_999);
      rpc.activity();
      await vi.advanceTimersByTimeAsync(899_999);
      expect(rpc['closed']).toBe(false);
      rpc.close();
      expect(await outcome).toMatchObject({ code: 'GEMINI_DISCONNECTED' });
    } finally {
      rpc.close();
      vi.useRealTimers();
    }
  });
  it('discovers the official personal-account CLI without depending on npm or a shell PATH update', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hairuibo-gemini-'));
    try {
      const env = { PATH: dir, USERPROFILE: dir, HOME: dir, LOCALAPPDATA: dir };
      expect(() => findGeminiCommand(env)).toThrow(/Antigravity CLI/);
      writeFileSync(join(dir, process.platform === 'win32' ? 'gemini.exe' : 'gemini'), '');
      expect(() => findGeminiCommand(env)).toThrow(/Antigravity CLI/);
      const root = join(dir, 'agy', 'bin');
      mkdirSync(root, { recursive: true });
      const binary = join(root, process.platform === 'win32' ? 'agy.exe' : 'agy');
      writeFileSync(binary, '');
      expect(findGeminiCommand(env)).toBe(binary);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it.skipIf(process.platform !== 'win32')(
    'discovers agy.exe inside Windows MSIX Packages LocalCache fallback',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'hairuibo-gemini-msix-'));
      try {
        const msixBin = join(dir, 'Packages', 'TestApp_123', 'LocalCache', 'Local', 'agy', 'bin');
        mkdirSync(msixBin, { recursive: true });
        const binary = join(msixBin, 'agy.exe');
        writeFileSync(binary, '');
        expect(findGeminiCommand({ PATH: dir, USERPROFILE: dir, HOME: dir, LOCALAPPDATA: dir })).toBe(
          binary,
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
  it('sends valid ACP envelopes, handles fragmented responses, and redacts provider errors', async () => {
    const c = child();
    const rpc = new GeminiProcess(c);
    let sent = '';
    c.stdin.on('data', (d) => {
      sent += d;
    });
    const request = rpc.call('initialize', { protocolVersion: 1 });
    expect(JSON.parse(sent)).toMatchObject({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    c.stdout.emit('data', '{"jsonrpc":"2.0","id":1,');
    c.stdout.emit('data', '"result":{"protocolVersion":1}}\n');
    await expect(request).resolves.toEqual({ protocolVersion: 1 });
    const failed = rpc.call('session/new', {});
    c.stdout.emit(
      'data',
      '{"jsonrpc":"2.0","id":2,"error":{"code":-32000,"message":"private provider body"}}\n',
    );
    await expect(failed).rejects.toMatchObject({ code: 'GEMINI_LOGIN_REQUIRED' });
    rpc.close();
  });
  it('distinguishes discontinued personal-account access from a missing login without exposing the provider body', async () => {
    const c = child();
    const rpc = new GeminiProcess(c);
    const request = rpc.call('session/new', {});
    c.stdout.emit(
      'data',
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        error: {
          code: -32000,
          message:
            'This client is no longer supported for Gemini Code Assist for individuals. private provider body',
        },
      })}\n`,
    );
    await expect(request).rejects.toMatchObject({
      code: 'GEMINI_PERSONAL_CLIENT_UNSUPPORTED',
      message: expect.stringContaining('Antigravity CLI'),
    });
    await expect(request).rejects.not.toThrow('private provider body');
    rpc.close();
  });
});
