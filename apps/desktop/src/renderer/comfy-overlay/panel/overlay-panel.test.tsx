/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { DEFAULT_COLAB_CONFIG } from '@hairuibo/ipc-contracts';
import { ExecutionStore } from '../../execution/execution-store';
import { byText, press, settle, typeInto } from '../../testing/dom-helpers';
import { ColabStore } from '../colab-store';
import { ImportController } from '../import-controller';
import { OverlayUiStore } from '../ui-store';
import type { PanelTab } from '../ui-store';
import { overlayExecutionApi } from '../tasks-adapter';
import {
  createFakeOverlayApi,
  fakeColabState,
  fakeTask,
  outcome,
  overlayContext,
} from '../testing/fake-overlay-api';
import type { FakeOverlayOptions, OverlayFake } from '../testing/fake-overlay-api';
import { OverlayApp } from './OverlayApp';

let host: HTMLDivElement;
let root: Root;
let fake: OverlayFake;
let ui: OverlayUiStore;
let controller: ImportController;
let tasks: ExecutionStore;
let colab: ColabStore;
const onClose = vi.fn();

async function mount(
  options: FakeOverlayOptions & {
    open?: boolean;
    tab?: PanelTab;
    seed?: (f: OverlayFake) => void;
  } = {},
): Promise<void> {
  fake = createFakeOverlayApi(options);
  options.seed?.(fake);
  ui = new OverlayUiStore();
  controller = new ImportController(fake.api);
  tasks = new ExecutionStore(overlayExecutionApi(fake.api));
  colab = new ColabStore(fake.api);
  ui.set({
    context: options.context ?? overlayContext(),
    ball: { x: 1094, y: 552, width: 48, height: 48 },
    frame: { x: 0, y: 0, width: 1166, height: 704 },
    open: options.open ?? true,
    tab: options.tab ?? 'wf',
  });
  await act(async () => {
    root.render(
      createElement(OverlayApp, {
        ui,
        controller,
        tasks,
        colab,
        onClose,
        onTab: (tab: PanelTab) => ui.set({ tab }),
        onLayout: () => undefined,
      }),
    );
  });
  await settle(10);
}

