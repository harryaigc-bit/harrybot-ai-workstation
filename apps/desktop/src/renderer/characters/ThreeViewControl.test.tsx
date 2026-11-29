// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { HairuiboAgentApi, ThreeViewInput, ThreeViewResult } from '../../shared/agent';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import { ThreeViewControl } from './ThreeViewControl';

vi.mock('./AssetMedia', () => ({ AssetMedia: () => null }));
afterEach(() => {
  cleanup();
  delete window.hairuiboAgent;
});
const result: ThreeViewResult = {
  requestId: 'request',
  stateId: 'state',
  sheetAssetId: 'sheet',
  views: [],
};
const referenceAsset = {
  referenceId: 'ref',
  assetId: 'portrait',
  name: '角色特写.png',
  role: 'FACE_CLOSEUP',
  versionId: null,
  mimeType: 'image/png',
};
function mount(generate: HairuiboAgentApi['generate'], readOnly = false): void {
  window.hairuiboAgent = { generate } as unknown as HairuiboAgentApi;
  render(
    <ThreeViewControl
      projectId="project"
      stateId="state"
      referenceAsset={referenceAsset}
      readOnly={readOnly}
    />,
    { wrapper: FeedbackProvider },
  );
}
function open(): void {
  fireEvent.click(screen.getByRole('button', { name: '一键生成四视图' }));
}
function submit(): void {
  fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
}

it('opens a dialog without generating, and cancels without losing supplementary requirements', () => {
  const generate = vi.fn<HairuiboAgentApi['generate']>();
  mount(generate);
  open();
  expect(screen.getByRole('dialog', { name: '生成四视图' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('补充要求'), { target: { value: '保持棕色夹克' } });
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  open();
  expect(screen.getByLabelText<HTMLTextAreaElement>('补充要求').value).toBe('保持棕色夹克');
  expect(generate).not.toHaveBeenCalled();
});

it('explicitly disables automatic portrait references when the user clears the reference checkbox', async () => {
  const generate = vi.fn(async (_input: ThreeViewInput) => result);
  mount(generate);
  open();
  fireEvent.change(screen.getByLabelText('补充要求'), { target: { value: '按当前角色资料生成' } });
  fireEvent.click(screen.getByRole('checkbox'));
  submit();
  await waitFor(() => expect(generate).toHaveBeenCalledOnce());
  expect(generate.mock.calls[0]?.[0]).toMatchObject({ useExistingReference: false });
  expect(generate.mock.calls[0]?.[0]).not.toHaveProperty('referenceAssetId');
});

it('allows the saved character profile with no extra description or selected reference', async () => {
  const generate = vi.fn(async (_input: ThreeViewInput) => result);
  mount(generate);
  open();
  fireEvent.click(screen.getByRole('checkbox'));
  submit();
  await waitFor(() => expect(generate).toHaveBeenCalledOnce());
  expect(generate.mock.calls[0]?.[0]).toMatchObject({
    description: '',
    useExistingReference: false,
  });
});

it('locks repeated submission while pending and closes with a refresh after a saved sheet', async () => {
  let finish!: (value: ThreeViewResult) => void;
  const generate = vi.fn(
    () =>
      new Promise<ThreeViewResult>((resolve) => {
        finish = resolve;
      }),
  );
  const refresh = vi.fn();
  window.addEventListener('hairuibo:character-assets-changed', refresh);
  try {
    mount(generate);
    open();
    submit();
    fireEvent.click(screen.getByRole('button', { name: '生成中…' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '取消' }).disabled).toBe(true);
    expect(screen.getByLabelText<HTMLTextAreaElement>('补充要求').disabled).toBe(true);
    expect(generate).toHaveBeenCalledOnce();
    await act(async () => finish(result));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.getByText('四视图已保存')).toBeTruthy();
  } finally {
    window.removeEventListener('hairuibo:character-assets-changed', refresh);
  }
});

it('keeps a failed draft and requires a new explicit action before another request', async () => {
  const generate = vi
    .fn<HairuiboAgentApi['generate']>()
    .mockRejectedValueOnce(new Error('生图服务暂时不可用'))
    .mockResolvedValueOnce(result);
  mount(generate);
  open();
  fireEvent.change(screen.getByLabelText('补充要求'), { target: { value: '保留耳环' } });
  submit();
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain('生图服务暂时不可用'),
  );
  expect(screen.getByLabelText<HTMLTextAreaElement>('补充要求').value).toBe('保留耳环');
  expect(generate).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: '重新生成' }));
  await waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('does not start generation from a read-only project', () => {
  const generate = vi.fn<HairuiboAgentApi['generate']>();
  mount(generate, true);
  open();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(generate).not.toHaveBeenCalled();
});

it('hands off dialog configuration to Codex assistant when 交给 Codex is clicked', () => {
  const generate = vi.fn<HairuiboAgentApi['generate']>();
  const listener = vi.fn();
  window.addEventListener('hairuibo:assistant:compose', listener);
  try {
    window.hairuiboAgent = { generate } as unknown as HairuiboAgentApi;
    render(
      <ThreeViewControl
        projectId="project"
        stateId="state-look"
        characterId="char-1"
        characterName="林知夏"
        stateName="雨夜外套"
        isDefaultState={false}
        referenceAsset={referenceAsset}
        readOnly={false}
      />,
      { wrapper: FeedbackProvider },
    );
    open();
    fireEvent.change(screen.getByLabelText('补充要求'), { target: { value: '加上旧伤疤痕' } });
    fireEvent.click(screen.getByRole('button', { name: '交给 Codex' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(generate).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledOnce();
    const detail = (listener.mock.calls[0]?.[0] as CustomEvent<{ projectId: string; text: string }>)
      .detail;
    expect(detail.projectId).toBe('project');
    expect(detail.text).toContain('林知夏');
    expect(detail.text).toContain('雨夜外套');
    expect(detail.text).toContain('stateId=state-look');
    expect(detail.text).toContain('加上旧伤疤痕');
    expect(detail.text).toContain('assetId=portrait');
  } finally {
    window.removeEventListener('hairuibo:assistant:compose', listener);
  }
});

it('keeps Codex handoff available even when direct image generation API is unconfigured', async () => {
  const generate = vi.fn<HairuiboAgentApi['generate']>();
  const status = vi.fn(async () => ({
    image: { baseUrl: '', model: '', configured: false },
  }));
  const listener = vi.fn();
  window.addEventListener('hairuibo:assistant:compose', listener);
  try {
    window.hairuiboAgent = { generate, status } as unknown as HairuiboAgentApi;
    render(
      <ThreeViewControl
        projectId="project"
        stateId="state"
        referenceAsset={referenceAsset}
        readOnly={false}
      />,
      { wrapper: FeedbackProvider },
    );
    open();
    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>('button', { name: '开始生成' }).disabled).toBe(
        true,
      ),
    );
    const codexButton = screen.getByRole<HTMLButtonElement>('button', { name: '交给 Codex' });
    expect(codexButton.disabled).toBe(false);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(codexButton);
    expect(listener).toHaveBeenCalledOnce();
    const detail = (listener.mock.calls[0]?.[0] as CustomEvent<{ text: string }>).detail;
    expect(detail.text).toContain('不使用已有角色参考图');
  } finally {
    window.removeEventListener('hairuibo:assistant:compose', listener);
  }
});
