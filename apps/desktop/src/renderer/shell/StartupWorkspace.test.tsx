/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

const probe = vi.hoisted((): { mounts: number; unmounts: number } => ({ mounts: 0, unmounts: 0 }));

vi.mock('../comfyui/ComfyUiPage', () => {
  const Empty = (): React.ReactElement => createElement('div');
  return {
    ComfyUiPage: Empty,
  };
});

vi.mock('../prompt-workspace/PromptProvider', () => ({
  PromptProvider: (props: { children: unknown }) => props.children,
}));
vi.mock('../prompt-workspace/PromptU2', () => ({
  PromptU2: () => createElement('div'),
}));
vi.mock('../prompt-workspace/PromptU3', () => ({
  PromptU3: function Probe() {
    useEffect(() => {
      probe.mounts += 1;
      return () => {
        probe.unmounts += 1;
      };
    }, []);
    return createElement(
      'div',
      { 'data-probe': 'prompts' },
      createElement('input', { 'data-input': 'prompts' }),
    );
  },
}));

vi.mock('../workflow/WorkflowProvider', () => ({
  WorkflowProvider: (props: { children: unknown }) => props.children,
}));
vi.mock('../workflow/WorkflowU2', () => ({
  WorkflowU2: () => createElement('div'),
}));
vi.mock('../workflow/WorkflowU3', () => ({
  WorkflowU3: () => createElement('div'),
}));

// The work control lives in 作品集 (U2 head) and, without a workspace, in the module's recovery state: the real
// PortfolioU2 is mounted (so the real control is tested where the product puts it); its data is stubbed.
vi.mock('../portfolio/PortfolioProvider', () => ({
  PortfolioProvider: (props: { children: unknown }) => props.children,
  usePortfolio: () => ({ store: {}, state: {} }),
}));
vi.mock('../portfolio/portfolio-navigation-view', () => ({
  PortfolioNavigation: () => createElement('div'),
}));
vi.mock('../portfolio/PortfolioU3', () => ({
  PortfolioU3: () => createElement('div'),
}));

import { AppShell } from './AppShell';

interface FakeProject {
  projectId: string;
  name: string | null;
  type: string | null;
  availability: 'AVAILABLE' | 'MISSING' | 'MISMATCH' | 'UNREADABLE';
  availabilityMessage: string | null;
  lastOpenedAt: string | null;
}

const day = 86_400_000;
const iso = (daysAgo: number): string => new Date(Date.now() - daysAgo * day).toISOString();

const PROJECTS: FakeProject[] = [
  {
    projectId: 'p-fog',
    name: '雾港纪事',
    type: 'SHORT_DRAMA',
    availability: 'AVAILABLE',
    availabilityMessage: null,
    lastOpenedAt: iso(0),
  },
  {
    projectId: 'p-tide',
    name: '潮汐之下',
    type: 'MOVIE',
    availability: 'AVAILABLE',
    availabilityMessage: null,
    lastOpenedAt: iso(2),
  },
  {
    projectId: 'p-old',
    name: '旧通道项目',
    type: 'MOVIE',
    availability: 'MISSING',
    availabilityMessage: '项目文件夹不存在或已被移动',
    lastOpenedAt: iso(9),
  },
  {
    projectId: 'p-a',
    name: '甲',
    type: 'CUSTOM',
    availability: 'AVAILABLE',
    availabilityMessage: null,
    lastOpenedAt: iso(11),
  },
  {
    projectId: 'p-b',
    name: '乙',
    type: 'MV',
    availability: 'AVAILABLE',
    availabilityMessage: null,
    lastOpenedAt: iso(12),
  },
  {
    projectId: 'p-c',
    name: '丙',
    type: 'SERIES',
    availability: 'AVAILABLE',
    availabilityMessage: null,
    lastOpenedAt: iso(13),
  },
];

interface FakeSession {
  projectId: string;
  readOnly: boolean;
  sessionId: string;
}

let current: FakeSession | null;
let sequence: number;
let createResult: () => Promise<unknown>;
const api = {
  getCurrentProjectContext: vi.fn(),
  listProjects: vi.fn(),
  openProjectById: vi.fn(),
  createProjectWithDialog: vi.fn(),
};

