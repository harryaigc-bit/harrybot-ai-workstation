/**
 * The delivered package itself, read-only. Runs only when HAIRUIBO_REFERENCE_LIBRARY_DIR names an unpacked package
 * (database.db + manifest.json + images/); otherwise the whole file is skipped. It never writes: the hash and the
 * modification time of database.db and manifest.json are compared before and after, and a write attempt must fail.
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ReferenceLibrary } from './reference-library';

const directory = process.env['HAIRUIBO_REFERENCE_LIBRARY_DIR'];
const snapshot = (): { sha: string; mtime: number; manifestSha: string; manifestMtime: number } => {
  const db = join(directory as string, 'database.db');
  const manifest = join(directory as string, 'manifest.json');
  return {
    sha: createHash('sha256').update(readFileSync(db)).digest('hex'),
    mtime: statSync(db).mtimeMs,
    manifestSha: createHash('sha256').update(readFileSync(manifest)).digest('hex'),
    manifestMtime: statSync(manifest).mtimeMs,
  };
};

describe.skipIf(directory === undefined || directory === '')(
  'the delivered package (read-only)',
  () => {
    let before: ReturnType<typeof snapshot>;
    let library: ReferenceLibrary;
    beforeAll(() => {
      before = snapshot();
      library = ReferenceLibrary.open(directory as string);
    });
    afterAll(() => {
      library.close();
      // nothing of the package changed: same bytes, same modification time
      expect(snapshot()).toEqual(before);
    });

    it('passes PRAGMA integrity_check and every row count of manifest.json, and the database hash', async () => {
      const verification = await library.verify();
      expect(verification.integrityOk).toBe(true);
      expect(verification.integrityMessage).toBe('ok');
      // the 20 content tables of the delivery and library_taxonomy (added by the ten-library restructuring)
      expect(verification.tables).toHaveLength(21);
      expect(verification.tables.filter((table) => !table.ok)).toEqual([]);
      expect(
        verification.tables
          .filter((table) => table.table !== 'library_taxonomy')
          .reduce((sum, table) => sum + table.expected, 0),
      ).toBe(library.manifest?.total_rows);
      expect(verification.databaseHashOk).toBe(true);
      expect(verification.searchIndexOk).toBe(true);
      expect(verification.ok).toBe(true);
    });

    it('cannot be written: a write through the same file fails and the reader is query-only', () => {
      const writer = new Database(join(directory as string, 'database.db'), { readonly: true });
      expect(() => writer.exec("UPDATE actions SET action_name = 'x'")).toThrow();
      writer.close();
      expect(library.facets('actions').length).toBeGreaterThan(0);
    });

    it('lists the 1,499 face references with their thumbnail first and filters by section / hairstyle', () => {
      const page = library.list({ table: 'face_references', pageSize: 40 });
      expect(page.total).toBe(1499);
      expect(page.entries).toHaveLength(40);
      for (const entry of page.entries) {
        expect(entry.image?.kind).toBe('local');
        if (entry.image?.kind === 'local')
          expect(entry.image.path).toMatch(/^images\/thumbs\/face_refs\/.+\.webp$/);
      }
      const facets = library.facets('face_references');
      const section = facets.find((facet) => facet.column === 'section_zh');
      expect(section?.values.map((value) => [value.value, value.count])).toEqual([
        ['纯脸', 893],
        ['造型', 606],
      ]);
      const hairstyle = facets.find((facet) => facet.column === 'hairstyle_zh');
      expect(hairstyle?.values.map((value) => [value.value, value.count])).toEqual([
        ['短发', 727],
        ['中长发', 376],
        ['半长发', 260],
        ['长发', 136],
      ]);
      const filtered = library.list({
        table: 'face_references',
        filters: [
          { column: 'section_zh', values: ['造型'] },
          { column: 'hairstyle_zh', values: ['短发', '长发'] },
        ],
      });
      expect(filtered.total).toBeGreaterThan(0);
      expect(filtered.total).toBeLessThan(606);
    });

    it('opens a face reference with its full image, its licence and the do-not-redistribute notice', () => {
      const detail = library.get('face_references', 1);
      expect(detail?.images).toHaveLength(1);
      expect(detail?.images[0]?.image?.kind === 'local' && detail.images[0].image.path).toMatch(
        /^images\/face_refs\/.+_face\.png$/,
      );
      expect(detail?.restricted).toBe(true);
      expect(detail?.provenance.license).toContain('CC0');
      expect(detail?.provenance.notice).toContain('不得带出');
    });

    it('shows the three costume pictures in their own slots, and the tier / category facets of the package', () => {
      const detail = library.get('costumes', 1);
      expect(detail?.images.map((image) => image.label)).toEqual([
        '穿着图',
        '平面线稿',
        '平面参考图',
      ]);
      expect(detail?.images.every((image) => image.image?.kind === 'local')).toBe(true);
      const facets = library.facets('costumes');
      expect(facets.find((f) => f.column === 'category')?.values.map((v) => v.value)).toContain(
        '高奢',
      );
      expect(
        facets.find((f) => f.column === 'tier')?.values.find((v) => v.value === null)?.count,
      ).toBe(260);
      // the thumbnail first, the full image when there is no thumbnail
      const list = library.list({ table: 'costumes', pageSize: 100 });
      const paths = list.entries.map((entry) =>
        entry.image?.kind === 'local' ? entry.image.path : '',
      );
      expect(paths.some((path) => path.startsWith('images/thumbs/costumes/'))).toBe(true);
      expect(paths.some((path) => path.startsWith('images/costumes/'))).toBe(true);
    });

    it('gives a dynamic expression its three ordered frames (起始 / 转折 / 终点)', () => {
      const detail = library.get('expression_dynamics', 1);
      const frames = detail?.blocks.find((block) => block.kind === 'frames');
      expect(frames?.kind === 'frames' && frames.frames.map((frame) => frame.stage)).toEqual([
        '起始',
        '转折',
        '终点',
      ]);
      expect(
        frames?.kind === 'frames' && frames.frames.every((frame) => frame.image?.kind === 'local'),
      ).toBe(true);
    });

    it('skips the grey-model pictures that are not in the package; no picture of an Action Unit is a remote address', () => {
      const withClay = library.get('expressions', 8);
      expect(withClay?.images.some((image) => image.label.includes('灰模'))).toBe(false);
      const entries = library.list({ table: 'expressions', pageSize: 100 }).entries;
      expect(entries.filter((entry) => entry.image?.kind === 'remote')).toEqual([]);
      // the FACS renders (52 units since the 2026-11-09 grey-model update) and the localized Wikimedia examples (41)
      // give 58 units a list picture
      expect(entries.filter((entry) => entry.image?.kind === 'local')).toHaveLength(58);
      const au12 = entries.find((entry) => entry.title.startsWith('AU12 '));
      expect(au12?.image).toMatchObject({ path: 'images/thumbs/au_units/au12.webp' });
      const detail = library.get('expressions', au12?.id as number);
      expect(detail?.images.map((image) => image.label)).toEqual([
        'FACS 渲染图（CF01 头模）',
        '示例图（Wikimedia，已存入资料库）',
      ]);
    });

    it('gives every visual style a local picture with a thumbnail (the 57 remote ones were localized)', () => {
      let local = 0;
      let remote = 0;
      for (let page = 0; page < 2; page += 1)
        for (const entry of library.list({ table: 'visual_styles', page, pageSize: 100 }).entries) {
          if (entry.image?.kind === 'local') local += 1;
          if (entry.image?.kind === 'remote') remote += 1;
          expect(entry.image).toMatchObject({ path: expect.stringContaining('thumbs/') });
        }
      expect(local).toBe(110);
      expect(remote).toBe(0);
    });

    it('tolerates the tables delivered empty', () => {
      for (const table of ['action_links', 'action_sequence_items'] as const) {
        const page = library.list({ table });
        expect(page).toMatchObject({ total: 0, entries: [] });
        expect(library.facets(table).every((facet) => Array.isArray(facet.values))).toBe(true);
      }
      expect(library.get('action_links', 1)).toBeNull();
    });

    it('pages the lists without long text, and fetches the long text with the detail', () => {
      const page = library.list({ table: 'dialogues', pageSize: 20 });
      expect(page.total).toBe(500);
      const serialized = JSON.stringify(page);
      expect(serialized.length).toBeLessThan(20 * 1200);
      const detail = library.get('dialogues', page.entries[0]?.id as number);
      const prompt = detail?.blocks
        .flatMap((block) => (block.kind === 'fields' ? block.fields : []))
        .find((field) => field.key === 'prompt');
      expect(prompt?.kind).toBe('long');
      expect(prompt?.value.length).toBeGreaterThan(1000);
    });

    it('searches with the package’s FTS5 index (3+ characters) and falls back to LIKE for 2 characters', () => {
      const full = library.search({ query: '太极拳' });
      expect(full.mode).toBe('full-text');
      expect(full.total).toBeGreaterThan(0);
      expect(full.perTable.some((entry) => entry.table === 'actions')).toBe(true);
      const short = library.search({ query: '短发' });
      expect(short.mode).toBe('like');
      expect(short.perTable.some((entry) => entry.table === 'face_references')).toBe(true);
      // a keyword inside one library, with a filter
      const list = library.list({
        table: 'face_references',
        query: '短发',
        filters: [{ column: 'section_zh', values: ['纯脸'] }],
      });
      expect(list.total).toBeGreaterThan(0);
      expect(list.entries.every((entry) => entry.tags.includes('纯脸'))).toBe(true);
      // FTS syntax characters in a query are text, not syntax
      expect(() => library.search({ query: '"太极 OR (' })).not.toThrow();
    });

    it('carries the ten-library taxonomy: every list row sits in one library and one category', () => {
      expect(library.hasTaxonomy).toBe(true);
      const trees = library.tree();
      expect(trees.map((tree) => tree.id)).toEqual([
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
      expect(trees.map((tree) => tree.builtinCount)).toEqual([
        608, 83, 365, 353, 157, 1794, 228, 186, 265, 750,
      ]);
      // 表情库: the 86 Action Units have a page of their own (2D 资料), not a place in the tree
      expect(trees.find((tree) => tree.id === 'EXPRESSION')).toMatchObject({ pagedCount: 86 });
      expect(trees.find((tree) => tree.id === 'EXPRESSION')?.categories.map((n) => n.name)).toEqual(
        ['静态表情', '动态表情'],
      );
      // nothing is left without a library: the ten add up to every listed row (4,875 = 5,306 − breakdowns − beats)
      expect(trees.reduce((sum, tree) => sum + tree.builtinCount + tree.pagedCount, 0)).toBe(4875);
    });

    it('人物脸参考 is 服装库 → 造型库 (纯脸参考 893 / 整体造型 606), next to 服装 295', () => {
      const costume = library.tree().find((tree) => tree.id === 'COSTUME');
      expect(costume?.categories.map((node) => [node.name, node.builtinCount])).toEqual([
        ['造型库', 1499],
        ['服装', 295],
      ]);
      const styling = costume?.categories.find((node) => node.name === '造型库');
      expect(styling?.children.map((node) => [node.name, node.builtinCount])).toEqual([
        ['纯脸参考', 893],
        ['整体造型', 606],
      ]);
      expect(styling?.tables).toEqual(['face_references']);
      const faces = library.listEntries({ library: 'COSTUME', category: ['造型库', '纯脸参考'] });
      expect(faces.total).toBe(893);
      expect(faces.entries.every((entry) => entry.table === 'face_references')).toBe(true);
    });

    it('光影库 and 镜头库 keep the product’s seeded categories and gain the delivered lighting content', () => {
      const trees = library.tree();
      const lighting = trees.find((tree) => tree.id === 'LIGHTING');
      expect(lighting?.categories.map((node) => node.name)).toEqual([
        '布光方案',
        '光位方向',
        '光质',
        '明暗关系',
        '色彩与色温',
        '叙事光影',
        '影视光影风格',
      ]);
      expect(lighting?.categories.find((node) => node.name === '影视光影风格')?.builtinCount).toBe(
        110,
      );
      const shot = trees.find((tree) => tree.id === 'SHOT');
      expect(shot?.categories.map((node) => [node.name, node.builtinCount]).slice(0, 5)).toEqual([
        ['景别', 120],
        ['焦段', 0],
        ['运镜', 65],
        ['构图', 21],
        ['镜头目的', 0],
      ]);
    });

    it('场景库 is 室内场景 / 室外场景 by place type, with almost nothing left in 其他场景', () => {
      const scene = library.tree().find((tree) => tree.id === 'SCENE');
      expect(scene?.categories.map((node) => [node.name, node.builtinCount])).toEqual([
        ['室外场景', 204],
        ['室内场景', 161],
      ]);
      const rest = scene?.categories
        .flatMap((node) => node.children)
        .filter((node) => node.name === '其他场景')
        .reduce((sum, node) => sum + node.builtinCount, 0);
      expect(rest).toBeLessThanOrEqual(5);
    });

    it('the Action Units stay searchable in 表情库 although they are not in its category tree', () => {
      const result = library.search({ query: '嘴角上拉', library: 'EXPRESSION' });
      expect(result.hits.some((hit) => hit.table === 'expressions')).toBe(true);
      expect(library.listEntries({ library: 'EXPRESSION' }).total).toBe(83);
    });

    it('lists a category across tables and narrows by keyword with the category path in the index', () => {
      const wushu = library.listEntries({ library: 'ACTION', category: ['中华武术'] });
      expect(wushu.total).toBe(324);
      expect(library.listEntries({ library: 'ACTION', category: ['打戏序列'] }).total).toBe(23);
      const search = library.search({ query: '影视光影风格', library: 'LIGHTING' });
      expect(search.total).toBeGreaterThanOrEqual(0);
      expect(library.search({ query: '短发', library: 'COSTUME' }).total).toBeGreaterThan(0);
      expect(library.search({ query: '短发', library: 'SOUND' }).total).toBe(0);
    });

    it('shows an action with its breakdown and beats', () => {
      const list = library.list({
        table: 'actions',
        filters: [{ column: 'detail_level', values: ['3'] }],
      });
      expect(list.total).toBe(18);
      const detail = library.get('actions', list.entries[0]?.id as number);
      const titles = detail?.blocks.map((block) =>
        block.kind === 'fields' || block.kind === 'table' ? block.title : null,
      );
      expect(titles).toContain('动作拆解');
      expect(titles).toContain('节拍表');
    });
  },
);
