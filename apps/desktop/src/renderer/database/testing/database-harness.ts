/**
 * Mounts the 数据库 (provider + U2 + U3) on the stateful fake Preload API. Call `setupDatabase` at the
 * top level of a test file; it registers the jsdom set-up / tear-down hooks. Test support only.
 */
import { afterEach, beforeEach, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FeedbackProvider } from '../../shell/FeedbackProvider';
import type { ShellProject } from '../../shell/shell-types';
import { settle } from '../../testing/dom-helpers';
import { DatabaseModuleProvider } from '../reference/ReferenceNav';
import { createFakeReferenceApi } from '../reference/testing/fake-reference-api';
import type { ReferenceFake } from '../reference/testing/fake-reference-api';
import { DatabaseU2 } from '../DatabaseU2';
import { DatabaseU3 } from '../DatabaseU3';
import { createFakeDatabaseApi } from './fake-database-api';
import type { DatabaseFake } from './fake-database-api';

export type DatabaseSeed = (fake: DatabaseFake) => void;

const PROJECT: ShellProject = {
  projectId: 'p-1',
  name: '雾港纪事',
  type: 'SHORT_DRAMA',
  readOnly: false,
  sessionId: 's-1',
};

export interface MountOptions {
  readonly readOnly?: boolean;
  /** Mount without an open project. */
  readonly noProject?: boolean;
  readonly subRoute?: string | null;
  /** The reference library (the delivered package): `missing` unless the test asks for `ready`. */
  readonly reference?: 'ready' | 'missing' | 'invalid';
}

export interface DatabaseRig {
  readonly host: HTMLDivElement;
  readonly fake: DatabaseFake;
  readonly reference: ReferenceFake;
  readonly mount: (seed: DatabaseSeed, options?: MountOptions) => Promise<void>;
  readonly unmount: () => Promise<void>;
}

export function setupDatabase(): DatabaseRig {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;
  let fake: DatabaseFake | null = null;
  let reference: ReferenceFake | null = null;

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
    reference = null;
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
    get reference() {
      return need(reference, 'fake reference API');
    },
    async mount(seed, options = {}) {
      const readOnly = options.readOnly === true;
      const created = createFakeDatabaseApi({ readOnly });
      seed(created);
      fake = created;
      reference = createFakeReferenceApi({ state: options.reference ?? 'missing' });
      Object.assign(window, {
        hairuiboAPI: { ...created.api, referenceLibrary: reference.api },
      });
      await act(async () => need(root, 'root').render(null));
      await act(async () => {
        need(root, 'root').render(
          createElement(
            FeedbackProvider,
            null,
            createElement(DatabaseModuleProvider, {
              project: options.noProject === true ? null : { ...PROJECT, readOnly },
              readOnly,
              active: true,
              subRoute: options.subRoute ?? null,
              navigate: vi.fn(),
              children: createElement('div', { className: 'module-frame' }, [
                createElement('aside', { className: 'u2', key: 'u2' }, createElement(DatabaseU2)),
                createElement('main', { className: 'u3', key: 'u3' }, createElement(DatabaseU3)),
              ]),
            }),
          ),
        );
      });
      await settle(8);
    },
    async unmount() {
      await act(async () => need(root, 'root').render(null));
    },
  };
}
