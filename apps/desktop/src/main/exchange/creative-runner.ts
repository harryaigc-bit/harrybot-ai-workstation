import { spawn, execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { findGeminiCommand } from '../agent/gemini-rpc';
import type { CreativeCliProbe, CreativeStageResult } from '../../shared/creative-flow';

export interface CreativeRunner {
  run(stage: CreativeStageResult, signal: AbortSignal): Promise<Pick<CreativeStageResult, 'artifact' | 'gaps'>>;
  probe?(cwd: string, signal: AbortSignal): Promise<CreativeCliProbe>;
}

export const fixtureCreativeRunner: CreativeRunner = {
  async run(stage, signal) {
    signal.throwIfAborted();
    return {
      artifact: stage.artifact,
      gaps: stage.gaps,
    };
  },
};

export function runLocalProbe(
  executable: string, args: readonly string[], cwd: string, signal: AbortSignal, timeoutMs = 8_000,
): Promise<string> {
  if (!isAbsolute(executable) || !isAbsolute(cwd))
    return Promise.reject(new Error('CLI 和任务目录需要使用本机绝对路径。'));
  if (signal.aborted) return Promise.reject(new Error('CLI 探测已取消。'));
  return new Promise((resolve, reject) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      /^(path|systemroot|windir|home|userprofile|localappdata|appdata|temp|tmp|comspec|pathext|lang)$/iu.test(key)));
    const child = spawn(executable, [...args], {
      cwd, env, shell: false, windowsHide: true, detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const output: Buffer[] = [];
    let size = 0;
    let stopped: Error | undefined;
    let cleanup: Promise<void> | undefined;
    const stop = (message: string): void => {
      if (stopped) return;
      stopped = new Error(message);
      const pid = child.pid;
      if (pid === undefined) return;
      if (process.platform === 'win32') {
        cleanup = new Promise((done) => {
          execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5_000 }, () => {
            child.kill();
            done();
          });
        });
      } else {
        try { process.kill(-pid, 'SIGKILL'); } catch { child.kill(); }
      }
    };
    const cancel = () => stop('CLI 探测已取消。');
    const timer = setTimeout(() => stop('CLI 探测超时。'), timeoutMs);
    signal.addEventListener('abort', cancel, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 64 * 1024) stop('CLI 探测输出超出限制。');
      else output.push(chunk);
    });
    child.once('error', () => stop('无法启动本机 CLI。'));
    child.once('close', (code) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      void Promise.resolve(cleanup).then(() => {
        if (stopped) reject(stopped);
        else if (code !== 0) reject(new Error('CLI 探测未成功退出。'));
        else resolve(Buffer.concat(output).toString('utf8'));
      });
    });
  });
}

export function createAgyRunner(executable = findGeminiCommand()): CreativeRunner {
  return {
    async run() {
      throw new Error('当前 agycli 没有已确认的无生成模式。');
    },
    async probe(cwd, signal) {
      const version = (await runLocalProbe(executable, ['--version'], cwd, signal)).trim();
      if (!/^v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/u.test(version))
        throw new Error('未能确认本机 agycli 版本。');
      return { version, mode: 'probe-only' };
    },
  };
}
