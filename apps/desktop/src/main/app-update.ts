import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { lstatSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { APP_UPDATE_CHANNELS } from '../shared/app-update';
import type { AppUpdatePlatform, AppUpdateStatus } from '../shared/app-update';
import {
  downloadInstaller,
  getLatestInstaller,
  GitHubAccessError,
  normalizeMirror,
  UpdateError,
  verifyInstaller,
} from './github-update';
import type { GitHubInstaller, InstallerTarget } from './github-update';
import { prepareWindowsUpdate, windowsUpdateShell } from './windows-update-install';
import type { WindowsUpdateHandoff } from './windows-update-install';

function replaceFile(path: string, value: string | Buffer): void {
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, value, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function trustedWindow(event: IpcMainInvokeEvent): BrowserWindow {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || window.isDestroyed() || window.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame)
    throw new Error('请求来源无效。');
  return window;
}

function takeReceipt(path: string, installed: string): string | null {
  try {
    const result = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/u, '')) as {
      version?: string;
      exitCode?: number;
    };
    rmSync(path, { force: true });
    if (result.exitCode !== 0 || result.version !== installed)
      return '上次覆盖安装未完成。可重新下载，或在 GitHub Releases 手动下载安装包。';
  } catch {
    return null;
  }
  return null;
}

