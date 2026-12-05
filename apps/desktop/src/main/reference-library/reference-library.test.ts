import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  ReferenceLibrary,
  ReferenceLibraryError,
  imageUrl,
  safeImagePath,
} from './reference-library';
import { createTestPackage, type TestPackage } from './test-package';

let current: TestPackage | null = null;
let library: ReferenceLibrary | null = null;
afterEach(() => {
  library?.close();
  library = null;
  current?.cleanup();
  current = null;
});
function open(options?: Parameters<typeof createTestPackage>[0]): ReferenceLibrary {
  current = createTestPackage(options);
  library = ReferenceLibrary.open(current.directory);
  return library;
}

describe('opening', () => {
  it('refuses a directory without database.db', () => {
    current = createTestPackage();
    expect(() => ReferenceLibrary.open(join(current?.directory ?? '', 'images'))).toThrow(
      ReferenceLibraryError,
    );
  });

  it('refuses the app’s own database (t_ tables) instead of reading it as a package', async () => {
    const Database = (await import('better-sqlite3')).default;
    current = createTestPackage();
    const own = new Database(join(current?.directory ?? '', 'database.db'));
    own.exec('DROP TABLE actions; DROP TABLE face_references; DROP TABLE costumes;');
    own.exec('CREATE TABLE t_database_entry (id TEXT)');
    own.exec(
      'DROP TABLE visual_styles; DROP TABLE expressions; DROP TABLE expression_dynamics; DROP TABLE sounds',
    );
    own.close();
    expect(() => ReferenceLibrary.open(current?.directory as string)).toThrow(/应用自己的数据库/);
  });

  it('is read-only: a write through the reader cannot happen and the file stays byte-identical', async () => {
    const lib = open();
    const file = join((current as TestPackage).directory, 'database.db');
    const before = createHash('sha256').update(readFileSync(file)).digest('hex');
    const mtime = statSync(file).mtimeMs;
    lib.list({ table: 'actions' });
    lib.get('actions', 1);
    lib.search({ query: '咏春拳' });
    await lib.verify();
    expect(createHash('sha256').update(readFileSync(file)).digest('hex')).toBe(before);
    expect(statSync(file).mtimeMs).toBe(mtime);
    const Database = (await import('better-sqlite3')).default;
    const probe = new Database(file, { readonly: true });
    expect(() => probe.exec('DELETE FROM actions')).toThrow();
    probe.close();
  });
});

describe('verification', () => {
  it('checks integrity, the manifest row counts, the database hash and the index total', async () => {
    const result = await open().verify();
    expect(result.integrityOk).toBe(true);
    expect(result.tables.every((table) => table.ok)).toBe(true);
    expect(result.databaseHashOk).toBe(true);
    expect(result.searchIndexOk).toBe(true);
    expect(result.ok).toBe(true);
  });

  it('reports a mismatch instead of passing', async () => {
    current = createTestPackage();
    const manifestPath = join(current.directory, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      tables: Record<string, number>;
    };
    manifest.tables['actions'] = 99;
    (await import('node:fs')).writeFileSync(manifestPath, JSON.stringify(manifest));
    library = ReferenceLibrary.open(current.directory);
    const result = await library.verify();
    expect(result.tables.find((table) => table.table === 'actions')).toMatchObject({
      expected: 99,
      actual: 2,
      ok: false,
    });
    expect(result.ok).toBe(false);
  });

  it('works without a manifest (integrity only)', async () => {
    const result = await open({ manifest: false }).verify();
    expect(result.integrityOk).toBe(true);
    expect(result.tables).toEqual([]);
    expect(result.databaseHashOk).toBeNull();
  });
});

