/**
 * Mounts the 角色库 (provider + U2 + U3) on the stateful fake Preload API. Call `setupCharacters` at
 * the top level of a test file; it registers the jsdom set-up / tear-down hooks. Test support only.
 */
import { afterEach, beforeEach, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FeedbackProvider } from '../../shell/FeedbackProvider';
import type { ShellProject } from '../../shell/shell-types';
import { settle } from '../../testing/dom-helpers';
import { CharactersProvider } from '../CharactersProvider';
import { CharactersU2 } from '../CharactersU2';
import { CharactersU3 } from '../CharactersU3';
import { createFakeCharactersApi } from './fake-characters-api';
import type { CharactersFake } from './fake-characters-api';

export type CharactersSeed = (fake: CharactersFake) => void;

const PROJECT: ShellProject = {
  projectId: 'p-1',
  name: '雾港纪事',
  type: 'SHORT_DRAMA',
  readOnly: false,
  sessionId: 's-1',
};

export interface MountOptions {
  readonly readOnly?: boolean;
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly subRoute?: string | ((fake: CharactersFake) => string);
}

export interface CharactersRig {
  readonly host: HTMLDivElement;
  readonly fake: CharactersFake;
  readonly mount: (seed: CharactersSeed, options?: MountOptions) => Promise<void>;
  /** Re-renders with another project (the fake keeps its data) to prove selection is per project. */
  readonly switchProject: (projectId: string, sessionId: string) => Promise<void>;
  readonly unmount: () => Promise<void>;
  /** The autosaving field with `data-bind="c-<id>"`. */
  readonly field: (id: string) => HTMLInputElement | HTMLTextAreaElement;
}

export function setupCharacters(): CharactersRig {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;
  let fake: CharactersFake | null = null;
  let current: { project: ShellProject; readOnly: boolean; subRoute?: string } | null = null;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    window.localStorage.clear();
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
    current = null;
  });

  const need = <T>(value: T | null, what: string): T => {
    if (value === null) throw new Error(`${what} is not mounted`);
    return value;
  };

  const render = async (): Promise<void> => {
    const state = need(current, 'project');
    await act(async () => {
      need(root, 'root').render(
        createElement(
          FeedbackProvider,
          null,
          createElement(CharactersProvider, {
            project: state.project,
            readOnly: state.readOnly,
            active: true,
            subRoute: state.subRoute ?? null,
            navigate: vi.fn(),
            children: createElement('div', { className: 'module-frame' }, [
              createElement('aside', { className: 'u2', key: 'u2' }, createElement(CharactersU2)),
              createElement('main', { className: 'u3', key: 'u3' }, createElement(CharactersU3)),
            ]),
          }),
        ),
      );
    });
    await settle(8);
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
      const projectId = options.projectId ?? PROJECT.projectId;
      const created = createFakeCharactersApi({ projectId, readOnly });
      seed(created);
      fake = created;
      Object.assign(window, { hairuiboAPI: created.api });
      current = {
        project: { ...PROJECT, projectId, readOnly, sessionId: options.sessionId ?? 's-1' },
        readOnly,
        subRoute: typeof options.subRoute === 'function' ? options.subRoute(created) : options.subRoute,
      };
      await act(async () => need(root, 'root').render(null));
      await render();
    },
    async switchProject(projectId, sessionId) {
      const state = need(current, 'project');
      current = { ...state, project: { ...state.project, projectId, sessionId } };
      await render();
    },
    async unmount() {
      await act(async () => need(root, 'root').render(null));
    },
    field(id) {
      const element = need(host, 'host').querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[data-bind="c-${id}"]`,
      );
      if (!element) throw new Error(`field ${id} not found`);
      return element;
    },
  };
}
