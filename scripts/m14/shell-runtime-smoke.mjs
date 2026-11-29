// M14 Batch 1 Electron runtime smoke: the BUILT app (real Main / Preload / sandboxed Renderer,
// real project SQLite) drives the application shell. Measures U1 / U2 / U3 in the real window at four
// widths, checks navigation, state retention, the ComfyUI route, project context and read-only state,
// and saves screenshots (both themes) under .tmp/m14/screenshots.
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/shell-runtime-smoke.mjs
import { assertNoWorkspaceUi, openWork, workDescription } from './open-work.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox, createRuntimeErrorMonitor } from '../m09/runtime-error-monitor.mjs';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const config = JSON.parse(
  readFileSync(resolve(root, '.tmp/m14/artifacts/shell-runtime-config.json'), 'utf8'),
);
const shots = resolve(root, '.tmp/m14/screenshots');
mkdirSync(shots, { recursive: true });
const report = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const step = (name, detail = {}) => {
  report.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};

async function launchApp() {
  const monitor = createRuntimeErrorMonitor();
  const application = await _electron.launch({
    executablePath: req('electron'),
    args: [resolve(root, 'scripts/m14/electron-bootstrap.cjs')],
    env: {
      ...process.env,
      HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
      M14_RUNTIME_USER_DATA: config.userData,
    },
  });
  monitor.watch(application);
  await application.firstWindow();
  let page;
  const deadline = Date.now() + 30000;
  while (!page || !/\/renderer\/index\.html/u.test(page.url())) {
    page = application.windows().find((item) => /\/renderer\/index\.html/u.test(item.url()));
    if (Date.now() > deadline) throw new Error('main window not found');
    await new Promise((done) => setTimeout(done, 250));
  }
  page.setDefaultTimeout(30000);
  await page.waitForSelector('.titlebar');
  await assertRendererSandbox(page);
  return { application, page, monitor };
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
// The sealed M08 story handlers answer { records, total } (declared types say { acts, total } ...).
const rows = (response, key) => {
  const value = response?.records ?? response?.[key] ?? response;
  return Array.isArray(value) ? value : (value?.records ?? []);
};
const measure = (page) =>
  page.evaluate(() => {
    const r = (el) => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return {
        x: Math.round(b.x),
        y: Math.round(b.y),
        w: Math.round(b.width),
        h: Math.round(b.height),
      };
    };
    const active = document.querySelector('.shell-view:not([hidden])');
    return {
      viewport: [innerWidth, innerHeight],
      module: active?.dataset.module ?? null,
      titlebar: r(document.querySelector('.titlebar')),
      u1: r(document.getElementById('u1')),
      u2: r(active?.querySelector('.u2')),
      u3: r(active?.querySelector('.u3')),
      comfyPage: r(active?.querySelector('.comfy-page')),
      u1Buttons: [...document.querySelectorAll('#u1 a[data-mod]')].map((a) => a.dataset.mod),
      current: document.querySelector('#u1 [aria-current="page"]')?.dataset.mod ?? null,
      theme: document.documentElement.dataset.theme ?? null,
    };
  });
const select = async (page, id) => {
  await page.click(`#u1 a[data-mod="${id}"]`);
  await sleep(150);
};
const resize = async (width, height) =>
  application.evaluate(
    ({ BrowserWindow }, size) => {
      const window_ = BrowserWindow.getAllWindows()[0];
      window_.setContentSize(size.width, size.height);
      return window_.getContentSize();
    },
    { width, height },
  );

