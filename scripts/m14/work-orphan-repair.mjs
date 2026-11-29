// M14 — one-time orphan check / repair for works created by the old 作品集 `create-work` command.
//
// An ORPHAN is a work that exists as a Story AND in the 作品集 but has no `t_work_link` row (so no 角色库
// collection): the old command made only the Story and the 作品集 work. This script lists them (default: read-only
// dry run) and, with --apply, runs the same adoption branch the application uses (`WorkLinkService.setCategory`):
// it adds the collection (named exactly like the work) and the link row in one transaction and keeps the existing
// 作品集 work untouched. It NEVER renames anything: an orphan whose name another collection already uses is
// reported as SKIPPED for the author to rename. Works with a Story only ("unlocked") are listed and left alone.
//
// Safety: it works on the project folder you give it. Inside the application data tree (@hairuibo) it accepts ONLY a
// project folder (parent directory named `workspaces`) and refuses the root, registry, data and everything else;
// elsewhere it takes any folder, e.g. an isolated COPY. With --apply a backup `project.db.before-orphan-repair` is written next to the database first.
//
// Run (Node ABI): pnpm native:node
//   pnpm --filter @hairuibo/portfolio-production exec node --import tsx ../../scripts/m14/work-orphan-repair.mjs \
//     --project-dir <folder holding project.db> --project-id <id> [--apply] [--out report.json]
import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseClient, DATABASE_SCOPES } from '../../packages/database/src/index.ts';
import { WorkLinkService } from '../../packages/portfolio-production/src/index.ts';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};

const projectDir = value('project-dir');
const projectId = value('project-id');
if (!projectDir || !projectId) {
  console.error(
    'usage: work-orphan-repair.mjs --project-dir <dir> --project-id <id> [--apply] [--out file]',
  );
  process.exit(2);
}
const dir = resolve(projectDir);
const protectedRoots = [process.env.APPDATA, process.env.LOCALAPPDATA]
  .filter(Boolean)
  .map((root) => resolve(root, '@hairuibo').toLowerCase());
// Inside the application data tree only a project folder is accepted: its parent directory must be named
// `workspaces` (the app keeps every project at <app data>/desktop/workspaces/<id>). The app-data root, `registry`,
// `data`, `world-map-v2` and every other folder under the tree are refused.
const isProjectWorkspace = basename(dirname(dir)).toLowerCase() === 'workspaces';
if (protectedRoots.some((root) => dir.toLowerCase().startsWith(root)) && !isProjectWorkspace) {
  console.error('Refusing to touch the application data folder (@hairuibo). Use an isolated copy.');
  process.exit(2);
}
const dbFile = join(dir, 'project.db');
if (!existsSync(dbFile)) {
  console.error(`No project.db in ${dir}`);
  process.exit(2);
}

const apply = flag('apply');
if (apply) copyFileSync(dbFile, join(dir, 'project.db.before-orphan-repair'));

const client = new DatabaseClient({
  scope: DATABASE_SCOPES.PROJECT,
  directoryPath: dir,
  readonly: !apply,
});
client.connect();
const db = client.getDb();
try {
  const service = new WorkLinkService(db);
  const orphans = service.listOrphans(projectId);
  const unlocked = service.listUnlocked(projectId);
  const report = {
    mode: apply ? 'APPLY' : 'DRY-RUN',
    projectDir: dir,
    projectId,
    orphans,
    unlocked,
    repaired: apply ? service.repairOrphans(projectId) : [],
  };
  if (apply) {
    report.orphansAfter = service.listOrphans(projectId);
    report.verified = report.repaired
      .filter((row) => row.status === 'BOUND')
      .map((row) => {
        const view = service.get(projectId, row.storyId);
        const collection = db
          .prepare('SELECT name FROM t_character_collection WHERE id = ?')
          .get(view.collectionId);
        return {
          storyId: row.storyId,
          storyTitle: view.title,
          collectionName: collection?.name ?? null,
          inPortfolio: view.inPortfolio,
          titlesEqual: collection?.name === view.title,
        };
      });
  }
  const text = JSON.stringify(report, null, 2);
  const out = value('out');
  if (out) writeFileSync(out, text + '\n', 'utf8');
  console.log(text);
} finally {
  client.disconnect();
}