describe('images', () => {
  it('only accepts package-relative paths inside images/', () => {
    for (const bad of [
      '',
      '/etc/passwd',
      'C:/x.png',
      '../images/a.png',
      'images/../x.png',
      'images\\a.png',
      'other/a.png',
      'images/',
      'images//a.png',
      'images/./a.png',
    ])
      expect(safeImagePath(bad), bad).toBeNull();
    expect(safeImagePath('images/face_refs/a.png')).toBe('images/face_refs/a.png');
    expect(imageUrl('images/a b/ü.png')).toBe('hairuibo-reflib://library/images/a%20b/%C3%BC.png');
  });

  it('branches on http(s): remote stays a link, local resolves, a missing file is skipped', () => {
    const lib = open();
    expect(lib.resolveImage('https://upload.example.org/a.png')).toMatchObject({
      kind: 'remote',
      host: 'upload.example.org',
    });
    expect(lib.resolveImage('HTTP://example.org/x.png')?.kind).toBe('remote');
    expect(lib.resolveImage('images/face_refs/f1.png')).toMatchObject({
      kind: 'local',
      path: 'images/face_refs/f1.png',
    });
    expect(lib.resolveImage('images/face_refs/missing.png')).toBeNull();
    expect(lib.resolveImage('../../database.db')).toBeNull();
    expect(lib.resolveImage(null)).toBeNull();
    expect(lib.resolveImage('')).toBeNull();
  });

  it('falls back seamlessly to compressed .webp when the requested .png/.jpg was converted', async () => {
    const fs = await import('node:fs');
    const { resolveReferenceImage } = await import('./protocol');
    const lib = open();
    const pngPath = join((current as TestPackage).directory, 'images', 'face_refs', 'f1.png');
    const webpPath = join((current as TestPackage).directory, 'images', 'face_refs', 'f1.webp');
    fs.writeFileSync(webpPath, Buffer.from('RIFF\x00\x00\x00\x00WEBP'));
    fs.unlinkSync(pngPath);
    expect(lib.resolveImage('images/face_refs/f1.png')).toMatchObject({
      kind: 'local',
      path: 'images/face_refs/f1.webp',
      url: 'hairuibo-reflib://library/images/face_refs/f1.webp',
    });
    expect(
      resolveReferenceImage(
        'hairuibo-reflib://library/images/face_refs/f1.png',
        (current as TestPackage).directory,
      ),
    ).toEqual({
      path: webpPath,
      contentType: 'image/webp',
    });
    expect(
      resolveReferenceImage(
        'hairuibo-reflib://library/images/face_refs/missing.png',
        (current as TestPackage).directory,
      ),
    ).toBeNull();
  });
});

describe('lists', () => {
  it('face references: thumbnail first, the full image as fallback, a missing file skipped', () => {
    const page = open().list({ table: 'face_references' });
    expect(page.total).toBe(3);
    const byId = new Map(page.entries.map((entry) => [entry.id, entry]));
    expect(byId.get(1)?.image).toMatchObject({
      kind: 'local',
      path: 'images/thumbs/face_refs/f1.webp',
    });
    expect(byId.get(2)?.image).toMatchObject({
      kind: 'local',
      path: 'images/thumbs/face_refs/s1.webp',
    });
    // no thumbnail, the full image is not in the package: nothing, not a broken picture
    expect(byId.get(3)?.image).toBeNull();
    expect(byId.get(1)?.tags).toEqual(['纯脸', '短发']);
  });

  it('filters by value and by "no value", and builds facets with counts from the data', () => {
    const lib = open();
    expect(
      lib.list({ table: 'face_references', filters: [{ column: 'section_zh', values: ['纯脸'] }] })
        .total,
    ).toBe(2);
    expect(
      lib.list({ table: 'costumes', filters: [{ column: 'tier', values: [null] }] }).total,
    ).toBe(1);
    expect(
      lib.list({ table: 'costumes', filters: [{ column: 'tier', values: ['高定', null] }] }).total,
    ).toBe(2);
    expect(
      lib.list({ table: 'actions', filters: [{ column: 'detail_level', values: ['3'] }] }).total,
    ).toBe(1);
    const tier = lib.facets('costumes').find((facet) => facet.column === 'tier');
    const sortedTier = [...(tier?.values ?? [])].sort((a, b) =>
      String(a.value).localeCompare(String(b.value)),
    );
    expect(sortedTier).toEqual([
      { value: '高定', label: '高定', count: 1 },
      { value: null, label: '（无）', count: 1 },
    ]);
    const level = lib.facets('actions').find((facet) => facet.column === 'detail_level');
    expect(level?.values.map((value) => value.label).sort()).toEqual([
      '完整五段＋节拍表',
      '未拆解',
    ]);
  });

  it('ignores a filter on a column that is not a filter of the table (no SQL from the request)', () => {
    const lib = open();
    expect(
      lib.list({
        table: 'actions',
        filters: [{ column: 'prompt; DROP TABLE actions', values: ['x'] }],
      }).total,
    ).toBe(2);
    expect(
      lib.list({ table: 'actions', filters: [{ column: 'source', values: ['nope'] }] }).total,
    ).toBe(2);
  });

  it('pages, and carries only a short extract of the long text', () => {
    const lib = open();
    const page = lib.list({ table: 'actions', pageSize: 1, page: 1 });
    expect(page).toMatchObject({ total: 2, page: 1, pageSize: 1 });
    expect(page.entries).toHaveLength(1);
    expect(lib.list({ table: 'actions', pageSize: 1000 }).pageSize).toBe(100);
  });

  it('answers a table that is delivered empty, and a table the package does not have', () => {
    const lib = open();
    expect(lib.list({ table: 'action_links' })).toMatchObject({ total: 0, entries: [] });
    expect(lib.list({ table: 'shots' })).toMatchObject({ total: 0, entries: [] });
    expect(lib.facets('shots')).toEqual([]);
    expect(lib.get('shots', 1)).toBeNull();
  });

  it('keeps the remote reference picture of a visual style as a link and the local one as a thumbnail', () => {
    const page = open().list({ table: 'visual_styles' });
    expect(page.entries.map((entry) => entry.image?.kind)).toEqual(['remote', 'local']);
    expect(page.entries[1]?.image).toMatchObject({ path: 'images/thumbs/styles/s.webp' });
  });

  it('catalog: views, row counts, filters present in the package and full-text flags', () => {
    const libraries = open().catalog();
    const face = libraries
      .find((item) => item.id === 'COSTUME')
      ?.views.find((view) => view.table === 'face_references');
    expect(face).toMatchObject({
      table: 'face_references',
      rowCount: 3,
      fullText: true,
      hasImages: true,
    });
    expect(face?.filters.map((f) => f.column)).toEqual(['section_zh', 'hairstyle_zh', 'style_zh']);
    const action = libraries.find((item) => item.id === 'ACTION');
    // a table that is delivered empty has no category to browse
    expect(action?.views.map((view) => view.table)).toEqual(['actions']);
    expect(libraries.map((item) => item.id)).toEqual([
      'ACTION',
      'EXPRESSION',
      'SCENE',
      'SHOT',
      'LIGHTING',
      'COSTUME',
      'PROP',
      'SOUND',
      'IDIOM',
      'DIALOGUE',
    ]);
  });
});

