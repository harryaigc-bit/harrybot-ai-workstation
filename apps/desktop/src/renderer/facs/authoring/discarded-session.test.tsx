/** @vitest-environment jsdom */
/**
 * A draft the user discarded with 不保存 must never come back. The real head preview reports its camera while
 * it is torn down; that report used to reach the owner after the workspace had asked it to forget the draft
 * (found by the real-Electron smoke), so the discarded edit reappeared when the expression was opened again.
 */
import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FacsWorkspaceSnapshot } from '../ui-contract/types';
import type { AuthoringApi } from './authoring-api';
import { ExpressionAuthoringWorkspace } from './ExpressionAuthoringWorkspace';
import { NoopFacialPreviewDriver } from './facial-preview-driver';

vi.mock('../HeadPreview', () => ({
  default: function HeadPreviewStub(props: {
    onCameraStateChange?: (camera: {
      position: [number, number, number];
      target: [number, number, number];
    }) => void;
  }) {
    const report = props.onCameraStateChange;
    useEffect(
      () => () => {
        report?.({ position: [0, 0.2, 2.5], target: [0, 0, 0] });
      },
      [report],
    );
    return <div data-testid="head-stub" />;
  },
}));

const api: AuthoringApi = {
  knowledgeStatus: () => Promise.reject(new Error('unused')),
  getAnatomy: () => Promise.reject(new Error('unused')),
  search: () =>
    Promise.resolve({
      ok: false,
      error: { code: 'X', message: 'down', category: 'UNAVAILABLE', recoverable: false },
    } as never),
  getBuiltIn: () => Promise.reject(new Error('unused')),
  listBuiltIns: () => Promise.resolve({ ok: true, data: [] }),
  load: () => Promise.reject(new Error('unused')),
  save: () => Promise.reject(new Error('unused')),
};

afterEach(cleanup);

describe('a discarded draft stays discarded', () => {
  it('nothing reaches the owner after 不保存, not even the preview teardown report', async () => {
    const sessions = new Map<string, FacsWorkspaceSnapshot>();
    const onClose = vi.fn();
    const view = render(
      <ExpressionAuthoringWorkspace
        target={{ kind: 'new' }}
        api={api}
        driver={new NoopFacialPreviewDriver()}
        onClose={onClose}
        onSessionChange={(snapshot) => {
          if (snapshot.dirty) sessions.set('new', snapshot);
          else sessions.delete('new');
        }}
        onDiscard={() => {
          sessions.delete('new');
        }}
      />,
    );
    await screen.findByTestId('au-browser-unavailable');
    fireEvent.change(screen.getByLabelText('AU 编号'), { target: { value: 'AU12' } });
    fireEvent.click(screen.getByText('添加'));
    await waitFor(() => expect(sessions.has('new')).toBe(true));

    fireEvent.click(screen.getByTestId('authoring-back'));
    fireEvent.click(await screen.findByTestId('leave-discard'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    view.unmount(); // the stub reports its camera while it unmounts
    expect(sessions.size).toBe(0);
  });
});
