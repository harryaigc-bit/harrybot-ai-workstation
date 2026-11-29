/**
 * Last step of the package build: rewrites manifest.json for the finished database (version 1.9.2, byte size, SHA-256,
 * integrity, the picture additions) and checks that the table counts still match. Run after restructure.mjs and
 * apply-images.py.
 *
 *   node scripts/reference-db/finalize-package.mjs <package-dir>
 */
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const Database = createRequire(resolve(root, 'apps/desktop/package.json'))('better-sqlite3');
const dir = resolve(process.argv[2]);
const dbFile = join(dir, 'database.db');
const manifestFile = join(dir, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));

const db = new Database(dbFile, { readonly: true });
const integrity = db.pragma('integrity_check', { simple: true });
const counts = {};
for (const table of Object.keys(manifest.tables))
  counts[table] = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const fts = db.prepare('SELECT COUNT(*) AS n FROM search_index').get().n;
db.close();
const mismatches = Object.entries(counts).filter(([table, n]) => manifest.tables[table] !== n);
if (integrity !== 'ok' || mismatches.length > 0 || fts !== manifest.fts?.total_rows)
  throw new Error(`package check failed: ${integrity} ${JSON.stringify(mismatches)} fts ${fts}`);

const sizeOf = (sub) => {
  const folder = join(dir, ...sub.split('/'));
  if (!existsSync(folder)) return { files: 0, bytes: 0 };
  let files = 0;
  let bytes = 0;
  for (const name of readdirSync(folder)) {
    const stats = statSync(join(folder, name));
    if (stats.isFile()) {
      files += 1;
      bytes += stats.size;
    }
  }
  return { files, bytes };
};
const images = readFileSync(join(dir, 'IMAGES_CHANGELOG.json'), 'utf8');
const imageLog = JSON.parse(images);

manifest.version = '1.9.2';
manifest.schema_version = '1.9.2';
manifest.modified_at = new Date().toISOString();
manifest.modification = {
  ...manifest.modification,
  summary:
    `${manifest.modification.summary} 1.9.2：表情库 FACS 动作单元（86）移出分类树（library_taxonomy.browsable）；表情分类改为 静态表情 / 动态表情；` +
    '全部 http(s) 图片（表情 41 + 光影 57）已本地化为 images/ 内的 WebP；86 个 AU 中 39 个用 r79 FACS 渲染器渲染成本地图片；光影风格补齐缩略图。',
  images: {
    columns_added: imageLog.columns,
    expressions: imageLog.expressions,
    visual_styles: imageLog.visual_styles,
    remote_pictures_left: imageLog.remote_pictures_left,
    folders: {
      'images/au_units': sizeOf('images/au_units'),
      'images/thumbs/au_units': sizeOf('images/thumbs/au_units'),
      'images/au_examples': sizeOf('images/au_examples'),
      'images/thumbs/au_examples': sizeOf('images/thumbs/au_examples'),
      'images/lighting_styles': sizeOf('images/lighting_styles'),
      'images/thumbs/lighting_styles': sizeOf('images/thumbs/lighting_styles'),
      'images/thumbs/visual_styles': sizeOf('images/thumbs/visual_styles'),
    },
  },
};
manifest.database = {
  ...manifest.database,
  bytes: statSync(dbFile).size,
  sha256: createHash('sha256').update(readFileSync(dbFile)).digest('hex'),
  integrity_check: 'ok',
};
writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(
  JSON.stringify({
    version: manifest.version,
    sha256: manifest.database.sha256,
    bytes: manifest.database.bytes,
    tables: counts,
    fts,
  }),
);
