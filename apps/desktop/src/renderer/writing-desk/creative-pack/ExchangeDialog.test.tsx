/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { WorkDto } from '@hairuibo/ipc-contracts';
import { afterEach, expect, it, vi } from 'vitest';
import type { ExchangePreview, HairuiboExchangeApi } from '../../../shared/gemini-exchange';
import { ExchangeDialog } from './ExchangeDialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('requires preview and excludes conflicting changes unless explicitly selected for overwrite', async () => {
  const preview: ExchangePreview = {
    previewId: 'preview',
    title: '临时作品',
    status: 'conflict',
    summary: '回执摘要',
    downstreamImpacts: [],
    items: [
      { id: 'local', label: '简介', before: '本地改过', after: '新简介', conflict: true },
      { id: 'clean', label: '分场', before: '', after: '新分场', conflict: false },
    ],
    previewMarkdown: '使用临时项目测试',
    citations: [],
  };
  const applyReply = vi.fn<HairuiboExchangeApi['applyReply']>().mockResolvedValue({ saved: false, appliedPatchIds: [] });
  vi.stubGlobal('hairuiboExchange', {
    previewReply: vi.fn<HairuiboExchangeApi['previewReply']>().mockResolvedValue(preview),
    applyReply,
  });
  render(<ExchangeDialog projectId="project" work={{ storyId: 'work', title: '临时作品' } as WorkDto}
    mode="import" readOnly={false} onClose={() => undefined} onLegacy={() => undefined} onSaved={() => undefined} />);
  const confirm = (): HTMLButtonElement => screen.getByRole('button', { name: /^确认写入/ });
  expect(confirm().disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '选择回执文件' }));
  await screen.findByText('回执摘要');
  fireEvent.click(confirm());
  await waitFor(() => expect(applyReply).toHaveBeenCalledWith({
    previewId: 'preview', selectedPatchIds: ['clean'], conflictStrategy: 'non-conflicting',
  }));
  fireEvent.click(screen.getByLabelText('以回执覆盖勾选的冲突项'));
  fireEvent.click(screen.getByText('简介 · 有冲突'));
  fireEvent.click(screen.getByText('分场'));
  const [conflicting, clean] = screen.getAllByLabelText('写入此项');
  fireEvent.click(conflicting!);
  fireEvent.click(clean!);
  fireEvent.click(confirm());
  await waitFor(() => expect(applyReply).toHaveBeenLastCalledWith({
    previewId: 'preview', selectedPatchIds: ['local'], conflictStrategy: 'overwrite',
  }));
});

it('keeps diff selection checkboxes accessible while collapsed and supports selecting all conflicts', async () => {
  const preview: ExchangePreview = {
    previewId: 'preview-collapsed',
    title: '临时作品',
    status: 'conflict',
    summary: '回执摘要',
    downstreamImpacts: [],
    items: [
      { id: 'local', label: '简介', before: '旧', after: '新', conflict: true },
      { id: 'clean', label: '分场', before: '', after: '新分场', conflict: false },
    ],
    previewMarkdown: '使用临时项目测试',
    citations: [],
  };
  const applyReply = vi.fn<HairuiboExchangeApi['applyReply']>().mockResolvedValue({ saved: false, appliedPatchIds: [] });
  vi.stubGlobal('hairuiboExchange', {
    previewReply: vi.fn<HairuiboExchangeApi['previewReply']>().mockResolvedValue(preview),
    applyReply,
  });
  const { baseElement } = render(
    <ExchangeDialog projectId="project" work={{ storyId: 'work', title: '临时作品' } as WorkDto}
      mode="import" readOnly={false} onClose={() => undefined} onLegacy={() => undefined} onSaved={() => undefined} />,
  );
  fireEvent.click(screen.getByRole('button', { name: '选择回执文件' }));
  await screen.findByText('回执摘要');
  const detailsList = [...baseElement.querySelectorAll('details.exchange-diff')];
  expect(detailsList).toHaveLength(2);
  expect(detailsList.every((el) => !(el as HTMLDetailsElement).open)).toBe(true);
  fireEvent.click(screen.getByLabelText('以回执覆盖勾选的冲突项'));
  fireEvent.click(screen.getByRole('button', { name: '全选冲突项（1）' }));
  const [conflicting] = screen.getAllByLabelText<HTMLInputElement>('写入此项');
  expect(conflicting?.checked).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: /^确认写入/ }));
  await waitFor(() => expect(applyReply).toHaveBeenCalledWith({
    previewId: 'preview-collapsed', selectedPatchIds: ['local', 'clean'], conflictStrategy: 'overwrite',
  }));
});
