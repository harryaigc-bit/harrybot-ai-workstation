// M14 作品集 — every legitimate work stays reachable without any workspace selector (real Electron, the BUILT app,
// real project SQLite). The runtime holds several ISOLATED projects with works of their own (two authored through
// the 作品集 itself, one copy of an older project) and the 作品集 must list all of them and open each work in the
// project that owns it, keeping the read-only choice, leaving other projects' data untouched, never showing a
// project name / type / badge, and still opening straight into the workstation after a restart.
// Screenshots: .tmp/m14/screenshots/all-works-*.png
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/portfolio-all-works-smoke.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';
import { assertNoWorkspaceUi, currentWork, openWork } from './open-work.mjs';

const config = readRuntimeConfig();
const shots = resolve(root, '.tmp/m14/screenshots');
mkdirSync(shots, { recursive: true });
const report = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const step = (name, detail = {}) => {
  report.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const [movieProject, dramaProject] = config.projects;
const projectNames = config.projects.map((project) => project.name);

// ---- an isolated copy of an older project joins the runtime (before the app starts; optional) ----
let legacy = [];
const legacySource = resolve(root, '.tmp/m14/electron-runtime/real-copy');
if (existsSync(join(legacySource, 'registry', 'app-registry.db'))) {
  const copied = spawnSync(
    'python',
    [
      resolve(root, 'scripts/m14/register-copied-project.py'),
      legacySource,
      config.userData,
      join(config.root, 'projects'),
    ],
    { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf8' } },
  );
  if (copied.status === 0)
    legacy = copied.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  step('older-project-copy', {
    copied: legacy.length,
    works: legacy.flatMap((item) => item.works).length,
  });
}

let { application, page, monitor } = await launchApp(config);
const view = '#view-portfolio';
const row = (odId) => page.locator(`${view} .u2 [data-od-id="${odId}"]`);
const rowTitles = async () =>
  (await page.locator(`${view} .u2 .nav-row .grow`).allTextContents()).map((text) => text.trim());
const sidebar = async () => page.locator(`${view} .u2`).innerText();
const dialogName = async (value) => {
  await page.fill('.dialog #text-prompt-input', value);
  await page.click('.dialog .foot .btn-primary');
  await sleep(900);
};
const openPortfolio = async () => {
  await page.waitForSelector('#u1 a[data-mod]');
  await page.click('#u1 a[data-mod="portfolio"]');
  await page.waitForSelector(`${view} .u2 .nav-row`);
};
const backToPlatforms = async () => {
  while (await page.locator(`${view} .u2-back`).count()) {
    await page.locator(`${view} .u2-back`).first().click();
    await sleep(300);
  }
};
const showList = async (platform, { includeOther = true } = {}) => {
  await backToPlatforms();
  await row(platform === 'MOVIE' ? 'plat-film' : 'plat-drama').click();
  await page.waitForSelector(`${view} [data-od-id="add-work"]`);
  await sleep(500);
  const other = row('other-works');
  if (includeOther && (await other.count())) {
    assert.equal(await other.getAttribute('open'), null);
    await other.locator('summary').click();
  }
};
const owner = async () => (await currentWork(page))?.projectId;
const waitOwner = async (projectId) => {
  const deadline = Date.now() + 20000;
  while ((await owner()) !== projectId) {
    if (Date.now() > deadline) throw new Error(`project ${projectId} did not open`);
    await sleep(300);
  }
  await page.waitForSelector(`${view} .u2 .nav-row`);
  await sleep(700);
};
const addWork = async (platform, title) => {
  await showList(platform, { includeOther: false });
  await page.click(`${view} [data-od-id="add-work"]`);
  await dialogName(title);
  await page.waitForSelector(`${view} .tabs .tab[data-v="intro"]`);
};
const catalog = () => page.evaluate(() => window.hairuiboAPI.listProjectWorks({}));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

const MOVIE_OWN = '潮汐之下';
const DRAMA_OLDER = '雾港归人';
const MOVIE_OLDER = '旧港电影';

try {
  step('app-launched');
  await page.evaluate(() => window.hairuiboAPI.closeProject());

  // ---- 1. seed: two projects with works of their own, created through the 作品集 like a user would ----
  await openWork(page, dramaProject.id);
  await openPortfolio();
  await addWork('SHORT_DRAMA', DRAMA_OLDER);
  await addWork('MOVIE', MOVIE_OLDER);
  await openWork(page, movieProject.id);
  await openPortfolio();
  await addWork('MOVIE', MOVIE_OWN);
  step('seeded', { projects: 2 });

  // ---- 2. the 作品集 of the movie project lists its own works AND the older projects' works ----
  await openWork(page, movieProject.id);
  await openPortfolio();
  const expectedLegacy = legacy.flatMap((item) => item.works).filter((work) => work.title);
  await showList('MOVIE');
  const movieTitles = await rowTitles();
  assert.ok(movieTitles.includes(MOVIE_OWN), `own work listed: ${movieTitles}`);
  assert.ok(movieTitles.includes(MOVIE_OLDER), `older project's film listed: ${movieTitles}`);
  for (const work of expectedLegacy.filter((item) => item.kind === 'MOVIE'))
    assert.ok(movieTitles.includes(work.title), `older (copied) film listed: ${work.title}`);
  await showList('SHORT_DRAMA');
  const dramaTitles = await rowTitles();
  assert.ok(
    dramaTitles.includes(DRAMA_OLDER),
    `older project's short drama listed: ${dramaTitles}`,
  );
  for (const work of expectedLegacy.filter((item) => item.kind === 'SHORT_DRAMA'))
    assert.ok(dramaTitles.includes(work.title), `older (copied) short drama listed: ${work.title}`);
  // no project is named, typed or badged anywhere, and there is still no selector / wizard
  const text = await page.evaluate(() => document.body.innerText);
  for (const name of projectNames)
    assert.ok(!text.includes(name), `project name "${name}" is not shown`);
  await assertNoWorkspaceUi(page, assert);
  await backToPlatforms();
  await page.screenshot({ path: resolve(shots, 'all-works-platforms.png') });
  await showList('MOVIE');
  await page.screenshot({ path: resolve(shots, 'all-works-movie-list.png') });
  step('all-works-listed', {
    movie: movieTitles.length,
    drama: dramaTitles.length,
    copiedWorks: expectedLegacy.length,
  });

  // ---- 3. the catalog is read-only: another project's database is not touched by listing it ----
  const dramaDb = join(dramaProject.root, 'project.db');
  const before = sha(dramaDb);
  const listed = await catalog();
  await catalog();
  assert.equal(sha(dramaDb), before, 'listing works does not change the other project');
  assert.equal(
    listed.works.filter((item) => item.projectId === movieProject.id).length,
    0,
    'the open project is not listed twice',
  );
  assert.ok(
    listed.works.every(
      (item) => Object.keys(item).sort().join() === 'kind,projectId,sourceGap,title,workId',
    ),
    'entries carry no path, project name or type',
  );
  assert.equal(await owner(), movieProject.id, 'listing did not change the open project');
  step('catalog-read-only');

  // ---- 4. opening an older work activates its own project and lands on that work ----
  await showList('MOVIE');
  await row(await workRowId(MOVIE_OLDER)).click();
  await waitOwner(dramaProject.id);
  assert.equal((await page.locator(`${view} .u2 .u2-title`).innerText()).trim(), MOVIE_OLDER);
  assert.equal(await row('work-overview').getAttribute('aria-selected'), 'true');
  await page.waitForSelector(`${view} .tabs .tab[data-v="intro"]`);
  assert.equal((await currentWork(page)).readOnly, false);
  await assertNoWorkspaceUi(page, assert);
  await page.screenshot({ path: resolve(shots, 'all-works-opened-older-work.png') });
  step('older-work-opened', { owner: 'drama project' });

  // ... and the way back: the former project's work is now the "other" one
  await showList('MOVIE');
  assert.ok((await rowTitles()).includes(MOVIE_OWN));
  await row(await workRowId(MOVIE_OWN)).click();
  await waitOwner(movieProject.id);
  assert.equal((await page.locator(`${view} .u2 .u2-title`).innerText()).trim(), MOVIE_OWN);
  step('work-opened-back');

  // ---- 5. a copied older project's work opens too ----
  if (expectedLegacy.length) {
    const target = expectedLegacy[0];
    await showList(target.kind);
    await row(`work-${target.workId}`).click();
    await waitOwner(
      legacy.find((item) => item.works.some((work) => work.workId === target.workId)).projectId,
    );
    assert.equal((await page.locator(`${view} .u2 .u2-title`).innerText()).trim(), target.title);
    step('copied-older-work-opened', { title: target.title });
    await openWork(page, movieProject.id);
    await openPortfolio();
  }

  // ---- 6. permission is kept: opened read-only, the next project is read-only as well ----
  await openWork(page, movieProject.id, { readOnly: true });
  await openPortfolio();
  await showList('MOVIE');
  assert.equal(await row('add-work').isDisabled(), true, 'read-only: nothing can be added');
  await row(await workRowId(MOVIE_OLDER)).click();
  await waitOwner(dramaProject.id);
  assert.equal(
    (await currentWork(page)).readOnly,
    true,
    'read-only choice kept for the other project',
  );
  assert.equal(await row('add-work').count(), 0);
  step('read-only-kept');
  await openWork(page, movieProject.id);
  await openPortfolio();

  // ---- 7. one unavailable project never hides the others: it is counted, nothing is changed ----
  const movedRoot = `${dramaProject.root}-moved`;
  renameSync(dramaProject.root, movedRoot);
  try {
    await page.reload();
    await openPortfolio();
    await showList('MOVIE');
    const titles = await rowTitles();
    assert.ok(titles.includes(MOVIE_OWN), 'the open project still works');
    assert.ok(!titles.includes(MOVIE_OLDER), 'the unavailable project lists nothing');
    assert.match(await sidebar(), /较早保存的数据暂时无法读取/);
    for (const work of expectedLegacy.filter((item) => item.kind === 'MOVIE'))
      assert.ok(titles.includes(work.title), 'other older works are still listed');
    step('unavailable-project-skipped');
  } finally {
    renameSync(movedRoot, dramaProject.root);
  }
  await page.reload();
  await openPortfolio();
  await showList('MOVIE');
  assert.ok((await rowTitles()).includes(MOVIE_OLDER), 'works are back when the project is back');
  assert.doesNotMatch(await sidebar(), /较早保存的数据暂时无法读取/);

  // ---- 8. restart: the app opens straight into the workstation, older works are still listed ----
  await application.close();
  ({ application, page, monitor } = await launchApp(config));
  await page.waitForSelector('#u1 a[data-mod]');
  await sleep(1000);
  assert.ok(await currentWork(page), 'a work is open by itself');
  assert.equal(await page.locator('.dialog').count(), 0, 'no dialog, wizard or setup step');
  await assertNoWorkspaceUi(page, assert);
  await openPortfolio();
  await showList('MOVIE');
  const afterRestart = await rowTitles();
  assert.ok(afterRestart.includes(MOVIE_OWN) && afterRestart.includes(MOVIE_OLDER));
  await page.screenshot({ path: resolve(shots, 'all-works-after-restart.png') });
  step('restart-direct-entry', { works: afterRestart.length });

  // ---- 9. the other modules still work (数据库 hosts the FACS editor; 角色库; 总设置) ----
  for (const mod of ['database', 'characters', 'settings']) {
    await page.click(`#u1 a[data-mod="${mod}"]`);
    await page.waitForSelector(`#view-${mod}`, { state: 'visible' });
    await sleep(600);
    assert.equal(await page.locator(`#view-${mod} [data-od-id$="-no-project"]`).count(), 0);
  }
  step('other-modules-usable');

  const counts = monitor.assertClean();
  step('runtime-clean', counts);
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/all-works-runtime-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
} finally {
  await application.close().catch(() => undefined);
}

/** The data-od-id of the list row that shows `title`. */
async function workRowId(title) {
  const id = await page.evaluate(
    ([selector, wanted]) => {
      const rows = [...document.querySelectorAll(selector)];
      const match = rows.find((el) => el.querySelector('.grow')?.textContent?.trim() === wanted);
      return match?.getAttribute('data-od-id') ?? null;
    },
    [`${view} .u2 .nav-row[data-od-id^="work-"]`, title],
  );
  assert.ok(id, `a list row for "${title}"`);
  return id;
}
