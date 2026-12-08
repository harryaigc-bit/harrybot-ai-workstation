/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { AgentSettingsChange, AgentStatus } from '../../shared/agent';
import { FeedbackProvider } from './FeedbackProvider';
import { GeminiMcpApprovalDialog } from './GeminiMcpApprovalDialog';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('shows a pending request globally and approves it only after confirmation', async () => {
  let changed: ((update: AgentSettingsChange) => void) | undefined;
  const config: NonNullable<AgentStatus['geminiMcp']> = {
    running: true, projectId: 'p', address: 'https://a.example.com/mcp', production: false, approvals: [],
  };
  const status = vi.fn().mockResolvedValue({ geminiMcp: config });
  const approveGeminiMcp = vi.fn().mockResolvedValue({ geminiMcp: config });
  vi.stubGlobal('hairuiboAgent', {
    status, approveGeminiMcp,
    onSettingsChanged: (listener: (update: AgentSettingsChange) => void) => { changed = listener; return () => {}; },
  });
  render(<FeedbackProvider>
    <GeminiMcpApprovalDialog project={{ projectId: 'p', name: '临时作品', type: null, readOnly: false, sessionId: 's' }}
      onOpenSettings={vi.fn()} />
  </FeedbackProvider>);
  expect(screen.queryByRole('dialog')).toBeNull();
  const id = 'request-ca348f';
  act(() => changed?.({ geminiMcp: { ...config, approvals: [{ id, expiresAt: Date.now() + 60_000 }] } }));
  expect(screen.getByRole('dialog', { name: '收到 Gemini 连接授权请求' })).toBeTruthy();
  expect(screen.getByText('ca348f')).toBeTruthy();
  expect(screen.getByText(/剩余 \d+s/u)).toBeTruthy();
  expect(screen.getByText(/本地创作库已授权/u)).toBeTruthy();
  expect(approveGeminiMcp).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认允许连接' }));
  expect(approveGeminiMcp).toHaveBeenCalledWith(id);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('status').textContent).toContain('已确认授权');
});
