import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ColabStateView } from '@hairuibo/ipc-contracts';
import { COLAB_BILLING_URL, ColabCliService, normalizeSshPubKey } from './colab-cli-service';
import { getPresetModelSpecs } from './colab-models';

function readyModelOutput(): string {
  return 'HAIRUIBO_MODELS_JSON=' + JSON.stringify({
    preset: 'minimax_h3_turbo', localModelsDir: '/content/local-models',
    files: getPresetModelSpecs('minimax_h3_turbo').map((spec) => ({
      ...spec, inDrive: true, driveBytes: 1000, inLocalSsd: true, localBytes: 1000, synced: true,
    })), readyForVideo: true,
  }) + '\n';
}

function videoNodeCatalog(): Record<string, unknown> {
  const names = ['MiniMaxH3ImageToVideo', 'UNETLoader', 'CLIPLoader', 'VAELoader',
    'RandomNoise', 'BasicGuider', 'KSamplerSelect', 'BasicScheduler', 'SamplerCustomAdvanced',
    'VAEDecode', 'VAEDecodeAudio', 'CreateVideo', 'SaveVideo', 'LoraLoaderModelOnly'];
  const catalog: Record<string, unknown> = Object.fromEntries(names.map((name) => [name, {}]));
  for (const [node, field, category] of [
    ['UNETLoader', 'unet_name', 'diffusion_models'], ['CLIPLoader', 'clip_name', 'text_encoders'],
    ['VAELoader', 'vae_name', 'vae'], ['LoraLoaderModelOnly', 'lora_name', 'loras'],
  ] as const) {
    catalog[node] = { input: { required: { [field]: [getPresetModelSpecs('minimax_h3_turbo')
      .filter((spec) => spec.category === category).map((spec) => spec.filename)] } } };
  }
  return catalog;
}

class FakeProcess extends EventEmitter {
  pid = 4242;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdin: Writable;
  killed = false;

