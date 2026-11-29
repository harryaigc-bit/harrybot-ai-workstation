// M14 UI and cross-module consistency — real Electron on the BUILT app with isolated test data.
//   1. Tooltip: the 参考素材 rule popup is never clipped (viewport-aware, outside any overflow parent);
//   2. Shared acts / episodes: 写作台 ↔ 作品集 stay in step on create / rename / remove (both directions), no
//      duplicates, the removal warning names the affected libraries and Cancel removes nothing, restart keeps it;
//   3. U1: independent U2 collapse per module (enabled / disabled modules, U3 takes the freed width).
// M14_PHASE=before records what the previous build does (screenshots + findings, never fails);
// M14_PHASE=after (default) asserts. Screenshots: .tmp/m14/screenshots/ui-<phase>-*.png
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/ui-consistency-smoke.mjs
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';
import { assertNoWorkspaceUi, openWork } from './open-work.mjs';

const phase = process.env.M14_PHASE === 'before' ? 'before' : 'after';
const config = readRuntimeConfig();
const shots = resolve(root, '.tmp/m14/screenshots');
mkdirSync(shots, { recursive: true });
const report = {
  phase,
  run: config.root,
  startedAt: new Date().toISOString(),
  steps: [],
  findings: [],
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const step = (name, detail = {}) => {
  report.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};
/** Asserts in the "after" phase; in the "before" phase it only records what the previous build does. */
const check = (name, ok, detail = {}) => {
  report.findings.push({ name, ok: Boolean(ok), ...detail });
  console.log(JSON.stringify({ check: name, ok: Boolean(ok), ...detail }));
  if (phase === 'after') assert.ok(ok, `${name} ${JSON.stringify(detail)}`);
};
const shot = (page, name) => page.screenshot({ path: resolve(shots, `ui-${phase}-${name}.png`) });

const movieProject = config.projects[0];
let { application, page, monitor } = await launchApp(config);
const api = (method, request) =>
  page.evaluate(([name, body]) => window.hairuiboAPI[name](body), [method, request]);
const goto = async (mod) => {
  await page.click(`#u1 a[data-mod="${mod}"]`);
  await page.waitForSelector(`#view-${mod}`, { state: 'visible' });
  await sleep(500);
};
const dialogType = async (value, { replace = false } = {}) => {
  const input = page.locator('.dialog input[type="text"], .dialog input:not([type])').first();
  if (replace) await input.fill('');
  await input.fill(value);
  await page.click('.dialog .foot .btn-primary');
  await sleep(900);
};
const portfolioUnitTitles = async () =>
  (await page.locator('#view-portfolio .u2 [data-od-id^="division-"] .grow').allTextContents()).map(
    (t) => t.trim(),
  );

try {
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await openWork(page, movieProject.id);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await assertNoWorkspaceUi(page, assert);

  // ================= 1. tooltip =================
  await goto('prompts');
  const trigger = page.locator('[data-od-id="help-popover"] button.q').first();
  if (await trigger.count()) {
    // put the trigger close to the top of the page, where an upward popup used to be cut off
    await trigger.evaluate((el) => {
      let node = el.parentElement;
      while (node) {
        if (node.scrollHeight > node.clientHeight + 4)
          node.scrollTop = Math.max(0, el.getBoundingClientRect().top - 40);
        node = node.parentElement;
      }
    });
    await sleep(300);
    await trigger.hover();
    await sleep(400);
    const measure = await page.evaluate(() => {
      const pop = document.querySelector('.pop.mm');
      const box = pop?.getBoundingClientRect();
      if (!pop || !box) return null;
      const hit = document.elementFromPoint(
        box.left + box.width / 2,
        Math.max(0, box.top) + Math.min(20, box.height / 2),
      );
      return {
        top: Math.round(box.top),
        bottom: Math.round(box.bottom),
        left: Math.round(box.left),
        right: Math.round(box.right),
        viewport: [window.innerWidth, window.innerHeight],
        visibleToUser: Boolean(hit && pop.contains(hit)),
        side: pop.getAttribute('data-side'),
      };
    });
    await shot(page, 'tooltip');
    check(
      'tooltip fully visible (not clipped by the page top or any parent)',
      measure &&
        measure.top >= 0 &&
        measure.bottom <= measure.viewport[1] &&
        measure.left >= 0 &&
        measure.right <= measure.viewport[0] &&
        measure.visibleToUser,
      { measure },
    );
    if (phase === 'after') {
      // flips below when there is no room above, and the popup keeps the design's content
      check('tooltip flipped below the trigger near the page top', measure.side === 'below', {
        side: measure.side,
      });
      assert.match(await page.locator('.pop.mm').innerText(), /素材规则/);
    }
    await page.mouse.move(5, 5);
    await sleep(400);
    check(
      'tooltip closes when the pointer leaves',
      (await page.locator('.pop.mm').count()) === 0 || phase === 'before',
    );
  } else {
    check('tooltip trigger present', false);
  }
  step('tooltip');

  // ================= 2. shared acts / episodes =================
  // a film work created through the 作品集 (a real Story + 作品集 work)
  await goto('portfolio');
  await page.evaluate(() => (location.hash = '#portfolio'));
  await page.click('#view-portfolio [data-od-id="plat-film"]');
  await page.click('#view-portfolio [data-od-id="add-work"]');
  await dialogType('雾港纪事');
  await page.waitForSelector('#view-portfolio .tabs .tab[data-v="intro"]');
  const works = await api('listWorks', { projectId: movieProject.id });
  const work = works.records.find((item) => item.title === '雾港纪事');
  assert.ok(work, 'the work exists');

  // 2a. a unit made in the 写作台 must appear in the 作品集
  await goto('writing');
  await page.click(`#view-writing [data-od-id="work-${work.storyId}"]`);
  await page.click('#view-writing [data-od-id="tab-outline"]');
  await page.waitForSelector('#view-writing [data-od-id="add-act"]');
  await page.click('#view-writing [data-od-id="add-act"]');
  await dialogType('第一幕 · 启程', { replace: true });
  await sleep(500);
  await shot(page, 'writing-outline-after-add');
  await goto('portfolio');
  await sleep(700);
  let nav = await portfolioUnitTitles();
  const outlinePane = await page.evaluate(
    () => document.querySelector('[data-od-id="work-outline"]')?.textContent ?? '',
  );
  await page.click('#view-portfolio .tabs .tab[data-v="outline"]').catch(() => undefined);
  await sleep(500);
  const outlineText = await page.evaluate(
    () => document.querySelector('[data-od-id="work-outline"]')?.textContent ?? '',
  );
  await shot(page, 'portfolio-after-writing-add');
  check(
    '作品集 left navigation lists the unit made in the 写作台',
    nav.some((t) => t.includes('启程')),
    { nav },
  );
  check(
    '作品集 outline shows the same unit',
    outlineText.includes('启程') || outlinePane.includes('启程'),
    {},
  );

  // 2b. a unit made in the 作品集 must appear in the 写作台, exactly once
  await page.click('#view-portfolio [data-od-id="add-division"]');
  await dialogType('第二幕 · 风暴');
  await sleep(500);
  const acts =
    (await api('listActs', { projectId: movieProject.id, storyId: work.storyId })).records ?? [];
  check('exactly two stored acts, no duplicate', acts.length === 2, {
    titles: acts.map((a) => a.title),
  });
  await goto('writing');
  await sleep(600);
  const writingText = await page.evaluate(
    () => document.querySelector('#view-writing')?.textContent ?? '',
  );
  await shot(page, 'writing-after-portfolio-add');
  check('写作台 outline shows the unit made in the 作品集', writingText.includes('风暴'), {});

  // 2c. rename in the 写作台 → the 作品集 follows
  await page.locator('#view-writing .ob-unit [data-ob="more"]').first().click();
  await page.locator('.menu button', { hasText: '重命名幕' }).click();
  await dialogType('序幕 · 启程', { replace: true });
  await goto('portfolio');
  await sleep(700);
  nav = await portfolioUnitTitles();
  check(
    'rename in the 写作台 shows in the 作品集',
    nav.some((t) => t.includes('序幕')),
    { nav },
  );

  // 2d. removal: the warning names the affected libraries; Cancel removes nothing
  const unit = acts.find((a) => a.title.includes('风暴')) ?? acts[1];
  const sequence = (
    await api('createSequence', {
      projectId: movieProject.id,
      actId: unit.id,
      title: '序列',
      sortOrder: 0,
    })
  ).sequence;
  const scene = (
    await api('createScene', {
      projectId: movieProject.id,
      sequenceId: sequence.id,
      title: '码头',
      sortOrder: 0,
    })
  ).scene;
  const collection = (
    await api('createCharacterCollection', {
      projectId: movieProject.id,
      name: '雾港角色',
      platform: 'MOVIE',
    })
  ).collection;
  const hero = (
    await api('createCharacter', {
      projectId: movieProject.id,
      collectionId: collection.id,
      name: '林夏',
    })
  ).character;
  await api('addCharacterToScene', {
    projectId: movieProject.id,
    sceneId: scene.id,
    characterId: hero.id,
  });
  await goto('writing');
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await goto('writing');
  await page.click(`#view-writing [data-od-id="work-${work.storyId}"]`);
  await page.click('#view-writing [data-od-id="tab-outline"]');
  await sleep(800);
  await page
    .locator('#view-writing .ob-unit', { hasText: '风暴' })
    .locator('[data-ob="more"]')
    .first()
    .click();
  await page.locator('.menu button', { hasText: '移除幕' }).click();
  await sleep(700);
  const dialogText = await page
    .locator('.dialog')
    .innerText()
    .catch(() => '');
  await shot(page, 'remove-warning');
  check(
    'removal warning identifies the affected 角色库 data',
    /角色库：\d+ 条角色出场关联/.test(dialogText),
    { dialogText: dialogText.slice(0, 300) },
  );
  await page.locator('.dialog .foot button', { hasText: '取消' }).click();
  await sleep(500);
  const after =
    (await api('listActs', { projectId: movieProject.id, storyId: work.storyId })).records ?? [];
  check('Cancel removed nothing', after.length === 2, { count: after.length });
  step('shared-structure');

  // 2e. restart keeps the structure consistent
  await application.close();
  ({ application, page, monitor } = await launchApp(config));
  await page.waitForSelector('#u1 a[data-mod]');
  await sleep(800);
  await goto('portfolio');
  await sleep(700);
  nav = await portfolioUnitTitles();
  const stored =
    (await api('listActs', { projectId: movieProject.id, storyId: work.storyId })).records ?? [];
  check(
    'after restart the 作品集 lists every stored unit',
    nav.length === stored.length && stored.length === 2,
    { nav, stored: stored.map((a) => a.title) },
  );

  // ================= 3. U2 collapse =================
  const toggle = page.locator('[data-od-id="u1-u2-toggle"]');
  const hasToggle = (await toggle.count()) > 0;
  check('U1 has the U2 collapse button', hasToggle);
  await shot(page, 'u1-expanded');
  if (hasToggle) {
    const u2Visible = async (mod) => page.locator(`#view-${mod} .module-frame > .u2`).isVisible();
    const u3Width = async (mod) =>
      Math.round(
        (await page.locator(`#view-${mod} .module-frame > .u3`).boundingBox())?.width ?? 0,
      );
    await goto('prompts');
    const widthBefore = await u3Width('prompts');
    await toggle.click();
    await sleep(300);
    check(
      '提示词: U2 collapsed, U3 expanded',
      !(await u2Visible('prompts')) && (await u3Width('prompts')) > widthBefore,
      { widthBefore, widthAfter: await u3Width('prompts') },
    );
    await shot(page, 'u2-collapsed-prompts');
    await goto('characters');
    check('角色库 is independent (still expanded)', await u2Visible('characters'));
    await toggle.click();
    await sleep(300);
    check('角色库 collapses on its own', !(await u2Visible('characters')));
    await goto('prompts');
    check('提示词 stays collapsed', !(await u2Visible('prompts')));
    await toggle.click();
    await sleep(300);
    check('提示词 expands again', await u2Visible('prompts'));
    await goto('characters');
    check('角色库 unaffected by the 提示词 toggle', !(await u2Visible('characters')));
    await toggle.click();
    for (const mod of ['writing', 'comfyui', 'settings']) {
      await goto(mod);
      check(`${mod}: collapse button disabled`, await toggle.isDisabled());
    }
    for (const mod of ['portfolio', 'database', 'workflow']) {
      await goto(mod);
      if (!(await toggle.isDisabled())) {
        const visibleBefore = await u2Visible(mod);
        await toggle.click();
        await sleep(250);
        check(`${mod}: U2 collapses`, visibleBefore && !(await u2Visible(mod)));
        await toggle.click();
        await sleep(250);
        check(`${mod}: U2 expands again`, await u2Visible(mod));
      } else check(`${mod}: collapse available`, false);
    }
    await goto('prompts');
    await shot(page, 'u1-after');
  }
  step('u2-collapse');

  const counts = monitor.assertClean();
  step('runtime-clean', counts);
  writeFileSync(
    resolve(root, `.tmp/m14/artifacts/ui-consistency-${phase}-report.json`),
    JSON.stringify(report, null, 2) + '\n',
  );
} finally {
  await application.close().catch(() => undefined);
}
