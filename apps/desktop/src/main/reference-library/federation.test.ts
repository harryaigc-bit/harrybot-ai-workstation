import { afterEach, describe, expect, it } from 'vitest';
import { ReferenceLibrary } from './reference-library';
import {
  firstViewOf,
  listFederated,
  listLibraryFederated,
  mergedTrees,
  type LocalCategory,
  type LocalEntryPort,
  type LocalEntrySummary,
} from './federation';
import { createTestPackage, type TestPackage } from './test-package';

let pkg: TestPackage | null = null;
let library: ReferenceLibrary | null = null;
afterEach(() => {
  library?.close();
  library = null;
  pkg?.cleanup();
  pkg = null;
});
function open(taxonomy = false): ReferenceLibrary {
  pkg = createTestPackage({ taxonomy });
  library = ReferenceLibrary.open(pkg.directory);
  return library;
}

/** A port over a few entries of the user's own, answering like the Library Catalog (query on name / description). */
function port(
  entries: LocalEntrySummary[],
  categories: LocalCategory[] = [],
  /** which user category each entry sits in (entry id → category id) */
  placed: Record<string, string> = {},
): LocalEntryPort & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    categories: () => categories,
    list: (request) => {
      asked.push(request.libraryKey);
      const found = entries.filter(
        (entry) =>
          (request.categoryId === undefined || placed[entry.id] === request.categoryId) &&
          (request.query === undefined ||
            entry.name.includes(request.query) ||
            (entry.description ?? '').includes(request.query)),
      );
      return {
        total: found.length,
        entries: found.slice(request.offset, request.offset + request.limit),
      };
    },
  };
}
const mine = (count: number): LocalEntrySummary[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `local-${index + 1}`,
    name: `我的动作 ${index + 1}`,
    description: '自建',
    sourceIdentity: 'USER_CREATED',
  }));

describe('one library, two sources', () => {
  it('every package entry says where it comes from and that it cannot be edited', () => {
    const page = listFederated(open(), null, { table: 'actions' });
    expect(
      page.entries.every(
        (entry) => entry.source === 'builtin' && entry.readOnly && entry.entryId === null,
      ),
    ).toBe(true);
    expect(page.total).toBe(2);
  });

  it('"all" puts the user’s own entries first, then the package’s; the total is both', () => {
    const lib = open();
    const page = listFederated(lib, port(mine(2)), { table: 'actions', source: 'all' });
    expect(page.total).toBe(4);
    expect(page.entries.map((entry) => [entry.source, entry.title])).toEqual([
      ['local', '我的动作 1'],
      ['local', '我的动作 2'],
      ['builtin', '咏春拳'],
      ['builtin', '喝水'],
    ]);
    expect(page.entries[0]).toMatchObject({
      entryId: 'local-1',
      readOnly: false,
      id: 0,
      tags: ['我的自建'],
    });
    expect(page.entries[2]).toMatchObject({ entryId: null, readOnly: true, id: 1 });
  });

  it('pages across the two sources without gaps or repeats', () => {
    const lib = open();
    const local = port(mine(3));
    const titles = (page: number): string[] =>
      listFederated(lib, local, { table: 'actions', source: 'all', page, pageSize: 2 }).entries.map(
        (entry) => entry.title,
      );
    expect(titles(0)).toEqual(['我的动作 1', '我的动作 2']);
    expect(titles(1)).toEqual(['我的动作 3', '咏春拳']);
    expect(titles(2)).toEqual(['喝水']);
    expect(titles(3)).toEqual([]);
  });

  it('a keyword reaches both sources', () => {
    const lib = open();
    const result = listFederated(lib, port(mine(2)), {
      table: 'actions',
      source: 'all',
      query: '喝水',
    });
    expect(result.entries.map((entry) => entry.title)).toEqual(['喝水']);
    const own = listFederated(lib, port(mine(2)), {
      table: 'actions',
      source: 'all',
      query: '我的动作 2',
    });
    expect(own.entries.map((entry) => entry.source)).toEqual(['local']);
  });

  it('"builtin" and "local" ask for one source only', () => {
    const lib = open();
    const local = port(mine(2));
    expect(listFederated(lib, local, { table: 'actions', source: 'builtin' }).total).toBe(2);
    expect(local.asked).toEqual([]);
    const only = listFederated(lib, local, { table: 'actions', source: 'local' });
    expect(only.entries.map((entry) => entry.source)).toEqual(['local', 'local']);
    expect(only.total).toBe(2);
  });

  it('structured filters belong to the package’s columns: the user’s own entries are left out', () => {
    const lib = open();
    const page = listFederated(lib, port(mine(2)), {
      table: 'actions',
      source: 'all',
      filters: [{ column: 'category', values: ['日常动作'] }],
    });
    expect(page.entries.map((entry) => entry.title)).toEqual(['喝水']);
  });

  it('only the first view of a library lists the user’s own entries; a later view (造型参考) is the package alone', () => {
    const lib = open();
    const local = port(mine(2));
    expect(firstViewOf('EXPRESSION')).toBe('expressions');
    expect(firstViewOf('DIALOGUE')).toBe('dialogues');
    expect(firstViewOf('LIGHTING')).toBe('visual_styles');
    const dynamics = listFederated(lib, local, { table: 'expression_dynamics', source: 'all' });
    expect(dynamics.entries.every((entry) => entry.source === 'builtin')).toBe(true);
    const faces = listFederated(lib, local, { table: 'face_references', source: 'all' });
    expect(faces.total).toBe(3);
    expect(local.asked).toEqual([]);
  });

  it('works without a local port (no app database): the package alone', () => {
    const page = listFederated(open(), null, { table: 'actions', source: 'all' });
    expect(page.total).toBe(2);
  });
});

