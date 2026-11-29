/**
 * Mounts the 工作流 (provider + U2 + U3) on the stateful fake Preload API. Call `setupWorkflow` at the
 * top level of a test file; it registers the jsdom set-up / tear-down hooks. Test support only.
 */
import { afterEach, beforeEach, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FeedbackProvider } from '../../shell/FeedbackProvider';
import type { ShellProject } from '../../shell/shell-types';
import { settle } from '../../testing/dom-helpers';
import { WorkflowProvider } from '../WorkflowProvider';
import { WorkflowU2 } from '../WorkflowU2';
import { WorkflowU3 } from '../WorkflowU3';
import type { WorkflowViewId } from '../workflow-view';
import { createFakeWorkflowApi } from './fake-workflow-api';
import type { FakeWorkflowOptions, WorkflowFake } from './fake-workflow-api';

export type WorkflowSeed = (fake: WorkflowFake) => void;

export interface WorkflowRig {
  readonly host: HTMLDivElement;
  readonly fake: WorkflowFake;
  readonly navigate: ReturnType<typeof vi.fn>;
  readonly mount: (seed?: WorkflowSeed, options?: FakeWorkflowOptions, view?: WorkflowViewId) => Promise<void>;
}

export function setupWorkflow(): WorkflowRig {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;
  let fake: WorkflowFake | null = null;
  const navigate = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    navigate.mockClear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    const mounted = root;
    await act(async () => mounted?.unmount());
    host?.remove();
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
    navigate,
    async mount(seed, options = {}, view = 'export') {
      const created = createFakeWorkflowApi(options);
      seed?.(created);
      fake = created;
      Object.assign(window, { hairuiboAPI: created.api });
      const project: ShellProject = {
        projectId: 'p-1',
        name: '雾港纪事',
        type: 'MOVIE',
        readOnly: options.readOnly === true,
        sessionId: 's-1',
      };
      const slot = {
        project,
        readOnly: project.readOnly,
        active: true,
        subRoute: view,
        navigate,
      };
      await act(async () => {
        need(root, 'root').render(
          createElement(
            FeedbackProvider,
            null,
            createElement(WorkflowProvider, {
              ...slot,
              children: createElement('div', { className: 'module-frame' }, [
                createElement('aside', { className: 'u2', key: 'u2' }, createElement(WorkflowU2)),
                createElement('main', { className: 'u3', key: 'u3' }, createElement(WorkflowU3)),
              ]),
            }),
          ),
        );
      });
      await settle(10);
    },
  };
}