describe('detail', () => {
  it('costume: the three picture slots with their labels; a slot without a file is left out', () => {
    const detail = open().get('costumes', 1);
    expect(detail?.images.map((image) => image.label)).toEqual([
      '穿着图',
      '平面线稿',
      '平面参考图',
    ]);
    const second = (library as ReferenceLibrary).get('costumes', 2);
    expect(second?.images.map((image) => image.label)).toEqual(['穿着图']);
  });

  it('dynamic expression: three ordered frames named 起始 / 转折 / 终点, whatever the stored order', () => {
    const detail = open().get('expression_dynamics', 1);
    const frames = detail?.blocks.find((block) => block.kind === 'frames');
    expect(
      frames?.kind === 'frames' && frames.frames.map((f) => [f.order, f.stage, f.label]),
    ).toEqual([
      [1, '起始', '相位1'],
      [2, '转折', '相位2'],
      [3, '终点', '相位3'],
    ]);
    expect(frames?.kind === 'frames' && frames.frames.every((f) => f.image?.kind === 'local')).toBe(
      true,
    );
  });

  it('expression: the grey-model picture that is not in the package leaves no slot', () => {
    const detail = open().get('expressions', 1);
    expect(detail?.images).toEqual([]);
  });

  it('long text keeps its kind (pre-wrap), the breakdown and beats join the action, provenance is quiet', () => {
    const detail = open().get('actions', 1);
    const fields =
      detail?.blocks.flatMap((block) => (block.kind === 'fields' ? block.fields : [])) ?? [];
    expect(fields.find((f) => f.key === 'prompt_full')).toMatchObject({
      kind: 'long',
      value: '完整提示词第一行\n第二行',
    });
    expect(detail?.blocks.some((block) => block.kind === 'table' && block.title === '节拍表')).toBe(
      true,
    );
    expect(detail?.provenance.source).toBe('test');
    expect(detail?.restricted).toBe(false);
  });

  it('face reference: the licence, the notice, restricted, and only http(s) source links', () => {
    const detail = open().get('face_references', 1);
    expect(detail?.restricted).toBe(true);
    expect(detail?.provenance.license).toContain('不二次分发');
    expect(detail?.provenance.notice).toContain('不得带出');
    expect(detail?.images[0]?.image).toMatchObject({
      kind: 'local',
      path: 'images/face_refs/f1.png',
    });
  });

  it('a sound keeps its Freesound page as an external link', () => {
    const detail = open().get('sounds', 1);
    const link = detail?.blocks
      .flatMap((b) => (b.kind === 'fields' ? b.fields : []))
      .find((f) => f.key === 'source_url');
    expect(link).toMatchObject({ kind: 'link', value: 'https://freesound.org/s/1/' });
  });

  it('columns a newer package appended show up as plain extra fields', async () => {
    current = createTestPackage();
    const Database = (await import('better-sqlite3')).default;
    const writer = new Database(join(current.directory, 'database.db'));
    writer.exec(
      "ALTER TABLE sounds ADD COLUMN loudness TEXT; UPDATE sounds SET loudness = '-14 LUFS'",
    );
    writer.close();
    library = ReferenceLibrary.open(current.directory);
    const detail = library.get('sounds', 1);
    const extra = detail?.blocks.find((b) => b.kind === 'fields' && b.title === '其他字段');
    expect(extra?.kind === 'fields' && extra.fields).toEqual([
      { key: 'loudness', label: 'loudness', value: '-14 LUFS', kind: 'text' },
    ]);
  });
});