describe('one category tree, one list per library', () => {
  const own: LocalCategory[] = [
    {
      id: 'c-wushu',
      name: '中华武术',
      totalEntryCount: 1,
      children: [{ id: 'c-mine', name: '我的流派', totalEntryCount: 1, children: [] }],
    },
    { id: 'c-extra', name: '我的分类', totalEntryCount: 0, children: [] },
  ];

  it('merges the user’s categories into the package’s by name path; the rest is appended', () => {
    const lib = open(true);
    const trees = mergedTrees(lib.tree(), port(mine(2), own));
    const action = trees.find((tree) => tree.id === 'ACTION');
    expect(action?.localCount).toBe(2);
    const wushu = action?.categories.find((node) => node.name === '中华武术');
    expect(wushu).toMatchObject({ builtinCount: 1, localCount: 1, localCategoryId: 'c-wushu' });
    expect(wushu?.children.map((node) => [node.name, node.localCategoryId])).toEqual([
      ['咏春', null],
      ['我的流派', 'c-mine'],
    ]);
    expect(action?.categories.at(-1)).toMatchObject({
      name: '我的分类',
      builtinCount: 0,
      tables: [],
      localCategoryId: 'c-extra',
    });
    // the package alone is left as it is
    expect(mergedTrees(lib.tree(), null)).toEqual(lib.tree());
  });

  it('a category of a library: the user’s entries of that category first, then the package’s', () => {
    const lib = open(true);
    const local = port(mine(2), own, { 'local-1': 'c-wushu', 'local-2': 'c-mine' });
    const page = listLibraryFederated(lib, local, {
      library: 'ACTION',
      category: ['中华武术'],
      source: 'all',
    });
    expect(page.entries.map((entry) => [entry.source, entry.title])).toEqual([
      ['local', '我的动作 1'],
      ['builtin', '咏春拳'],
    ]);
    expect(page.total).toBe(2);
    const sub = listLibraryFederated(lib, local, {
      library: 'ACTION',
      category: ['中华武术', '我的流派'],
      source: 'all',
    });
    expect(sub.entries.map((entry) => entry.title)).toEqual(['我的动作 2']);
  });

  it('the whole library lists all of the user’s entries; a category the user has no counterpart for lists none', () => {
    const lib = open(true);
    const local = port(mine(2), own, { 'local-1': 'c-wushu' });
    expect(listLibraryFederated(lib, local, { library: 'ACTION', source: 'all' }).total).toBe(4);
    const none = listLibraryFederated(lib, local, {
      library: 'ACTION',
      category: ['日常动作'],
      source: 'all',
    });
    expect(none.entries.map((entry) => entry.source)).toEqual(['builtin']);
    expect(
      listLibraryFederated(lib, local, {
        library: 'ACTION',
        category: ['日常动作'],
        source: 'local',
      }).total,
    ).toBe(0);
  });

  it('pages across the two sources and takes structured filters from the package only', () => {
    const lib = open(true);
    const local = port(mine(3), own);
    const titles = (page: number): string[] =>
      listLibraryFederated(lib, local, {
        library: 'ACTION',
        source: 'all',
        page,
        pageSize: 2,
      }).entries.map((entry) => entry.title);
    expect(titles(0)).toEqual(['我的动作 1', '我的动作 2']);
    expect(titles(1)).toEqual(['我的动作 3', '咏春拳']);
    expect(titles(2)).toEqual(['喝水']);
    const filtered = listLibraryFederated(lib, local, {
      library: 'ACTION',
      table: 'actions',
      source: 'all',
      filters: [{ column: 'category', values: ['日常动作'] }],
    });
    expect(filtered.entries.map((entry) => entry.title)).toEqual(['喝水']);
  });
});
