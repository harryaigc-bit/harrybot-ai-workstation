/**
 * A tiny synthetic package for tests (a few rows of the real schema, an FTS5 trigram index, images). The test OWNS it: it
 * is created in a temp directory and thrown away. The delivered package is never used here — see the `.real.test.ts`.
 */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

export interface TestPackage {
  readonly directory: string;
  cleanup(): void;
}

export function createTestPackage(
  options: { images?: boolean; manifest?: boolean; taxonomy?: boolean } = {},
): TestPackage {
  const directory = mkdtempSync(join(tmpdir(), 'hairuibo-reflib-'));
  const db = new Database(join(directory, 'database.db'));
  db.exec(`
    CREATE TABLE actions (id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT NOT NULL, subcategory TEXT, action_name TEXT NOT NULL, action_name_en TEXT, body_part TEXT, emotion TEXT, prompt TEXT, source TEXT NOT NULL, source_url TEXT, is_micro_action INTEGER DEFAULT 0, micro_category TEXT DEFAULT '', detail_level INTEGER DEFAULT 0, diagram_path TEXT, diagram_credit TEXT);
    CREATE TABLE action_breakdowns (action_id INTEGER PRIMARY KEY, start_pose TEXT, prompt_full TEXT, breakdown_source TEXT NOT NULL);
    CREATE TABLE action_beats (id INTEGER PRIMARY KEY AUTOINCREMENT, action_id INTEGER NOT NULL, beat_index INTEGER NOT NULL, beat_label TEXT, action_on_beat TEXT NOT NULL, pose_on_beat TEXT, is_accent INTEGER DEFAULT 0, camera_cue TEXT);
    CREATE TABLE action_links (id INTEGER PRIMARY KEY AUTOINCREMENT, from_action_id INTEGER NOT NULL, to_action_id INTEGER NOT NULL, match_type TEXT NOT NULL, transition_desc TEXT, transition_beats TEXT, source TEXT NOT NULL);
    CREATE TABLE face_references (id INTEGER PRIMARY KEY AUTOINCREMENT, seq INTEGER NOT NULL, source_id TEXT NOT NULL UNIQUE, section TEXT NOT NULL, section_zh TEXT, hairstyle_ja TEXT, hairstyle_zh TEXT, style_ja TEXT, style_zh TEXT, face_image_path TEXT, styling_image_path TEXT, width INTEGER, height INTEGER, bytes INTEGER, download_status TEXT, source_page TEXT, source_image_url TEXT, license TEXT, credit TEXT, thumb_path TEXT);
    CREATE TABLE visual_styles (id INTEGER PRIMARY KEY AUTOINCREMENT, style_name TEXT NOT NULL, style_name_en TEXT, definition TEXT, applicable_type TEXT, reference_image TEXT, prompt TEXT, source TEXT NOT NULL, source_url TEXT, image_credit TEXT, thumb_path TEXT);
    CREATE TABLE expressions (id INTEGER PRIMARY KEY AUTOINCREMENT, au_code TEXT NOT NULL, au_name_en TEXT, name_zh TEXT NOT NULL, facial_action TEXT, expression TEXT, image_url TEXT, prompt TEXT, source TEXT NOT NULL, source_url TEXT, clay_image_path TEXT, clay_credit TEXT);
    CREATE TABLE expression_dynamics (id INTEGER PRIMARY KEY AUTOINCREMENT, dynamic_index INTEGER NOT NULL, name_zh TEXT NOT NULL, description_zh TEXT, film_reference TEXT, phases TEXT, image_credit TEXT, source TEXT NOT NULL);
    CREATE TABLE costumes (id INTEGER PRIMARY KEY AUTOINCREMENT, name_zh TEXT NOT NULL, name_en TEXT, category TEXT NOT NULL, subcategory TEXT, style_tags TEXT, description TEXT, image_path TEXT, image_credit TEXT, source TEXT NOT NULL, source_url TEXT, flat_construction_path TEXT, flat_construction_credit TEXT, ref_flat_path TEXT, ref_flat_credit TEXT, tier TEXT, thumb_path TEXT);
    CREATE TABLE sounds (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, name_en TEXT, category TEXT NOT NULL, license TEXT NOT NULL, source_url TEXT NOT NULL, applicable_scene TEXT, note TEXT);
    CREATE VIRTUAL TABLE search_index USING fts5(ref_table UNINDEXED, ref_id UNINDEXED, title, tags, body, tokenize='trigram');
  `);
  const insert = (sql: string, ...values: unknown[]): void => void db.prepare(sql).run(...values);
  insert(
    "INSERT INTO actions (category, subcategory, action_name, action_name_en, body_part, prompt, source, detail_level, diagram_path) VALUES ('中华武术','咏春','咏春拳','Wing Chun','上肢','守中线连环冲拳','test',3,'images/actions_diagrams/a1.png')",
  );
  insert(
    "INSERT INTO actions (category, action_name, prompt, source) VALUES ('日常动作','喝水','端起杯子喝一口','test')",
  );
  insert(
    "INSERT INTO action_breakdowns (action_id, start_pose, prompt_full, breakdown_source) VALUES (1,'马步','完整提示词第一行\n第二行','test')",
  );
  insert(
    "INSERT INTO action_beats (action_id, beat_index, action_on_beat, is_accent) VALUES (1,1,'出拳',1)",
  );
  const faces: [string, string, string, string, string, string | null][] = [
    ['face', '纯脸', '短发', '', 'images/face_refs/f1.png', 'images/thumbs/face_refs/f1.webp'],
    [
      'styling',
      '造型',
      '长发',
      '波波头',
      'images/face_refs/s1.png',
      'images/thumbs/face_refs/s1.webp',
    ],
    ['face', '纯脸', '中长发', '', 'images/face_refs/missing.png', null],
  ];
  faces.forEach(([section, sectionZh, hair, style, path, thumb], index) =>
    insert(
      'INSERT INTO face_references (seq, source_id, section, section_zh, hairstyle_zh, style_zh, face_image_path, styling_image_path, license, credit, thumb_path) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      index + 1,
      `src${index}`,
      section,
      sectionZh,
      hair,
      style,
      section === 'face' ? path : null,
      section === 'styling' ? path : null,
      'CC0；站方请求不二次分发',
      '站方',
      thumb,
    ),
  );
  insert(
    "INSERT INTO visual_styles (style_name, definition, applicable_type, reference_image, source) VALUES ('海盗朋克','定义','奇幻','https://upload.example.org/a.png','test')",
  );
  insert(
    "INSERT INTO visual_styles (style_name, definition, applicable_type, reference_image, source, thumb_path) VALUES ('本地风格','定义二','写实','images/styles/s.png','test','images/thumbs/styles/s.webp')",
  );
  insert(
    "INSERT INTO expressions (au_code, name_zh, facial_action, image_url, clay_image_path, source) VALUES ('AU1','内侧眉毛上提','皱眉肌',NULL,'images/expressions_clay/clay.webp','test')",
  );
  insert(
    'INSERT INTO expression_dynamics (dynamic_index, name_zh, description_zh, film_reference, phases, source) VALUES (1,?,?,?,?,?)',
    '忍泪到笑',
    '三相位',
    JSON.stringify({ film: '电影', scene: '片尾' }),
    JSON.stringify(
      [3, 1, 2].map((phase) => ({
        phase,
        phase_label: `相位${phase}`,
        au_recipe: [{ au: 'AU12', intensity: 'C' }],
        hold: '2s',
        image_path: `images/expression_instances/dyn_p${phase}.webp`,
        image_credit: 'AI',
      })),
    ),
    'test',
  );
  insert(
    "INSERT INTO costumes (name_zh, category, tier, image_path, flat_construction_path, ref_flat_path, thumb_path, source) VALUES ('旗袍','中国传统','高定','images/costumes/c.jpg','images/costumes_flats/c1.webp','images/costumes_flats/c2.webp','images/thumbs/costumes/c.webp','test')",
  );
  insert(
    "INSERT INTO costumes (name_zh, category, image_path, source) VALUES ('西装','西方正装礼服','images/costumes/d.jpg','test')",
  );
  insert(
    "INSERT INTO sounds (name, category, license, source_url) VALUES ('雨声','自然天气','CC0','https://freesound.org/s/1/')",
  );
  const index = db.prepare(
    'INSERT INTO search_index (ref_table, ref_id, title, tags, body) VALUES (?,?,?,?,?)',
  );
  index.run('actions', 1, '咏春拳 Wing Chun', '中华武术 咏春 上肢', '守中线连环冲拳');
  index.run('actions', 2, '喝水', '日常动作', '端起杯子喝一口');
  index.run('action_breakdowns', 1, '咏春拳', '', '马步 完整提示词');
  index.run('face_references', 1, '短发', '纯脸', '短发 ショート');
  index.run('face_references', 2, '波波头', '造型 长发', '长发 ボブ');
  if (options.taxonomy === true) addTaxonomy(db);
  db.close();

  if (options.images !== false) {
    for (const path of [
      'images/actions_diagrams/a1.png',
      'images/face_refs/f1.png',
      'images/face_refs/s1.png',
      'images/thumbs/face_refs/f1.webp',
      'images/thumbs/face_refs/s1.webp',
      'images/styles/s.png',
      'images/thumbs/styles/s.webp',
      'images/expression_instances/dyn_p1.webp',
      'images/expression_instances/dyn_p2.webp',
      'images/expression_instances/dyn_p3.webp',
      'images/costumes/c.jpg',
      'images/costumes/d.jpg',
      'images/costumes_flats/c1.webp',
      'images/costumes_flats/c2.webp',
      'images/thumbs/costumes/c.webp',
    ]) {
      const file = join(directory, ...path.split('/'));
      mkdirSync(join(file, '..'), { recursive: true });
      writeFileSync(file, PNG);
    }
  }
  if (options.manifest !== false) {
    const sha = createHash('sha256')
      .update(readFileSync(join(directory, 'database.db')))
      .digest('hex');
    writeFileSync(
      join(directory, 'manifest.json'),
      JSON.stringify({
        package: 'test',
        version: 'T1',
        schema_version: 'T1',
        released_at: '2026-11-08T00:00:00+08:00',
        database: { file: 'database.db', sha256: sha },
        tables: {
          actions: 2,
          action_breakdowns: 1,
          action_beats: 1,
          action_links: 0,
          face_references: 3,
          visual_styles: 2,
          expressions: 1,
          expression_dynamics: 1,
          costumes: 2,
          sounds: 1,
        },
        total_rows: 14,
        fts: { table: 'search_index', total_rows: 5 },
      }),
    );
  }
  return { directory, cleanup: () => rmSync(directory, { recursive: true, force: true }) };
}

