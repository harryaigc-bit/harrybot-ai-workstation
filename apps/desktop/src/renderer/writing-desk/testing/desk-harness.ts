/**
 * Mounts the Writing Desk (provider + U2 + U3) on the stateful fake Preload API for one tab.
 * Call `setupDesk` at the top level of a test file; it registers the jsdom set-up / tear-down hooks.
 * Test support only.
 */
import { afterEach, beforeEach, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FeedbackProvider } from '../../shell/FeedbackProvider';
import type { ShellProject } from '../../shell/shell-types';
import { settle } from '../../testing/dom-helpers';
import { WritingDeskProvider } from '../WritingDeskProvider';
import { WritingU2 } from '../WritingU2';
import { WritingU3 } from '../WritingU3';
import type { WritingTabId } from '../writing-tabs';
import { createFakeWritingApi } from './fake-writing-api';

export type DeskFake = ReturnType<typeof createFakeWritingApi>;
export type DeskSeed = (fake: DeskFake) => void;

const PROJECT: ShellProject = {
  projectId: 'p-1',
  name: '雾港纪事',
  type: 'SHORT_DRAMA',
  readOnly: false,
  sessionId: 's-1',
};

export interface Desk {
  readonly host: HTMLDivElement;
  readonly fake: DeskFake;
  readonly mount: (seed: DeskSeed, options?: { readOnly?: boolean }) => Promise<void>;
  /** The element carrying `data-bind="<name>"`. */
  readonly field: (name: string) => HTMLInputElement | HTMLTextAreaElement;
}

export function setupDesk(tab: WritingTabId): Desk {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;
  let fake: DeskFake | null = null;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    window.localStorage.clear();
    window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
      callback(0);
      return 0;
    };
    Element.prototype.scrollTo = vi.fn();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    const mounted = root;
    await act(async () => mounted?.unmount());
    host?.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    host = null;
    root = null;
    fake = null;
  });

  const need = <T>(value: T | null, what: string): T => {
    if (value === null) throw new Error(`${what} is not mounted`);
    return value;
  };

  return {
    get host() {
      return need(host, 'host');
    },
    get fake() {
      return need(fake, 'fake API');
    },
    async mount(seed, options = {}) {
      const readOnly = options.readOnly === true;
      const created = createFakeWritingApi({ projectId: 'p-1', readOnly });
      seed(created);
      for (const work of created.works) {
        created.workspace.set(work.storyId, { tab, ...created.workspace.get(work.storyId) });
      }
      // A second mount in the same test starts from a fresh provider (a real re-open).
      await act(async () => need(root, 'root').render(null));
      fake = created;
      Object.assign(window, { hairuiboAPI: created.api });
      await act(async () => {
        need(root, 'root').render(
          createElement(
            FeedbackProvider,
            null,
            createElement(WritingDeskProvider, {
              project: { ...PROJECT, readOnly },
              readOnly,
              active: true,
              subRoute: null,
              navigate: vi.fn(),
              children: createElement('div', { className: 'module-frame' }, [
                createElement('aside', { className: 'u2', key: 'u2' }, createElement(WritingU2)),
                createElement('main', { className: 'u3', key: 'u3' }, createElement(WritingU3)),
              ]),
            }),
          ),
        );
      });
      await settle(6);
    },
    field(name) {
      const element = need(host, 'host').querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[data-bind="${name}"]`,
      );
      if (!element) throw new Error(`field ${name} not found`);
      return element;
    },
  };
}
