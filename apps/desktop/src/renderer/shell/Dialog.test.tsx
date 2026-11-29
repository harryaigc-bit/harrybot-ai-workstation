/** @vitest-environment jsdom */
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Dialog } from './Dialog';

afterEach(cleanup);

it('lets the topmost confirmation own Tab and Escape without activating its parent', () => {
  const closeParent = vi.fn();
  const closeChild = vi.fn();
  function NestedDialogs(): React.ReactElement {
    const [confirming, setConfirming] = useState(false);
    return (
      <Dialog title="父弹窗" onClose={closeParent} footer={<button type="button">父操作</button>}>
        <button type="button" onClick={() => setConfirming(true)}>
          打开确认
        </button>
        {confirming && (
          <Dialog
            title="确认"
            onClose={() => {
              closeChild();
              setConfirming(false);
            }}
            footer={
              <>
                <button type="button">返回</button>
                <button type="button">确认操作</button>
              </>
            }
          >
            <input aria-label="确认名称" />
          </Dialog>
        )}
      </Dialog>
    );
  }
  render(<NestedDialogs />);
  fireEvent.click(screen.getByRole('button', { name: '打开确认' }));
  const child = within(screen.getByRole('dialog', { name: '确认' }));
  const middle = child.getByRole('button', { name: '返回' });
  middle.focus();
  const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  document.dispatchEvent(tab);
  expect(tab.defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(middle);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(closeChild).toHaveBeenCalledOnce();
  expect(closeParent).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog', { name: '确认' })).toBeNull();
  expect(screen.getByRole('dialog', { name: '父弹窗' })).toBeTruthy();
});