export function registerAppUpdates(): void {
  const installed = app.getVersion();
  const executable = app.getPath('exe');
  const platform: AppUpdatePlatform =
    process.platform === 'win32'
      ? 'windows'
      : process.platform === 'linux'
        ? 'linux'
        : process.platform === 'darwin'
          ? 'macos'
          : 'unsupported';
  const credentialPath = join(app.getPath('userData'), 'github-update-credential.bin');
  const receipt = join(app.getPath('userData'), 'github-update-result.json');
  const mirrorPath = join(app.getPath('userData'), 'github-update-mirror.txt');
  const shell = process.platform === 'win32' ? windowsUpdateShell() : null;
  let supported = false;
  if (app.isPackaged && process.arch === 'x64' && shell) {
    try {
      supported = lstatSync(join(dirname(executable), 'Uninstall Hairuibo.exe')).isFile();
    } catch {
      // Portable unpacked builds can use the browser release link.
    }
  }
  const arch = platform === 'macos' && app.runningUnderARM64Translation ? 'arm64' : process.arch;
  const target: InstallerTarget | null = supported
    ? 'windows-x64'
    : platform === 'linux' && arch === 'x64'
      ? 'linux-x64'
      : platform === 'macos' && (arch === 'x64' || arch === 'arm64')
        ? `macos-${arch}`
        : null;
  const checkSupported = app.isPackaged && target !== null;
  let phase: AppUpdateStatus['phase'] = 'idle';
  let release: GitHubInstaller | null = null;
  let downloadedBytes = 0;
  let error = supported ? takeReceipt(receipt, installed) : null;
  let staged: { directory: string; installer: string } | null = null;
  let pending: WindowsUpdateHandoff | null = null;
  let requiresAuthorization = false;

  const readToken = (): string | null => {
    try {
      const file = lstatSync(credentialPath);
      if (!safeStorage.isEncryptionAvailable() || !file.isFile() || file.size > 16_384) return null;
      return safeStorage.decryptString(readFileSync(credentialPath));
    } catch {
      return null;
    }
  };

  let mirror: string | null = null;
  try {
    const file = lstatSync(mirrorPath);
    if (file.isFile() && file.size <= 4096)
      mirror = normalizeMirror(readFileSync(mirrorPath, 'utf8').trim());
  } catch {
    // A missing or invalid mirror uses the GitHub release asset.
  }

  const mirrorFor = (target: GitHubInstaller | null): string | null =>
    target?.publiclyReadable ? (mirror ?? target.releaseMirror ?? null) : null;

  const status = (): AppUpdateStatus => ({
    supported,
    checkSupported,
    platform,
    configured: readToken() !== null,
    mirror,
    mirrorAvailable: mirrorFor(release) !== null,
    requiresAuthorization,
    phase,
    release: release && { version: release.version, notes: release.notes, bytes: release.bytes },
    releaseUrl: release?.downloadUrl ?? null,
    downloadedBytes,
    error,
  });

  const discardDownload = (): void => {
    if (staged) {
      try {
        rmSync(staged.installer, { force: true });
        rmdirSync(staged.directory);
      } catch {
        // Cleanup does not change the verification result of a later download.
      }
    }
    staged = null;
    downloadedBytes = 0;
  };

  const resetting = (): boolean =>
    checkSupported && phase !== 'checking' && phase !== 'downloading' && phase !== 'installing';
  const fail = (cause: unknown, fallback: string): AppUpdateStatus => {
    requiresAuthorization = cause instanceof GitHubAccessError;
    error = cause instanceof UpdateError ? cause.message : fallback;
    return status();
  };

  async function check(replacement?: string): Promise<AppUpdateStatus> {
    if (!target || !resetting()) return status();
    const token = replacement ?? readToken();
    phase = 'checking';
    error = null;
    requiresAuthorization = false;
    try {
      const next = await getLatestInstaller(token, installed, fetch, target);
      if (replacement !== undefined)
        replaceFile(credentialPath, safeStorage.encryptString(replacement));
      discardDownload();
      release = next;
      phase = release ? 'available' : 'current';
      return status();
    } catch (cause) {
      phase = staged ? 'ready' : release ? 'available' : 'idle';
      return fail(cause, '检查更新失败。请检查网络和系统安全存储后重试。');
    }
  }

  app.on('before-quit', (event) => {
    if (!pending || !event.defaultPrevented) return;
    pending.cancel();
    pending = null;
    phase = 'ready';
    error = '保存项目后，请再次点击立即更新。';
  });
  app.on('quit', () => {
    if (pending && release) {
      try {
        pending.commit();
        return;
      } catch {
        pending.cancel();
        try { replaceFile(receipt, JSON.stringify({ version: release.version, exitCode: -1 })); } catch {
          console.error('[Update] 无法保存安装失败回执。');
        }
      }
    }
    discardDownload();
  });

  ipcMain.handle(APP_UPDATE_CHANNELS.status, (event) => {
    trustedWindow(event);
    return status();
  });
  ipcMain.handle(APP_UPDATE_CHANNELS.configure, (event, rawToken: unknown) => {
    trustedWindow(event);
    if (!resetting()) return status();
    const token = typeof rawToken === 'string' ? rawToken.trim() : '';
    if (!/^[A-Za-z0-9_]{20,255}$/u.test(token)) return fail(null, '请输入有效的 GitHub 令牌。');
    if (!safeStorage.isEncryptionAvailable()) return fail(null, '系统安全存储不可用。');
    return check(token);
  });
  ipcMain.handle(APP_UPDATE_CHANNELS.forget, (event) => {
    trustedWindow(event);
    if (!resetting()) return status();
    try {
      rmSync(credentialPath, { force: true });
      discardDownload();
      release = null;
      phase = 'idle';
      error = null;
      requiresAuthorization = false;
      return status();
    } catch {
      return fail(null, '清除 GitHub 授权失败。');
    }
  });
  ipcMain.handle(APP_UPDATE_CHANNELS.mirror, (event, raw: unknown) => {
    trustedWindow(event);
    if (!resetting() || typeof raw !== 'string') return status();
    try {
      const url = raw.trim() ? normalizeMirror(raw.trim()) : null;
      if (url) replaceFile(mirrorPath, url);
      else rmSync(mirrorPath, { force: true });
      mirror = url;
      error = null;
      return status();
    } catch (cause) {
      return fail(cause, '无法保存下载镜像配置。');
    }
  });
  ipcMain.handle(APP_UPDATE_CHANNELS.check, (event) => {
    trustedWindow(event);
    return check();
  });
  async function download(useMirror: boolean): Promise<AppUpdateStatus> {
    const target = release;
    const token = readToken();
    if (!supported || phase !== 'available' || !target || (!target.publiclyReadable && !token))
      return status();
    phase = 'downloading';
    error = null;
    try {
      const directory = await mkdtemp(join(app.getPath('temp'), 'hairuibo-update-'));
      const installer = join(directory, target.assetName);
      staged = { directory, installer };
      await downloadInstaller(
        token,
        target,
        installer,
        (bytes) => {
          downloadedBytes = bytes;
        },
        fetch,
        useMirror ? mirrorFor(target) : null,
      );
      phase = 'ready';
      return status();
    } catch (cause) {
      discardDownload();
      phase = 'available';
      return fail(cause, '下载失败。请检查连接和临时目录空间后重试。');
    }
  }

  async function install(window: BrowserWindow): Promise<AppUpdateStatus> {
    const target = release;
    if (!supported || !shell || phase !== 'ready' || !staged || !target) return status();
    phase = 'installing';
    error = null;
    try {
      await verifyInstaller(staged.installer, target);
    } catch (cause) {
      discardDownload();
      phase = 'available';
      return fail(cause, '无法读取安装包，请重新下载。');
    }
    const choice = await dialog
      .showMessageBox(window, {
        type: 'question',
        title: '安装工作站更新',
        message: '退出并覆盖安装 v' + target.version + '？',
        detail: '请先保存当前项目。安装后工作站会重新打开，便携数据目录会保留。',
        buttons: ['退出并安装', '稍后'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      })
      .catch(() => null);
    if (choice?.response === 0) {
      const download = staged;
      try {
        const handoff = await prepareWindowsUpdate({
          shell,
          installer: download.installer,
          executable,
          receipt,
          version: target.version,
          parentPid: process.pid,
          sha256: target.sha256,
        });
        if (window.isDestroyed()) {
          handoff.cancel();
          phase = 'ready';
          return status();
        }
        pending = handoff;
      } catch {
        phase = 'ready';
        return fail(null, '安装进程未能启动，软件仍可使用。请再次点击立即更新。');
      }
      setImmediate(() => app.quit());
      // Don't arm a later, unrelated app exit if a window blocked this request.
      setTimeout(() => {
        if (!pending) return;
        pending.cancel();
        pending = null;
        phase = 'ready';
        error = '软件保持打开。保存项目后，请再次点击立即更新。';
      }, 5000).unref();
    } else {
      phase = 'ready';
    }
    return status();
  }

  ipcMain.handle(APP_UPDATE_CHANNELS.download, (event) => {
    trustedWindow(event);
    return download(true);
  });
  ipcMain.handle(APP_UPDATE_CHANNELS.install, (event) => install(trustedWindow(event)));
  ipcMain.handle(APP_UPDATE_CHANNELS.update, async (event, useMirror: unknown) => {
    const window = trustedWindow(event);
    if (phase === 'available') {
      const downloaded = await download(useMirror === true);
      if (downloaded.error || downloaded.phase !== 'ready') return downloaded;
    }
    return window.isDestroyed() ? status() : install(window);
  });
}