  constructor(private readonly onStdinDone?: (data: string) => void) {
    super();
    let buf = '';
    this.stdin = new Writable({
      write(chunk, _encoding, callback) {
        buf += chunk.toString();
        callback();
      },
      final: (callback) => {
        onStdinDone?.(buf);
        callback();
      },
    });
    const origWrite = this.stdin.write.bind(this.stdin);
    this.stdin.write = ((chunk: unknown, ...rest: unknown[]) => {
      const ok = (origWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
      if (typeof chunk === 'string' && chunk.includes('\n') && this.onStdinDone) {
        this.onStdinDone(chunk);
      }
      return ok;
    }) as typeof this.stdin.write;
  }

  kill(): boolean {
    this.killed = true;
    queueMicrotask(() => this.emit('close', 1));
    return true;
  }
  unref(): void {
    // noop
  }
}

let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'hairuibo-colab-test-'));
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe('ColabCliService', () => {
  it('forwards per-request model download and sync choices', async () => {
    const svc = new ColabCliService({
      userDataDir: tempDir, connectMirror: vi.fn(), onStateChanged: vi.fn(),
    });
    const prepare = vi.spyOn(svc, 'prepareModels').mockResolvedValue(svc.view());
    await svc.handle({ op: 'PREPARE_MODELS', sessionName: 'chosen', downloadMissing: false, syncToLocal: false });
    expect(prepare).toHaveBeenCalledWith('chosen', { downloadMissing: false, syncToLocal: false });
    svc.dispose();
  });

  it('installs google-colab-cli via Python pip when missing, then detects it on refresh', async () => {
    let installed = false;
    const states: ColabStateView[] = [];
    const spawnCalls: Array<{ cmd: string; args: string[] }> = [];

    const spawnProcess = vi.fn((command: string, args: readonly string[] = []) => {
      spawnCalls.push({ cmd: command, args: [...args] });
      const proc = new FakeProcess();
      queueMicrotask(() => {
        if (command === 'where.exe') {
          const name = args[0];
          if (name === 'python') proc.stdout.emit('data', 'C:\\Python312\\python.exe\n');
          else if (name === 'colab' && installed) {
            proc.stdout.emit('data', 'C:\\Python312\\Scripts\\colab.exe\n');
          } else if (name === 'ssh')
            proc.stdout.emit('data', 'C:\\Windows\\System32\\OpenSSH\\ssh.exe\n');
          else if (name === 'ssh-keygen') {
            proc.stdout.emit('data', 'C:\\Windows\\System32\\OpenSSH\\ssh-keygen.exe\n');
          } else {
            proc.emit('close', 1);
            return;
          }
          proc.emit('close', 0);
          return;
        }
        if (command === 'C:\\Python312\\python.exe' && args[0] === '--version') {
          proc.stdout.emit('data', 'Python 3.12.4\n');
          proc.emit('close', 0);
          return;
        }
        if (command === 'C:\\Python312\\python.exe' && args[1] === 'pip') {
          installed = true;
          proc.stdout.emit('data', 'Successfully installed google-colab-cli-0.8.0\n');
          proc.emit('close', 0);
          return;
        }
        if (command === 'C:\\Python312\\Scripts\\colab.exe' && args.includes('version')) {
          proc.stdout.emit('data', 'Version: 0.8.0\n');
          proc.emit('close', 0);
          return;
        }
        if (command === 'C:\\Python312\\Scripts\\colab.exe' && args.includes('whoami')) {
          proc.stderr.emit('data', 'EOFError: EOF when reading a line\n');
          proc.emit('close', 1);
          return;
        }
        proc.emit('close', 1);
      });
      return proc as unknown as ChildProcess;
    });

    const svc = new ColabCliService({
      userDataDir: tempDir,
      platform: 'win32',
      pollIntervalMs: 5,
      connectMirror: vi.fn(),
      onStateChanged: (view) => states.push(view),
      openExternal: vi.fn(async () => undefined),
      spawnProcess: spawnProcess as never,
      pathExists: () => false,
    });

    const snapshot = await svc.handle({ op: 'GET_STATE' });
    expect(snapshot.environment.checked).toBe(false);
    expect(spawnProcess).not.toHaveBeenCalled();
    const initial = await svc.handle({ op: 'REFRESH' });
    expect(initial.environment.pythonPath).toBe('C:\\Python312\\python.exe');
    expect(initial.environment.cliInstalled).toBe(false);

    const afterInstall = await svc.handle({ op: 'INSTALL_CLI' });
    expect(afterInstall.environment.cliInstalled).toBe(true);
    expect(afterInstall.environment.cliVersion).toBe('0.8.0');
    expect(afterInstall.auth.loggedIn).toBe(false);
    expect(
      spawnCalls.some(
        (c) =>
          c.cmd === 'C:\\Python312\\python.exe' &&
          c.args.join(' ') === '-m pip install --upgrade google-colab-cli',
      ),
    ).toBe(true);
    svc.dispose();
  });

  it('handles interactive OAuth2 login, fetches usage/sessions, opens billing, and logs out', async () => {
    let loggedIn = false;
    const openedUrls: string[] = [];
    let stdinSubmitted = '';

    const spawnProcess = vi.fn(
      (
        command: string,
        args: readonly string[] = [],
        options?: { readonly stdio?: readonly unknown[] },
      ) => {
        const proc = new FakeProcess((input) => {
          if (args.includes('whoami') && input.trim() === '4/my-auth-code') {
            stdinSubmitted = input.trim();
            loggedIn = true;
            proc.stdout.emit(
              'data',
              'Auth provider: oauth2\nEmail:         creator@gmail.com\nExpires in:    59m\n',
            );
            proc.emit('close', 0);
          }
        });

        queueMicrotask(() => {
          if (command === 'where.exe') {
            const name = args[0];
            const hit: Record<string, string> = {
              python: 'C:\\Py\\python.exe',
              colab: 'C:\\Py\\colab.exe',
              ssh: 'C:\\OpenSSH\\ssh.exe',
              'ssh-keygen': 'C:\\OpenSSH\\ssh-keygen.exe',
            };
            if (name && hit[name]) {
              proc.stdout.emit('data', `${hit[name]}\n`);
              proc.emit('close', 0);
            } else {
              proc.emit('close', 1);
            }
            return;
          }
          if (command === 'C:\\Py\\python.exe' && args[0] === '--version') {
            proc.stdout.emit('data', 'Python 3.12.1\n');
            proc.emit('close', 0);
            return;
          }
          if (command === 'C:\\Py\\python.exe' && args[0] === '-c') {
            expect(args[1]).toContain('keyring.delete_password("google-colab-cli", "oauth_token")');
            loggedIn = false;
            proc.emit('close', 0);
            return;
          }
          if (args.includes('version')) {
            proc.stdout.emit('data', 'Version: 0.8.0\n');
            proc.emit('close', 0);
            return;
          }
          if (args.includes('whoami')) {
            if (loggedIn) {
              proc.stdout.emit(
                'data',
                'Auth provider: oauth2\nEmail:         creator@gmail.com\nExpires in:    59m\n',
              );
              proc.emit('close', 0);
            } else if (options?.stdio?.[0] === 'ignore') {
              proc.stderr.emit(
                'data',
                'To authorize colab-cli, visit:\n\n  https://accounts.google.com/o/oauth2/auth?client_id=test\n\nEOFError: EOF when reading a line\n',
              );
              proc.emit('close', 1);
            } else {
              // Wait for user submitting auth code via stdin after emitting OAuth URL.
              proc.stderr.emit(
                'data',
                'To authorize colab-cli, visit:\n\n  https://accounts.google.com/o/oauth2/auth?client_id=test\n\nEnter the authorization code: ',
              );
            }
            return;
          }
          if (args.includes('usage')) {
            proc.stdout.emit(
              'data',
              'Current balance: 88.25 compute units\nUsage rate: 1.96/hr\nActive assignments: 1\n',
            );
            proc.emit('close', 0);
            return;
          }
          if (args.includes('sessions')) {
            proc.stdout.emit(
              'data',
              '[hairuibo-comfy] m-s-live | Hardware: L4 | Shape: Standard | Variant: GPU\n',
            );
            proc.emit('close', 0);
            return;
          }
          proc.emit('close', 0);
        });
        return proc as unknown as ChildProcess;
      },
    );

    const svc = new ColabCliService({
      userDataDir: tempDir,
      platform: 'win32',
      pollIntervalMs: 5,
      connectMirror: vi.fn(),
      onStateChanged: vi.fn(),
      openExternal: vi.fn(async (url) => {
        openedUrls.push(url);
      }),
      spawnProcess: spawnProcess as never,
      pathExists: () => false,
    });

    await svc.handle({ op: 'REFRESH' });
    const waitLogin = await svc.handle({ op: 'START_LOGIN' });
    expect(waitLogin.auth.awaitingCode).toBe(true);
    expect(waitLogin.auth.authUrl).toBe('https://accounts.google.com/o/oauth2/auth?client_id=test');
    expect(openedUrls).toContain('https://accounts.google.com/o/oauth2/auth?client_id=test');

    const signedIn = await svc.handle({ op: 'SUBMIT_AUTH_CODE', code: '4/my-auth-code' });
    expect(stdinSubmitted).toBe('4/my-auth-code');
    expect(signedIn.auth.loggedIn).toBe(true);
    expect(signedIn.auth.email).toBe('creator@gmail.com');
    expect(signedIn.usage).toMatchObject({
      balance: 88.25,
      usageRatePerHour: 1.96,
      activeAssignments: 1,
    });
    expect(signedIn.sessions).toHaveLength(1);

    await svc.handle({ op: 'OPEN_BILLING' });
    expect(openedUrls).toContain(COLAB_BILLING_URL);

    const loggedOut = await svc.handle({ op: 'LOGOUT' });
    expect(loggedOut.auth.loggedIn).toBe(false);
    expect(loggedOut.sessions).toEqual([]);
    expect(loggedOut.usage.balance).toBeNull();
    svc.dispose();
  });

  it.each(['ready', 'missing-models', 'missing-nodes', 'drive-failed'])('prepares A100 video environment and verifies readiness: %s', async (scenario) => {
    const mirrorCalls: string[] = [];
    const openedUrls: string[] = [];
    const commandsRun: Array<{ cmd: string; args: string[]; stdin?: string }> = [];
    let activeSessions: string[] = [];
    let sshAttempts = 0;
    let driveAttempts = 0;
    let activeTunnelProc: FakeProcess | null = null;

    const spawnProcess = vi.fn((command: string, args: readonly string[] = []) => {
      const callRecord: { cmd: string; args: string[]; stdin?: string } = {
        cmd: command,
        args: [...args],
      };
      commandsRun.push(callRecord);

      const proc = new FakeProcess((input) => {
        callRecord.stdin = input;
        if (args.includes('drivemount') && input.includes('\n')) {
          if (scenario === 'drive-failed') {
            proc.stdout.emit('data', '[colab] Credentials propagated. Resuming mount...\n');
            proc.stderr.emit('data', 'ValueError: mount failed\n');
          } else {
            proc.stdout.emit('data', 'Mounted at /content/drive\n');
          }
          proc.emit('close', 0);
        } else if (args.includes('exec')) {
          if (input.includes('HAIRUIBO_MODELS_SYNC_OK')) {
            proc.stdout.emit('data', scenario === 'missing-models' ? readyModelOutput().replace('\"readyForVideo\":true', '\"readyForVideo\":false') : readyModelOutput());
            proc.emit('close', 0);
            return;
          }
          expect(input).toContain('COMFYUI_READY');
          proc.stdout.emit('data', '[hairuibo-colab] COMFYUI_READY port=8188\n');
          proc.emit('close', 0);
        }
      });

      queueMicrotask(() => {
        if (command === 'where.exe') {
          const hit: Record<string, string> = {
            python: 'C:\\Py\\python.exe',
            colab: 'C:\\Py\\colab.exe',
            ssh: 'C:\\OpenSSH\\ssh.exe',
            'ssh-keygen': 'C:\\OpenSSH\\ssh-keygen.exe',
          };
          const name = args[0] ?? '';
          if (hit[name]) {
            proc.stdout.emit('data', `${hit[name]}\n`);
            proc.emit('close', 0);
          } else {
            proc.emit('close', 1);
          }
          return;
        }
        if (command === 'C:\\Py\\python.exe' && args[0] === '--version') {
          proc.stdout.emit('data', 'Python 3.12.2\n');
          proc.emit('close', 0);
          return;
        }
        if (command === 'taskkill') {
          proc.emit('close', 0);
          return;
        }
        if (args.includes('version')) {
          proc.stdout.emit('data', 'Version: 0.8.0\n');
          proc.emit('close', 0);
          return;
        }
        if (args.includes('whoami')) {
          proc.stdout.emit('data', 'Auth provider: oauth2\nEmail: u@gmail.com\nExpires in: 55m\n');
          proc.emit('close', 0);
          return;
        }
        if (args.includes('usage')) {
          proc.stdout.emit(
            'data',
            'Current balance: 50.00 compute units\nUsage rate: 5.37/hr\nActive assignments: 1\n',
          );
          proc.emit('close', 0);
          return;
        }
        if (args.includes('sessions')) {
          proc.stdout.emit(
            'data',
            activeSessions.length
              ? activeSessions.join('\n')
              : '[colab] No active sessions found on server.\n',
          );
          proc.emit('close', 0);
          return;
        }
        if (args.includes('new')) {
          activeSessions = [
            '[hairuibo-comfy] m-s-gpu1 | Hardware: A100 | Shape: High-RAM | Variant: GPU',
          ];
          proc.stdout.emit('data', '[colab] Session READY.\n');
          proc.emit('close', 0);
          return;
        }
        if (args.includes('drivemount')) {
          driveAttempts += 1;
          if (driveAttempts === 1) {
            proc.stderr.emit('data', 'RuntimeError: Connection was lost.\n');
            proc.emit('close', 1);
            return;
          }
          proc.stdout.emit(
            'data',
            '[colab] REQUIRED: Google Drive Authorization needed.\nPlease visit:\n\nhttps://accounts.google.com/o/oauth2/auth?drive=1\n\nPress Enter after you have granted access... ',
          );
          return;
        }
        if (command === 'C:\\OpenSSH\\ssh-keygen.exe' || command === 'icacls') {
          proc.emit('close', 0);
          return;
        }
        if (command === 'C:\\OpenSSH\\ssh.exe') {
          sshAttempts += 1;
          if (sshAttempts === 1) {
            proc.stderr.emit('data', '[colab] Already-active SSH session (HTTP 429)\n');
            proc.emit('close', 255);
          } else {
            // Stay alive as persistent forward tunnel until stopped/disposed
            activeTunnelProc = proc;
          }
          return;
        }
        if (args.includes('url')) {
          proc.stdout.emit(
            'data',
            'https://colab.research.google.com/notebooks/empty.ipynb?dbu=1\n',
          );
          proc.emit('close', 0);
          return;
        }
        if (args.includes('stop')) {
          activeSessions = [];
          proc.emit('close', 0);
          return;
        }
        proc.emit('close', 0);
      });
      return proc as unknown as ChildProcess;
    });

    const fetcher = vi.fn(async (url: string | URL | Request) => {
      if (!activeTunnelProc) throw new Error('ECONNREFUSED');
      if (String(url).includes('object_info')) return new Response(JSON.stringify(scenario === 'missing-nodes' ? {} : videoNodeCatalog()));
      return new Response('{"system":{}}', { status: 200 });
    });

    const svc = new ColabCliService({
      userDataDir: tempDir,
      platform: 'win32',
      pollIntervalMs: 5,
      connectMirror: (url) => mirrorCalls.push(url),
      onStateChanged: vi.fn(),
      openExternal: vi.fn(async (url) => {
        openedUrls.push(url);
      }),
      spawnProcess: spawnProcess as never,
      fetcher,
      findFreePort: async () => 18188,
      pathExists: () => false,
    });

    await svc.handle({ op: 'REFRESH' });
    await svc.handle({
      op: 'SAVE_CONFIG',
      config: { gpu: 'A100', highMem: true, mountDrive: true },
    });

    const launchPromise = svc.handle({ op: 'LAUNCH_AND_CONNECT' });
    void launchPromise.catch(() => undefined);
    await vi.waitFor(() => {
      expect(svc.view().stage).toBe('WAITING_DRIVE_AUTH');
    });
    await svc.handle({ op: 'OPEN_AUTH_URL' });
    expect(openedUrls).toContain('https://accounts.google.com/o/oauth2/auth?drive=1');

    await svc.handle({ op: 'CONTINUE_DRIVE_AUTH' });
    if (scenario === 'drive-failed') {
      await expect(launchPromise).rejects.toThrow('Google Drive 挂载未成功');
      expect(commandsRun.some((command) => command.args.includes('exec'))).toBe(false);
      expect(mirrorCalls).toEqual([]);
      svc.dispose();
      return;
    }
    if (scenario !== 'ready') {
      await expect(launchPromise).rejects.toThrow(scenario === 'missing-models' ? '模型尚未准备完整' : '节点');
      expect(mirrorCalls).toEqual([]);
      expect(svc.view().tunnel.active).toBe(false);
      svc.dispose();
      return;
    }
    const doneState = await launchPromise;

    expect(doneState.stage).toBe('CONNECTED');
    expect(doneState.tunnel).toEqual({
      active: true,
      sessionName: 'hairuibo-comfy',
      localPort: 18188,
      remotePort: 8188,
      mappedUrl: 'http://127.0.0.1:18188',
    });
    expect(mirrorCalls).toEqual(['http://127.0.0.1:18188']);
    expect(doneState.models?.readyForVideo).toBe(true);
    const scripts = commandsRun.filter((c) => c.args.includes('exec')).map((c) => c.stdin ?? '');
    expect(scripts[0]).toContain('HAIRUIBO_MODELS_SYNC_OK');
    expect(scripts[1]).toContain('COMFYUI_READY');
    expect(sshAttempts).toBe(2);
    expect(driveAttempts).toBe(2);
    const secondSsh = commandsRun.filter((c) => c.cmd === 'C:\\OpenSSH\\ssh.exe')[1];
    expect(secondSsh?.args.join(' ')).not.toContain('--force');
    expect(existsSync(join(tempDir, 'colab', 'config.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(tempDir, 'colab', 'config.json'), 'utf8'))).toMatchObject({
      gpu: 'A100',
      highMem: true,
    });

    await svc.handle({ op: 'OPEN_COLAB_URL', sessionName: 'hairuibo-comfy' });
    expect(openedUrls).toContain('https://colab.research.google.com/notebooks/empty.ipynb?dbu=1');

    const stopped = await svc.handle({ op: 'STOP_SESSION', sessionName: 'hairuibo-comfy' });
    expect(stopped.tunnel.active).toBe(false);
    expect(activeTunnelProc).not.toBeNull();
    svc.dispose();
  });

  it('reuses existing sessions and omits invalid --high-mem/--gpu flags for L4 and CPU', async () => {
    const newCalls: string[][] = [];
    let sessionsOutput = '[colab] No active sessions found on server.\n';

    const spawnProcess = vi.fn((command: string, args: readonly string[] = []) => {
      const proc = new FakeProcess((input) => {
        if (args.includes('exec') || (args.includes('ssh') && args.includes('-u'))) {
          expect(input).toContain('PORT = int(CFG["remotePort"])');
          proc.stdout.emit('data', '[hairuibo-colab] COMFYUI_ALREADY_RUNNING port=8188\n');
          proc.emit('close', 0);
        }
      });
      queueMicrotask(() => {
        if (command === 'where.exe') {
          const hit: Record<string, string> = {
            python: 'C:\\Py\\python.exe',
            colab: 'C:\\Py\\colab.exe',
            ssh: 'C:\\OpenSSH\\ssh.exe',
            'ssh-keygen': 'C:\\OpenSSH\\ssh-keygen.exe',
          };
          const name = args[0] ?? '';
          if (hit[name]) {
            proc.stdout.emit('data', `${hit[name]}\n`);
            proc.emit('close', 0);
          } else proc.emit('close', 1);
          return;
        }
        if (command === 'C:\\Py\\python.exe' && args[0] === '--version') {
          proc.stdout.emit('data', 'Python 3.12.2\n');
          proc.emit('close', 0);
          return;
        }
        if (command === 'taskkill') {
          proc.emit('close', 0);
          return;
        }
        if (args.includes('version')) {
          proc.stdout.emit('data', 'Version: 0.8.0\n');
          proc.emit('close', 0);
          return;
        }
        if (args.includes('whoami')) {
          proc.stdout.emit('data', 'Auth provider: oauth2\nEmail: u@gmail.com\nExpires in: 55m\n');
          proc.emit('close', 0);
          return;
        }
        if (args.includes('usage')) {
          proc.stdout.emit(
            'data',
            'Current balance: 10.00 compute units\nUsage rate: 0.00/hr\nActive assignments: 0\n',
          );
          proc.emit('close', 0);
          return;
        }
        if (args.includes('sessions')) {
          proc.stdout.emit('data', sessionsOutput);
          proc.emit('close', 0);
          return;
        }
        if (args.includes('new')) {
          newCalls.push([...args]);
          sessionsOutput = '[s-l4] m-s-l4 | Hardware: L4 | Shape: Standard | Variant: GPU\n';
          proc.emit('close', 0);
          return;
        }
        if (/(?:^|[\\/])ssh\.exe$/i.test(command)) return; // the selected mock tunnel stays running
        proc.emit('close', 0);
      });
      return proc as unknown as ChildProcess;
    });

    const svc = new ColabCliService({
      userDataDir: tempDir,
      platform: 'win32',
      pollIntervalMs: 5,
      connectMirror: vi.fn(),
      onStateChanged: vi.fn(),
      openExternal: vi.fn(async () => undefined),
      spawnProcess: spawnProcess as never,
      fetcher: vi.fn(async () => new Response('ok', { status: 200 })),
      findFreePort: async () => 18189,
      pathExists: () => true,
    });

    await svc.handle({ op: 'REFRESH' });
    await svc.handle({
      op: 'SAVE_CONFIG',
      config: { gpu: 'L4', highMem: true, mountDrive: false, sessionName: 's-l4', videoModelPreset: 'none' },
    });
    await svc.handle({ op: 'LAUNCH_AND_CONNECT' });
    expect(newCalls[0]).toEqual(['--auth', 'oauth2', 'new', '-s', 's-l4', '--gpu', 'L4']);

    // Second launch against same session reuses it instead of calling `colab new`
    await svc.handle({ op: 'LAUNCH_AND_CONNECT', sessionName: 's-l4' });
    expect(newCalls).toHaveLength(1);

    // CPU runtime omits both --gpu and --high-mem
    await svc.handle({
      op: 'SAVE_CONFIG',
      config: { gpu: 'CPU', highMem: true, mountDrive: false, sessionName: 's-cpu' },
    });
    await svc.handle({ op: 'LAUNCH_AND_CONNECT', sessionName: 's-cpu' });
    expect(newCalls[1]).toEqual(['--auth', 'oauth2', 'new', '-s', 's-cpu']);

    svc.dispose();
  });

  it('produces plain CAPACITY_BUSY guide, passes fast-retry env, and strips HTML on L4 503 failure', async () => {
    let newEnv: Record<string, string | undefined> | undefined;

    const spawnProcess = vi.fn(
      (
        command: string,
        args: readonly string[] = [],
        options?: { readonly env?: Record<string, string | undefined> },
      ) => {
        if (args.includes('new')) {
          newEnv = options?.env;
        }
        const proc = new FakeProcess();
        queueMicrotask(() => {
          if (command === 'where.exe') {
            const hit: Record<string, string> = {
              python: 'C:\\Py\\python.exe',
              colab: 'C:\\Py\\colab.exe',
              ssh: 'C:\\OpenSSH\\ssh.exe',
              'ssh-keygen': 'C:\\OpenSSH\\ssh-keygen.exe',
            };
            const name = args[0] ?? '';
            if (hit[name]) {
              proc.stdout.emit('data', `${hit[name]}\n`);
              proc.emit('close', 0);
            } else proc.emit('close', 1);
            return;
          }
          if (command === 'C:\\Py\\python.exe' && args[0] === '--version') {
            proc.stdout.emit('data', 'Python 3.12.2\n');
            proc.emit('close', 0);
            return;
          }
          if (args.includes('version')) {
            proc.stdout.emit('data', 'Version: 0.8.0\n');
            proc.emit('close', 0);
            return;
          }
          if (args.includes('whoami')) {
            proc.stdout.emit(
              'data',
              'Auth provider: oauth2\nEmail: u@gmail.com\nExpires in: 55m\n',
            );
            proc.emit('close', 0);
            return;
          }
          if (args.includes('usage')) {
            proc.stdout.emit(
              'data',
              'Current balance: 199.97 compute units\nUsage rate: 0.00/hr\nActive assignments: 0\n',
            );
            proc.emit('close', 0);
            return;
          }
          if (args.includes('sessions')) {
            proc.stdout.emit('data', '[colab] No active sessions found on server.\n');
            proc.emit('close', 0);
            return;
          }
          if (args.includes('new')) {
            proc.stderr.emit(
              'data',
              'WARNING - Assignment request failed; retrying in 5s\n<!DOCTYPE html><html lang=en><title>Error 503 (Service Unavailable)!!1</title><style>*{margin:0}</style></html>\n',
            );
            proc.emit('close', 1);
            return;
          }
          proc.emit('close', 0);
        });
        return proc as unknown as ChildProcess;
      },
    );

    const svc = new ColabCliService({
      userDataDir: tempDir,
      platform: 'win32',
      pollIntervalMs: 5,
      connectMirror: vi.fn(),
      onStateChanged: vi.fn(),
      openExternal: vi.fn(async () => undefined),
      spawnProcess: spawnProcess as never,
      pathExists: () => true,
    });

    await svc.handle({ op: 'REFRESH' });
    await svc.handle({ op: 'SAVE_CONFIG', config: { gpu: 'L4' } });

    await expect(svc.handle({ op: 'LAUNCH_AND_CONNECT' })).rejects.toThrow('这次没有租到 L4 显卡');

    expect(newEnv).toMatchObject({
      COLAB_CLI_ASSIGN_RETRIES: '2',
      COLAB_CLI_RETRY_BACKOFF: '5',
      COLAB_CLI_REQUEST_TIMEOUT: '35',
    });

    const view = svc.view();
    expect(view.errorGuide).toMatchObject({
      kind: 'CAPACITY_BUSY',
      suggestedGpu: 'T4',
      noChargeLikely: true,
    });
    expect(view.lastError).not.toMatch(/<!DOCTYPE|<html|<style/iu);
    expect(view.logs.some((entry) => /<!DOCTYPE|<html|<style/iu.test(entry.text))).toBe(false);
    expect(
      view.logs.some((entry) =>
        entry.text.includes('Google Colab 服务器繁忙，将在 5 秒后自动重试'),
      ),
    ).toBe(true);

    svc.dispose();
  });

  it('repairs GBK non-ASCII Windows comments in SSH .pub files and passes -C hairuibo-colab', () => {
    const pubPath = join(tempDir, 'id_ed25519.pub');
    const gbkComment = Buffer.from([0xd5, 0xc5, 0xba, 0xa3, 0xee, 0xa3]); // GBK bytes
    writeFileSync(
      pubPath,
      Buffer.concat([
        Buffer.from('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKeyData '),
        gbkComment,
        Buffer.from('\r\n'),
      ]),
    );
    expect(normalizeSshPubKey(pubPath)).toBe(true);
    expect(readFileSync(pubPath, 'utf8')).toBe(
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKeyData hairuibo-colab\n',
    );
    // Already clean ASCII comment stays untouched.
    expect(normalizeSshPubKey(pubPath)).toBe(false);
  });

  it('inspects, syncs models with ComfyUI hot-restart, downloads custom models, and retries transient WS drops', async () => {
    const execScripts: string[] = [];
    let firstSyncAttempt = true;
    const readySummary = 'HAIRUIBO_MODELS_JSON=' + JSON.stringify({
      preset: 'minimax_h3_turbo', driveModelsDir: '/content/drive/MyDrive/ComfyUI-Cloud/models',
      localModelsDir: '/content/local-models', driveFreeGb: 900, localFreeGb: 180,
      files: getPresetModelSpecs('minimax_h3_turbo').map((spec) => ({
        ...spec, inDrive: true, driveBytes: 20970000000, inLocalSsd: true,
        localBytes: 20970000000, synced: true,
      })), readyForVideo: true,
    }) + '\n';

    const spawnProcess = vi.fn((command: string, args: readonly string[] = []) => {
      const proc = new FakeProcess((input) => {
        if (args.includes('exec')) {
          execScripts.push(input);
          if (input.includes('collect_summary') && input.includes('HAIRUIBO_MODELS_SYNC_OK')) {
            if (firstSyncAttempt) {
              firstSyncAttempt = false;
              proc.stderr.emit('data', 'RuntimeError: Connection was lost.\n');
              proc.emit('close', 1);
              return;
            }
            proc.stdout.emit('data', 'HAIRUIBO_MODELS_CHANGED=1\n');
            proc.stdout.emit(
              'data',
              readySummary,
            );
            proc.stdout.emit('data', '[hairuibo-colab] HAIRUIBO_MODELS_SYNC_OK\n');
            proc.emit('close', 0);
            return;
          }
          if (input.includes('HAIRUIBO_CUSTOM_DOWNLOAD_OK')) {
            proc.stdout.emit('data', 'HAIRUIBO_MODELS_CHANGED=0\n');
            proc.stdout.emit(
              'data',
              readySummary,
            );
            proc.stdout.emit('data', '[hairuibo-colab] HAIRUIBO_CUSTOM_DOWNLOAD_OK\n');
            proc.emit('close', 0);
            return;
          }
          if (input.includes('PORT = int(CFG["remotePort"])')) {
            proc.stdout.emit('data', '[hairuibo-colab] COMFYUI_READY port=8188\n');
            proc.emit('close', 0);
            return;
          }
          proc.stdout.emit(
            'data',
            'HAIRUIBO_MODELS_JSON={"preset":"minimax_h3_turbo","driveModelsDir":"/content/drive/MyDrive/ComfyUI-Cloud/models","localModelsDir":"/content/local-models","driveFreeGb":900,"localFreeGb":190,"files":[{"category":"diffusion_models","filename":"minimax_h3_fl2va_pruned_int8_convrot.safetensors","sizeGbHint":19.53,"inDrive":true,"driveBytes":20970000000,"inLocalSsd":false,"localBytes":0,"synced":false}],"readyForVideo":false}\n',
          );
          proc.emit('close', 0);
        }
      });
      queueMicrotask(() => {
        if (command === 'where.exe') {
          const hit: Record<string, string> = {
            python: 'C:\\Py\\python.exe',
            colab: 'C:\\Py\\colab.exe',
            ssh: 'C:\\OpenSSH\\ssh.exe',
            'ssh-keygen': 'C:\\OpenSSH\\ssh-keygen.exe',
          };
          const name = args[0] ?? '';
          if (hit[name]) {
            proc.stdout.emit('data', `${hit[name]}\n`);
            proc.emit('close', 0);
          } else proc.emit('close', 1);
          return;
        }
        if (command === 'C:\\Py\\python.exe' && args[0] === '--version') {
          proc.stdout.emit('data', 'Python 3.12.2\n');
          proc.emit('close', 0);
          return;
        }
        if (args.includes('version')) {
          proc.stdout.emit('data', 'Version: 0.8.0\n');
          proc.emit('close', 0);
          return;
        }
        if (args.includes('whoami')) {
          proc.stdout.emit('data', 'Auth provider: oauth2\nEmail: u@gmail.com\nExpires in: 55m\n');
          proc.emit('close', 0);
          return;
        }
        if (args.includes('sessions')) {
          proc.stdout.emit(
            'data',
            '[hairuibo-comfy] m-s-l4 | Hardware: L4 | Shape: Standard | Variant: GPU\n',
          );
          proc.emit('close', 0);
          return;
        }
        if (args.includes('drivemount')) {
          proc.stdout.emit('data', 'Mounted at /content/drive\n');
          proc.emit('close', 0);
          return;
        }
        proc.emit('close', 0);
      });
      return proc as unknown as ChildProcess;
    });

    const svc = new ColabCliService({
      userDataDir: tempDir,
      platform: 'win32',
      pollIntervalMs: 5,
      connectMirror: vi.fn(),
      onStateChanged: vi.fn(),
      openExternal: vi.fn(async () => undefined),
      spawnProcess: spawnProcess as never,
      pathExists: () => true,
    });

    await svc.handle({ op: 'REFRESH' });

    const inspected = await svc.handle({ op: 'INSPECT_MODELS' });
    expect(inspected.models?.readyForVideo).toBe(false);
    expect(inspected.models?.files[0]?.inDrive).toBe(true);
    expect(inspected.models?.files[0]?.inLocalSsd).toBe(false);

    const prepared = await svc.handle({ op: 'PREPARE_MODELS' });
    expect(prepared.models?.readyForVideo).toBe(true);
    expect(firstSyncAttempt).toBe(false);
    await svc.handle({ op: 'SAVE_CONFIG', config: { localModelsDir: '/content/other-models' } });
    expect(svc.view().models).toBeNull();
    await svc.handle({ op: 'SAVE_CONFIG', config: { localModelsDir: '/content/local-models' } });
    // Restart ComfyUI with forceRestart triggered because HAIRUIBO_MODELS_CHANGED=1
    expect(
      execScripts.some((s) => s.includes('forceRestart') && s.includes('PORT = int(CFG')),
    ).toBe(true);

    const downloaded = await svc.handle({
      op: 'DOWNLOAD_CUSTOM_MODEL',
      repoId: 'Comfy-Org/MiniMax-H3',
      remoteFile: 'loras/extra.safetensors',
      category: 'loras',
    });
    expect(downloaded.models?.readyForVideo).toBe(true);
    svc.dispose();
  });
});