function rejection(message: string): Error {
  return new Error(JSON.stringify({ code: 'HAIRUIBO_WKS_E_0001', message }));
}

function installApi(initial: FakeSession | null): void {
  current = initial;
  sequence = 1;
  createResult = async () => ({ status: 'CANCELLED' });
  api.getCurrentProjectContext.mockImplementation(async () =>
    current
      ? {
          projectId: current.projectId,
          projectRoot: 'redacted',
          projectDbPath: 'redacted',
          openedAt: iso(0),
          projectFormatVersion: 1,
          sessionId: current.sessionId,
          readOnly: current.readOnly,
        }
      : null,
  );
  api.listProjects.mockImplementation(async () => ({
    projects: PROJECTS.map((entry) => ({
      ...entry,
      createdAt: null,
      lastSeenAt: iso(0),
      isCurrent: current?.projectId === entry.projectId,
    })),
  }));
  api.openProjectById.mockImplementation(
    async (request: { projectId: string; readOnly?: boolean }) => {
      const entry = PROJECTS.find((item) => item.projectId === request.projectId);
      if (!entry) throw rejection('项目未登记，无法打开');
      if (entry.availability !== 'AVAILABLE')
        throw rejection(`无法打开项目：${entry.availabilityMessage ?? ''}`);
      const readOnly = request.readOnly === true;
      if (!(current && current.projectId === entry.projectId && current.readOnly === readOnly)) {
        current = { projectId: entry.projectId, readOnly, sessionId: `s-${++sequence}` };
      }
      return {
        project: { ...entry, createdAt: null, lastSeenAt: iso(0), isCurrent: true },
        sessionId: current.sessionId,
        readOnly,
      };
    },
  );
  api.createProjectWithDialog.mockImplementation(() => createResult());
  Object.assign(window, { hairuiboAPI: api });
}

let host: HTMLDivElement;
let root: Root;

const flush = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
  });

async function mountShell(): Promise<void> {
  await act(async () => {
    root.render(createElement(AppShell));
  });
  await flush();
  await flush();
}

const press = (element: Element | null): Promise<void> => {
  if (!element) throw new Error('element not found');
  return act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
};

/** The work that is open, read from the session itself (it has no UI). */
const openProjectId = (): string | null => current?.projectId ?? null;

