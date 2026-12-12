import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ColabCliService } from '../colab/colab-cli-service';
import { localCheckpoints, TelaRuntimeManager } from './tela-runtime-manager';
import { TELA_CHECKPOINTS, TELA_INT8_CHECKPOINTS } from './tela-model-specs';

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'hairuibo-tela-runtime-'));
  const connectMirror = vi.fn();
  const colab = new ColabCliService({ userDataDir: dir, connectMirror, onStateChanged() {} });
  const runtime = new TelaRuntimeManager(dir, colab, vi.fn());
  const ready = () =>
    new Response(
      JSON.stringify({
        status: 'ok',
        version: '0.5.1',
        gpu: 'NVIDIA L4',
        vram_free_mb: 12000,
        vram_total_mb: 24000,
      }),
    );
  const close = async () => {
    runtime.dispose();
    colab.dispose();
    vi.unstubAllGlobals();
    await rm(dir, { recursive: true, force: true });
  };
  return { runtime, colab, ready, connectMirror, close };
}

describe('Tela runtime control', () => {
  it('distinguishes the two model families and ignores empty downloads', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tela-library-'));
    const models = join(root, 'diffusion_models');
    try {
      await mkdir(models);
      await writeFile(join(models, TELA_INT8_CHECKPOINTS.ref2va), 'model');
      await writeFile(join(models, TELA_INT8_CHECKPOINTS.fl2va), '');
      expect(await localCheckpoints(root)).toEqual({ fl2va: null, ref2va: TELA_INT8_CHECKPOINTS.ref2va });
      await writeFile(join(models, TELA_CHECKPOINTS.fl2va), 'model');
      expect((await localCheckpoints(root)).fl2va).toBe(TELA_CHECKPOINTS.fl2va);
      await writeFile(join(models, TELA_INT8_CHECKPOINTS.fl2va), 'model');
      expect((await localCheckpoints(root)).fl2va).toBe(TELA_INT8_CHECKPOINTS.fl2va);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it.each(['diffusion_models', 'loras', 'text_encoders', 'vae'])('normalizes a selected %s folder to the model library root', async (folder) => {
    const { runtime, close } = await fixture();
    const models = join(tmpdir(), 'example-tela-models');
    try {
      const saved = await runtime.saveConfig({
        ...runtime.state().config, backend: 'LOCAL', localModelsDir: join(models, folder),
      });
      expect(saved.config.localModelsDir).toBe(models);
    } finally {
      await close();
    }
  });
  it('waits for the preparation lock and then reuses the healthy remote runtime', async () => {
    const { runtime, colab, ready, close } = await fixture();
    try {
      vi.stubGlobal('fetch', vi.fn(ready));
      let releasePrep: () => void = () => undefined;
      const prepWait = new Promise<void>((resolve) => {
        releasePrep = resolve;
      });
      const operation = vi
        .spyOn(colab, 'runTelaColabOperation')
        .mockImplementation(async (options) => {
          if (!options.openTunnelOnPort) {
            await prepWait;
            return {
              sessionName: options.sessionName,
              sessionEndpoint: 'test',
              mappedUrl: null,
              output:
                'HAIRUIBO_TELA_REPO_JSON=[{"key":"tela","relativePath":"releases/test","sizeGbHint":0.6,"inDriveOrSource":true,"inLocalRuntime":false}]',
            };
          }
          return {
            sessionName: options.sessionName,
            sessionEndpoint: 'test',
            output: 'HAIRUIBO_TELA_DOCTOR_JSON={"gpu":{"cc":89,"name":"NVIDIA L4"}}',
            mappedUrl: 'http://127.0.0.1:18765',
          };
        });
      const preparing = runtime.prepareDriveRepo('ref2va');
      await vi.waitFor(() => expect(operation).toHaveBeenCalledTimes(1));
      const signal = AbortSignal.timeout(5_000);
      const powering = runtime.ensureReady('ref2va', signal);
      expect(operation).toHaveBeenCalledTimes(1);
      releasePrep();
      await preparing;
      const connection = {
        endpoint: 'http://127.0.0.1:18765',
        checkpoint: 'minimax-h3-ref2va-int4.safetensors',
      };
      await expect(powering).resolves.toMatchObject(connection);
      await expect(runtime.ensureReady('ref2va', signal)).resolves.toMatchObject(connection);
      expect(operation).toHaveBeenCalledTimes(2);
      expect(runtime.state()).toMatchObject({
        stage: 'READY',
        activeFamily: 'ref2va',
        smArch: 'sm_89',
        vramUsedMb: 12000,
      });
    } finally {
      await close();
    }
  });

  it('won’t create a new Colab instance to resume a submitted job', async () => {
    const { colab, connectMirror, close } = await fixture();
    try {
      colab['environment'] = { ...colab['environment'], checked: true, cliInstalled: true };
      colab['cliInvocation'] = { command: 'colab', prefixArgs: [], displayPath: 'colab' };
      const commands: string[] = [];
      colab['runColabCli'] = async (args) => {
        const command = args.join(' ');
        commands.push(command);
        const stdout = command === 'whoami' ? 'Auth provider: oauth2' : 'No active sessions found';
        return { stdout, combined: stdout, stderr: '', code: 0, timedOut: false };
      };
      await expect(
        colab.runTelaColabOperation({
          gpu: 'L4',
          sessionName: 'hairuibo-tela',
          mountDrive: false,
          remoteScript: 'raise RuntimeError("unexpected")',
          timeoutMs: 5000,
          reuseOnly: true,
        }),
      ).rejects.toThrow('原 Colab 实例已经停止');
      expect(commands).toEqual(['whoami', 'sessions']);
      expect(connectMirror).not.toHaveBeenCalled();
      expect(colab.view().busy).toBe(false);
    } finally {
      await close();
    }
  });

  it('refuses to share a Tela runtime with the ComfyUI Colab session', async () => {
    const { colab, close } = await fixture();
    try {
      await expect(
        colab.runTelaColabOperation({
          gpu: 'L4',
          sessionName: colab.view().config.sessionName,
          mountDrive: false,
          remoteScript: 'raise RuntimeError("unexpected")',
          timeoutMs: 5000,
        }),
      ).rejects.toThrow('不能使用 ComfyUI 实例');
      expect(colab.view().busy).toBe(false);
    } finally {
      await close();
    }
  });
});

it('skips interactive Drive mount when the reused L4 already has MyDrive', async () => {
  const { colab, close } = await fixture();
  try {
    colab['environment'] = { ...colab['environment'], checked: true, cliInstalled: true };
    colab['cliInvocation'] = { command: 'colab', prefixArgs: [], displayPath: 'colab' };
    const calls: string[] = [];
    colab['runColabCli'] = async (args, options) => {
      const command = args[0] ?? '';
      calls.push(command);
      const stdout =
        command === 'whoami'
          ? 'Auth provider: oauth2'
          : command === 'sessions'
            ? '[hairuibo-tela] gpu-test-endpoint | Hardware: L4 | Variant: GPU'
            : options?.stdinText?.includes('HAIRUIBO_DRIVE_MOUNTED')
              ? 'HAIRUIBO_DRIVE_MOUNTED'
              : command === 'usage'
                ? 'Current balance: 10 compute units'
                : 'TELA_READY';
      return { stdout, combined: stdout, stderr: '', code: 0, timedOut: false };
    };
    await expect(
      colab.runTelaColabOperation({
        gpu: 'L4',
        sessionName: 'hairuibo-tela',
        mountDrive: true,
        remoteScript: 'print("TELA_READY")',
        timeoutMs: 5000,
      }),
    ).resolves.toMatchObject({ output: 'TELA_READY' });
    expect(calls).toEqual(['whoami', 'sessions', 'exec', 'exec', 'usage']);
  } finally {
    await close();
  }
});
