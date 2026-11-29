/** @vitest-environment jsdom */
/**
 * Older works stay reachable without any project selector: the 作品集 lists the works of the user's other
 * internal projects next to its own, and opening one activates the project that owns it — after the shell's
 * leave guards, with the open session's read-only choice, and without naming or badging any project.
 * The real shell, ProjectProvider, PortfolioProvider, PortfolioStore and PortfolioNavigation are mounted;
 * only the Preload surface is faked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

vi.mock('../comfyui/ComfyUiPage', () => ({ ComfyUiPage: () => createElement('div') }));
vi.mock('../prompt-workspace/PromptProvider', () => ({
  PromptProvider: (props: { children: unknown }) => props.children,
}));
vi.mock('../prompt-workspace/PromptU2', () => ({ PromptU2: () => createElement('div') }));
vi.mock('../prompt-workspace/PromptU3', () => ({ PromptU3: () => createElement('div') }));
vi.mock('../workflow/WorkflowProvider', () => ({
  WorkflowProvider: (props: { children: unknown }) => props.children,
}));
vi.mock('../workflow/WorkflowU2', () => ({ WorkflowU2: () => createElement('div') }));
vi.mock('../workflow/WorkflowU3', () => ({ WorkflowU3: () => createElement('div') }));
// U3 only shows the store's error, so the test can read what the user would be told.
vi.mock('../portfolio/PortfolioU3', async () => {
  const { usePortfolio } = await import('../portfolio/PortfolioProvider');
  return {
    PortfolioU3: () =>
      createElement('div', { 'data-probe': 'portfolio-error' }, usePortfolio().state.error ?? ''),
  };
});

import { AppShell } from './AppShell';
import { registerLeaveGuard } from './leave-guards';

interface FakeWork {
  id: string;
  kind: 'MOVIE' | 'SHORT_DRAMA';
  title: string;
}
interface FakeProject {
  projectId: string;
  name: string;
  works: FakeWork[];
}

const PROJECTS: FakeProject[] = [
  {
    projectId: '00000000-0000-4000-8000-0000000000a1',
    name: '较新的内部项目',
    works: [{ id: '00000000-0000-4000-8000-0000000000c1', kind: 'MOVIE', title: '潮汐之下' }],
  },
  {
    projectId: '00000000-0000-4000-8000-0000000000b2',
    name: '较早的内部项目',
    works: [
      { id: '00000000-0000-4000-8000-0000000000c2', kind: 'MOVIE', title: '旧港电影' },
      { id: '00000000-0000-4000-8000-0000000000c3', kind: 'SHORT_DRAMA', title: '雾港归人' },
    ],
  },
];
const [NEWER, OLDER] = PROJECTS as [FakeProject, FakeProject];

interface Session {
  projectId: string;
  readOnly: boolean;
  sessionId: string;
}
let current: Session | null;
let sequence: number;
let unreadable: number;
let catalogFails: boolean;
let openRefusal: string | null;

const api = {
  getCurrentProjectContext: vi.fn(),
  listProjects: vi.fn(),
  listProjectWorks: vi.fn(),
  openProjectById: vi.fn(),
  listRecentProjects: vi.fn(),
  openProject: vi.fn(),
  portfolio: {
    LOAD: vi.fn(),
    WORKSPACE_LOAD: vi.fn(),
    WORKSPACE_SAVE: vi.fn(),
    SEGMENT_VIEW: vi.fn(),
    MUTATE: vi.fn(),
    DRAFT_LOAD: vi.fn(),
    DRAFT_SAVE: vi.fn(),
    MEDIA: vi.fn(),
  },
  promptWorkspace: { MODEL_OPTIONS: vi.fn() },
};

const owner = (): FakeProject => {
  const found = PROJECTS.find((item) => item.projectId === current?.projectId);
  if (!found) throw new Error('no project is open');
  return found;
};

function installApi(initial: Session): void {
  current = initial;
  sequence = 1;
  unreadable = 0;
  catalogFails = false;
  openRefusal = null;
  api.getCurrentProjectContext.mockImplementation(async () =>
    current
      ? {
          projectId: current.projectId,
          sessionId: current.sessionId,
          readOnly: current.readOnly,
          projectRoot: 'redacted',
          projectDbPath: 'redacted',
          openedAt: '',
          projectFormatVersion: 1,
        }
      : null,
  );
  api.listProjects.mockImplementation(async () => ({
    projects: PROJECTS.map((item) => ({
      projectId: item.projectId,
      name: item.name,
      type: 'MOVIE',
      availability: 'AVAILABLE',
      availabilityMessage: null,
      createdAt: null,
      lastOpenedAt: null,
      lastSeenAt: '',
      isCurrent: current?.projectId === item.projectId,
    })),
  }));
  api.listProjectWorks.mockImplementation(async () => {
    if (catalogFails) throw new Error('catalog unavailable');
    return {
      works: PROJECTS.filter((item) => item.projectId !== current?.projectId).flatMap((item) =>
        item.works.map((work) => ({
          projectId: item.projectId,
          workId: work.id,
          kind: work.kind,
          title: work.title,
          sourceGap: false,
        })),
      ),
      unreadable,
    };
  });
  api.openProjectById.mockImplementation(
    async (request: { projectId: string; readOnly?: boolean }) => {
      if (openRefusal !== null)
        throw new Error(JSON.stringify({ code: 'X', message: openRefusal }));
      current = {
        projectId: request.projectId,
        readOnly: request.readOnly === true,
        sessionId: `s-${++sequence}`,
      };
      return { project: {}, sessionId: current.sessionId, readOnly: current.readOnly };
    },
  );
  api.listRecentProjects.mockResolvedValue({ projects: [] });
  api.portfolio.LOAD.mockImplementation(async () => {
    const project = owner();
    return {
      production: {
        id: 'prod',
        projectId: project.projectId,
        revision: 1,
        createdAt: '',
        updatedAt: '',
        state: {
          projectId: project.projectId,
          works: project.works.map((work) => ({
            id: work.id,
            projectId: project.projectId,
            kind: work.kind,
          })),
          divisions: [],
          segments: [],
        },
      },
      sources: {
        works: project.works.map((work) => ({ id: work.id, title: work.title, sourceGap: false })),
        divisions: [],
        characters: [],
        assets: [],
        promptHistory: null,
      },
    };
  });
  api.portfolio.WORKSPACE_LOAD.mockResolvedValue(null);
  api.portfolio.WORKSPACE_SAVE.mockImplementation(async (request: { revision: number }) => ({
    revision: request.revision + 1,
  }));
  api.portfolio.SEGMENT_VIEW.mockResolvedValue(null);
  api.portfolio.DRAFT_LOAD.mockResolvedValue(null);
  api.promptWorkspace.MODEL_OPTIONS.mockResolvedValue({ targets: [], planning: [], execution: [] });
  Object.assign(window, { hairuiboAPI: api });
}

let host: HTMLDivElement;
let root: Root;
const flush = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
  });
const settle = async (rounds = 12): Promise<void> => {
  for (let round = 0; round < rounds; round += 1) await flush();
};
const press = (element: Element | null): Promise<void> => {
  if (!element) throw new Error('element not found');
  return act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
};
const u2 = (): Element => host.querySelector('#view-portfolio .u2') ?? host;
const rowFor = (odId: string): Element | null => u2().querySelector(`[data-od-id="${odId}"]`);
const titles = (): string[] =>
  [...u2().querySelectorAll('.nav-row .grow')]
    .filter((el) => !el.closest('details:not([open])'))
    .map((el) => el.textContent ?? '');

async function expandOtherWorks(): Promise<void> {
  const section = u2().querySelector('details');
  expect(section?.open).toBe(false);
  await press(section?.querySelector('summary') ?? null);
  expect(section?.open).toBe(true);
}

async function mountPortfolio(): Promise<void> {
  window.history.replaceState(null, '', '#portfolio');
  await act(async () => {
    root.render(createElement(AppShell));
  });
  await settle();
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  Object.values(api).forEach((entry) => {
    if (typeof entry === 'function' && 'mockReset' in entry) entry.mockReset();
  });
  Object.values(api.portfolio).forEach((mock) => mock.mockReset());
  api.promptWorkspace.MODEL_OPTIONS.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('works of older internal projects in the 作品集', () => {
  it('counts only local works and reveals older works on request', async () => {
    installApi({ projectId: NEWER.projectId, readOnly: false, sessionId: 's-1' });
    await mountPortfolio();
    // Only the current writing workspace contributes to the counts.
    expect(rowFor('plat-film')?.querySelector('.sub')?.textContent).toBe('1');
    expect(rowFor('plat-drama')?.querySelector('.sub')?.textContent).toBe('0');
    await press(rowFor('plat-film'));
    await settle();
    expect(titles()).toEqual(['添加作品', '潮汐之下']);
    await expandOtherWorks();
    expect(titles()).toEqual(['添加作品', '潮汐之下', '旧港电影']);
    expect(u2().textContent).toContain('其他项目作品');
    // no project is ever named, badged or offered for selection
    for (const text of [NEWER.name, OLDER.name, '可编辑', '只读', '切换项目', '打开项目'])
      expect(document.body.textContent).not.toContain(text);
    await press(u2().querySelector('.u2-back'));
    await settle();
    await press(rowFor('plat-drama'));
    await settle();
    expect(titles()).toEqual(['添加作品']);
    await expandOtherWorks();
    expect(titles()).toEqual(['添加作品', '雾港归人']);
  });

  it('opening an older work activates its own project and lands on that work', async () => {
    installApi({ projectId: NEWER.projectId, readOnly: false, sessionId: 's-1' });
    await mountPortfolio();
    await press(rowFor('plat-film'));
    await settle();
    await expandOtherWorks();
    await press(rowFor('work-00000000-0000-4000-8000-0000000000c2'));
    await settle(30);
    expect(api.openProjectById).toHaveBeenCalledTimes(1);
    expect(api.openProjectById).toHaveBeenCalledWith({
      projectId: OLDER.projectId,
      readOnly: false,
    });
    expect(current?.projectId).toBe(OLDER.projectId);
    // the work’s overview of the owning project is shown: back to 电影台, work selected
    expect(u2().querySelector('.u2-back')?.textContent).toBe('电影台');
    expect(u2().querySelector('.u2-title')?.textContent).toBe('旧港电影');
    expect(rowFor('work-overview')?.getAttribute('aria-selected')).toBe('true');
    // the former project’s works are now the “other” ones
    await press(u2().querySelector('.u2-back'));
    await settle();
    expect(titles()).toEqual(['添加作品', '旧港电影']);
    await expandOtherWorks();
    expect(titles()).toEqual(['添加作品', '旧港电影', '潮汐之下']);
  });

  it('keeps the read-only choice of the open session', async () => {
    installApi({ projectId: NEWER.projectId, readOnly: true, sessionId: 's-1' });
    await mountPortfolio();
    await press(rowFor('plat-film'));
    await settle();
    await expandOtherWorks();
    await press(rowFor('work-00000000-0000-4000-8000-0000000000c2'));
    await settle(30);
    expect(api.openProjectById).toHaveBeenCalledWith({
      projectId: OLDER.projectId,
      readOnly: true,
    });
    expect(current?.readOnly).toBe(true);
  });

  it('unsaved work of any module keeps the user where they are (dirty-exit protection)', async () => {
    installApi({ projectId: NEWER.projectId, readOnly: false, sessionId: 's-1' });
    const guard = vi.fn(async () => false);
    const release = registerLeaveGuard(guard);
    try {
      await mountPortfolio();
      await press(rowFor('plat-film'));
      await settle();
      await expandOtherWorks();
      await press(rowFor('work-00000000-0000-4000-8000-0000000000c2'));
      await settle(20);
      expect(guard).toHaveBeenCalledWith('PROJECT_SWITCH');
      expect(api.openProjectById).not.toHaveBeenCalled();
      expect(current?.projectId).toBe(NEWER.projectId);
      expect(host.querySelector('[data-probe="portfolio-error"]')?.textContent).toContain(
        '还有未保存的内容',
      );
    } finally {
      release();
    }
  });

  it('a refused open says why, changes nothing and shows what is really open', async () => {
    installApi({ projectId: NEWER.projectId, readOnly: false, sessionId: 's-1' });
    await mountPortfolio();
    await press(rowFor('plat-film'));
    await settle();
    openRefusal = '项目文件夹不存在或已被移动';
    await expandOtherWorks();
    await press(rowFor('work-00000000-0000-4000-8000-0000000000c2'));
    await settle(30);
    expect(current?.projectId).toBe(NEWER.projectId);
    expect(host.querySelector('[data-probe="portfolio-error"]')?.textContent).toContain(
      '项目文件夹不存在或已被移动',
    );
  });

  it('a failing catalog never blocks the open project’s own works', async () => {
    installApi({ projectId: NEWER.projectId, readOnly: false, sessionId: 's-1' });
    catalogFails = true;
    await mountPortfolio();
    await press(rowFor('plat-film'));
    await settle();
    expect(titles()).toEqual(['添加作品', '潮汐之下']);
    expect(u2().textContent).not.toContain('其他项目作品');
  });

  it('says honestly that some earlier data could not be read, without changing it', async () => {
    installApi({ projectId: NEWER.projectId, readOnly: false, sessionId: 's-1' });
    unreadable = 2;
    await mountPortfolio();
    await press(rowFor('plat-film'));
    await settle();
    await expandOtherWorks();
    expect(u2().querySelector('[role="status"]')?.textContent).toContain(
      '有 2 处较早保存的数据暂时无法读取',
    );
  });
});