describe('search', () => {
  it('queries the FTS5 table for 3+ characters, best first, hits of action_breakdowns shown as the action', () => {
    const result = open().search({ query: '咏春拳' });
    expect(result.mode).toBe('full-text');
    expect(result.hits.map((hit) => [hit.table, hit.id])).toEqual([['actions', 1]]);
    expect(result.perTable).toEqual([{ table: 'actions', count: 1 }]);
  });

  it('falls back to LIKE for 2-character words (the trigram index holds 3-character pieces)', () => {
    const result = open().search({ query: '短发' });
    expect(result.mode).toBe('like');
    expect(result.hits.map((hit) => [hit.table, hit.id])).toContainEqual(['face_references', 1]);
  });

  it('also finds entries of the tables the index does not hold (LIKE on their own columns)', () => {
    const result = open().search({ query: '雨声' });
    expect(result.hits.map((hit) => hit.table)).toEqual(['sounds']);
  });

  it('keeps FTS syntax characters as text and limits to one library', () => {
    const lib = open();
    expect(() => lib.search({ query: '"咏春 OR (*' })).not.toThrow();
    expect(lib.search({ query: '短发', library: 'ACTION' }).hits).toEqual([]);
    expect(lib.search({ query: '   ' }).hits).toEqual([]);
    const combined = lib.search({ query: '', keywords: ['咏春拳', '短发', '咏春拳'] });
    expect(combined.hits).toEqual(expect.arrayContaining([
      ...lib.search({ query: '咏春拳' }).hits, ...lib.search({ query: '短发' }).hits,
    ]));
    expect(new Set(combined.hits.map(({table, id}) => table + ':' + id)).size).toBe(combined.total);
  });

  it('a keyword inside one list is ranked and filtered', () => {
    const lib = open();
    const page = lib.list({ table: 'face_references', query: '长发' });
    expect(page.entries.map((entry) => entry.id)).toEqual([2]);
    expect(
      lib.list({
        table: 'face_references',
        query: '长发',
        filters: [{ column: 'section_zh', values: ['纯脸'] }],
      }).total,
    ).toBe(0);
  });
});

