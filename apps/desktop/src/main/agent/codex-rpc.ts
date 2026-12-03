import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { AgentError } from './contracts';

export type RpcId = string | number;
export interface CodexRpc {
  call(method: string, params: unknown): Promise<unknown>;
  notify(method: string, params?: unknown): void;
  respond(id: RpcId, result: unknown): void;
  onNotification: (method: string, params: unknown) => void;
  onRequest: (id: RpcId, method: string, params: unknown) => void;
  onClose: () => void;
  close(): void;
}
function findDesktopManagedCodex(env: Record<string, string | undefined>): string | null {
  if (process.platform !== 'win32' || !env['LOCALAPPDATA']) return null;
  try {
    const root = join(env['LOCALAPPDATA'], 'OpenAI', 'Codex', 'bin');
    if (!existsSync(root)) return null;
    const candidates: { path: string; mtimeMs: number }[] = [];
    const direct = join(root, 'codex.exe');
    if (existsSync(direct)) candidates.push({ path: direct, mtimeMs: statSync(direct).mtimeMs });
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const executable = join(root, entry.name, 'codex.exe');
      if (existsSync(executable))
        candidates.push({ path: executable, mtimeMs: statSync(executable).mtimeMs });
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return candidates[0]?.path ?? null;
  } catch {
    return null;
  }
}
export function findCodexCommand(
  runtime: string,
  env: Record<string, string | undefined> = process.env,
): { command: string; args: string[]; env: Record<string, string | undefined> } {
  const directories = (env['PATH'] ?? env['Path'] ?? '').split(delimiter);
  if (env['APPDATA']) directories.push(join(env['APPDATA'], 'npm'));
  // The desktop-managed native executable can be newer than a global npm shim.
  // Inspect the complete PATH before falling back to wrappers.
  for (const directory of directories.filter(Boolean)) {
    const native = join(directory, process.platform === 'win32' ? 'codex.exe' : 'codex');
    if (existsSync(native) && (process.platform === 'win32' || !existsSync(`${native}.cmd`)))
      return { command: native, args: [], env: { ...env, ELECTRON_RUN_AS_NODE: undefined } };
  }
  const managed = findDesktopManagedCodex(env);
  if (managed)
    return { command: managed, args: [], env: { ...env, ELECTRON_RUN_AS_NODE: undefined } };
  for (const directory of directories.filter(Boolean)) {
    const script = join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (existsSync(script))
      return { command: runtime, args: [script], env: { ...env, ELECTRON_RUN_AS_NODE: '1' } };
  }
  throw new AgentError('CODEX_NOT_INSTALLED', '未找到本机 Codex，请先安装并登录 Codex。');
}
/** JSON-RPC only. Provider stderr and raw RPC errors never enter application logs/UI. */
export class CodexProcess implements CodexRpc {
  onNotification: CodexRpc['onNotification'] = () => undefined;
  onRequest: CodexRpc['onRequest'] = () => undefined;
  onClose: CodexRpc['onClose'] = () => undefined;
  private next = 0;
  private closed = false;
  private buffer = '';
  private pending = new Map<
    RpcId,
    {
      resolve(value: unknown): void;
      reject(error: Error): void;
      method: string;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  constructor(private readonly child: ChildProcessWithoutNullStreams) {
    child.stdout.setEncoding('utf8');
    child.stderr.resume();
    child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk;
      if (Buffer.byteLength(this.buffer) > 64 * 1024 * 1024) {
        this.close();
        return;
      }
      let end: number;
      while ((end = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end + 1);
        try {
          const raw: unknown = JSON.parse(line);
          if (!raw || typeof raw !== 'object') continue;
          const message = raw as Record<string, unknown>;
          const id = message['id'];
          const method = message['method'];
          if (typeof method === 'string') {
            if (typeof id === 'string' || typeof id === 'number')
              this.onRequest(id, method, message['params']);
            else this.onNotification(method, message['params']);
          } else if (typeof id === 'string' || typeof id === 'number') {
            const request = this.pending.get(id);
            if (!request) continue;
            this.pending.delete(id);
            clearTimeout(request.timer);
            if (message['error']) {
              const error = message['error'] as Record<string, unknown>;
              const notActive =
                request.method === 'turn/interrupt' &&
                error['code'] === -32600 &&
                typeof error['message'] === 'string' &&
                /^no active turn to interrupt[.!]?$/i.test(error['message'].trim());
              request.reject(
                new AgentError(
                  notActive ? 'CODEX_TURN_NOT_ACTIVE' : 'CODEX_RPC_FAILED',
                  notActive
                    ? 'Codex 任务正在启动，等待停止。'
                    : `Codex 请求 ${request.method} 未完成，请检查登录、额度与所选模型。`,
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
    child.on('error', () => this.finish());
    child.on('exit', () => this.finish());
    child.stdin.on('error', () => this.finish());
  }
  private send(message: unknown): void {
    if (this.closed) throw new AgentError('CODEX_DISCONNECTED', 'Codex 连接已断开，请重新连接。');
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }
  call(method: string, params: unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new AgentError('CODEX_RPC_TIMEOUT', '等待 Codex 响应超时，请重新连接后检查任务状态。'),
        );
        this.close();
      }, 60_000);
      this.pending.set(id, { resolve, reject, method, timer });
      try {
        this.send({ id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error('Disconnected'));
      }
    });
  }
  notify(method: string, params: unknown = {}): void {
    this.send({ method, params });
  }
  respond(id: RpcId, result: unknown): void {
    if (!this.closed) this.send({ id, result });
  }
  private finish(): void {
    if (this.closed) return;
    this.closed = true;
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(new AgentError('CODEX_DISCONNECTED', 'Codex 连接已断开，请重新连接。'));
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
export function launchCodex(runtime: string, cwd: string, planningOnly = false): CodexRpc {
  const invocation = findCodexCommand(runtime);
  delete invocation.env['NODE_OPTIONS'];
  // Child-only overrides: account/model settings are inherited; unrelated integrations are not loaded.
  const child = spawn(
    invocation.command,
    [
      ...invocation.args,
      'app-server',
      '-c',
      'mcp_servers={}',
      '-c',
      'features.apps=false',
      '-c',
      'features.shell_tool=false',
      '-c',
      'features.multi_agent=false',
      '-c',
      `features.image_generation=${!planningOnly}`,
      '-c', 'web_search="disabled"',
      '-c', 'sandbox_mode="read-only"',
    ],
    {
      cwd,
      env: invocation.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  return new CodexProcess(child);
}