/**
 * The ten-library taxonomy a restructured package (1.9.1) carries: lib_key / cat_* on the list tables, the category tree
 * (library_taxonomy) and one listing of every row (library_entries). Same shape as scripts/reference-db/restructure.mjs.
 */
function addTaxonomy(db: Database.Database): void {
  const classify: Record<string, string> = {
    actions: "lib_key = 'ACTION', cat_primary = category, cat_secondary = subcategory",
    face_references:
      "lib_key = 'COSTUME', cat_primary = '造型库', cat_secondary = CASE section WHEN 'face' THEN '纯脸参考' ELSE '整体造型' END, cat_tertiary = NULLIF(hairstyle_zh, '')",
    visual_styles:
      "lib_key = 'LIGHTING', cat_primary = '影视光影风格', cat_secondary = '现代与写实'",
    expressions:
      "lib_key = 'EXPRESSION', cat_primary = 'FACS 动作单元（2D 资料）', cat_secondary = '上脸部动作（眉与眼）'",
    expression_dynamics:
      "lib_key = 'EXPRESSION', cat_primary = '动态表情', cat_secondary = '由抑到放'",
    costumes: "lib_key = 'COSTUME', cat_primary = '服装', cat_secondary = category",
    sounds: "lib_key = 'SOUND', cat_primary = category",
  };
  for (const [table, assignments] of Object.entries(classify)) {
    for (const column of ['lib_key', 'cat_primary', 'cat_secondary', 'cat_tertiary'])
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
    db.exec(`UPDATE ${table} SET ${assignments}`);
  }
  db.exec(`
    CREATE TABLE library_taxonomy (lib_key TEXT NOT NULL, lib_name TEXT NOT NULL, cat_primary TEXT NOT NULL, cat_secondary TEXT, cat_tertiary TEXT, sort_order INTEGER NOT NULL, row_count INTEGER NOT NULL, note TEXT, browsable INTEGER NOT NULL DEFAULT 1);
    INSERT INTO library_taxonomy (lib_key, lib_name, cat_primary, cat_secondary, cat_tertiary, sort_order, row_count)
      VALUES ('SHOT', '镜头库', '焦段', NULL, NULL, 1, 0);
    INSERT INTO library_taxonomy (lib_key, lib_name, cat_primary, cat_secondary, cat_tertiary, sort_order, row_count, browsable)
      VALUES ('EXPRESSION', '表情库', 'FACS 动作单元（2D 资料）', '上脸部动作（眉与眼）', NULL, 2, 1, 0);
    CREATE VIEW library_entries AS
      SELECT lib_key, 'actions' AS source_table, rowid AS row_id, cat_primary, cat_secondary, cat_tertiary, action_name AS title, action_name_en AS subtitle FROM actions
      UNION ALL SELECT lib_key, 'face_references', rowid, cat_primary, cat_secondary, cat_tertiary, hairstyle_zh, style_zh FROM face_references
      UNION ALL SELECT lib_key, 'visual_styles', rowid, cat_primary, cat_secondary, cat_tertiary, style_name, style_name_en FROM visual_styles
      UNION ALL SELECT lib_key, 'expressions', rowid, cat_primary, cat_secondary, cat_tertiary, name_zh, au_name_en FROM expressions
      UNION ALL SELECT lib_key, 'expression_dynamics', rowid, cat_primary, cat_secondary, cat_tertiary, name_zh, NULL FROM expression_dynamics
      UNION ALL SELECT lib_key, 'costumes', rowid, cat_primary, cat_secondary, cat_tertiary, name_zh, name_en FROM costumes
      UNION ALL SELECT lib_key, 'sounds', rowid, cat_primary, cat_secondary, cat_tertiary, name, name_en FROM sounds;
  `);
}
