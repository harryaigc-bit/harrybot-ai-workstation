import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { homedir } from 'node:os';
import { AgentError } from './contracts';

export interface GeminiRpc {
  activity?(): void;
  call(method: string, params: unknown): Promise<unknown>;
  notify(method: string, params: unknown): void;
  respond(id: string | number, result: unknown): void;
  onNotification(method: string, params: Record<string, unknown>): void;
  onRequest(id: string | number, method: string, params: Record<string, unknown>): void;
  onClose(): void;
  close(): void;
}

export function findGeminiCommand(env: Record<string, string | undefined> = process.env): string {
  const dirs = (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(Boolean);
  if (env['LOCALAPPDATA']) dirs.push(join(env['LOCALAPPDATA'], 'agy', 'bin'));
  dirs.push(join(env['USERPROFILE'] || env['HOME'] || homedir(), '.local', 'bin'));
  if (process.platform === 'win32' && env['LOCALAPPDATA']) {
    const packagesDir = join(env['LOCALAPPDATA'], 'Packages');
    try {
      for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          dirs.push(join(packagesDir, entry.name, 'LocalCache', 'Local', 'agy', 'bin'));
        }
      }
    } catch {
      /* Packages directory is absent outside MSIX Store environments. */
    }
  }
  for (const dir of dirs) {
    const native = join(dir, process.platform === 'win32' ? 'agy.exe' : 'agy');
    try {
      if (statSync(native).isFile()) return native;
    } catch {
      // Continue searching when a candidate does not exist or cannot be inspected.
    }
  }
  throw new AgentError(
    'GEMINI_NOT_INSTALLED',
    '未找到本机 Antigravity CLI（agy）。请安装并使用 Google 账号登录后连接。',
  );
}

/** ACP JSON-RPC over stdio. Raw stderr and provider error bodies never cross into the app. */
export class GeminiProcess implements GeminiRpc {
  onNotification: GeminiRpc['onNotification'] = () => undefined;
  onRequest: GeminiRpc['onRequest'] = () => undefined;
  onClose = (): void => undefined;
  private next = 0;
  private closed = false;
  private buffer = '';
  private pending = new Map<
    number,
    {
      resolve(v: unknown): void;
      reject(e: Error): void;
      timer: ReturnType<typeof setTimeout>;
      sessionId?: string;
    }
  >();
  constructor(private readonly child: ChildProcessWithoutNullStreams) {
    child.stderr.resume();
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk;
      if (Buffer.byteLength(this.buffer) > 16 * 1024 * 1024) return this.close();
      let end: number;
      while ((end = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end + 1);
        if (!line.trim()) continue;
        try {
          const message = JSON.parse(line) as Record<string, unknown>;
          if (message['jsonrpc'] !== '2.0') continue;
          const id = message['id'];
          if (typeof message['method'] === 'string') {
            const params =
              message['params'] !== null && typeof message['params'] === 'object'
                ? (message['params'] as Record<string, unknown>)
                : {};
            if (
              message['method'] === 'session/update' ||
              message['method'] === 'session/request_permission'
            )
              this.activity(typeof params['sessionId'] === 'string' ? params['sessionId'] : '');
            if (typeof id === 'string' || typeof id === 'number')
              this.onRequest(id, message['method'], params);
            else this.onNotification(message['method'], params);
          } else if (typeof id === 'number') {
            const request = this.pending.get(id);
            if (!request) continue;
            this.pending.delete(id);
            clearTimeout(request.timer);
            if (message['error']) {
              const error = message['error'] as { code?: number; message?: unknown };
              // Classify only this public service rejection; never forward raw provider text.
              const personalUnsupported =
                typeof error.message === 'string' &&
                error.message.includes(
                  'This client is no longer supported for Gemini Code Assist for individuals',
                );
              request.reject(
                personalUnsupported
                  ? new AgentError(
                      'GEMINI_PERSONAL_CLIENT_UNSUPPORTED',
                      'Google 已停止旧 Gemini CLI 的个人账号通道。请使用官方 Antigravity CLI（agy）接入；重复登录无法恢复旧通道。',
                    )
                  : new AgentError(
                      error.code === -32000 ? 'GEMINI_LOGIN_REQUIRED' : 'GEMINI_REQUEST_FAILED',
                      error.code === -32000
                        ? 'Google 本机登录不可用。请点击安装／登录，完成 Antigravity 的 Google 账号登录后连接。'
                        : 'Antigravity 请求未完成，请检查本机登录、网络和模型额度。',
                    ),
              );
            } else request.resolve(message['result']);
          }
        } catch {
          this.close();
          return;
        }
      }
    });
    child.once('error', () => this.finish());
    child.once('exit', () => this.finish());
    child.stdin.on('error', () => this.finish());
  }
  private write(value: unknown): void {
    if (this.closed)
      throw new AgentError('GEMINI_DISCONNECTED', 'Antigravity 连接已断开，请重新连接。');
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...(value as object) })}\n`);
  }
  /** Only a real notification for the pending session or an authorized app tool is activity. */
  activity(sessionId?: string): void {
    for (const request of this.pending.values()) {
      if (request.sessionId && (sessionId === undefined || request.sessionId === sessionId))
        request.timer.refresh();
    }
  }
  call(method: string, params: unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      const timer = setTimeout(
        () => {
          this.pending.delete(id);
          reject(
            new AgentError(
              'GEMINI_TIMEOUT',
              method === 'session/prompt'
                ? 'Antigravity 已连续15分钟没有返回有效活动，任务已停止；已保存内容保留。重新连接后可从进度继续。'
                : '连接 Antigravity 超时；未自动重发，请检查本机登录和网络。',
            ),
          );
          this.close();
        },
        method === 'session/prompt' ? 900_000 : 60_000,
      );
      const sessionId =
        method === 'session/prompt' &&
        params &&
        typeof params === 'object' &&
        'sessionId' in params &&
        typeof params.sessionId === 'string'
          ? params.sessionId
          : undefined;
      this.pending.set(id, { resolve, reject, timer, ...(sessionId ? { sessionId } : {}) });
      try {
        this.write({ id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }
  notify(method: string, params: unknown): void {
    this.write({ method, params });
  }
  respond(id: string | number, result: unknown): void {
    this.write({ id, result });
  }
  private finish(): void {
    if (this.closed) return;
    this.closed = true;
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(
        new AgentError('GEMINI_DISCONNECTED', 'Antigravity 连接已断开，请重新连接；未自动重发。'),
      );
    }
    this.pending.clear();
    this.onClose();
  }
  close(): void {
    this.finish();
    this.child.stdin.end();
    this.child.kill();
  }
}

export function launchGemini(cwd: string, cliDirectory: string): GeminiRpc {
  const command = findGeminiCommand();
  const env = { ...process.env };
  for (const name of [
    'NODE_OPTIONS',
    'GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'GOOGLE_GEMINI_BASE_URL',
    'GOOGLE_GENAI_USE_VERTEXAI',
  ])
    delete env[name];
  delete env['ELECTRON_RUN_AS_NODE'];
  return new GeminiProcess(
    spawn(
      command,
      [
        'acp',
        '--app-data-dir',
        cliDirectory,
        '--include-default-customizations=false',
        '--disable-telemetry',
        '--log-file',
        process.platform === 'win32' ? 'NUL' : '/dev/null',
      ],
      { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    ),
  );
}
