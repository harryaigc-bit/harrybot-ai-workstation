import { describe, expect, it } from 'vitest';
import type { ProjectWorkEntry } from '@hairuibo/ipc-contracts';
import { readWorksCatalog } from './project-works-catalog';

const work = (projectId: string, workId: string, title: string): ProjectWorkEntry => ({
  projectId,
  workId,
  kind: 'MOVIE',
  title,
  sourceGap: false,
});

describe('works catalog over several projects', () => {
  it('collects the works of every project in order', () => {
    const catalog = readWorksCatalog(
      [
        { projectId: 'a', projectPath: '/a' },
        { projectId: 'b', projectPath: '/b' },
      ],
      (projectId) => [work(projectId, `${projectId}1`, `作品${projectId}`)],
    );
    expect(catalog).toEqual({
      works: [work('a', 'a1', '作品a'), work('b', 'b1', '作品b')],
      unreadable: 0,
    });
  });

  it('one unreadable project is counted and never hides the works of the others', () => {
    const catalog = readWorksCatalog(
      [
        { projectId: 'a', projectPath: '/a' },
        { projectId: 'bad', projectPath: '/bad' },
        { projectId: 'c', projectPath: '/c' },
      ],
      (projectId) => {
        if (projectId === 'bad') throw new Error('damaged');
        return [work(projectId, `${projectId}1`, `作品${projectId}`)];
      },
    );
    expect(catalog.works.map((item) => item.projectId)).toEqual(['a', 'c']);
    expect(catalog.unreadable).toBe(1);
  });

  it('no projects, no works', () => {
    expect(readWorksCatalog([])).toEqual({ works: [], unreadable: 0 });
  });
});
