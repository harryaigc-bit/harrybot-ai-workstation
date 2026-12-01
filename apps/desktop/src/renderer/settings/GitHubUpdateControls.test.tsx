/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { AppUpdateStatus } from '../../shared/app-update';
import { GitHubUpdateControls } from './GitHubUpdateControls';

const idle: AppUpdateStatus = {
  supported: true,
  checkSupported: true,
  platform: 'windows',
  configured: false,
  mirror: null,
  mirrorAvailable: false,
  requiresAuthorization: false,
  phase: 'idle',
  release: null,
  releaseUrl: null,
  downloadedBytes: 0,
  error: null,
};
const available: AppUpdateStatus = {
  ...idle,
  phase: 'available',
  mirrorAvailable: true,
  release: { version: '0.1.104', notes: '', bytes: 160 },
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('uses one button for checking and applying the update with the selected mirror preference', async () => {
  let state = idle;
  const api = {
    status: vi.fn(async () => state),
    check: vi.fn(async () => (state = available)),
    update: vi.fn(async () => (state = { ...available, phase: 'ready' })),
  };
  vi.stubGlobal('hairuiboPreferences', { updates: api });
  render(<GitHubUpdateControls />);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: '检查更新' });
  await waitFor(() => expect(button.disabled).toBe(false));
  expect(screen.getAllByRole('button')).toHaveLength(1);
  const mirror = screen.getByRole<HTMLInputElement>('checkbox', { name: '使用国内镜像' });
  expect(mirror.checked).toBe(false);
  expect(mirror.closest('label')?.nextElementSibling).toBe(button);
  fireEvent.click(mirror);
  fireEvent.click(button);
  const update = await screen.findByRole<HTMLButtonElement>('button', { name: '立即更新' });
  await waitFor(() => expect(update.disabled).toBe(false));
  expect(update).toBe(button);
  expect(screen.getAllByRole('button')).toHaveLength(1);
  fireEvent.click(update);
  await waitFor(() => expect(api.update).toHaveBeenCalledOnce());
  expect(api.update).toHaveBeenCalledWith(true);
});

it('checks and links to the Linux x64 release without invoking the Windows installer', async () => {
  const linuxAvailable: AppUpdateStatus = {
    ...idle,
    supported: false,
    checkSupported: true,
    platform: 'linux',
    phase: 'available',
    release: { version: '0.1.117', notes: 'Linux fixes', bytes: 200 },
    releaseUrl:
      'https://github.com/harryaigc-bit/harrybot-ai-workstation/releases/tag/v0.1.117-linux',
  };
  let state: AppUpdateStatus = {
    ...idle,
    supported: false,
    platform: 'linux',
  };
  const api = {
    status: vi.fn(async () => state),
    check: vi.fn(async () => (state = linuxAvailable)),
    update: vi.fn(),
  };
  vi.stubGlobal('hairuiboPreferences', { updates: api });
  render(<GitHubUpdateControls />);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: '检查更新' });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  await screen.findByText('发现 Linux x64 更新 v0.1.117；请手动安装对应软件包');
  expect(screen.getByRole<HTMLAnchorElement>('link', { name: '打开 Linux 版本下载页' }).href).toBe(
    linuxAvailable.releaseUrl,
  );
  expect(api.check).toHaveBeenCalledOnce();
  expect(api.update).not.toHaveBeenCalled();
});

it('opens GitHub authorization only after the check reports missing access', async () => {
  let state = idle;
  const api = {
    status: vi.fn(async () => state),
    check: vi.fn(
      async () =>
        (state = {
          ...idle,
          error: '检查私有仓库更新需要 GitHub 只读授权。',
          requiresAuthorization: true,
        }),
    ),
    configure: vi.fn(async () => (state = { ...idle, configured: true, phase: 'current' })),
  };
  vi.stubGlobal('hairuiboPreferences', { updates: api });
  render(<GitHubUpdateControls />);
  expect(screen.queryByRole('dialog')).toBeNull();
  const button = screen.getByRole<HTMLButtonElement>('button', { name: '检查更新' });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  await screen.findByRole('dialog', { name: '授权检查更新' });
  fireEvent.change(screen.getByLabelText('GitHub 更新令牌'), {
    target: { value: 'fixture-token' },
  });
  fireEvent.submit(screen.getByLabelText('GitHub 更新令牌').closest('form')!);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('status').textContent).toBe('已是最新版本');
});
