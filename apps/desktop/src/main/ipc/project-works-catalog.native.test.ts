/**
 * Works of the other registered projects (the 作品集 lists them because there is no project selector)
 * against REAL services: real project databases, the real project / work handlers.
 *
 * The catalog is read-only: it never opens a session, never touches the open project and never changes
 * the data of another project. A missing or damaged project is counted and skipped.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_CHANNELS, WORK_CHANNELS as W } from '@hairuibo/ipc-contracts';
import { PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerPortfolioHandlers } from './portfolio-handlers';
import { registerWorkHandlers } from './work-handlers';
import { call, createProject, expectNoLeaks, fail, newBase, usePaths } from './native-harness';

const digest = (file: string): string =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

describe('project works catalog → real services (native)', () => {
  const base = newBase('works-catalog');
  let parent: string;
  const projects: Record<string, { projectId: string; root: string }> = {};
  const project = (key: string): { projectId: string; root: string } => {
    const found = projects[key];
    if (!found) throw new Error(`no project ${key}`);
    return found;
  };

  const addWork = async (
    projectId: string,
    title: string,
    category: 'MOVIE' | 'SHORT_DRAMA',
  ): Promise<void> => {
    const created = await call(W.CREATE, { projectId, title });
    await call(W.SET_CATEGORY, { projectId, storyId: created.storyId, category });
  };
  const catalog = async (): Promise<any> => call(PROJECT_CHANNELS.LIST_WORKS, {});
  const titles = (works: any[]): string[] => works.map((item) => item.title).sort();

  beforeAll(async () => {
    parent = usePaths(base).parent;
    registerProjectHandlers();
    registerStoryHandlers();
    registerCharacterHandlers();
    registerPortfolioHandlers();
    registerWorkHandlers();
    // an older project with a film and a short drama, one without any work, a newer one with a film
    projects['old'] = await createProject(parent, '较早的项目', 'MOVIE');
    await addWork(project('old').projectId, '旧港电影', 'MOVIE');
    await addWork(project('old').projectId, '雾港归人', 'SHORT_DRAMA');
    projects['empty'] = await createProject(parent, '空项目', 'MOVIE');
    projects['new'] = await createProject(parent, '较新的项目', 'MOVIE');
    await addWork(project('new').projectId, '潮汐之下', 'MOVIE');
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('lists the works of the other projects and leaves the open project out', async () => {
    const result = await catalog();
    expect(result.unreadable).toBe(0);
    expect(titles(result.works)).toEqual(['旧港电影', '雾港归人']);
    expect(result.works.every((item: any) => item.projectId === project('old').projectId)).toBe(
      true,
    );
    expect(result.works.map((item: any) => item.kind).sort()).toEqual(['MOVIE', 'SHORT_DRAMA']);
    expect(result.works.every((item: any) => item.sourceGap === false)).toBe(true);
  });

  it('exposes no path, project name or project type', async () => {
    const result = await catalog();
    const text = JSON.stringify(result);
    for (const secret of ['较早的项目', '较新的项目', '空项目', parent, 'project.db'])
      expect(text).not.toContain(secret);
    for (const entry of result.works)
      expect(Object.keys(entry).sort()).toEqual([
        'kind',
        'projectId',
        'sourceGap',
        'title',
        'workId',
      ]);
  });

  it('is read-only: the open session and the data of the other projects stay as they were', async () => {
    const before = await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT);
    const file = join(project('old').root, 'project.db');
    const hash = digest(file);
    await catalog();
    await catalog();
    expect(await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT)).toEqual(before);
    expect(digest(file)).toBe(hash);
  });

  it('opening the owning project keeps ownership and permission; the catalog follows the open project', async () => {
    const old = project('old');
    const opened = await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: old.projectId });
    expect(opened.project.projectId).toBe(old.projectId);
    expect(opened.readOnly).toBe(false);
    const result = await catalog();
    expect(titles(result.works)).toEqual(['潮汐之下']);
    expect(result.works[0].projectId).toBe(project('new').projectId);
    // read-only is kept when the user works that way
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: old.projectId, readOnly: true });
    expect((await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT)).readOnly).toBe(true);
    expect(titles((await catalog()).works)).toEqual(['潮汐之下']);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: project('new').projectId });
  });

  it('with no project open every work is listed', async () => {
    await call(PROJECT_CHANNELS.CLOSE);
    expect(titles((await catalog()).works)).toEqual(['旧港电影', '潮汐之下', '雾港归人']);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: project('new').projectId });
  });

  it('a moved project is counted, not an error', async () => {
    const old = project('old');
    const moved = `${old.root}-moved`;
    renameSync(old.root, moved);
    try {
      const result = await catalog();
      expect(result.unreadable).toBe(1);
      expect(result.works).toEqual([]);
    } finally {
      renameSync(moved, old.root);
    }
    expect((await catalog()).unreadable).toBe(0);
  });

  it('a damaged project database is counted and left exactly as it is', async () => {
    const file = join(project('empty').root, 'project.db');
    const original = readFileSync(file);
    writeFileSync(file, Buffer.from('this is not a database'));
    const damaged = digest(file);
    try {
      const result = await catalog();
      expect(result.unreadable).toBe(1);
      expect(titles(result.works)).toEqual(['旧港电影', '雾港归人']);
      expect(digest(file)).toBe(damaged);
    } finally {
      writeFileSync(file, original);
    }
  });

  it('refuses a request that carries anything', async () => {
    expect(
      await fail(PROJECT_CHANNELS.LIST_WORKS, call(PROJECT_CHANNELS.LIST_WORKS, { x: 1 })),
    ).toMatchObject({ code: PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID });
  });
});
