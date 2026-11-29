/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
it('offers the Prompt module as the first U1 entry of the application shell', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(window, { hairuiboAPI: { getAppVersion: async () => ({ version: 'test' }) } });
  const element = document.createElement('div');
  const root = createRoot(element);
  await act(async () => root.render(createElement(App)));
  // The shell reads the session (and, with none open, tries to restore the last workspace) before it shows.
  for (let round = 0; round < 6; round += 1) await act(async () => Promise.resolve());
  const entries = [...element.querySelectorAll('#u1 a[data-mod]')].map(
    (entry) => entry.textContent,
  );
  expect(entries[0]).toBe('提示词');
  await act(async () => root.unmount());
});
