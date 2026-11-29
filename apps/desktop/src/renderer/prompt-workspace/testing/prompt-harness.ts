/**
 * Mounts the 提示词 (provider + U2 + U3) on the stateful fake Preload API. Call `setupPrompt` at the
 * top level of a test file; it registers the jsdom set-up / tear-down hooks. Test support only.
 */
import { afterEach, beforeEach, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ApiSettingsProvider, useApiSettings } from '../../api-settings/ApiSettingsProvider';
import { FeedbackProvider } from '../../shell/FeedbackProvider';
import type { ShellProject } from '../../shell/shell-types';
import { settle } from '../../testing/dom-helpers';
import { PromptProvider } from '../PromptProvider';
import { PromptU2 } from '../PromptU2';
import { PromptU3 } from '../PromptU3';
import { createFakePromptApi } from './fake-prompt-api';
import type { FakePromptOptions, PromptFake } from './fake-prompt-api';

export type PromptSeed = (fake: PromptFake) => void;

export interface PromptRig {
  readonly host: HTMLDivElement;
  readonly fake: PromptFake;
  readonly navigate: ReturnType<typeof vi.fn>;
  readonly mount: (seed?: PromptSeed, options?: FakePromptOptions) => Promise<void>;
  readonly unmount: () => Promise<void>;
  /** What another module (总设置) does after it saved the Prompt API: reloads the shared settings. */
  readonly reloadApiSettingsElsewhere: () => Promise<void>;
}

export function setupPrompt(): PromptRig {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;
  let fake: PromptFake | null = null;
  let reloadShared: (() => Promise<void>) | null = null;
  let navSpy = vi.fn();
  /** Stands in for 总设置: a consumer of the same shared provider that is not part of the 提示词. */
  function SettingsElsewhere(): null {
    reloadShared = useApiSettings().reload;
    return null;
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    window.localStorage.clear();
    Element.prototype.scrollTo = vi.fn();
    window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
      callback(0);
      return 0;
    };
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
    get navigate() {
      return navSpy;
    },
    async mount(seed, options = {}) {
      const created = createFakePromptApi(options);
      seed?.(created);
      fake = created;
      navSpy = vi.fn();
      Object.assign(window, { hairuiboAPI: created.api });
      const project: ShellProject = {
        projectId: 'p-1',
        name: '雾港纪事',
        type: 'SHORT_DRAMA',
        readOnly: options.readOnly === true,
        sessionId: 's-1',
      };
      await act(async () => need(root, 'root').render(null));
      await act(async () => {
        need(root, 'root').render(
          createElement(
            FeedbackProvider,
            null,
            // the shell's one shared Prompt / Video API state (AppShell mounts it the same way)
            createElement(
              ApiSettingsProvider,
              null,
              createElement(SettingsElsewhere),
              createElement(PromptProvider, {
                project,
                readOnly: project.readOnly,
                active: true,
                subRoute: null,
                navigate: navSpy,
                children: createElement('div', { className: 'module-frame' }, [
                  createElement('aside', { className: 'u2', key: 'u2' }, createElement(PromptU2)),
                  createElement(
                    'main',
                    { className: 'u3', key: 'u3' },
                    createElement(PromptU3, {
                      project,
                      readOnly: project.readOnly,
                      active: true,
                      subRoute: null,
                      navigate: navSpy,
                    }),
                  ),
                ]),
              }),
            ),
          ),
        );
      });
      await settle(10);
    },
    async unmount() {
      await act(async () => need(root, 'root').render(null));
    },
    async reloadApiSettingsElsewhere() {
      const reload = need(reloadShared, 'shared API settings');
      await act(async () => reload());
      await settle(10);
    },
  };
}
