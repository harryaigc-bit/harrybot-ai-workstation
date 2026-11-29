/**
 * Restructure the delivered reference database (package v1.9) into the product's ten libraries.
 *
 *   node scripts/reference-db/restructure.mjs <package-dir> <backup-dir>
 *   (run with the native module of the running runtime: `ELECTRON_RUN_AS_NODE=1 electron scripts/reference-db/restructure.mjs …` or Node)
 *
 * What it does (all inside one transaction, repeatable: running it again on its own output changes nothing):
 *   1. refuses to run without a backup of the original database in <backup-dir> (database.v1.9.orig.bak);
 *   2. appends four columns to every content table: lib_key, cat_primary, cat_secondary, cat_tertiary — which of the ten libraries a row
 *      belongs to and its category path — and fills them (taxonomy.mjs; every value is derived from the row's own data);
 *   3. creates the table library_taxonomy (the category tree: seeded categories of 镜头库 / 光影库 plus every category in use, with its row
 *      count) and the view library_entries (one uniform listing of every row of every table);
 *   4. adds the category path to the tags of every row of the FTS5 table search_index (so a category word finds its rows);
 *   5. verifies (integrity_check, row counts unchanged, every row classified, FTS total unchanged) and rewrites manifest.json (new version,
 *      SHA-256, byte size, table and taxonomy counts) and writes TAXONOMY.md and TAXONOMY_CHANGELOG.json next to the database.
 * Images are never touched.
 */
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DYNAMIC_GROUP_BY_INDEX,
  INSTANCE_GROUP_BY_INDEX,
  LIBRARIES,
  LIGHTING_TECHNIQUES,
  PROP_GROUP_BY_CATEGORY,
  SEEDED,
  STYLE_FAMILY_BY_ID,
  auGroup,
  caseDecade,
  firstGenre,
  sceneCategory,
  slangCategory,
  splitSubcategory,
  techniqueHome,
} from './taxonomy.mjs';

const root = resolve(import.meta.dirname, '../..');
const requireFromDesktop = createRequire(resolve(root, 'apps/desktop/package.json'));
const Database = requireFromDesktop('better-sqlite3');

const [packageArg, backupArg] = process.argv.slice(2);
if (!packageArg || !backupArg) {
  console.error('usage: restructure.mjs <package-dir> <backup-dir>');
  process.exit(2);
}
const dir = resolve(packageArg);
const backup = join(resolve(backupArg), 'database.v1.9.orig.bak');
const dbFile = join(dir, 'database.db');
if (!existsSync(backup)) throw new Error(`no backup of the original database at ${backup}`);

/** The 86 Action Units are browsed on 表情库 › FACS 系统 › 2D 资料, not in the category tree (browsable = 0 in library_taxonomy). */
const FACS_UNITS = 'FACS 动作单元（2D 资料）';
const COLUMNS = ['lib_key', 'cat_primary', 'cat_secondary', 'cat_tertiary'];
/** Every content table and the library its rows belong to by default (rows that differ are set per row below). */
const TABLES = {
  actions: 'ACTION',
  action_sequences: 'ACTION',
  action_links: 'ACTION',
  action_sequence_items: 'ACTION',
  expressions: 'EXPRESSION',
  expression_instances: 'EXPRESSION',
  expression_dynamics: 'EXPRESSION',
  scenes: 'SCENE',
  shots: 'SHOT',
  shot_techniques: 'SHOT',
  visual_styles: 'LIGHTING',
  costumes: 'COSTUME',
  face_references: 'COSTUME',
  props: 'PROP',
  sounds: 'SOUND',
  slang: 'IDIOM',
  dialogues: 'DIALOGUE',
  cases: 'DIALOGUE',
};

const log = {
  script: 'scripts/reference-db/restructure.mjs',
  startedAt: new Date().toISOString(),
  steps: [],
};
const note = (step, detail) => log.steps.push({ step, ...detail });
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

const before = { sha256: sha256(dbFile), bytes: statSync(dbFile).size };
chmodSync(dbFile, 0o666);
const db = new Database(dbFile);
db.pragma('foreign_keys = OFF');

const contentCounts = () =>
  Object.fromEntries(
    Object.keys(TABLES)
      .concat(['action_breakdowns', 'action_beats'])
      .map((table) => [table, db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n]),
  );
const countsBefore = contentCounts();
const ftsBefore = db.prepare('SELECT COUNT(*) AS n FROM search_index').get().n;

