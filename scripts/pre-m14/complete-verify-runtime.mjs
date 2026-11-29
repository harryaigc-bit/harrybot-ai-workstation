// Pre-M14 complete remediation — Electron smoke step 3 (Node ABI, after the app closed): verify
// what the real app persisted — both projects (production migrations), relations, screenplay,
// library entry, provider row, encrypted credential — and that the API key appears nowhere.
// Run: pnpm native:node && pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/complete-verify-runtime.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  getMigrationsForScope,
} from '../../packages/database/src/index.ts';

const repo = resolve(import.meta.dirname, '../..');
const artifacts = join(repo, '.tmp/pre-m14-complete/artifacts');
const config = JSON.parse(readFileSync(join(artifacts, 'runtime-config.json'), 'utf8'));
const smoke = JSON.parse(readFileSync(join(artifacts, 'electron-runtime-result.json'), 'utf8'));
assert.equal(smoke.status, 'PASS', 'the Electron step must have passed');
const { movieProjectId, dramaProjectId, providerId, documentId } = smoke.ids;
const SECRET = 'sk-smoke-NOT-A-REAL-KEY-7c1d';

const open = (scope, directoryPath) => {
  const client = new DatabaseClient({ scope, directoryPath, readonly: true });
  client.connect();
  return client;
};
const folders = readdirSync(config.parent);
assert.equal(folders.length, 2, 'exactly the two project folders, no staging left');

const checkProject = (client, projectId, name, type) => {
  const db = client.getDb();
  const applied = db
    .prepare('SELECT id FROM _migrations')
    .all()
    .map((r) => r.id)
    .sort();
  const expected = getMigrationsForScope(DATABASE_SCOPES.PROJECT)
    .map((m) => m.id)
    .sort();
  assert.deepEqual(applied, expected, 'every production PROJECT migration applied');
  assert.deepEqual(db.prepare('SELECT name, type FROM t_project WHERE id = ?').get(projectId), {
    name,
    type,
  });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  return { db, migrations: applied.length };
};

const summary = {};
for (const folder of folders) {
  const root = join(config.parent, folder);
  const client = open(DATABASE_SCOPES.PROJECT, root);
  const manifest = JSON.parse(readFileSync(join(root, 'project.manifest.json'), 'utf8'));
  if (manifest.projectId === movieProjectId) {
    const { db, migrations } = checkProject(client, movieProjectId, '电影运行项目', 'MOVIE');
    const relations = db.prepare('SELECT label FROM t_char_relation').all();
    assert.deepEqual(relations, [{ label: '旧识' }]);
    const blocks = db
      .prepare('SELECT text FROM t_script_block WHERE document_id = ? ORDER BY `index`')
      .all(documentId);
    assert.equal(blocks.length, 4);
    assert.equal(blocks[0].text, '外景 码头 夜');
    assert.ok(
      db.prepare('SELECT COUNT(*) AS n FROM t_script_version WHERE document_id = ?').get(documentId)
        .n >= 2,
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM t_world_map').get().n, 1);
    const cast = db.prepare('SELECT positioning, goal FROM t_cast_member').all();
    assert.deepEqual(cast, [{ positioning: '灯塔看守人', goal: '找回失踪的哥哥' }]);
    const story = db.prepare('SELECT metadata FROM t_story WHERE id = ?').get(smoke.ids.storyId);
    assert.equal(JSON.parse(story.metadata).profile.theme, '迷雾中的选择');
    const sceneMeta = db
      .prepare('SELECT metadata FROM t_story_scene WHERE id = ?')
      .get(smoke.ids.sceneId);
    assert.equal(JSON.parse(sceneMeta.metadata).purpose, '让主角第一次怀疑搭档');
    const beatTitles = db
      .prepare("SELECT metadata FROM t_story_beat WHERE metadata LIKE '%靠岸%'")
      .all();
    assert.equal(beatTitles.length, 1);
    const workLink = db
      .prepare(
        `SELECT l.category, l.collection_id, s.title AS story_title, c.name AS collection_name
         FROM t_work_link l
         JOIN t_story s ON s.id = l.story_id
         JOIN t_character_collection c ON c.id = l.collection_id`,
      )
      .all();
    assert.deepEqual(workLink, [
      {
        category: 'MOVIE',
        collection_id: smoke.ids.workCollectionId,
        story_title: '雾港纪事 · 终稿',
        collection_name: '雾港纪事 · 终稿',
      },
    ]);
    summary.movie = {
      migrations,
      relations: relations.length,
      blocks: blocks.length,
      cast: cast.length,
    };
  } else {
    assert.equal(manifest.projectId, dramaProjectId);
    const { db, migrations } = checkProject(client, dramaProjectId, '短剧运行项目', 'SHORT_DRAMA');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM t_char_relation').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM t_script_document').get().n, 1);
    summary.drama = { migrations };
  }
  client.dispose();
}
assert.ok(summary.movie && summary.drama, 'both projects verified');

// Registry: both projects, provider row without any secret column content.
const registry = open(DATABASE_SCOPES.APP_REGISTRY, join(config.userData, 'registry'));
const rdb = registry.getDb();
assert.equal(
  rdb.prepare('SELECT COUNT(*) AS n FROM t_registered_project WHERE deleted_at IS NULL').get().n,
  2,
);
const provider = rdb.prepare('SELECT * FROM t_ai_provider_profile WHERE id = ?').get(providerId);
assert.ok(provider, 'provider row persisted');
assert.ok(!JSON.stringify(provider).includes(SECRET));
registry.dispose();

// Global database: the library entry and its category.
const global = open(DATABASE_SCOPES.GLOBAL, join(config.userData, 'data'));
const gdb = global.getDb();
assert.equal(
  gdb
    .prepare(
      "SELECT COUNT(*) AS n FROM t_library_category WHERE library_key = 'SOUND' AND origin != 'SEED'",
    )
    .get().n >= 1,
  true,
);
assert.equal(
  gdb
    .prepare(
      "SELECT COUNT(*) AS n FROM t_database_entry WHERE name = '暴雨' AND deleted_at IS NULL",
    )
    .get().n,
  1,
);
global.dispose();

// The key: a ciphertext file exists, and no file under userData or the projects holds it in clear.
const credentialFiles = readdirSync(join(config.userData, 'credentials'));
assert.equal(credentialFiles.length, 1);
const needle = Buffer.from(SECRET, 'utf8');
const utf16 = Buffer.from(SECRET, 'utf16le');
let scanned = 0;
const scan = (dir) => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const info = statSync(full);
    if (info.isDirectory()) scan(full);
    else if (info.size < 64 * 1024 * 1024) {
      const bytes = readFileSync(full);
      scanned += 1;
      assert.ok(
        !bytes.includes(needle) && !bytes.includes(utf16),
        `API key found in clear in ${entry}`,
      );
    }
  }
};
scan(config.root);
assert.ok(existsSync(join(config.userData, 'credentials', credentialFiles[0])));

const verdict = {
  status: 'PASS',
  summary,
  registryProjects: 2,
  credentialFiles: credentialFiles.length,
  filesScannedForPlaintextKey: scanned,
};
writeFileSync(join(artifacts, 'runtime-verify.json'), JSON.stringify(verdict, null, 2) + '\n');
console.log(JSON.stringify(verdict));