let stub = null; // loopback stub server of the settings checks; always closed in `finally`
let { application, page, monitor } = await launchApp();
try {
  step('app-launched');

  // ---- direct entry: the last used workspace opens by itself, no project step at all
  await page.waitForSelector('#u1 a[data-mod]');
  await page.evaluate(() => window.localStorage.clear());
  await page.evaluate(() => {
    window.location.hash = '#prompts';
  });
  await sleep(300);
  let m = await measure(page);
  assert.equal(m.module, 'prompts', 'the visible starting module is 提示词');
  assert.equal(await page.locator('[data-od-id="prompts-no-project"]').count(), 0);
  const [movie, shortDrama] = config.projects;
  const entryButton = await workDescription(page);
  assert.ok(
    entryButton.includes(shortDrama.name),
    `most recently used project opened: ${entryButton}`,
  );
  assert.equal(await page.locator('.dialog, .backdrop').count(), 0);
  await select(page, 'database');
  m = await measure(page);
  assert.ok(m.u2, 'database has a U2');
  step('direct-entry', { button: entryButton });

  // Application-wide Portfolio video position (default BOTTOM)
  await select(page, 'settings');
  await page.waitForSelector('#s-pf [data-v="bottom"][aria-pressed="true"]');
  await page.click('#s-pf [data-v="top"]');
  await sleep(300);
  assert.equal(await page.evaluate(() => window.hairuiboPreferences.getVideoPosition()), 'TOP');
  await page.click('#s-pf [data-v="bottom"]');
  await sleep(300);
  assert.equal(await page.evaluate(() => window.hairuiboPreferences.getVideoPosition()), 'BOTTOM');
  step('video-position');

  // ---- open the Movie project through the real session, then re-read it in the shell
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await page.evaluate(
    (project) =>
      window.hairuiboAPI.openProject({ projectId: project.id, projectRoot: project.root }),
    movie,
  );
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await select(page, 'database');
  // the open project is internal identity: it is not painted in the sidebar any more
  const footer = await workDescription(page);
  assert.equal(footer, `${movie.name} 电影 可编辑`);
  assert.equal(await page.locator('[data-od-id="database-project-context"]').count(), 0);
  step('project-context-movie', { footer });

  // ---- layout at four widths, light and dark (real window)
  const sizes = [];
  for (const width of [1024, 1366, 1920, 2560]) {
    const content = await resize(width, 800);
    await sleep(400);
    await select(page, 'database');
    const database = await measure(page);
    await select(page, 'settings');
    const settings = await measure(page);
    await select(page, 'comfyui');
    const comfy = await measure(page);
    for (const [name, value] of Object.entries({ database, settings, comfy })) {
      assert.equal(value.titlebar.h, 36, `${name} title bar height at ${width}`);
      assert.equal(value.u1.w, 56, `${name} U1 width at ${width}`);
    }
    assert.equal(database.u2.w, 200, `database U2 width at ${width}`);
    assert.equal(database.u3.w, database.viewport[0] - 56 - 200, `database U3 flex at ${width}`);
    assert.equal(settings.u2, null, 'settings has no U2');
    assert.equal(settings.u3.w, settings.viewport[0] - 56);
    assert.equal(comfy.u2, null, 'comfyui has no U2');
    assert.equal(comfy.u3.w, comfy.viewport[0] - 56);
    if (comfy.comfyPage) {
      assert.deepEqual(comfy.comfyPage, comfy.u3, `ComfyUI page fills U3 exactly at ${width}`);
    }
    sizes.push({ width, content, database, settings, comfy });
    step('layout', { width, content, u1: database.u1.w, u2: database.u2.w, comfyU3: comfy.u3 });
  }
  report.layout = sizes;

  await resize(1366, 800);
  await sleep(300);
  for (const theme of ['light', 'dark']) {
    await select(page, 'settings');
    await page.click(`#view-settings [data-theme-pick="${theme}"]`);
    await sleep(200);
    assert.equal((await measure(page)).theme, theme);
    for (const id of ['database', 'settings', 'comfyui']) {
      await select(page, id);
      await page.screenshot({ path: resolve(shots, `shell-${theme}-${id}.png`) });
    }
    step('screenshots', { theme });
  }
  await select(page, 'settings');
  await page.click('#view-settings [data-theme-pick="light"]');

  // ---- state retention: navigation away and back keeps the same DOM node and its value
  await select(page, 'database');
  await page.evaluate(() => {
    const probe = document.createElement('input');
    probe.id = 'm14-probe';
    probe.value = '保留';
    document.querySelector('#view-database .u3').appendChild(probe);
  });
  for (const id of ['workflow', 'comfyui', 'settings', 'portfolio']) await select(page, id);
  await select(page, 'database');
  assert.equal(await page.inputValue('#m14-probe'), '保留');
  step('state-retention');

  // ---- every U1 entry opens without runtime errors
  for (const id of [
    'prompts',
    'writing',
    'characters',
    'portfolio',
    'database',
    'workflow',
    'comfyui',
    'settings',
  ]) {
    await select(page, id);
    m = await measure(page);
    assert.equal(m.current, id);
    assert.equal(m.module, id);
  }
  assert.deepEqual((await measure(page)).u1Buttons, [
    'prompts',
    'writing',
    'characters',
    'portfolio',
    'database',
    'workflow',
    'comfyui',
    'settings',
  ]);
  step('navigation-complete');

  // ---- switching to the Short Drama project: new session, read-only variant
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await page.evaluate(
    (project) =>
      window.hairuiboAPI.openProject({
        projectId: project.id,
        projectRoot: project.root,
        readOnly: true,
      }),
    shortDrama,
  );
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await select(page, 'database');
  const readOnlyFooter = await workDescription(page);
  assert.equal(readOnlyFooter, `${shortDrama.name} 短剧 只读`);
  assert.equal(await page.locator('[data-od-id="database-project-context"]').count(), 0);
  step('project-context-short-drama-readonly', { footer: readOnlyFooter });

  // ---- no workspace UI: no selector, no 新建 / 打开 entry
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await page.evaluate(
    (project) =>
      window.hairuiboAPI.openProject({ projectId: project.id, projectRoot: project.root }),
    shortDrama,
  );
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  assert.ok((await workDescription(page)).includes(shortDrama.name));
  // no workspace UI exists (selector, strip, badges, menu): the open work is internal identity
  await assertNoWorkspaceUi(page, assert);
  await page.screenshot({ path: resolve(shots, 'no-workspace-ui.png') });
  // another registered work is reached through the project IPC; read-only and editable sessions both work
  await openWork(page, movie.id, { readOnly: true });
  let button = await workDescription(page);
  assert.ok(button.includes(movie.name) && button.includes('只读'), `read-only switch: ${button}`);
  await openWork(page, shortDrama.id);
  await openWork(page, movie.id);
  button = await workDescription(page);
  assert.ok(
    button.includes(movie.name) && button.includes('电影') && button.includes('可编辑'),
    `switch: ${button}`,
  );
  const createdName = movie.name;
  step('project-switch-legacy', { button });

  // ---- 写作台 against the real services (project `createdName` is open and writable)
  const current = await page.evaluate(() => window.hairuiboAPI.getCurrentProjectContext());
  const projectId = current.projectId;
  const waitSaved = () =>
    page.waitForFunction(
      () => document.querySelector('#view-writing #save')?.textContent === '已自动保存',
      null,
      {
        timeout: 20000,
      },
    );
  await select(page, 'writing');
  await page.waitForSelector('#view-writing [data-od-id="add-work"]');
  assert.ok(
    (await page.locator('#view-writing .u3-body').textContent()).includes('请选择或新建一个作品'),
  );
  await page.click('#view-writing [data-od-id="add-work"]');
  await page.fill('#text-prompt-input', '雾港纪事');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing .whead h1:has-text("雾港纪事")');
  assert.ok((await page.locator('#view-writing .catbox').textContent()).includes('首次选择后锁定'));
  await page.click('#view-writing [data-cat="SHORT_DRAMA"]');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing .catbox:has-text("已锁定")');
  const works = await page.evaluate(
    (id) => window.hairuiboAPI.listWorks({ projectId: id }),
    projectId,
  );
  assert.equal(works.records.length, 1);
  assert.equal(works.records[0].category, 'SHORT_DRAMA');
  assert.equal(works.records[0].locked, true);
  assert.ok(works.records[0].collectionId, 'the 角色库合集 was created and bound');
  const storyId = works.records[0].storyId;
  const collections = await page.evaluate(
    (id) => window.hairuiboAPI.listCharacterCollections({ projectId: id }),
    projectId,
  );
  assert.ok(
    JSON.stringify(collections).includes('雾港纪事'),
    'bound collection carries the work name',
  );
  await page.screenshot({ path: resolve(shots, 'writing-story-tab.png') });

  // 故事 tab: autosave through updateStory / setStoryProfile
  const fillField = async (name, value) => page.fill(`#view-writing [data-bind="${name}"]`, value);
  await fillField('logline', '调查记者回到故乡雾港。');
  await fillField('genre', '悬疑 · 都市');
  await fillField('synopsis', '二十年前的渡轮事故与她的身世有关。');
  await fillField('theme', '真相');
  await fillField('minutes', '90');
  await fillField('episodes', '12');
  await fillField('audience', '成年观众');
  await page.click('#view-writing [data-bind="audience"]');
  await page.click('#view-writing [data-bind="theme"]'); // blur the last field
  await sleep(1200);
  await waitSaved();
  const saved = await page.evaluate(
    async ([id, story]) => ({
      story: await window.hairuiboAPI.getStory({ projectId: id, storyId: story }),
      profile: await window.hairuiboAPI.getStoryProfile({ projectId: id, storyId: story }),
    }),
    [projectId, storyId],
  );
  const savedStory = saved.story.story ?? saved.story; // the sealed handler answers { story }
  assert.equal(savedStory.logline, '调查记者回到故乡雾港。');
  assert.equal(savedStory.genre, '悬疑 · 都市');
  assert.equal(saved.profile.theme, '真相');
  assert.equal(saved.profile.targetDurationMinutes, 90);
  assert.equal(saved.profile.targetEpisodeCount, 12);
  assert.equal(saved.profile.targetAudience, '成年观众');
  // An invalid number is never written
  await fillField('episodes', '0');
  await sleep(1000);
  assert.ok(
    (await page.locator('#view-writing .grid3').textContent()).includes(
      '请填写 1 到 10000 之间的整数',
    ),
  );
  assert.equal(
    (
      await page.evaluate(
        ([id, story]) => window.hairuiboAPI.getStoryProfile({ projectId: id, storyId: story }),
        [projectId, storyId],
      )
    ).targetEpisodeCount,
    12,
  );
  await fillField('episodes', '12');

  // Rename through 故事: the bound 角色库合集 follows
  await fillField('story|title', '雾港纪事（修订）');
  await page.click('#view-writing [data-bind="logline"]');
  await page.waitForSelector('#view-writing .nav-row.work:has-text("雾港纪事（修订）")');
  const renamed = await page.evaluate(
    (id) => window.hairuiboAPI.listCharacterCollections({ projectId: id }),
    projectId,
  );
  assert.ok(
    JSON.stringify(renamed).includes('雾港纪事（修订）'),
    'collection name follows the work',
  );

  // Persistence: reload the renderer; tab memory (device state) and data come back
  await page.click('#view-writing .tab[data-v="outline"]');
  await sleep(400);
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await select(page, 'writing');
  await page.waitForSelector('#view-writing .tab[aria-selected="true"]:has-text("大纲")');
  await page.waitForSelector('#view-writing .ob h1'); // the remembered tab is the real outline
  await page.click('#view-writing .tab[data-v="story"]');
  await page.waitForSelector('#view-writing [data-bind="logline"]');
  assert.equal(
    await page.inputValue('#view-writing [data-bind="logline"]'),
    '调查记者回到故乡雾港。',
  );
  assert.equal(await page.inputValue('#view-writing [data-bind="minutes"]'), '90');

  // Read-only: no write control works, but the tab memory (device state) still does
  await page.evaluate(
    (id) => window.hairuiboAPI.openProjectById({ projectId: id, readOnly: true }),
    projectId,
  );
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await select(page, 'writing');
  await page.waitForSelector('#view-writing [data-bind="logline"]');
  assert.equal(
    await page.locator('#view-writing [data-bind="logline"]').getAttribute('readonly'),
    '',
  );
  assert.equal(await page.locator('#view-writing [data-od-id="add-work"]').isDisabled(), true);
  assert.equal(await page.locator('#view-writing [data-cat="MOVIE"]').isDisabled(), true);
  await page.click('#view-writing .tab[data-v="cast"]');
  await sleep(300);
  const state = await page.evaluate(
    ([id, story]) => window.hairuiboAPI.getWritingWorkspaceState({ projectId: id, storyId: story }),
    [projectId, storyId],
  );
  assert.equal(state.state.tab, 'cast');
  await page.evaluate(
    (id) => window.hairuiboAPI.openProjectById({ projectId: id, readOnly: false }),
    projectId,
  );
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  step('writing-desk', { work: '雾港纪事', locked: 'SHORT_DRAMA', readOnly: 'verified' });

  // ---- 大纲 against the real Story Engine (short drama: 集 → 场, default sequence, Beats, cast)
  await select(page, 'writing');
  await page.click('#view-writing .tab[data-v="outline"]');
  await page.waitForSelector('#view-writing .ob h1');
  assert.ok((await page.locator('#view-writing .ob .lead').textContent()).includes('按 集 → 场'));
  await page.click('#view-writing .ob-bar button:has-text("新增集")');
  assert.equal(await page.inputValue('#fd-t'), '第1集 · 未命名');
  await page.fill('#fd-t', '第1集 · 抵达');
  await page.fill('#fd-s', '林见月回到雾港。');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing .ob-unit:has-text("第1集 · 抵达")');
  const acts = await page.evaluate(
    ([id, story]) => window.hairuiboAPI.listActs({ projectId: id, storyId: story }),
    [projectId, storyId],
  );
  assert.equal(rows(acts, 'acts').length, 1);
  assert.equal(rows(acts, 'acts')[0].title, '第1集 · 抵达');
  const actId = rows(acts, 'acts')[0].id;
  const addScene = async (title, loc, time) => {
    await page.click('#view-writing .ob-unit [data-ob="addscene"]');
    await page.fill('#fd-title', title);
    if (loc) await page.fill('#fd-loc', loc);
    if (time) await page.fill('#fd-time', time);
    await page.click('.dialog .foot .btn-primary');
    await page.waitForSelector(`#view-writing .ob-card:has-text("${title}")`);
  };
  await addScene('渡轮站', '渡轮站', '清晨'); // no sequence yet: the engine gets a default one
  await addScene('档案馆', '', '夜');
  const sequences = await page.evaluate(
    ([id, act]) => window.hairuiboAPI.listSequences({ projectId: id, actId: act }),
    [projectId, actId],
  );
  assert.equal(
    rows(sequences, 'sequences').length,
    1,
    'one default sequence was created and reused',
  );
  const sceneList = await page.evaluate(
    ([id, seq]) => window.hairuiboAPI.listScenes({ projectId: id, sequenceId: seq }),
    [projectId, rows(sequences, 'sequences')[0].id],
  );
  assert.deepEqual(
    rows(sceneList, 'scenes').map((scene) => scene.title),
    ['场 1 · 渡轮站 清晨', '场 2 · 档案馆 夜'],
  );
  assert.equal(rows(sceneList, 'scenes')[0].location, '渡轮站');
  assert.equal(rows(sceneList, 'scenes')[1].timeOfDay, '夜');
  const firstSceneId = rows(sceneList, 'scenes')[0].id;

  // Open a card: summary, purpose, Beat and cast autosave to the real services
  const card = '#view-writing .ob-card:has-text("渡轮站")';
  await page.click(`${card} .ob-ch`);
  await page.waitForSelector(`${card}.open`).catch(() => undefined);
  await page.fill(`#view-writing [data-bind="${firstSceneId}-summary"]`, '她抵达雾港。');
  await page.fill(`#view-writing [data-bind="${firstSceneId}-goal"]`, '建立悬念');
  await page.click(`#view-writing [data-bind="${firstSceneId}-summary"]`);
  await page.click(`#view-writing [data-bind="${firstSceneId}-goal"]`);
  await page.click(`#view-writing [data-bind="${firstSceneId}-summary"]`); // blur goal
  await sleep(1200);
  await page.click(`${card} [data-ob="beats"]`);
  await page.click(`${card} [data-act="addbeat"]`);
  await page.waitForSelector(`${card} .beat`);
  await page.fill(`${card} input[aria-label="Beat 标题"]`, '汽笛');
  await page.fill(`${card} textarea[aria-label="Beat 内容"]`, '一长两短。');
  await page.click(`#view-writing [data-bind="${firstSceneId}-summary"]`);
  await sleep(1200);
  const collection = await page.evaluate(
    (id) => window.hairuiboAPI.listCharacterCollections({ projectId: id }),
    projectId,
  );
  const collectionId = rows(collection, 'collections')[0]?.id;
  assert.ok(collectionId, "the work's bound collection exists");
  await page.evaluate(
    ([id, col]) =>
      window.hairuiboAPI.createCharacter({ projectId: id, collectionId: col, name: '林见月' }),
    [projectId, collectionId],
  );
  await page.click(`${card} [data-act="addcast"]`);
  await page.waitForSelector('#fd-c');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector(`${card} .chips .chip:has-text("林见月")`);
  const stored = await page.evaluate(
    async ([id, scene]) => ({
      scene: await window.hairuiboAPI.getScene({ projectId: id, sceneId: scene }),
      purpose: await window.hairuiboAPI.getScenePurpose({ projectId: id, sceneId: scene }),
      beats: await window.hairuiboAPI.listBeats({ projectId: id, sceneId: scene }),
      titles: await window.hairuiboAPI.listBeatTitles({ projectId: id, sceneId: scene }),
      refs: await window.hairuiboAPI.listSceneCharacterRefs({ projectId: id, sceneId: scene }),
    }),
    [projectId, firstSceneId],
  );
  const storedScene = stored.scene.scene ?? stored.scene;
  assert.equal(storedScene.summary, '她抵达雾港。');
  assert.equal(stored.purpose.purpose, '建立悬念');
  assert.equal(rows(stored.beats, 'beats').length, 1);
  assert.equal(rows(stored.beats, 'beats')[0].beatType, 'CUSTOM');
  assert.equal(rows(stored.beats, 'beats')[0].content, '一长两短。');
  assert.equal(stored.titles.records[0].title, '汽笛');
  assert.equal(rows(stored.refs, 'references').length, 1);
  await page.screenshot({ path: resolve(shots, 'writing-outline-open-card.png') });

  // Reorder through the menu, reload the renderer: the board comes back from the engine
  await page.click(`${card} [data-ob="collapse"]`);
  await page.click('#view-writing .ob-card:has-text("渡轮站") [data-ob="more"]');
  await page.click('.menu button:has-text("下移")');
  await sleep(800);
  const titlesAfterMove = await page.evaluate(() =>
    [...document.querySelectorAll('#view-writing .ob-card .ob-t')].map((el) => el.textContent),
  );
  assert.deepEqual(titlesAfterMove, ['档案馆 夜', '渡轮站 清晨']);
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await select(page, 'writing');
  await page.waitForSelector('#view-writing .ob-card');
  assert.deepEqual(
    await page.evaluate(() =>
      [...document.querySelectorAll('#view-writing .ob-card .ob-t')].map((el) => el.textContent),
    ),
    ['档案馆 夜', '渡轮站 清晨'],
  );

  // Remove a scene, then the 集 (needs the explicit check)
  await page.click('#view-writing .ob-card:has-text("档案馆") [data-ob="more"]');
  await page.click('.menu button:has-text("移除场景")');
  await page.click('.dialog .foot .btn-danger');
  await page.waitForFunction(
    () => document.querySelectorAll('#view-writing .ob-card').length === 1,
  );
  await page.click('#view-writing .ob-unit [data-ob="more"]');
  await page.click('.menu button:has-text("移除集")');
  await page.check('.dialog input[type="checkbox"]');
  await page.click('.dialog .foot .btn-danger');
  await page.waitForFunction(
    () => document.querySelectorAll('#view-writing .ob-unit').length === 0,
  );
  const emptied = await page.evaluate(
    ([id, story]) => window.hairuiboAPI.listActs({ projectId: id, storyId: story }),
    [projectId, storyId],
  );
  assert.equal(rows(emptied, 'acts').length, 0);
  step('writing-outline', {
    acts: 'create/rename/remove',
    scenes: 'create/edit/move/remove',
    beats: 1,
    cast: 1,
  });

  // ---- 世界观 and 分析 against the real Writing Desk services (rules, factions, member links)
  const worldList = () =>
    page.evaluate(
      ([id, story]) => window.hairuiboAPI.listWritingWorld({ projectId: id, storyId: story }),
      [projectId, storyId],
    );
  await page.click('#view-writing .tab[data-v="world"]');
  await page.waitForSelector('#view-writing .pnav [data-pick="rules"][aria-selected="true"]');
  assert.ok(
    (await page.locator('#view-writing .pending').textContent()).includes('还没有世界规则'),
  );
  await page.click('[data-od-id="world-add-rule"]');
  await page.fill('#text-prompt-input', '魔法有代价');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing .rowed');
  await page.fill('#view-writing .rowed textarea', '每次施法消耗一段记忆');
  await page.click('#view-writing .rowed input'); // blur the content
  await sleep(1200);
  let worldRecords = (await worldList()).records;
  assert.equal(worldRecords.length, 1);
  assert.deepEqual(
    [worldRecords[0].kind, worldRecords[0].title, worldRecords[0].body, worldRecords[0].origin],
    ['RULE', '魔法有代价', '每次施法消耗一段记忆', 'USER'],
  );
  // An emptied name is never written: the field restores the saved name.
  await page.fill('#view-writing .rowed input', '');
  await page.click('#view-writing .rowed textarea');
  await sleep(300);
  assert.equal(await page.inputValue('#view-writing .rowed input'), '魔法有代价');

  await page.click('#view-writing .pnav [data-pick="factions"]');
  await page.click('[data-od-id="world-add-faction"]');
  await page.fill('#text-prompt-input', '潮汐会');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing .rowed.fac');
  await page.fill('#view-writing .rowed.fac input[aria-label="性质"]', '秘密结社');
  await page.click('#view-writing .rowed.fac input[aria-label="名称"]'); // blur
  await page.click('#view-writing .rowed.fac .chip:has-text("成员")');
  await page.waitForSelector('.dialog select');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing .rowed.fac .chips .chip:has-text("林见月")');
  worldRecords = (await worldList()).records;
  const faction = worldRecords.find((record) => record.kind === 'FACTION');
  assert.equal(faction.title, '潮汐会');
  assert.equal(faction.subtype, '秘密结社');
  assert.deepEqual(
    faction.links.map((link) => link.characterName),
    ['林见月'],
  );
  await page.screenshot({ path: resolve(shots, 'writing-world-factions.png') });

  // 分析 reads the real counts
  await page.click('#view-writing .tab[data-v="analysis"]');
  await page.waitForSelector('#view-writing .grid3 .card');
  const figures = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('#view-writing .grid3 .card')].map((card) => [
        card.children[0].textContent,
        card.children[1].textContent,
      ]),
    ),
  );
  assert.equal(figures['世界规则'], '1');
  assert.equal(figures['阵营 / 组织'], '1');
  assert.equal(figures['集'], '0');

  // The open pane is a device preference: reload and come back to 阵营 / 组织
  await page.click('#view-writing .tab[data-v="world"]');
  await page.waitForSelector('#view-writing .pnav [data-pick="factions"][aria-selected="true"]');
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await select(page, 'writing');
  await page.waitForSelector('#view-writing .pnav [data-pick="factions"][aria-selected="true"]');

  // Deleting asks first, then removes the entry from the engine
  await page.click('#view-writing .rowed.fac button[aria-label="删除阵营 / 组织"]');
  await page.click('.dialog .foot .btn-danger');
  await page.waitForSelector('#view-writing .pending:has-text("还没有阵营")');
  assert.equal((await worldList()).records.filter((record) => record.kind === 'FACTION').length, 0);
  step('writing-world-analysis', {
    rules: 1,
    factions: 'add/edit/member/delete',
    analysis: 'real counts',
  });

  // ---- 人物 and 时间线 against the real Writing Desk services
  const unwrap = (value, key) => value?.[key] ?? value;
  const act = unwrap(
    await page.evaluate(
      ([id, story]) =>
        window.hairuiboAPI.createAct({ projectId: id, storyId: story, title: '第2集' }),
      [projectId, storyId],
    ),
    'act',
  );
  const sequence = unwrap(
    await page.evaluate(
      ([id, actId]) => window.hairuiboAPI.createSequence({ projectId: id, actId, title: '序列 1' }),
      [projectId, act.id],
    ),
    'sequence',
  );
  const scene = unwrap(
    await page.evaluate(
      ([id, sequenceId]) =>
        window.hairuiboAPI.createScene({ projectId: id, sequenceId, title: '场 1 · 灯塔 黄昏' }),
      [projectId, sequence.id],
    ),
    'scene',
  );
  const characterId = rows(
    await page.evaluate(
      (id) => window.hairuiboAPI.listCharactersByProject({ projectId: id }),
      projectId,
    ),
    'characters',
  )[0].id;
  await page.evaluate(
    ([id, sceneId, character]) =>
      window.hairuiboAPI.addCharacterToScene({ projectId: id, sceneId, characterId: character }),
    [projectId, scene.id, characterId],
  );

  await page.click('#view-writing .tab[data-v="cast"]');
  await page.waitForSelector('#view-writing [data-od-id="add-person"]');
  await page.click('#view-writing [data-od-id="add-person"]');
  await page.waitForSelector('.dialog select');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing [data-od-id="cast-detail"] .h-page:has-text("林见月")');
  await page.fill('#view-writing [data-bind$="-positioning"]', '追查真相的人');
  await page.fill('#view-writing [data-bind$="-goal"]', '找到失踪的姐姐');
  await page.click('#view-writing [data-bind$="-positioning"]'); // blur goal
  await page.click('#view-writing [data-bind$="-goal"]'); // blur positioning
  await sleep(1200);
  const castRows = (
    await page.evaluate(
      ([id, story]) => window.hairuiboAPI.listStoryCast({ projectId: id, storyId: story }),
      [projectId, storyId],
    )
  ).records;
  assert.equal(castRows.length, 1);
  assert.deepEqual(
    [castRows[0].name, castRows[0].positioning, castRows[0].goal],
    ['林见月', '追查真相的人', '找到失踪的姐姐'],
  );
  assert.equal(await page.inputValue('#view-writing [id$="-name"]'), '林见月');
  assert.ok(await page.locator('#view-writing [id$="-name"]').evaluate((el) => el.readOnly));
  await page.waitForSelector('#view-writing [data-goto-scene]');
  assert.equal(await page.locator('#view-writing [data-goto-scene]').count(), 1);
  await page.screenshot({ path: resolve(shots, 'writing-cast.png') });
  await page.click('#view-writing [data-goto-scene]');
  await page.waitForSelector('#view-writing .tab[data-v="outline"][aria-selected="true"]');
  await page.waitForSelector(`#view-writing [data-oc="${scene.id}"].open`);

  await page.click('#view-writing .tab[data-v="timeline"]');
  await page.waitForSelector('#view-writing [data-od-id="timeline-add-event"]');
  await page.click('#view-writing [data-od-id="timeline-add-event"]');
  await page.fill('#text-prompt-input', '渡轮事故');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing .rowed.evr');
  await page.fill('#view-writing .rowed.evr input[aria-label="故事内时间"]', '二十年前');
  await page.click('#view-writing .rowed.evr input[aria-label="事件名称"]'); // blur
  await page.click('#view-writing .rowed.evr .chips button.chip');
  await page.waitForSelector('.dialog select');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing .rowed.evr .chips .chip-x');
  await sleep(500);
  await page.waitForSelector('#view-writing .axis .ev');
  const eventRows = (
    await page.evaluate(
      ([id, story]) => window.hairuiboAPI.listWritingEvents({ projectId: id, storyId: story }),
      [projectId, storyId],
    )
  ).records;
  assert.equal(eventRows.length, 1);
  assert.deepEqual(
    [
      eventRows[0].title,
      eventRows[0].timeLabel,
      eventRows[0].links[0]?.sceneId,
      eventRows[0].origin,
    ],
    ['渡轮事故', '二十年前', scene.id, 'USER'],
  );
  assert.equal(eventRows[0].narrativeOrder, 1);
  await page.screenshot({ path: resolve(shots, 'writing-timeline-events.png') });

  await page.click('#view-writing .pnav [data-pick="states"]');
  await page.click('#view-writing [data-od-id="timeline-add-lane"]');
  await page.waitForSelector('.dialog select');
  await page.fill('.dialog input', '警觉');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing .lane .sbar:has-text("警觉")');
  await page.click('#view-writing .lane [data-act="addstate"]');
  await page.fill('.dialog input', '动摇');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector('#view-writing .lane .sbar:has-text("动摇")');
  const arcRows = (
    await page.evaluate(
      ([id, story]) => window.hairuiboAPI.listWritingArcPoints({ projectId: id, storyId: story }),
      [projectId, storyId],
    )
  ).records;
  assert.deepEqual(
    arcRows.map((arc) => [arc.characterName, arc.label, arc.ordinal]),
    [
      ['林见月', '警觉', 0],
      ['林见月', '动摇', 1],
    ],
  );
  await page.screenshot({ path: resolve(shots, 'writing-timeline-states.png') });

  // 分析 now counts the real people, events and the scene
  await page.click('#view-writing .tab[data-v="analysis"]');
  await page.waitForSelector('#view-writing .grid3 .card');
  const figures2 = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('#view-writing .grid3 .card')].map((card) => [
        card.children[0].textContent,
        card.children[1].textContent,
      ]),
    ),
  );
  assert.equal(figures2['人物'], '1');
  assert.equal(figures2['故事事件'], '1');
  assert.equal(figures2['场'], '1');
  step('writing-cast-timeline', {
    cast: 'add/edit/scenes',
    events: 'add/link/axis',
    states: 'lane/node',
  });

  // ---- 资料: a real file through the main-process dialog (only the OS dialog is replaced, inside Main)
  const picture = resolve(root, '.tmp/m14/artifacts/ref-image.png');
  writeFileSync(
    picture,
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  );
  await application.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, picture);
  const notesNow = () =>
    page.evaluate(
      ([id, story]) =>
        window.hairuiboAPI.listWritingNotes({ projectId: id, storyId: story, kind: 'RESEARCH' }),
      [projectId, storyId],
    );
  const assetCount = () =>
    page.evaluate(
      (id) => window.hairuiboAPI.listAssets({ projectId: id }).then((r) => r.assets.length),
      projectId,
    );
  await page.click('#view-writing .tab[data-v="assets"]');
  await page.waitForSelector('#view-writing [data-od-id="assets-add"]');
  const assetsBefore = await assetCount();
  await page.click('#view-writing [data-od-id="assets-add"]');
  await page.waitForSelector('#view-writing .asset');
  let researchNotes = (await notesNow()).records;
  assert.equal(researchNotes.length, 1);
  assert.equal(researchNotes[0].attachments.length, 1);
  assert.equal(researchNotes[0].attachments[0].mimeType, 'image/png');
  assert.equal(await assetCount(), assetsBefore + 1);
  assert.ok((await page.locator('#view-writing .asset').textContent()).includes('图片'));
  await page.screenshot({ path: resolve(shots, 'writing-assets.png') });

  // The same file again: the engine asks, the author decides (use the existing file)
  await page.click('#view-writing [data-od-id="assets-add"]');
  await page.waitForSelector('.dialog:has-text("已有相同的文件")');
  await page.click('.dialog .foot .btn-primary');
  await page.waitForFunction(() => document.querySelectorAll('#view-writing .asset').length === 2);
  assert.equal(await assetCount(), assetsBefore + 1, 'the duplicate was not stored twice');
  assert.equal((await notesNow()).records.length, 2);

  // Remove one reference: the note goes, the project file stays
  await page.click('#view-writing .asset', { button: 'right' });
  await page.click('.menu button:has-text("移除引用")');
  await page.click('.dialog .foot .btn-danger');
  await page.waitForFunction(() => document.querySelectorAll('#view-writing .asset').length === 1);
  assert.equal((await notesNow()).records.length, 1);
  assert.equal(await assetCount(), assetsBefore + 1, 'the file itself stays in the project');
  step('writing-assets', { import: 'dialog', duplicate: 'decision', remove: 'reference only' });

  // ---- 剧本: the real editor (real keyboard, real Screenplay Engine) -------------------------
  const scriptDocs = () =>
    page.evaluate(
      async ([id, story]) => {
        const list = await window.hairuiboAPI.listScriptDocuments({
          projectId: id,
          storyId: story,
        });
        const main = list.records.find((doc) => doc.documentType === 'MAIN');
        if (!main) return null;
        const full = await window.hairuiboAPI.getScriptDocument({
          projectId: id,
          documentId: main.id,
        });
        return { document: full.document, blocks: full.blocks };
      },
      [projectId, storyId],
    );
  await page.click('#view-writing .tab[data-v="script"]');
  await page.waitForSelector('#view-writing #sheet');
  assert.equal(
    await page.locator('#view-writing #sheet').evaluate((el) => el.isContentEditable),
    true,
    'the sheet is editable',
  );
  assert.equal(await scriptDocs(), null, 'a script that was never edited is not created');
  await page.waitForSelector('#view-writing .od-ph button[data-action="start-scene"]');
  await page.click('#view-writing .od-ph button[data-action="start-scene"]');
  await page.waitForSelector('#view-writing #sheet .blk[data-t="heading"][data-scene-id]');
  // typing, Enter and the element shortcuts with the real keyboard
  await page.keyboard.type('她点亮了灯。');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Alt+3'); // 角色
  await page.keyboard.type('林见月');
  await page.keyboard.press('Enter'); // → 对白
  await page.keyboard.type('你来晚了。');
  await page.keyboard.press('Enter'); // → 角色
  await page.keyboard.press('Tab'); // 角色 → 括号
  await page.keyboard.type('（轻声）');
  await sleep(1400);
  let script = await scriptDocs();
  assert.ok(script, 'the script document was created with the first edit');
  assert.deepEqual(
    script.blocks.map((block) => [block.type, block.text]),
    [
      ['SCENE_HEADING', '1\u3000灯塔 黄昏'],
      ['ACTION', '她点亮了灯。'],
      ['CHARACTER', '林见月'],
      ['DIALOGUE', '你来晚了。'],
      ['PARENTHETICAL', '（轻声）'],
    ],
  );
  assert.ok(script.blocks.every((block) => block.sceneId === script.blocks[0].sceneId));
  assert.equal(script.blocks[0].attrsJson, JSON.stringify({ sceneId: script.blocks[0].sceneId }));
  assert.deepEqual(
    script.blocks.map((block) => block.index),
    [0, 1, 2, 3, 4],
  );

  // Windows-style IME: Enter during a composition does not split the block; the result is one text
  await page.keyboard.press('Enter');
  await page.keyboard.press('Alt+2'); // 动作
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
  // What Windows sends for the Enter that confirms a candidate: key code 229 (VK_PROCESSKEY), no character
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key: 'Process',
    code: 'Enter',
    windowsVirtualKeyCode: 229,
  });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
  });
  await cdp.send('Input.insertText', { text: '你好' });
  await sleep(300);
  assert.equal(
    await page.locator('#view-writing #sheet .blk').count(),
    6,
    'Enter in a composition adds no block',
  );
  assert.equal(
    await page.locator('#view-writing #sheet .blk').nth(5).textContent(),
    '你好',
    'the composed text is the block text',
  );

  // Backspace at the start of a block joins it to the block above; undo brings it back
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await sleep(300);
  assert.equal(await page.locator('#view-writing #sheet .blk').count(), 5);
  assert.equal(
    await page.locator('#view-writing #sheet .blk').nth(4).textContent(),
    '（轻声）你好',
  );
  await page.keyboard.press('Control+z');
  await sleep(300);
  assert.equal(await page.locator('#view-writing #sheet .blk').count(), 6);
  await page.keyboard.press('Control+y');
  await sleep(1400);
  script = await scriptDocs();
  assert.equal(script.blocks.length, 5);
  assert.equal(script.blocks[4].text, '（轻声）你好');
  assert.deepEqual(
    script.blocks.map((block) => block.index),
    [0, 1, 2, 3, 4],
    'engine order is contiguous after structural edits',
  );
  await page.screenshot({ path: resolve(shots, 'writing-script.png') });

  // The outline reads the same script: the scene is 已撰写 in the navigator and the outline board
  assert.ok(
    (await page.locator('#view-writing .pnav [data-scene]').first().textContent()).includes('灯塔'),
  );
  await page.click('#view-writing .tab[data-v="outline"]');
  await page.waitForSelector('#view-writing .ob-card');
  assert.ok(
    (await page.locator('#view-writing .ob-card').first().textContent()).includes('已撰写'),
  );

  // Reload: the script comes back from the engine
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await select(page, 'writing');
  await page.click('#view-writing .tab[data-v="script"]');
  await page.waitForSelector('#view-writing #sheet .blk');
  assert.deepEqual(
    await page.$$eval('#view-writing #sheet .blk', (els) => els.map((el) => el.textContent)),
    ['1\u3000灯塔 黄昏', '她点亮了灯。', '林见月', '你来晚了。', '（轻声）你好'],
  );

  // Versions: save one, change, restore
  await page.click('#view-writing [data-open="dlg-ver"]');
  await page.click('.dialog .foot button:has-text("保存当前版本")');
  await page.fill('#text-prompt-input', '第一稿');
  await page.click('.dialog:has(#text-prompt-input) .foot .btn-primary');
  await page.waitForSelector('.dialog:has-text("第一稿")');
  await page.keyboard.press('Escape');
  await page.locator('#view-writing #sheet .blk').last().click();
  await page.keyboard.press('End');
  await page.keyboard.type('追加');
  await sleep(1400);
  await page.click('#view-writing [data-open="dlg-ver"]');
  await page.waitForSelector('.dialog [data-version]');
  await page.click('.dialog [data-version]');
  await page.click('.dialog:has-text("恢复到此版本") .foot .btn-primary');
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('#view-writing #sheet .blk')].at(-1)?.textContent ===
      '（轻声）你好',
  );
  script = await scriptDocs();
  assert.equal(script.blocks.at(-1).text, '（轻声）你好');
  step('writing-script', {
    editor: 'typing / Enter / Alt+3 / Tab / IME / merge / undo',
    engine: 'blocks, scene binding, order',
    versions: 'save / restore',
  });

  // ---- 专注模式 and scroll memory (device-local workspace state, real layout)
  await page.click('#view-writing .tab[data-v="script"]');
  await page.waitForSelector('#view-writing #sheet');
  const widths = () =>
    page.evaluate(() => ({
      viewport: innerWidth,
      u1: document.getElementById('u1').getBoundingClientRect().width,
      u2: document.querySelector('#view-writing .u2').getBoundingClientRect().width,
      u3: document.querySelector('#view-writing .u3').getBoundingClientRect().width,
    }));
  const normal = await widths();
  assert.deepEqual([normal.u1, normal.u2], [56, 200]);
  await page.click('#focusbtn');
  await sleep(300);
  const focused = await widths();
  assert.deepEqual([focused.u1, focused.u2], [0, 0], 'U1 and U2 are hidden');
  assert.equal(focused.u3, focused.viewport, 'U3 takes the whole width');
  await page.screenshot({ path: resolve(shots, 'writing-focus-mode.png') });
  await page.reload();
  await page.waitForSelector('#u1', { state: 'attached' });
  await page.waitForSelector('#view-writing #focusbtn[aria-pressed="true"]');
  assert.equal((await widths()).u1, 0, 'focus mode survives a reload');
  await page.click('#focusbtn');
  await sleep(300);
  assert.equal((await widths()).u1, 56, 'leaving focus mode brings U1 back');
  step('writing-focus-mode', { hidden: 'U1 + U2', width: 'U3 full', persisted: 'reload' });

  // ---- 总设置 against the real services (project `createdName` is open and writable)
  stub = http.createServer((request, response) => {
    response.setHeader('content-type', 'application/json');
    if (request.url?.endsWith('/models'))
      response.end(JSON.stringify({ data: [{ id: 'stub-model' }] }));
    else {
      response.statusCode = 404;
      response.end('{}');
    }
  });
  await new Promise((done) => stub.listen(0, '127.0.0.1', done));
  const stubBase = `http://127.0.0.1:${stub.address().port}/v1`;
  const expectDialogStatus = async (label, name) => {
    try {
      await page.waitForFunction(
        (expected) =>
          [...document.querySelectorAll('.api-dlg .api-st')].some(
            (node) => node.textContent.trim() === expected,
          ),
        label,
        { timeout: 30000 },
      );
    } catch (error) {
      const text = await page
        .locator('.api-dlg')
        .innerText()
        .catch(() => '(no dialog)');
      await page.screenshot({ path: resolve(shots, `fail-${name}.png`) });
      throw new Error(`${name}: expected status ${label}; dialog says: ${text}`, { cause: error });
    }
  };
  await select(page, 'settings');
  await page.waitForSelector('.pill');
  assert.equal(await page.locator('.pill').count(), 15);
  await page.click('[data-theme-pick="dark"]');
  assert.equal((await measure(page)).theme, 'dark');
  await page.click('[data-theme-pick="light"]');
  assert.equal((await measure(page)).theme, 'light');

  // Prompt API: local loopback model, real save + real connection test (GET <base>/models)
  await page.click('[data-od-id="api-prompt-config"]');
  await page.fill('#pa-base', stubBase);
  await page.fill('#pa-model', 'stub-model');
  await page.click('.api-dlg .statusrow button');
  await expectDialogStatus('已连接', 'prompt-api');
  await page.screenshot({ path: resolve(shots, 'settings-prompt-api-dialog.png') });
  await page.click('.api-dlg .foot .btn-primary');
  await page.waitForSelector('.backdrop', { state: 'detached' });
  const promptArea = await page.locator('[data-od-id="api-area-prompt"]').textContent();
  assert.ok(promptArea.includes('stub-model') && promptArea.includes('已连接'), promptArea);

  // Video API: a local service (tested) and a custom cloud interface with a write-only key
  await page.click('[data-od-id="api-add-video"]');
  await page.selectOption('#ap-kind', 'LOCAL');
  await page.fill('#ap-name', 'M14 本机视频服务');
  await page.fill('#ap-base', stubBase);
  await page.fill('#ap-model', 'video-stub');
  await page.click('.api-dlg .statusrow button');
  // The backend only probes OpenAI-compatible protocols; a video provider answers honestly.
  await expectDialogStatus('该类型暂不支持自动连接测试', 'video-local');
  await page.click('.api-dlg .foot .btn-primary');
  await page.waitForSelector('.backdrop', { state: 'detached' });
  const secret = 'sk-m14-runtime-secret-7c21';
  await page.click('[data-od-id="api-add-video"]');
  await page.fill('#ap-name', 'M14 云端视频接口');
  await page.fill('#ap-base', 'https://video.example.invalid/v1');
  await page.fill('#ap-key', secret);
  await page.fill('#ap-model', 'cloud-model');
  await page.click('.api-dlg .foot .btn-primary');
  await page.waitForSelector('.backdrop', { state: 'detached' });
  await page.waitForSelector('[data-od-id^="api-video-"]:has-text("M14 云端视频接口")');
  const videoArea = await page.locator('[data-od-id="api-area-video"]').textContent();
  assert.ok(videoArea.includes('M14 本机视频服务') && videoArea.includes('默认'), videoArea);
  const bodyText = await page.evaluate(() => document.body.innerText);
  assert.ok(!bodyText.includes(secret), 'the key is never rendered');
  const providers = await page.evaluate(() =>
    window.hairuiboAPI.listAiProviders({ purpose: 'VIDEO' }),
  );
  assert.equal(providers.records.length, 2);
  assert.ok(!JSON.stringify(providers).includes(secret), 'the key is never returned');
  const cloud = providers.records.find((record) => record.displayName === 'M14 云端视频接口');
  assert.equal(cloud.credential.configured, true);
  assert.equal(cloud.providerMode, 'CUSTOM');
  await page.screenshot({ path: resolve(shots, 'settings-api-management.png') });
  step('settings-api', { promptStatus: '已连接', videoProviders: providers.records.length });

  // Portfolio video position: one application-wide preference; survives a reload (and, below, a restart)
  await page.click('#s-pf [data-v="top"]');
  await sleep(400);
  assert.equal(await page.evaluate(() => window.hairuiboPreferences.getVideoPosition()), 'TOP');
  // The project-scoped Portfolio service reads the same registry value
  const viaPortfolio = await page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    return window.hairuiboAPI.portfolio.PREFERENCE_GET({
      projectId: context.projectId,
      sessionId: context.sessionId,
      requestId: crypto.randomUUID(),
      revision: 0,
    });
  });
  assert.equal(viaPortfolio, 'TOP');
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await select(page, 'settings');
  await page.waitForSelector('#s-pf [data-v="top"][aria-pressed="true"]');
  step('settings-portfolio-placement', { position: 'TOP', shared: 'application registry' });

  // Shortcut capture with real key events; the mapping survives a reload
  await page.click('[data-od-id="key-row-heading"] button:has-text("修改")');
  await page.keyboard.press('Alt+Q');
  await page.waitForSelector('[data-od-id="key-row-heading"]:has-text("已自定义")');
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await select(page, 'settings');
  assert.ok(
    (await page.locator('[data-od-id="key-row-heading"]').textContent()).includes(
      '已自定义 · 默认 Alt+1',
    ),
  );
  await page.click('[data-od-id="key-row-heading"] button:has-text("恢复默认")');
  await page.screenshot({ path: resolve(shots, 'settings-page.png') });
  step('settings-shortcuts');

  // ---- restart: the created project is registered and can be re-opened
  const firstRun = monitor.assertClean();
  await application.close();
  ({ application, page, monitor } = await launchApp());
  await page.waitForSelector('#u1 a[data-mod]');
  await sleep(500);
  const restored = (await workDescription(page)).includes(createdName);
  assert.ok(restored, 'the last workspace is restored by itself after the restart');
  button = await workDescription(page);
  assert.ok(button.includes(createdName), `re-opened after restart: ${button}`);
  step('project-restart-reopen', { restoredOnStart: restored, firstRunErrors: firstRun });

  // The project's own navigation state and the application-wide video position survive the restart
  assert.equal(
    await page.locator('#u1 [aria-current="page"]').getAttribute('data-mod'),
    'settings',
    'the project reopens on the module it was left on',
  );
  assert.equal(await page.evaluate(() => window.hairuiboPreferences.getVideoPosition()), 'TOP');
  await page.waitForSelector('#s-pf [data-v="top"][aria-pressed="true"]');
  await page.click('#s-pf [data-v="bottom"]');
  await sleep(400);
  assert.equal(await page.evaluate(() => window.hairuiboPreferences.getVideoPosition()), 'BOTTOM');
  step('navigation-and-position-after-restart');

  // ---- settings survive the restart (registry database + OS credential store)
  const after = await page.evaluate(async () => ({
    prompt: await window.hairuiboAPI.getPromptApiConfig({}),
    video: await window.hairuiboAPI.listAiProviders({ purpose: 'VIDEO' }),
  }));
  assert.ok(after.prompt.config?.baseUrl?.startsWith('http://127.0.0.1:'));
  assert.equal(after.video.records.length, 2);
  assert.ok(after.video.records.some((record) => record.credential.configured));
  assert.ok(after.video.records.some((record) => record.isDefault));
  step('settings-persist-restart', { video: after.video.records.length });

  // ---- the work and its story survive the restart
  const afterWorks = await page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    return window.hairuiboAPI.listWorks({ projectId: context.projectId });
  });
  assert.equal(afterWorks.records.length, 1);
  assert.equal(afterWorks.records[0].title, '雾港纪事（修订）');
  assert.equal(afterWorks.records[0].locked, true);
  step('writing-persist-restart', { works: afterWorks.records.length });

  const counts = monitor.assertClean();
  report.errors = counts;
  report.finishedAt = new Date().toISOString();
  report.result = 'PASS';
  step('runtime-errors', counts);
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  process.exitCode = 1;
} finally {
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/shell-runtime-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await application.close().catch(() => undefined);
  if (stub) {
    stub.closeAllConnections?.();
    await new Promise((done) => stub.close(done));
  }
  // Nothing may keep the process alive after the report is written.
  process.exit(process.exitCode ?? 0);
}