const panel = (): Element | null => host.querySelector('.pnl');
const body = (): string => host.querySelector('.pnl-b')?.textContent ?? '';

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  onClose.mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('unified ComfyUI panel (M14)', () => {
  it('draws nothing while the panel is closed and nothing is going on', async () => {
    await mount({ open: false });
    expect(host.textContent).toBe('');
  });

  it('opens beside the ball with the two tabs, the close button and the import entries', async () => {
    await mount();
    const dialog = panel() as HTMLElement;
    expect(dialog.getAttribute('aria-label')).toBe('工作流与生成任务');
    expect(dialog.getAttribute('aria-modal')).toBe('false');
    expect([...dialog.querySelectorAll('[role="tab"]')].map((item) => item.textContent)).toEqual([
      '工作流管理',
      '生成任务',
      'Colab 算力',
    ]);
    expect(dialog.querySelector('[data-od-id="panel-close"]')?.getAttribute('aria-label')).toBe(
      '关闭面板',
    );
    expect(
      [...dialog.querySelectorAll<HTMLButtonElement>('.row-act')].map(
        (item) => item.querySelector('b')?.textContent,
      ),
    ).toEqual(['导入到 ComfyUI（JSON）', '导入完整工作流包']);
    expect(dialog.style.width).toBe('408px');
    // opened to the left of the ball (x 1094), inside U3
    expect(Number.parseInt(dialog.style.left, 10) + 408).toBeLessThanOrEqual(1094 - 10);
    await press(dialog.querySelector('[data-od-id="panel-close"]'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps imports disabled with the Chinese reason until ComfyUI is connected', async () => {
    await mount({ context: overlayContext('UNREACHABLE') });
    for (const button of host.querySelectorAll<HTMLButtonElement>('.row-act'))
      expect(button.disabled).toBe(true);
    expect(body()).toContain('未连接 ComfyUI，暂时无法导入');
    expect(fake.api.IMPORT_JSON).not.toHaveBeenCalled();
  });

  it('shows each import step and a success box only after the real outcome', async () => {
    await mount();
    await press(host.querySelector('[data-imp="JSON"]'));
    expect(fake.api.IMPORT_JSON).toHaveBeenCalledTimes(1);
    expect(body()).toContain('准备导入');
    fake.emitProgress({ kind: 'JSON', step: 'PREPARING', stepNumber: 1, stepCount: 3 });
    await settle();
    expect(body()).toContain('请在系统对话框中选择 .json 文件…');
    fake.emitProgress({ kind: 'JSON', step: 'LOADING', stepNumber: 3, stepCount: 3 });
    await settle();
    expect(body()).toContain('正在加载工作流（3/3）');
    expect(body()).not.toContain('导入成功');
    expect(host.querySelector('[data-od-id="import-result"]')).toBeNull();
    await act(async () => fake.finishImport(outcome()));
    await settle();
    const result = host.querySelector('[data-od-id="import-result"]');
    expect(result?.classList.contains('ok')).toBe(true);
    expect(result?.textContent).toContain('导入成功');
    expect(result?.textContent).toContain('已在 ComfyUI 中打开 1 个工作流');
  });

  it('keeps a partial result visible with the failing workflows and their reasons', async () => {
    await mount();
    await press(host.querySelector('[data-imp="PACKAGE"]'));
    await act(async () =>
      fake.finishImport(
        outcome({
          kind: 'PACKAGE',
          status: 'PARTIAL',
          message: '部分工作流未成功打开，请查看失败原因。',
          units: [
            {
              order: 0,
              label: '第 1 个工作流',
              generationSegmentId: null,
              state: 'OPENED',
              failureCode: null,
              message: '已在 ComfyUI 中打开：A',
            },
            {
              order: 1,
              label: '第 2 个工作流',
              generationSegmentId: null,
              state: 'FAILED',
              failureCode: 'TARGET_LOAD_FAILED',
              message: '当前 ComfyUI 实例无法加载该工作流。',
            },
          ],
          failedCount: 1,
        }),
      ),
    );
    await settle();
    const result = host.querySelector('[data-od-id="import-result"]') as HTMLElement;
    expect(result.classList.contains('warn')).toBe(true);
    expect(result.textContent).toContain('部分导入失败');
    expect(result.textContent).toContain('当前 ComfyUI 实例无法加载该工作流。');
    expect(result.textContent).not.toContain('已在 ComfyUI 中打开：A');
    await press(byText(result, 'button', '关闭结果'));
    expect(host.querySelector('[data-od-id="import-result"]')).toBeNull();
  });

  it('shows an import result as a chip while the panel is closed and opens the panel from it', async () => {
    await mount({ open: false });
    expect(host.querySelector('.ovp-chip')).toBeNull();
    await act(async () => {
      void controller.start('JSON');
    });
    expect(host.querySelector('.ovp-chip')?.textContent).toContain('准备导入');
    await act(async () =>
      fake.finishImport(
        outcome({ status: 'FAILED', message: '工作流文件无效，请检查 JSON 格式。' }),
      ),
    );
    await settle();
    expect(host.querySelector('.ovp-chip')?.textContent).toContain('导入失败');
    await press(host.querySelector('[data-chip-open]'));
    expect(ui.getState().open).toBe(true);
    expect(ui.getState().tab).toBe('wf');
    expect(host.querySelector('[data-od-id="import-result"]')?.textContent).toContain(
      '工作流文件无效，请检查 JSON 格式。',
    );
  });

  describe('生成任务', () => {
    it('lists the generatable workflow units first when there are no tasks, and creates a task through the service', async () => {
      await mount({ tab: 'gen' });
      expect(fake.calls.map((call) => call.op)).toEqual(
        expect.arrayContaining(['PROJECT', 'LIST', 'SOURCES']),
      );
      expect(host.querySelector('[data-sub="sources"]')?.getAttribute('aria-selected')).toBe(
        'true',
      );
      expect(body()).toContain('第 1 段 · 生成单元 1');
      expect(body()).toContain('12.2 秒');
      expect(body()).toContain('ComfyUI 已连接：http://127.0.0.1:8188');
      await press(host.querySelector('[data-gen]'));
      await settle(10);
      // the overlay sends no scope: Main adds it
      expect(fake.calls.find((call) => call.op === 'CREATE')).toEqual({
        op: 'CREATE',
        workflowRecordId: '00000007-0000-4000-8000-000000000007',
        generationSegmentId: '00000006-0000-4000-8000-000000000006',
      });
      expect(host.querySelector('[data-sub="tasks"]')?.getAttribute('aria-selected')).toBe('true');
      expect(body()).toContain('已创建生成任务：');
      expect(host.querySelectorAll('.tk')).toHaveLength(1);
    });

    it('says ComfyUI must be connected to generate, and never offers a fake start', async () => {
      await mount({ tab: 'gen', runtimeAvailable: false });
      expect(body()).toContain('ComfyUI 未连接，不能执行生成任务');
      await press(host.querySelector('[data-sub="sources"]'));
      expect(body()).toContain('生成需要已连接的 ComfyUI');
    });

    it('shows the real state of each task with only the actions that apply', async () => {
      await mount({
        tab: 'gen',
        seed: (f) => {
          f.tasks.push(
            fakeTask('00000001-0000-4000-8000-000000000001', 'RUNNING'),
            fakeTask('00000002-0000-4000-8000-000000000001', 'FAILED', {
              failure: {
                code: 'RUNTIME_REJECTED',
                message: 'ComfyUI 拒绝了这个工作流。',
                stage: 'RUNNING',
                stageLabel: '运行中',
                detail: null,
                retryable: true,
                attempt: 1,
                maxAttempts: 3,
              },
            }),
            fakeTask('00000003-0000-4000-8000-000000000001', 'COMPLETED', {
              canCancel: false,
              canRetry: false,
            }),
          );
        },
      });
      const items = [...host.querySelectorAll('.tk')];
      expect(items).toHaveLength(3);
      expect(items[0]?.textContent).toContain('运行中');
      expect(items[0]?.textContent).toContain('ComfyUI 排队中（前面还有 2 个）');
      expect(items[0]?.querySelector('[data-cancel]')).not.toBeNull();
      expect(items[0]?.querySelector('[data-retry]')).toBeNull();
      expect(items[1]?.textContent).toContain('ComfyUI 拒绝了这个工作流。');
      expect(items[1]?.querySelector('[data-retry]')).not.toBeNull();
      expect(items[2]?.querySelector('[data-cancel],[data-retry]')).toBeNull();
      expect(host.querySelector('.cnt')?.textContent).toBe('1');
    });

    it('does not call a stop confirmed until the service says so: the task stays running and is marked as waiting', async () => {
      await mount({
        tab: 'gen',
        seed: (f) => f.tasks.push(fakeTask('00000001-0000-4000-8000-000000000001', 'RUNNING')),
      });
      await press(host.querySelector('[data-cancel]'));
      await settle(10);
      expect(fake.calls.find((call) => call.op === 'CANCEL')).toEqual({
        op: 'CANCEL',
        taskId: '00000001-0000-4000-8000-000000000001',
      });
      const item = host.querySelector('.tk') as HTMLElement;
      expect(item.textContent).toContain('运行中');
      expect(item.textContent).toContain('取消结果尚未确认，正在等待 ComfyUI 确认停止');
      expect(body()).toContain('已请求 ComfyUI 停止此任务，正在等待确认。');
    });

    it('retries a failed task as a new task and leaves the original in place', async () => {
      await mount({
        tab: 'gen',
        seed: (f) =>
          f.tasks.push(
            fakeTask('00000002-0000-4000-8000-000000000001', 'FAILED', {
              failure: {
                code: 'EXECUTION_FAILED',
                message: '失败了。',
                stage: 'RUNNING',
                stageLabel: '运行中',
                detail: null,
                retryable: true,
                attempt: 1,
                maxAttempts: 3,
              },
            }),
          ),
      });
      await press(host.querySelector('[data-retry]'));
      await settle(10);
      expect(host.querySelectorAll('.tk')).toHaveLength(2);
      expect(body()).toContain('原任务和它的记录保持不变');
    });

    it('opens the task detail with results, history and the failure, and Escape goes back before it closes the panel', async () => {
      await mount({
        tab: 'gen',
        seed: (f) => {
          const id = '00000003-0000-4000-8000-000000000001';
          f.tasks.push(
            fakeTask(id, 'COMPLETED', { canCancel: false, canRetry: false, outputCount: 2 }),
          );
          f.results[id] = [
            {
              id: 'r1',
              kind: 'VIDEO',
              mimeType: 'video/mp4',
              sizeBytes: 5 * 1024 * 1024,
              hashSha256: 'a',
              assetId: 'a1',
              createdAt: '2026-10-11T01:05:00.000Z',
              fileName: '镜头一.mp4',
              available: true,
            },
            {
              id: 'r2',
              kind: 'IMAGE',
              mimeType: 'image/png',
              sizeBytes: 2048,
              hashSha256: 'b',
              assetId: 'a2',
              createdAt: '2026-10-11T01:05:00.000Z',
              fileName: '缩略图.png',
              available: false,
            },
          ];
        },
      });
      await press(host.querySelector('[data-detail]'));
      await settle(10);
      expect(host.querySelector('[data-back]')).not.toBeNull();
      expect(body()).toContain('镜头一.mp4');
      expect(body()).toContain('5.0 MB');
      expect(body()).toContain('文件缺失');
      expect(body()).toContain('不会自动替换作品集中的视频');
      await press(host.querySelector('[data-open="r1"]'));
      expect(fake.calls.find((call) => call.op === 'OPEN_RESULT')).toEqual({
        op: 'OPEN_RESULT',
        taskId: '00000003-0000-4000-8000-000000000001',
        resultId: 'r1',
      });
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
      expect(host.querySelector('[data-back]')).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('refuses every write in a read-only project and says why', async () => {
      await mount({
        tab: 'gen',
        project: {
          projectId: '00000009-0000-4000-8000-000000000009',
          sessionId: 's-1',
          readOnly: true,
        },
        seed: (f) => f.tasks.push(fakeTask('00000001-0000-4000-8000-000000000001', 'RUNNING')),
      });
      expect(body()).toContain('项目为只读模式，不能执行生成任务');
      expect(host.querySelector<HTMLButtonElement>('[data-cancel]')?.disabled).toBe(true);
      await press(host.querySelector('[data-sub="sources"]'));
      expect(host.querySelector<HTMLButtonElement>('[data-gen]')?.disabled).toBe(true);
    });

    it('asks for a project when none is open', async () => {
      await mount({ tab: 'gen', project: null });
      expect(host.querySelector('[data-od-id="tasks-no-project"]')?.textContent).toContain(
        '数据尚未就绪',
      );
    });

    it('reports a failed first read in Chinese and reads again on request', async () => {
      await mount({ tab: 'gen', seed: (f) => f.failLists('读取任务失败，请重试。') });
      const failure = host.querySelector('[data-od-id="tasks-load-error"]');
      expect(failure?.textContent).toContain('无法读取生成任务');
      expect(failure?.textContent).toContain('读取任务失败，请重试。');
      expect(host.querySelector('[data-od-id="tasks-no-project"]')).toBeNull();
      fake.failLists(null);
      await press(byText(host, 'button', '重新读取'));
      await settle(10);
      expect(host.querySelector('[data-od-id="tasks-load-error"]')).toBeNull();
      expect(body()).toContain('第 1 段 · 生成单元 1');
    });

    it('refreshes when the service reports a task change and stops polling when the panel closes', async () => {
      await mount({ tab: 'gen' });
      fake.tasks.push(fakeTask('00000001-0000-4000-8000-000000000001', 'RUNNING'));
      await act(async () =>
        fake.emitChanged({
          projectId: fake.project?.projectId ?? '',
          taskId: 't',
          status: 'RUNNING',
        }),
      );
      await settle(10);
      expect(host.querySelectorAll('.tk')).toHaveLength(1);
      await act(async () => ui.set({ open: false }));
      await settle();
      const before = fake.calls.length;
      fake.emitChanged({
        projectId: fake.project?.projectId ?? '',
        taskId: 't',
        status: 'RUNNING',
      });
      await settle(10);
      expect(fake.calls.length).toBe(before);
    });
  });

  describe('Colab 算力', () => {
    it('offers one-click CLI install when google-colab-cli is missing', async () => {
      await mount({
        tab: 'colab',
        colabState: fakeColabState({
          environment: {
            checked: true,
            cliInstalled: false,
            cliPath: null,
            cliVersion: null,
            pythonPath: 'C:\\Python312\\python.exe',
            sshAvailable: true,
            sshPath: 'ssh',
          },
          auth: {
            mode: 'oauth2',
            loggedIn: false,
            email: null,
            expiresIn: null,
            awaitingCode: false,
            authUrl: null,
          },
        }),
      });
      expect(body()).toContain('一键安装 Colab CLI');
      await press(host.querySelector('[data-colab-install]'));
      await settle(10);
      expect(fake.colabCalls.some((call) => call.op === 'INSTALL_CLI')).toBe(true);
    });

    it('runs OAuth2 authorization code login flow and opens billing link', async () => {
      await mount({
        tab: 'colab',
        colabState: fakeColabState({
          auth: {
            mode: 'oauth2',
            loggedIn: false,
            email: null,
            expiresIn: null,
            awaitingCode: false,
            authUrl: null,
          },
          usage: {
            balance: null,
            usageRatePerHour: null,
            activeAssignments: null,
            updatedAt: null,
          },
          sessions: [],
        }),
      });
      await press(host.querySelector('[data-colab-login]'));
      await settle(10);
      const codeInput = host.querySelector('[data-colab-auth-code]') as HTMLInputElement;
      expect(codeInput).not.toBeNull();
      await typeInto(codeInput, '4/auth-code-xyz');
      await press(host.querySelector('[data-colab-submit-code]'));
      await settle(10);
      expect(fake.colabCalls).toEqual(
        expect.arrayContaining([
          { op: 'START_LOGIN' },
          { op: 'SUBMIT_AUTH_CODE', code: '4/auth-code-xyz' },
        ]),
      );
      expect(host.querySelector('[data-colab-email]')?.textContent).toBe('user@example.com');
      expect(host.querySelector('[data-colab-balance]')?.textContent).toBe('98.50 CU');
      await press(host.querySelector('[data-colab-billing]'));
      await settle(10);
      expect(fake.colabCalls.some((call) => call.op === 'OPEN_BILLING')).toBe(true);
    });

    it('selects GPU type, handles L4 single-shape toggle, Drive prompt, and auto-closes after mirror connects', async () => {
      await mount({ tab: 'colab', context: overlayContext('UNREACHABLE') });
      await press(host.querySelector('[data-colab-gpu="L4"]'));
      await settle(10);
      expect(fake.colabCalls).toEqual(
        expect.arrayContaining([{ op: 'SAVE_CONFIG', config: { gpu: 'L4' } }]),
      );
      const checkboxes = host.querySelectorAll<HTMLInputElement>(
        '.colab-toggles input[type="checkbox"]',
      );
      expect(checkboxes[0]?.disabled).toBe(true);

      await act(async () => {
        fake.emitColabChanged(
          fakeColabState({
            stage: 'WAITING_DRIVE_AUTH',
            busy: true,
            driveAuthUrl: 'https://accounts.google.com/o/oauth2/auth?drive=1',
          }),
        );
      });
      expect(host.querySelector('[data-od-id="colab-drive-auth"]')).not.toBeNull();
      await press(host.querySelector('[data-colab-continue-drive]'));
      await settle(10);
      expect(fake.colabCalls.some((call) => call.op === 'CONTINUE_DRIVE_AUTH')).toBe(true);

      await act(async () => {
        fake.emitColabChanged(fakeColabState({ stage: 'CONNECTING_MIRROR', busy: true }));
      });
      await act(async () => {
        ui.set({ context: overlayContext('CONNECTED') });
        fake.emitColabChanged(
          fakeColabState({
            stage: 'CONNECTED',
            busy: false,
            tunnel: {
              active: true,
              sessionName: 'hairuibo-comfy',
              localPort: 18188,
              remotePort: 8188,
              mappedUrl: 'http://127.0.0.1:18188',
            },
          }),
        );
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('displays active tunnel mapping card and disconnects cleanly', async () => {
      await mount({
        tab: 'colab',
        colabState: fakeColabState({
          stage: 'CONNECTED',
          tunnel: {
            active: true,
            sessionName: 'hairuibo-comfy',
            localPort: 18188,
            remotePort: 8188,
            mappedUrl: 'http://127.0.0.1:18188',
          },
        }),
      });
      expect(host.querySelector('[data-colab-mapped-url]')?.textContent).toBe(
        'http://127.0.0.1:18188',
      );
      await press(host.querySelector('[data-colab-disconnect]'));
      await settle(10);
      expect(fake.colabCalls.some((call) => call.op === 'DISCONNECT_TUNNEL')).toBe(true);
      expect(host.querySelector('[data-od-id="colab-launch"]')).not.toBeNull();
    });

    it('renders plain-Chinese error card with one-click GPU switch and keeps logs collapsed', async () => {
      await mount({
        tab: 'colab',
        colabState: fakeColabState({
          config: { ...DEFAULT_COLAB_CONFIG, gpu: 'L4' },
          stage: 'ERROR',
          lastError: '这次没有租到 L4 显卡：Google Colab 当前该型号显卡暂时没有空余机器。',
          errorGuide: {
            kind: 'CAPACITY_BUSY',
            title: '这次没有租到 L4 显卡',
            reason: 'Google Colab 当前该型号显卡暂时没有空余机器或服务器繁忙。',
            suggestion: '建议点击下方“改用 T4 立即重试”，或等待 1~2 分钟后再试。',
            noChargeLikely: true,
            suggestedGpu: 'T4',
          },
          logs: [{ id: 1, at: '2026-11-25T13:41:46.000Z', level: 'warn', text: '服务器繁忙' }],
        }),
      });

      const errCard = host.querySelector('[data-od-id="colab-error"]');
      expect(errCard).not.toBeNull();
      expect(errCard?.textContent).toContain('这次没有租到 L4 显卡');
      expect(errCard?.textContent).toContain('预计尚未开始计费');
      expect(errCard?.textContent).toContain('改用 T4 立即重试');

      const details = host.querySelector<HTMLDetailsElement>('details.tech');
      expect(details?.open).toBe(false);

      await press(host.querySelector('[data-colab-retry-gpu="T4"]'));
      await settle(10);
      expect(fake.colabCalls).toEqual([
        { op: 'GET_STATE' },
        { op: 'SAVE_CONFIG', config: { gpu: 'T4' } },
        { op: 'LAUNCH_AND_CONNECT' },
      ]);

      await press(errCard?.querySelector('.xbtn') ?? null);
      await settle(10);
      expect(host.querySelector('[data-od-id="colab-error"]')).toBeNull();
    });

    it('renders the video model warehouse card and updates Drive/NVMe status on inspect and prepare', async () => {
      await mount({
        tab: 'colab',
        colabState: fakeColabState({
          stage: 'CONNECTED',
          stageLabel: '已通过 Colab 隧道连接到 ComfyUI',
          sessions: [
            {
              name: 'hairuibo-comfy',
              endpoint: 'm-s-l4',
              hardware: 'L4',
              shape: 'Standard',
              variant: 'GPU',
              orphaned: false,
            },
          ],
          tunnel: {
            active: true,
            sessionName: 'hairuibo-comfy',
            localPort: 18188,
            remotePort: 8188,
            mappedUrl: 'http://127.0.0.1:18188',
          },
        }),
      });

      const card = host.querySelector('[data-od-id="colab-models-card"]');
      expect(card).not.toBeNull();
      expect(card?.textContent).toContain('生视频模型仓库');

      await press(host.querySelector('[data-od-id="colab-inspect-models"]'));
      await settle(15);
      expect(fake.colabCalls.some((c) => c.op === 'INSPECT_MODELS')).toBe(true);
      expect(card?.textContent).toContain('需拉取 / 补齐');
      expect(card?.textContent).toContain('minimax_h3_fl2va_pruned_int8_convrot.safetensors');

      await press(host.querySelector('[data-od-id="colab-prepare-models"]'));
      await settle(15);
      expect(fake.colabCalls.some((c) => c.op === 'PREPARE_MODELS')).toBe(true);
      expect(card?.textContent).toContain('高速盘已就绪');
    });
  });
});
