import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  analyzeColabCliError,
  buildPosixProxyCommand,
  buildRemoteComfyBootstrapScript,
  buildWindowsProxyCommand,
  explainColabCliError,
  extractColabAttachUrl,
  extractDriveAuthUrl,
  extractOAuthUrl,
  isDriveAuthPrompt,
  parseColabRequest,
  parseColabVersion,
  parseSessionsOutput,
  parseUsageOutput,
  parseWhoamiOutput,
  quotePosixArg,
  quoteWindowsArg,
  sanitizeCliLogLine,
  sanitizeSessionName,
} from './colab-parsers';

describe('colab-parsers', () => {
  it('parses CLI version with optional ANSI escapes', () => {
    expect(parseColabVersion('\x1b[32mVersion: 0.8.0\x1b[0m\n')).toBe('0.8.0');
    expect(parseColabVersion('google-colab-cli 0.8.1')).toBe('0.8.1');
    expect(parseColabVersion('')).toBeNull();
  });

  it('parses whoami output and handles missing email placeholders', () => {
    expect(
      parseWhoamiOutput(
        [
          'Auth provider: oauth2',
          'Email:         alice@example.com',
          'Audience:      764086051850',
          'Expires in:    58m',
        ].join('\n'),
      ),
    ).toEqual({ authMode: 'oauth2', email: 'alice@example.com', expiresIn: '58m' });

    expect(
      parseWhoamiOutput(
        [
          'Auth provider: adc',
          'Email:         <unavailable: token has no userinfo.email scope>',
          'Expires in:    <unknown>',
        ].join('\n'),
      ),
    ).toEqual({ authMode: 'adc', email: null, expiresIn: null });

    expect(parseWhoamiOutput('not authenticated')).toBeNull();
  });

  it('extracts OAuth2 and Drive authorization URLs safely', () => {
    const oauthBanner = [
      'To authorize colab-cli, visit this URL in any browser:',
      '',
      '  https://accounts.google.com/o/oauth2/auth?client_id=123&redirect_uri=https%3A%2F%2Fsdk.cloud.google.com%2Fapplicationdefaultauthcode.html.',
      '',
      'Enter the authorization code:',
    ].join('\n');
    expect(extractOAuthUrl(oauthBanner)).toBe(
      'https://accounts.google.com/o/oauth2/auth?client_id=123&redirect_uri=https%3A%2F%2Fsdk.cloud.google.com%2Fapplicationdefaultauthcode.html',
    );

    const drivePrompt = [
      '[colab] REQUIRED: Google Drive Authorization needed.',
      'Please visit:',
      '',
      'https://colab.research.google.com/tun/m/auth?state=abc',
      '',
      'Press Enter after you have granted access... ',
    ].join('\n');
    expect(isDriveAuthPrompt(drivePrompt)).toBe(true);
    expect(extractDriveAuthUrl(drivePrompt)).toBe(
      'https://colab.research.google.com/tun/m/auth?state=abc',
    );
  });

  it('parses compute unit balance and active sessions output', () => {
    expect(
      parseUsageOutput(
        'Current balance: 142.75 compute units\nUsage rate: 1.96/hr\nActive assignments: 2\n',
      ),
    ).toEqual({
      balance: 142.75,
      usageRatePerHour: 1.96,
      activeAssignments: 2,
    });
    expect(parseUsageOutput('something unrelated')).toBeNull();

    expect(parseSessionsOutput('[colab] No active sessions found on server.\n')).toEqual([]);
    expect(
      parseSessionsOutput(
        [
          '[colab] Syncing sessions...',
          '[hairuibo-comfy] m-s-abc123 | Hardware: T4 | Shape: High-RAM | Variant: GPU',
          '[?] m-s-web999 | Hardware: A100 | Shape: Standard | Variant: GPU',
        ].join('\n'),
      ),
    ).toEqual([
      {
        name: 'hairuibo-comfy',
        endpoint: 'm-s-abc123',
        hardware: 'T4',
        shape: 'High-RAM',
        variant: 'GPU',
        orphaned: false,
      },
      {
        name: '?',
        endpoint: 'm-s-web999',
        hardware: 'A100',
        shape: 'Standard',
        variant: 'GPU',
        orphaned: true,
      },
    ]);
  });

  it('extracts attach URL and sanitizes session names', () => {
    expect(
      extractColabAttachUrl(
        'https://colab.research.google.com/notebooks/empty.ipynb?dbu=%2Ftun%2Fm%2Fx#datalabBackendUrl=y\n',
      ),
    ).toBe(
      'https://colab.research.google.com/notebooks/empty.ipynb?dbu=%2Ftun%2Fm%2Fx#datalabBackendUrl=y',
    );
    expect(sanitizeSessionName('  my comfy!@# session  ')).toBe('my-comfy-session');
    expect(sanitizeSessionName('???')).toBe('hairuibo-comfy');
  });

  it('quotes Windows ProxyCommand arguments safely', () => {
    expect(quoteWindowsArg('simple')).toBe('simple');
    expect(quoteWindowsArg('C:\\Program Files\\Python 312\\python.exe')).toBe(
      '"C:\\Program Files\\Python 312\\python.exe"',
    );
    expect(
      buildWindowsProxyCommand(
        'C:\\Program Files\\Python\\python.exe',
        ['-m', 'colab_cli.cli'],
        ['--auth', 'oauth2', 'ssh', '--proxy-mode', '-s', 'hairuibo-comfy'],
      ),
    ).toBe(
      '"C:\\Program Files\\Python\\python.exe" -m colab_cli.cli --auth oauth2 ssh --proxy-mode -s hairuibo-comfy',
    );
  });

  it.runIf(process.platform === 'win32')('preserves proxy bytes for a Windows user path with punctuation', () => {
    const dir = mkdtempSync(join(tmpdir(), "studio & team's! "));
    try {
      const proxy = join(dir, 'proxy.cjs');
      writeFileSync(proxy, "process.stdin.pipe(process.stdout); process.exitCode = process.argv[2] === 'A&B!' ? 17 : 1;");
      const line = buildWindowsProxyCommand(process.execPath, [proxy], ['A&B!']);
      const input = Buffer.from([0, 128, 255, 13, 10]);
      const child = spawnSync(process.env['ComSpec'] || 'cmd.exe', ['/d', '/s', '/c', '"' + line + '"'], {
        input, windowsVerbatimArguments: true, windowsHide: true, timeout: 10000,
      });
      expect(child.error).toBeUndefined();
      expect(child.status).toBe(17);
      expect(child.stdout).toEqual(input);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('quotes POSIX ProxyCommand arguments safely', () => {
    expect(quotePosixArg('simple')).toBe("'simple'");
    expect(quotePosixArg("path with space/it's")).toBe("'path with space/it'\\''s'");
    expect(
      buildPosixProxyCommand(
        '/opt/Colab Python/bin/python',
        ['-m', 'colab_cli.cli'],
        ['--identity', '/tmp/key with spaces'],
      ),
    ).toBe(
      "'/opt/Colab Python/bin/python' '-m' 'colab_cli.cli' '--identity' '/tmp/key with spaces'",
    );
  });

  it('embeds bootstrap script options strictly as JSON literals', () => {
    const script = buildRemoteComfyBootstrapScript({
      remotePort: 8188,
      remoteComfyDir: '/content/dir\'"with quotes',
      mountDrive: true,
      extraLaunchArgs: '--highvram --listen 127.0.0.1',
      preStartScript: "echo 'hi'\npip install -q foo",
    });
    expect(script).toContain('CFG = json.loads(');
    expect(script).toContain('COMFYUI_READY');
    expect(script).toContain('log_f.close()');
  });

  it('translates CLI errors into actionable Chinese messages', () => {
    expect(explainColabCliError('Backend rejected accelerator A100', 1)).toContain('配额');
    expect(
      explainColabCliError('Allocation refused (precondition failed): too many active sessions', 1),
    ).toContain('同时运行的实例过多');
    expect(explainColabCliError('tokeninfo returned HTTP 401 invalid_token', 1)).toContain(
      '登录凭据已失效',
    );
    expect(explainColabCliError('SSH session limit reached (HTTP 429)', 1)).toContain(
      '并发 SSH 连接数',
    );
    expect(explainColabCliError('ComfyUI exited early with code 2', 1)).toContain('提前退出');
    expect(explainColabCliError('Timed out waiting for ComfyUI', 1)).toContain('180 秒');

    const guide503 = analyzeColabCliError(
      '<!DOCTYPE html><html lang=en><title>Error 503 (Service Unavailable)!!1</title><style>*{margin:0}</style><p>503. That’s an error.</body>',
      1,
      { timedOut: true, stage: 'CREATING_SESSION', gpu: 'L4' },
    );
    expect(guide503.kind).toBe('CAPACITY_BUSY');
    expect(guide503.noChargeLikely).toBe(true);
    expect(guide503.suggestedGpu).toBe('T4');
    expect(guide503.title).toContain('L4');
    expect(guide503.reason).not.toMatch(/<!DOCTYPE|<html|<style/iu);
    expect(guide503.suggestion).toContain('T4');

    const guideTimeout = analyzeColabCliError('', null, {
      timedOut: true,
      stage: 'CREATING_SESSION',
      gpu: 'L4',
    });
    expect(guideTimeout).toMatchObject({
      kind: 'TIMEOUT',
      noChargeLikely: true,
      suggestedGpu: 'T4',
    });

    const guideNet = analyzeColabCliError('ProxyError: MaxRetryError HTTPSConnectionPool', 1, {
      stage: 'CREATING_SESSION',
      gpu: 'T4',
    });
    expect(guideNet.kind).toBe('NETWORK');

    expect(
      analyzeColabCliError(
        "UnicodeDecodeError: 'utf-8' codec can't decode byte 0xd5 in position 92",
        1,
      ),
    ).toMatchObject({ kind: 'ENV_MISSING', noChargeLikely: true });
    expect(analyzeColabCliError('RuntimeError: Connection was lost.', 1).kind).toBe('NETWORK');

    expect(sanitizeCliLogLine('<!DOCTYPE html>')).toBeNull();
    expect(sanitizeCliLogLine('*{margin:0;padding:0}')).toBeNull();
    expect(sanitizeCliLogLine('┌─ Error ─────┐')).toBeNull();
    expect(sanitizeCliLogLine('Traceback (most recent call last):')).toBeNull();
    expect(sanitizeCliLogLine('  File "client.py", line 289')).toBeNull();
    expect(sanitizeCliLogLine('Assignment request failed; retrying in 10s')).toBe(
      'Google Colab 服务器繁忙，将在 10 秒后自动重试…',
    );
    expect(sanitizeCliLogLine("[colab] Creating session 'hairuibo-comfy'...")).toBe(
      '正在向 Google Colab 申请云端实例…',
    );
    expect(sanitizeCliLogLine('HAIRUIBO_MODELS_CHANGED=1')).toBeNull();
    expect(sanitizeCliLogLine('HAIRUIBO_MODELS_JSON={"preset":"minimax_h3_turbo"}')).toBeNull();
  });

  it('parses model warehouse config fields, model ops, and builds NVMe bootstrap script', () => {
    expect(
      parseColabRequest({
        op: 'SAVE_CONFIG',
        config: {
          videoModelPreset: 'minimax_h3_compact',
          driveModelsDir: '/content/drive/MyDrive/ComfyUI-Cloud/models',
          localModelsDir: '/content/local-models',
          autoDownloadMissingModels: false,
          syncModelsToLocalSsd: true,
        },
      }),
    ).toEqual({
      op: 'SAVE_CONFIG',
      config: {
        videoModelPreset: 'minimax_h3_compact',
        driveModelsDir: '/content/drive/MyDrive/ComfyUI-Cloud/models',
        localModelsDir: '/content/local-models',
        autoDownloadMissingModels: false,
        syncModelsToLocalSsd: true,
      },
    });
    expect(parseColabRequest({ op: 'INSPECT_MODELS', sessionName: 'hairuibo-comfy' })).toEqual({
      op: 'INSPECT_MODELS',
      sessionName: 'hairuibo-comfy',
    });
    expect(parseColabRequest({ op: 'PREPARE_MODELS' })).toEqual({ op: 'PREPARE_MODELS' });
    expect(
      parseColabRequest({
        op: 'DOWNLOAD_CUSTOM_MODEL',
        repoId: 'Comfy-Org/MiniMax-H3',
        remoteFile: 'loras/turbo.safetensors',
        category: 'loras',
      }),
    ).toEqual({
      op: 'DOWNLOAD_CUSTOM_MODEL',
      repoId: 'Comfy-Org/MiniMax-H3',
      remoteFile: 'loras/turbo.safetensors',
      category: 'loras',
    });
    expect(() =>
      parseColabRequest({ op: 'SAVE_CONFIG', config: { videoModelPreset: 'unknown' } }),
    ).toThrow();
    expect(() =>
      parseColabRequest({
        op: 'DOWNLOAD_CUSTOM_MODEL',
        repoId: 'bad repo with spaces',
        remoteFile: 'loras/a.safetensors',
        category: 'loras',
      }),
    ).toThrow();

    const bootstrap = buildRemoteComfyBootstrapScript({
      remotePort: 8188,
      remoteComfyDir: '',
      localModelsDir: '/content/local-models',
      mountDrive: true,
      extraLaunchArgs: '',
      preStartScript: '',
    });
    expect(bootstrap).toContain('/content/ComfyUI');
    expect(bootstrap).toContain('extra_model_paths.yaml');
    expect(bootstrap).toContain('/content/local-models');
    expect(bootstrap).toContain('MiniMax_H3_4步极速_首尾帧图生视频.json');
  });

  it('validates overlay Colab IPC requests strictly', () => {
    expect(parseColabRequest({ op: 'GET_STATE' })).toEqual({ op: 'GET_STATE' });
    expect(parseColabRequest({ op: 'SUBMIT_AUTH_CODE', code: ' 4/abc-123 ' })).toEqual({
      op: 'SUBMIT_AUTH_CODE',
      code: '4/abc-123',
    });
    expect(
      parseColabRequest({
        op: 'SAVE_CONFIG',
        config: { gpu: 'L4', remotePort: 8188, sessionName: 'test runtime' },
      }),
    ).toEqual({
      op: 'SAVE_CONFIG',
      config: { gpu: 'L4', remotePort: 8188, sessionName: 'test-runtime' },
    });

    for (const bad of [
      null,
      { op: 'UNKNOWN' },
      { op: 'GET_STATE', extra: 1 },
      { op: 'SUBMIT_AUTH_CODE', code: '   ' },
      { op: 'SAVE_CONFIG', config: { gpu: 'V100' } },
      { op: 'SAVE_CONFIG', config: { remotePort: 80 } },
      { op: 'SAVE_CONFIG', config: { unexpected: true } },
      { op: 'STOP_SESSION', sessionName: '?' },
      { op: 'LAUNCH_AND_CONNECT', sessionName: 'bad\nname' },
    ]) {
      expect(() => parseColabRequest(bad)).toThrow();
    }
  });
});