const set = (table, rowid, lib, c1, c2 = null, c3 = null) =>
  db
    .prepare(
      `UPDATE ${table} SET lib_key = ?, cat_primary = ?, cat_secondary = ?, cat_tertiary = ? WHERE rowid = ?`,
    )
    .run(lib, c1, c2, c3, rowid);

db.transaction(() => {
  // 1. the four columns
  for (const table of Object.keys(TABLES)) {
    const have = new Set(
      db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .map((c) => c.name),
    );
    const added = COLUMNS.filter((name) => !have.has(name));
    for (const name of added) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} TEXT`);
    if (added.length) note('add-columns', { table, columns: added });
  }

  // 2. classification, table by table
  const rows = (sql) => db.prepare(sql).all();

  for (const r of rows('SELECT rowid AS id, category, subcategory FROM actions')) {
    const [c2, c3] = splitSubcategory(r.subcategory);
    set('actions', r.id, 'ACTION', r.category, c2, c3);
  }
  for (const r of rows('SELECT rowid AS id, sequence_type FROM action_sequences'))
    set('action_sequences', r.id, 'ACTION', '打戏序列', r.sequence_type || null);

  for (const r of rows('SELECT rowid AS id, au_code FROM expressions'))
    set('expressions', r.id, 'EXPRESSION', FACS_UNITS, auGroup(r.au_code));
  for (const r of rows('SELECT rowid AS id, instance_index FROM expression_instances')) {
    const group = INSTANCE_GROUP_BY_INDEX.get(r.instance_index);
    if (!group) throw new Error(`expression instance ${r.instance_index} has no group`);
    set('expression_instances', r.id, 'EXPRESSION', '静态表情', group);
  }
  for (const r of rows('SELECT rowid AS id, dynamic_index FROM expression_dynamics')) {
    const group = DYNAMIC_GROUP_BY_INDEX.get(r.dynamic_index);
    if (!group) throw new Error(`expression dynamic ${r.dynamic_index} has no group`);
    set('expression_dynamics', r.id, 'EXPRESSION', '动态表情', group);
  }

  for (const r of rows('SELECT rowid AS id, indoor_outdoor, location_tag_en FROM scenes')) {
    const [c1, c2] = sceneCategory(r.indoor_outdoor, r.location_tag_en);
    set('scenes', r.id, 'SCENE', c1, c2);
  }

  for (const r of rows('SELECT rowid AS id, shot_size FROM shots'))
    set('shots', r.id, 'SHOT', '景别', r.shot_size || null);
  for (const r of rows('SELECT rowid AS id, category FROM shot_techniques')) {
    const lighting = LIGHTING_TECHNIQUES.get(r.id);
    if (r.category === '布光') {
      if (!lighting) throw new Error(`lighting technique ${r.id} has no category`);
      set('shot_techniques', r.id, 'LIGHTING', lighting[0], lighting[1]);
    } else {
      const [lib, c1, c2] = techniqueHome(r.category);
      set('shot_techniques', r.id, lib, c1, c2);
    }
  }

  for (const r of rows('SELECT rowid AS id FROM visual_styles')) {
    const family = STYLE_FAMILY_BY_ID.get(r.id);
    if (!family) throw new Error(`visual style ${r.id} has no family`);
    set('visual_styles', r.id, 'LIGHTING', '影视光影风格', family);
  }

  for (const r of rows('SELECT rowid AS id, category FROM costumes'))
    set('costumes', r.id, 'COSTUME', '服装', r.category);
  for (const r of rows('SELECT rowid AS id, section, hairstyle_zh FROM face_references'))
    set(
      'face_references',
      r.id,
      'COSTUME',
      '造型库',
      r.section === 'face' ? '纯脸参考' : '整体造型',
      r.hairstyle_zh || null,
    );

  for (const r of rows('SELECT rowid AS id, category FROM props')) {
    const group = PROP_GROUP_BY_CATEGORY.get(r.category);
    if (!group) throw new Error(`prop category ${r.category} has no group`);
    set('props', r.id, 'PROP', group, r.category);
  }
  for (const r of rows('SELECT rowid AS id, category FROM sounds'))
    set('sounds', r.id, 'SOUND', r.category, null);

  for (const r of rows('SELECT rowid AS id, era FROM slang')) {
    const [c1, c2] = slangCategory(r.era);
    set('slang', r.id, 'IDIOM', c1, c2);
  }

  for (const r of rows('SELECT rowid AS id, system_case, genre FROM dialogues'))
    set('dialogues', r.id, 'DIALOGUE', '对话', r.system_case || '其他', firstGenre(r.genre));
  for (const r of rows('SELECT rowid AS id, case_name FROM cases'))
    set('cases', r.id, 'DIALOGUE', '经典片段案例', caseDecade(r.case_name));

  note('classify', { tables: Object.keys(TABLES).length });

  // 3. the category tree and the uniform listing
  db.exec('DROP TABLE IF EXISTS library_taxonomy');
  db.exec(`CREATE TABLE library_taxonomy (
    lib_key TEXT NOT NULL,        -- one of the ten libraries
    lib_name TEXT NOT NULL,       -- its Chinese name
    cat_primary TEXT NOT NULL,    -- first-level category
    cat_secondary TEXT,           -- second-level category (NULL = the first level itself)
    cat_tertiary TEXT,            -- third level (NULL = none)
    sort_order INTEGER NOT NULL,  -- order inside its level
    row_count INTEGER NOT NULL,   -- rows of all tables in this exact node (0 = a seeded category the package has no rows for yet)
    note TEXT,
    browsable INTEGER NOT NULL DEFAULT 1  -- 0 = shown on a page of its own (the FACS units on 2D 资料), not in the category tree
  )`);
  const unions = Object.keys(TABLES)
    .map(
      (table) =>
        `SELECT lib_key, cat_primary, cat_secondary, cat_tertiary FROM ${table} WHERE lib_key IS NOT NULL`,
    )
    .join(' UNION ALL ');
  const nodes = db
    .prepare(
      `SELECT lib_key, cat_primary, cat_secondary, cat_tertiary, COUNT(*) AS n FROM (${unions}) GROUP BY lib_key, cat_primary, cat_secondary, cat_tertiary`,
    )
    .all();
  const names = new Map(LIBRARIES);
  const order = new Map(LIBRARIES.map(([key], index) => [key, index]));
  const seen = new Set(nodes.map((n) => `${n.lib_key}|${n.cat_primary}||`));
  for (const [lib, seeds] of Object.entries(SEEDED))
    for (const seed of seeds)
      if (![...seen].some((key) => key.startsWith(`${lib}|${seed}|`)))
        nodes.push({
          lib_key: lib,
          cat_primary: seed,
          cat_secondary: null,
          cat_tertiary: null,
          n: 0,
        });
  const seedRank = (lib, primary) => {
    const index = (SEEDED[lib] ?? []).indexOf(primary);
    return index < 0 ? 100 : index;
  };
  // one tree: a category's rows (all levels below it) decide its place; 其他… categories come last on their level
  const total = (lib, primary, secondary) =>
    nodes
      .filter(
        (n) =>
          n.lib_key === lib &&
          n.cat_primary === primary &&
          (secondary === undefined || n.cat_secondary === secondary),
      )
      .reduce((sum, n) => sum + n.n, 0);
  const rest = (name) => (String(name ?? '').startsWith('其他') ? 1 : 0);
  const byName = (x, y) => String(x ?? '').localeCompare(String(y ?? ''), 'zh');
  nodes.sort(
    (a, b) =>
      order.get(a.lib_key) - order.get(b.lib_key) ||
      seedRank(a.lib_key, a.cat_primary) - seedRank(b.lib_key, b.cat_primary) ||
      rest(a.cat_primary) - rest(b.cat_primary) ||
      total(b.lib_key, b.cat_primary) - total(a.lib_key, a.cat_primary) ||
      byName(a.cat_primary, b.cat_primary) ||
      (a.cat_secondary === null ? 0 : 1) - (b.cat_secondary === null ? 0 : 1) ||
      rest(a.cat_secondary) - rest(b.cat_secondary) ||
      total(b.lib_key, b.cat_primary, b.cat_secondary) -
        total(a.lib_key, a.cat_primary, a.cat_secondary) ||
      byName(a.cat_secondary, b.cat_secondary) ||
      rest(a.cat_tertiary) - rest(b.cat_tertiary) ||
      b.n - a.n ||
      byName(a.cat_tertiary, b.cat_tertiary),
  );
  const insert = db.prepare(
    'INSERT INTO library_taxonomy (lib_key, lib_name, cat_primary, cat_secondary, cat_tertiary, sort_order, row_count, note, browsable) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  nodes.forEach((n, index) =>
    insert.run(
      n.lib_key,
      names.get(n.lib_key),
      n.cat_primary,
      n.cat_secondary,
      n.cat_tertiary,
      index + 1,
      n.n,
      n.n === 0
        ? '产品内置的一级分类；数据包暂无条目'
        : n.cat_primary === FACS_UNITS
          ? '在 表情库 › FACS 系统 › 2D 资料 浏览'
          : null,
      n.cat_primary === FACS_UNITS ? 0 : 1,
    ),
  );
  note('create-table', { table: 'library_taxonomy', rows: nodes.length });

  db.exec('DROP VIEW IF EXISTS library_entries');
  const titles = {
    actions: ['action_name', 'action_name_en'],
    action_sequences: ['sequence_name', 'film_source_title'],
    action_links: ["from_action_id || ' → ' || to_action_id", 'transition_desc'],
    action_sequence_items: ["sequence_id || ' · ' || seq_order", 'NULL'],
    expressions: ["au_code || ' · ' || name_zh", 'au_name_en'],
    expression_instances: ["instance_index || ' · ' || name_zh", 'name_en'],
    expression_dynamics: ["dynamic_index || ' · ' || name_zh", 'NULL'],
    scenes: ['location_tag', 'location_tag_en'],
    shots: [
      "COALESCE(shot_size,'') || ' · ' || COALESCE(camera_movement,'')",
      "COALESCE(focal_length,'') || ' · ' || COALESCE(composition,'')",
    ],
    shot_techniques: ['COALESCE(name_zh, name_en)', 'name_en'],
    visual_styles: ['style_name', 'style_name_en'],
    costumes: ['name_zh', 'name_en'],
    face_references: [
      "COALESCE(section_zh,'') || ' · ' || COALESCE(hairstyle_zh,'')",
      "NULLIF(style_zh, '')",
    ],
    props: ['name', 'name_en'],
    sounds: ['name', 'name_en'],
    slang: ['term', 'pinyin'],
    dialogues: ["COALESCE(NULLIF(movie_title_zh,''), movie_title)", 'NULL'],
    cases: ['case_name', 'COALESCE(clip_title, case_name_en)'],
  };
  const selects = Object.entries(titles).map(
    ([table, [title, subtitle]]) =>
      `SELECT lib_key, '${table}' AS source_table, rowid AS row_id, cat_primary, cat_secondary, cat_tertiary, ${title} AS title, ${subtitle} AS subtitle FROM ${table}`,
  );
  db.exec(`CREATE VIEW library_entries AS ${selects.join(' UNION ALL ')}`);
  note('create-view', { view: 'library_entries', tables: selects.length });

  // 4. the category path goes into the FTS5 tags (once: rows that already carry it are left alone)
  const tagOf = (r) => [r.cat_primary, r.cat_secondary, r.cat_tertiary].filter(Boolean).join(' ');
  let tagged = 0;
  const upd = db.prepare('UPDATE search_index SET tags = ? WHERE rowid = ?');
  const indexed = new Set(
    db
      .prepare('SELECT DISTINCT ref_table FROM search_index')
      .all()
      .map((r) => r.ref_table),
  );
  for (const table of Object.keys(TABLES).filter((name) => indexed.has(name))) {
    const refs = table === 'actions' ? ['actions', 'action_breakdowns'] : [table];
    for (const ref of refs) {
      const source = db
        .prepare(
          `SELECT s.rowid AS sid, s.tags AS tags, t.cat_primary, t.cat_secondary, t.cat_tertiary FROM search_index s JOIN ${table} t ON t.id = s.ref_id WHERE s.ref_table = ?`,
        )
        .all(ref);
      for (const r of source) {
        const path = tagOf(r);
        if (path === '' || String(r.tags ?? '').includes(path)) continue;
        upd.run(`${r.tags ?? ''} ${path}`.trim(), r.sid);
        tagged += 1;
      }
    }
  }
  note('fts-tags', { rowsUpdated: tagged });
})();

// 5. verify
const integrity = db.pragma('integrity_check', { simple: true });
const countsAfter = contentCounts();
const ftsAfter = db.prepare('SELECT COUNT(*) AS n FROM search_index').get().n;
const problems = [];
if (integrity !== 'ok') problems.push(`integrity_check: ${integrity}`);
for (const [table, n] of Object.entries(countsBefore))
  if (countsAfter[table] !== n) problems.push(`${table} rows ${n} -> ${countsAfter[table]}`);
if (ftsAfter !== ftsBefore) problems.push(`search_index rows ${ftsBefore} -> ${ftsAfter}`);
for (const table of Object.keys(TABLES)) {
  const bad = db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE lib_key IS NULL OR cat_primary IS NULL`)
    .get().n;
  if (bad) problems.push(`${table}: ${bad} rows without a category`);
}
const perLibrary = db
  .prepare('SELECT lib_key, COUNT(*) AS n FROM library_entries GROUP BY lib_key')
  .all();
