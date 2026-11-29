import { describe, expect, it, vi } from 'vitest';
import type { ProjectEntrySummary } from '@hairuibo/ipc-contracts';
import { restoreWorkspace } from './startup-restore';
import type { RestoreApi } from './startup-restore';

function entry(overrides: Partial<ProjectEntrySummary> = {}): ProjectEntrySummary {
  return {
    projectId: 'p-1',
    name: '雾港纪事',
    type: 'MOVIE',
    availability: 'AVAILABLE',
    availabilityMessage: null,
    createdAt: null,
    lastOpenedAt: null,
    lastSeenAt: '2026-10-21T00:00:00.000Z',
    isCurrent: false,
    ...overrides,
  };
}

function api(entries: ProjectEntrySummary[], open?: () => Promise<unknown>) {
  const openProjectById = vi.fn(open ?? (async () => ({})));
  const listProjects = vi.fn(async () => ({ projects: entries }));
  return { listProjects, openProjectById } satisfies RestoreApi;
}

describe('startup restoration', () => {
  it('reopens the newest workspace of the registry in the remembered mode', async () => {
    const fake = api([entry({ projectId: 'p-new' }), entry({ projectId: 'p-old' })]);
    const outcome = await restoreWorkspace(fake, { projectId: 'p-new', readOnly: true });
    expect(outcome).toEqual({
      kind: 'restored',
      projectId: 'p-new',
      readOnly: true,
      skipped: [],
    });
    expect(fake.openProjectById).toHaveBeenCalledWith({ projectId: 'p-new', readOnly: true });
  });

  it('opens editable when the remembered mode belongs to another project or is missing', async () => {
    const fake = api([entry({ projectId: 'p-new' })]);
    await restoreWorkspace(fake, { projectId: 'p-other', readOnly: true });
    await restoreWorkspace(fake, null);
    expect(fake.openProjectById).toHaveBeenNthCalledWith(1, {
      projectId: 'p-new',
      readOnly: false,
    });
    expect(fake.openProjectById).toHaveBeenNthCalledWith(2, {
      projectId: 'p-new',
      readOnly: false,
    });
  });

  it('does nothing when the newest workspace is already open', async () => {
    const fake = api([entry({ isCurrent: true })]);
    expect(await restoreWorkspace(fake, null)).toEqual({ kind: 'already-open' });
    expect(fake.openProjectById).not.toHaveBeenCalled();
  });

  it('skips an unavailable newest workspace without opening it, opens the next available one and reports the skipped one', async () => {
    const fake = api([
      entry({
        projectId: 'p-new',
        name: '雾港纪事',
        availability: 'MISSING',
        availabilityMessage: '项目文件夹不存在或已被移动',
      }),
      entry({ projectId: 'p-old', name: '旧作品' }),
    ]);
    const outcome = await restoreWorkspace(fake, null);
    expect(outcome).toEqual({
      kind: 'restored',
      projectId: 'p-old',
      readOnly: false,
      skipped: [{ name: '雾港纪事', message: '项目文件夹不存在或已被移动' }],
    });
    expect(fake.openProjectById).toHaveBeenCalledTimes(1);
    expect(fake.openProjectById).toHaveBeenCalledWith({ projectId: 'p-old', readOnly: false });
  });

  it('a work whose open call is refused is skipped with the real reason', async () => {
    let calls = 0;
    const fake = api([entry({ projectId: 'p-new' }), entry({ projectId: 'p-old' })], async () => {
      calls += 1;
      if (calls === 1)
        throw new Error(JSON.stringify({ code: 'X', message: '无法打开项目：数据库版本较新' }));
      return {};
    });
    const outcome = await restoreWorkspace(fake, null);
    expect(outcome).toMatchObject({
      kind: 'restored',
      projectId: 'p-old',
      skipped: [{ message: '无法打开项目：数据库版本较新' }],
    });
  });

  it('reports a recovery state with the first real reason when no work is available, and opens nothing', async () => {
    const fake = api([
      entry({ projectId: 'p-new', availability: 'MISSING', availabilityMessage: '文件夹不存在' }),
      entry({ projectId: 'p-old', availability: 'UNREADABLE', availabilityMessage: '无法读取' }),
    ]);
    expect(await restoreWorkspace(fake, null)).toEqual({
      kind: 'recovery',
      recovery: { name: '雾港纪事', message: '文件夹不存在', empty: false },
    });
    expect(fake.openProjectById).not.toHaveBeenCalled();
  });

  it('stops after two identical refusals in a row (a failure of the database layer, not of one work)', async () => {
    const fake = api(
      [entry({ projectId: 'a' }), entry({ projectId: 'b' }), entry({ projectId: 'c' })],
      async () => {
        throw new Error(JSON.stringify({ code: 'X', message: '数据库组件与当前运行环境不匹配' }));
      },
    );
    const outcome = await restoreWorkspace(fake, null);
    expect(outcome).toMatchObject({
      kind: 'recovery',
      recovery: { message: '数据库组件与当前运行环境不匹配' },
    });
    expect(fake.openProjectById).toHaveBeenCalledTimes(2);
  });

  it('keeps the real refusal of the open call as the reason', async () => {
    const fake = api([entry()], async () => {
      throw new Error(JSON.stringify({ code: 'X', message: '无法打开项目：数据库版本较新' }));
    });
    const outcome = await restoreWorkspace(fake, null);
    expect(outcome).toMatchObject({
      kind: 'recovery',
      recovery: { name: '雾港纪事', message: '无法打开项目：数据库版本较新', empty: false },
    });
  });

  it('reports an unreadable registry and an empty one as recovery states, never as success', async () => {
    const broken: RestoreApi = {
      listProjects: async () => {
        throw new Error(JSON.stringify({ code: 'X', message: '无法读取项目列表' }));
      },
      openProjectById: vi.fn(),
    };
    expect(await restoreWorkspace(broken, null)).toMatchObject({
      kind: 'recovery',
      recovery: { message: '无法读取项目列表', empty: false },
    });
    expect(await restoreWorkspace(api([]), null)).toMatchObject({
      kind: 'recovery',
      recovery: { empty: true },
    });
  });
});