/** No workspace UI of any kind: no selector, identity strip, badge, menu, dialog or setup step. */
function expectNoWorkspaceUi(): void {
  const forbidden =
    '.proj, .projbtn, .projmenu, .wk-head, .wk-recovery, .pn, .pt, .pro, [data-od-id$="-project-context"]';
  expect(host.querySelector(forbidden)).toBeNull();
  expect(document.querySelector('.dialog, .backdrop, .projmenu')).toBeNull();
  const text = document.body.textContent ?? '';
  for (const label of [
    '新建项目',
    '打开项目',
    '切换项目',
    '选择已有项目',
    '可编辑',
    '未打开工作区',
  ])
    expect(text, label).not.toContain(label);
  // the title bar: the workstation identity and the window controls only
  expect(host.querySelector('.titlebar')?.textContent).toBe('H哈睿波特 AI 工作站');
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  probe.mounts = 0;
  probe.unmounts = 0;
  window.localStorage.clear();
  window.history.replaceState(null, '', '#prompts');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  Object.values(api).forEach((mock) => mock.mockReset());
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('direct entry: the last work opens by itself and there is no workspace UI', () => {
  it('opens the most recently used project at start without any click', async () => {
    installApi(null);
    await mountShell();
    expect(api.openProjectById).toHaveBeenCalledTimes(1);
    expect(api.openProjectById).toHaveBeenCalledWith({ projectId: 'p-fog', readOnly: false });
    expect(openProjectId()).toBe('p-fog');
    expect(host.querySelector('[data-od-id="prompts-no-project"]')).toBeNull();
    expectNoWorkspaceUi();
    expect(probe.mounts).toBe(1);
  });

  it('shows no workspace label in any module, including 作品集', async () => {
    installApi(null);
    await mountShell();
    for (const id of ['portfolio', 'database', 'characters', 'workflow']) {
      await press(host.querySelector(`#u1 a[data-mod="${id}"]`));
      await flush();
      expectNoWorkspaceUi();
    }
    // the project's name, genre and mode are internal identity: not painted anywhere
    expect(document.body.textContent).not.toContain('雾港纪事');
  });

  it('leaves an already open project alone (a window reload keeps the session)', async () => {
    installApi({ projectId: 'p-tide', readOnly: false, sessionId: 's-1' });
    await mountShell();
    expect(api.openProjectById).not.toHaveBeenCalled();
    expect(openProjectId()).toBe('p-tide');
  });

  it('remembers a read-only session and reopens it read-only (internal state, no UI)', async () => {
    installApi({ projectId: 'p-fog', readOnly: true, sessionId: 's-1' });
    await mountShell();
    // the application restarts: the main process has no project open any more
    await act(async () => root.unmount());
    root = createRoot(host);
    installApi(null);
    await mountShell();
    expect(api.openProjectById).toHaveBeenCalledWith({ projectId: 'p-fog', readOnly: true });
    expect(current?.readOnly).toBe(true);
  });

  it('does not apply another project read-only memory', async () => {
    window.localStorage.setItem(
      'hairuibo.shell.lastWorkspace',
      JSON.stringify({ projectId: 'p-tide', readOnly: true }),
    );
    installApi(null);
    await mountShell();
    expect(api.openProjectById).toHaveBeenCalledWith({ projectId: 'p-fog', readOnly: false });
  });

  it('never creates, selects or configures anything in the normal case', async () => {
    installApi(null);
    await mountShell();
    expect(api.createProjectWithDialog).not.toHaveBeenCalled();
    expectNoWorkspaceUi();
    expect(host.querySelector('#u1 a[data-mod="prompts"][aria-current="page"]')).not.toBeNull();
  });
});

describe('a work that cannot be opened never locks the user out', () => {
  afterEach(() => {
    PROJECTS[0] = {
      projectId: 'p-fog',
      name: '雾港纪事',
      type: 'SHORT_DRAMA',
      availability: 'AVAILABLE',
      availabilityMessage: null,
      lastOpenedAt: iso(0),
    };
  });

  it('opens the next available work when the newest is missing and says so once, in words', async () => {
    PROJECTS[0] = {
      ...PROJECTS[0]!,
      availability: 'MISSING',
      availabilityMessage: '项目文件夹不存在或已被移动',
    };
    installApi(null);
    await mountShell();
    // the missing work is never opened; the next available one is, and nothing is created
    expect(api.openProjectById).toHaveBeenCalledTimes(1);
    expect(api.openProjectById).toHaveBeenCalledWith({ projectId: 'p-tide', readOnly: false });
    expect(openProjectId()).toBe('p-tide');
    expect(api.createProjectWithDialog).not.toHaveBeenCalled();
    expect(host.querySelector('[data-od-id="prompts-no-project"]')).toBeNull();
    expectNoWorkspaceUi();
    const toast = document.body.textContent ?? '';
    expect(toast).toContain('上次使用的数据无法打开：项目文件夹不存在或已被移动');
    expect(toast).toContain('原数据没有被改动');
  });

  it('a work whose open call is refused is skipped with the real reason', async () => {
    installApi(null);
    api.openProjectById.mockRejectedValueOnce(rejection('无法打开项目：数据库版本高于当前应用'));
    await mountShell();
    expect(api.openProjectById).toHaveBeenCalledTimes(2);
    expect(openProjectId()).toBe('p-tide');
    expect(document.body.textContent).toContain('数据库版本高于当前应用');
  });

  it('keeps the normal shell and states the real reason when no work can be opened (a failure of the database layer)', async () => {
    installApi(null);
    api.openProjectById.mockRejectedValue(rejection('数据库组件与当前运行环境不匹配'));
    await mountShell();
    // the same answer twice in a row: stop trying, it is not a problem of one work
    expect(api.openProjectById).toHaveBeenCalledTimes(2);
    const state = host.querySelector('[data-od-id="prompts-no-project"]');
    expect(state?.textContent).toContain('上次使用的《雾港纪事》无法打开');
    expect(state?.textContent).toContain('数据库组件与当前运行环境不匹配');
    expect(state?.textContent).toContain('你的数据没有被改动');
    // no selector is offered: the failure is reported, the shell and the project-free modules stay usable
    expect(host.querySelector('.projbtn, .projmenu')).toBeNull();
    expect(host.querySelector('#u1 a[data-mod="database"]')).not.toBeNull();
    expect(api.createProjectWithDialog).not.toHaveBeenCalled();
  });

  it('explains when no work exists at all, without inventing one in the renderer', async () => {
    installApi(null);
    api.listProjects.mockImplementation(async () => ({ projects: [] }));
    await mountShell();
    expect(host.querySelector('[data-od-id="prompts-no-project"]')?.textContent).toContain(
      '默认工作区未能创建',
    );
    expect(api.openProjectById).not.toHaveBeenCalled();
    expect(api.createProjectWithDialog).not.toHaveBeenCalled();
  });
});

describe('module restoration across starts (internal state)', () => {
  const goTo = (id: string): Promise<void> => press(host.querySelector(`#u1 a[data-mod="${id}"]`));
  const active = (): string | null =>
    host.querySelector('#u1 [aria-current="page"]')?.getAttribute('data-mod') ?? null;

  beforeEach(() => window.history.replaceState(null, '', '#'));

  it('opens 工作流 for a project that has no saved navigation state', async () => {
    installApi({ projectId: 'p-fog', readOnly: false, sessionId: 's-1' });
    await mountShell();
    expect(active()).toBe('workflow');
  });

  it('starts on 工作流 on a first launch, then restores the last module after a restart', async () => {
    installApi(null);
    await mountShell();
    expect(active()).toBe('workflow');
    await goTo('database');
    expect(window.localStorage.getItem('hairuibo.shell.projectModule.p-fog')).toBe('database');
    // restart: the main process has no project open, the registry still lists the same project
    await act(async () => root.unmount());
    root = createRoot(host);
    window.history.replaceState(null, '', '#');
    installApi(null);
    await mountShell();
    expect(active()).toBe('database');
  });

  it('keeps a separate last module per project and restores it on the next start of that project', async () => {
    installApi({ projectId: 'p-fog', readOnly: false, sessionId: 's-1' });
    await mountShell();
    await goTo('database');
    expect(window.localStorage.getItem('hairuibo.shell.projectModule.p-fog')).toBe('database');
    // another project is the open one at the next start (a different registry order is internal state)
    await act(async () => root.unmount());
    root = createRoot(host);
    window.history.replaceState(null, '', '#');
    installApi({ projectId: 'p-tide', readOnly: false, sessionId: 's-2' });
    await mountShell();
    expect(active()).toBe('workflow');
    await goTo('prompts');
    expect(window.localStorage.getItem('hairuibo.shell.projectModule.p-tide')).toBe('prompts');
    expect(window.localStorage.getItem('hairuibo.shell.projectModule.p-fog')).toBe('database');
  });

  it('opens a project on its saved module when the application starts', async () => {
    window.localStorage.setItem('hairuibo.shell.projectModule.p-fog', 'portfolio');
    window.localStorage.setItem('hairuibo.shell.projectModule.p-tide', 'workflow');
    installApi({ projectId: 'p-tide', readOnly: false, sessionId: 's-1' });
    await mountShell();
    expect(active()).toBe('workflow');
  });

  it('ignores a saved module that no longer exists', async () => {
    window.localStorage.setItem('hairuibo.shell.projectModule.p-fog', 'gone');
    installApi({ projectId: 'p-fog', readOnly: false, sessionId: 's-1' });
    await mountShell();
    expect(active()).toBe('workflow');
  });

  it('an explicit address (deep link) still wins on start', async () => {
    window.history.replaceState(null, '', '#characters');
    window.localStorage.setItem('hairuibo.shell.projectModule.p-fog', 'workflow');
    installApi({ projectId: 'p-fog', readOnly: false, sessionId: 's-1' });
    await mountShell();
    expect(active()).toBe('characters');
  });

  it('restores the module of a read-only session as well', async () => {
    window.localStorage.setItem('hairuibo.shell.projectModule.p-fog', 'database');
    installApi({ projectId: 'p-fog', readOnly: true, sessionId: 's-1' });
    await mountShell();
    expect(active()).toBe('database');
  });
});