const total = db.prepare('SELECT COUNT(*) AS n FROM library_entries').get().n;
db.pragma('user_version = 2');
if (!problems.length) db.exec('VACUUM');
db.close();
if (problems.length) {
  copyFileSync(backup, dbFile);
  throw new Error(
    `verification failed, the original database was restored:\n${problems.join('\n')}`,
  );
}

// manifest.json and the notes
const after = { sha256: sha256(dbFile), bytes: statSync(dbFile).size };
const manifestFile = join(dir, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
// a repeated run keeps pointing at the first delivery, not at its own previous output
const original = manifest.modification
  ? {
      version: manifest.modification.base_version,
      sha256: manifest.modification.base_database_sha256,
    }
  : { version: manifest.version, sha256: manifest.database?.sha256 };
manifest.version = '1.9.1';
manifest.schema_version = '1.9.1';
manifest.modified_at = new Date().toISOString();
manifest.modification = {
  base_version: original.version,
  base_database_sha256: original.sha256,
  summary:
    '十库分类整理：每张内容表追加 lib_key / cat_primary / cat_secondary / cat_tertiary；新增 library_taxonomy 表与 library_entries 视图；FTS5 tags 追加分类路径。内容数据与图片未改动。',
  script: 'scripts/reference-db/restructure.mjs',
};
manifest.database = {
  ...manifest.database,
  bytes: after.bytes,
  sha256: after.sha256,
  integrity_check: 'ok',
};
manifest.tables = { ...manifest.tables, library_taxonomy: db_count(dbFile, 'library_taxonomy') };
manifest.total_rows = Object.entries(manifest.tables)
  .filter(([table]) => table !== 'library_taxonomy')
  .reduce((sum, [, n]) => sum + n, 0);
manifest.taxonomy = {
  columns: COLUMNS,
  libraries: LIBRARIES.length,
  entries: total,
  per_library: Object.fromEntries(perLibrary.map((r) => [r.lib_key, r.n])),
  table: 'library_taxonomy',
  view: 'library_entries',
};
writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

log.finishedAt = new Date().toISOString();
log.before = before;
log.after = after;
log.countsBefore = countsBefore;
log.countsAfter = countsAfter;
log.perLibrary = Object.fromEntries(perLibrary.map((r) => [r.lib_key, r.n]));
log.entries = total;
writeFileSync(join(dir, 'TAXONOMY_CHANGELOG.json'), `${JSON.stringify(log, null, 2)}\n`, 'utf8');

// TAXONOMY.md: the category tree of the ten libraries, as the app shows it
{
  const reader = new Database(dbFile, { readonly: true });
  const lines = [
    '# 十库分类（library_taxonomy）',
    '',
    `数据包 ${manifest.version} · 共 ${total.toLocaleString('en-US')} 条列表行，分入十个专业库。每个内容表的 lib_key / cat_primary / cat_secondary / cat_tertiary 标明一行属于哪个库、哪一级分类。`,
    '',
  ];
  let lastLibrary = '';
  let lastPrimary = '';
  let lastSecondary = '';
  for (const row of reader.prepare('SELECT * FROM library_taxonomy ORDER BY sort_order').all()) {
    if (row.lib_key !== lastLibrary) {
      lines.push('', `## ${row.lib_name}（${row.lib_key}）`, '');
      lastLibrary = row.lib_key;
      lastPrimary = '';
      lastSecondary = '';
    }
    if (row.cat_primary !== lastPrimary) {
      lines.push(`- ${row.cat_primary}${row.cat_secondary === null ? ` — ${row.row_count}` : ''}`);
      lastPrimary = row.cat_primary;
      lastSecondary = '';
    }
    if (row.cat_secondary !== null && row.cat_secondary !== lastSecondary) {
      lines.push(
        `  - ${row.cat_secondary}${row.cat_tertiary === null ? ` — ${row.row_count}` : ''}`,
      );
      lastSecondary = row.cat_secondary;
    }
    if (row.cat_tertiary !== null) lines.push(`    - ${row.cat_tertiary} — ${row.row_count}`);
  }
  reader.close();
  writeFileSync(join(dir, 'TAXONOMY.md'), `${lines.join('\n')}\n`, 'utf8');
}
console.log(
  JSON.stringify({ ok: true, before, after, entries: total, perLibrary: log.perLibrary }, null, 2),
);

function db_count(file, table) {
  const reader = new Database(file, { readonly: true });
  const n = reader.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  reader.close();
  return n;
}