describe('the ten-library taxonomy of a restructured package', () => {
  const taxonomy = (): ReferenceLibrary => open({ taxonomy: true });

  it('knows the taxonomy, and a plain package falls back to one category per table', () => {
    expect(taxonomy().hasTaxonomy).toBe(true);
    const plain = open();
    expect(plain.hasTaxonomy).toBe(false);
    const costume = plain.tree().find((item) => item.id === 'COSTUME');
    expect(costume?.categories.map((node) => [node.name, node.builtinCount])).toEqual([
      ['服装', 2],
      ['造型参考', 3],
    ]);
  });

  it('exactly the ten libraries; 人物脸参考 sits in 服装库 → 造型库 → 纯脸参考 / 整体造型 → 发型', () => {
    const trees = taxonomy().tree();
    expect(trees.map((item) => item.id)).toEqual([
      'ACTION',
      'EXPRESSION',
      'SCENE',
      'SHOT',
      'LIGHTING',
      'COSTUME',
      'PROP',
      'SOUND',
      'IDIOM',
      'DIALOGUE',
    ]);
    const costume = trees.find((item) => item.id === 'COSTUME');
    const styling = costume?.categories.find((node) => node.name === '造型库');
    expect(styling).toMatchObject({ builtinCount: 3, tables: ['face_references'] });
    expect(styling?.children.map((node) => [node.name, node.builtinCount])).toEqual([
      ['纯脸参考', 2],
      ['整体造型', 1],
    ]);
    expect(styling?.children[0]?.children.map((node) => node.name).sort()).toEqual([
      '中长发',
      '短发',
    ]);
  });

  it('keeps the categories the product seeds even when the package has no rows for them', () => {
    const shot = taxonomy()
      .tree()
      .find((item) => item.id === 'SHOT');
    expect(shot?.categories).toEqual([
      expect.objectContaining({ name: '焦段', builtinCount: 0, tables: [] }),
    ]);
  });

  it('lists one category of a library, across tables, with the library and path on the detail', () => {
    const lib = taxonomy();
    const all = lib.listEntries({ library: 'COSTUME' });
    expect(all.total).toBe(5);
    expect(new Set(all.entries.map((entry) => entry.table))).toEqual(
      new Set(['costumes', 'face_references']),
    );
    const faces = lib.listEntries({ library: 'COSTUME', category: ['造型库', '纯脸参考'] });
    expect(faces.total).toBe(2);
    expect(faces.entries.every((entry) => entry.table === 'face_references')).toBe(true);
    expect(lib.listEntries({ library: 'ACTION', category: ['中华武术', '咏春'] }).total).toBe(1);
    expect(lib.get('face_references', 2)).toMatchObject({
      library: 'COSTUME',
      categoryPath: ['造型库', '整体造型', '长发'],
    });
  });

  it('pages across tables in order and puts structured filters on one table', () => {
    const lib = taxonomy();
    const second = lib.listEntries({ library: 'COSTUME', pageSize: 2, page: 1 });
    expect(second).toMatchObject({ total: 5, page: 1, pageSize: 2 });
    expect(second.entries).toHaveLength(2);
    const filtered = lib.listEntries({
      library: 'COSTUME',
      category: ['造型库'],
      table: 'face_references',
      filters: [{ column: 'section_zh', values: ['纯脸'] }],
    });
    expect(filtered.total).toBe(2);
  });

  it("counts a filter's values inside the open category only", () => {
    const lib = taxonomy();
    const inside = lib.facets('face_references', {
      library: 'COSTUME',
      category: ['造型库', '整体造型'],
    });
    expect(inside.find((facet) => facet.column === 'section_zh')?.values).toEqual([
      { value: '造型', label: '造型', count: 1 },
    ]);
  });

  it('a keyword works inside a category, and the category path is searchable', () => {
    const lib = taxonomy();
    expect(lib.listEntries({ library: 'COSTUME', category: ['造型库'], query: '长发' }).total).toBe(
      1,
    );
    expect(lib.search({ query: '短发', library: 'COSTUME' }).hits.length).toBeGreaterThan(0);
    expect(lib.search({ query: '短发', library: 'SOUND' }).hits).toEqual([]);
  });

  it('rows with a page of their own (the FACS units) are counted apart and stay out of the tree and the lists', () => {
    const lib = taxonomy();
    const expression = lib.tree().find((item) => item.id === 'EXPRESSION');
    expect(expression).toMatchObject({ builtinCount: 1, pagedCount: 1 });
    expect(expression?.categories.map((node) => node.name)).toEqual(['动态表情']);
    expect(lib.listEntries({ library: 'EXPRESSION' }).total).toBe(1);
    // still reachable: by their own table and in the catalog
    expect(lib.list({ table: 'expressions' }).total).toBe(1);
    expect(
      lib
        .catalog()
        .find((item) => item.id === 'EXPRESSION')
        ?.views.map((view) => view.table),
    ).toContain('expressions');
  });

  it('the taxonomy columns are not shown as extra fields', () => {
    const detail = taxonomy().get('sounds', 1);
    const extra = detail?.blocks.find((b) => b.kind === 'fields' && b.title === '其他字段');
    expect(extra).toBeUndefined();
  });
});
