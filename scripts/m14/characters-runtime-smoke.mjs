// M14 角色库 Electron runtime smoke: the BUILT app (real Main / Preload / sandboxed Renderer, real
// project SQLite with the production migrations) drives the 角色库 page against the real Character
// Engine. It proves what unit tests cannot: the answer shapes of the sealed handlers, platform
// independence, field persistence across a renderer reload, asset references, read-only protection.
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/characters-runtime-smoke.mjs
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';

const config = readRuntimeConfig();
const shots = resolve(root, '.tmp/m14/screenshots');
mkdirSync(shots, { recursive: true });
const report = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const step = (name, detail = {}) => {
  report.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const { application, page, monitor } = await launchApp(config);
// The application restores the last workspace by itself; the smoke picks its own project explicitly.
await page.evaluate(() => window.hairuiboAPI.closeProject());
const view = '#view-characters';
const api = (method, request) =>
  page.evaluate(([name, body]) => window.hairuiboAPI[name](body), [method, request]);
const rejection = (method, request) =>
  page.evaluate(
    async ([name, body]) => {
      try {
        await window.hairuiboAPI[name](body);
        return null;
      } catch (error) {
        return String(error?.message ?? error);
      }
    },
    [method, request],
  );
const u2Rows = () =>
  page.evaluate(
    (selector) =>
      [...document.querySelectorAll(`${selector} .u2 .nav-row`)].map((el) => el.textContent ?? ''),
    view,
  );
const clickRow = async (text) => {
  await page.locator(`${view} .u2 .nav-row`, { hasText: text }).first().click();
  await sleep(250);
};
const dialogInput = '.dialog #text-prompt-input';
const submitDialog = async () => {
  await page.click('.dialog .foot .btn-primary');
  await sleep(400);
};
const typeField = async (id, value) => {
  await page.fill(`${view} [data-bind="c-${id}"]`, value);
  await page.click(`${view} .chead h1`); // blur
};
const saved = () =>
  page.waitForFunction(
    (selector) =>
      document.querySelector(`${selector} .chead .save-state`)?.textContent === '已自动保存',
    view,
  );

try {
  step('app-launched');
  const shortDrama = config.projects[1];
  await page.evaluate(
    (project) =>
      window.hairuiboAPI.openProject({ projectId: project.id, projectRoot: project.root }),
    shortDrama,
  );
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  const projectId = shortDrama.id;
  await page.click('#u1 a[data-mod="characters"]');
  await page.waitForSelector(`${view} .u2 .u2-title`);

  // ---- level 1: both platforms, the third entry is "coming soon"
  const first = await u2Rows();
  assert.ok(first[0].includes('电影台'));
  assert.ok(first[1].includes('短剧台'));
  assert.ok(first[2].includes('创意广告') && first[2].includes('即将上线'));
  assert.ok(
    (await page.locator(`${view} .u2-foot`).first().textContent()).includes('数据完全独立'),
    'independence note',
  );
  await page.screenshot({ path: resolve(shots, 'characters-level1.png') });
  step('level-1', { rows: first.length });

  // ---- collections are created under their platform and are independent
  await clickRow('短剧台');
  await page.click(`${view} [data-od-id="add-collection"]`);
  await page.fill(dialogInput, '雾港主角');
  await submitDialog();
  let collections = (await api('listCharacterCollections', { projectId })).collections;
  const dramaCollection = collections.find((item) => item.name === '雾港主角');
  assert.equal(dramaCollection?.platform, 'SHORT_DRAMA');
  await page.click(`${view} .u2-back`);
  await clickRow('电影台');
  await page.click(`${view} [data-od-id="add-collection"]`);
  await page.fill(dialogInput, '雾港主角');
  await submitDialog();
  const duplicateMessage = await page.locator('.dialog').textContent();
  assert.ok(duplicateMessage.includes('已有同名合集'), duplicateMessage);
  await page.click('.dialog .foot button:has-text("取消")');
  await page.click(`${view} [data-od-id="add-collection"]`);
  await page.fill(dialogInput, '电影主角');
  await submitDialog();
  collections = (await api('listCharacterCollections', { projectId })).collections;
  const movieCollection = collections.find((item) => item.name === '电影主角');
  assert.equal(movieCollection?.platform, 'MOVIE');
  const movieRows = (await u2Rows()).join('|');
  assert.ok(movieRows.includes('电影主角') && !movieRows.includes('雾港主角'));
  step('collections-independent', { duplicateMessage: duplicateMessage.slice(0, 40) });

  // ---- a character in the movie collection; fields autosave to their real stores
  await clickRow('电影主角');
  await page.click(`${view} [data-od-id="add-character"]`);
  await page.fill(dialogInput, '沈昭');
  await submitDialog();
  await page.waitForSelector(`${view} .chead h1:has-text("沈昭")`);
  assert.equal(
    await page.locator(`${view} .subsec .field input, ${view} .subsec .field textarea`).count(),
    33,
  );
  await typeField('gender', '女');
  await typeField('age', '31');
  await typeField('label', '女主');
  await typeField('fears', '深水');
  await typeField('background', '潮汐观测员，追寻失踪的父亲。');
  await saved();
  await sleep(300);
  const listed = (await api('listCharactersByProject', { projectId })).characters;
  const rowsOf = Array.isArray(listed) ? listed : (listed.records ?? []);
  const shen = rowsOf.find((item) => item.name === '沈昭');
  assert.equal(shen.roleLabel, '女主');
  assert.equal(shen.collectionId, movieCollection.id);
  const stateAnswer = await api('getCharacterState', { projectId, stateId: shen.defaultStateId });
  const state = stateAnswer.state ?? stateAnswer;
  assert.equal(state.ageLabel, '31');
  assert.equal(state.backgroundStoryOverride, '潮汐观测员，追寻失踪的父亲。');
  assert.deepEqual(state.profileFields, { gender: '女', fears: '深水' });
  step('fields-persisted', { profile: state.profileFields });

  // ---- over-long value: validated in the page, never sent
  await page.fill(`${view} [data-bind="c-gender"]`, '女'.repeat(101));
  await page.click(`${view} .chead h1`);
  assert.ok((await page.locator(view).textContent()).includes('「性别」最多 100 个字符。'));
  await page.fill(`${view} [data-bind="c-gender"]`, '女');
  await page.click(`${view} .chead h1`);
  await sleep(900);

  // ---- the engine refuses a cross-platform move with the Chinese message
  const moveError = await rejection('moveCharacter', {
    projectId,
    characterId: shen.id,
    targetCollectionId: dramaCollection.id,
  });
  assert.ok(moveError?.includes('电影台与短剧台的角色互相独立'), String(moveError));
  step('cross-platform-refused');

  // ---- 角色资产: a real file through the main-process dialog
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
  await page.click(`${view} .tab[data-v="assets"]`);
  await page.waitForSelector(`${view} .slot`);
  assert.equal(await page.locator(`${view} .slot`).count(), 10);
  await page.click(`${view} .slot[data-role="PORTRAIT"]`);
  await page.waitForSelector(`${view} .slot[data-role="PORTRAIT"]:not(.empty)`);
  const references = await api('queryCharacterStateReferences', {
    projectId,
    stateId: shen.defaultStateId,
  });
  const refList = references.references ?? references.records ?? references;
  assert.equal(refList.length, 1);
  assert.equal(refList[0].role, 'PORTRAIT');
  assert.ok(
    (await page.locator(`${view} .slot[data-role="PORTRAIT"]`).textContent()).includes('已引用'),
  );
  await page.screenshot({ path: resolve(shots, 'characters-assets.png') });
  step('asset-reference', { role: refList[0].role });

  // ---- 表情联动 / 动作联动 / 角色时间线 read the real libraries
  await api('createExpression', {
    name: '警觉',
    facsCompositionJson: '[{"auNumber":"4"},{"auNumber":"5"}]',
  });
  const seededAction = await api('createAction', {
    name: '转动录音笔',
    category: '手部',
    promptDescription: '拇指转动录音笔',
  });
  await page.click(`${view} .tab[data-v="expr"]`);
  await page.waitForSelector(`${view} [data-od-id="expression-bind"]`);
  const library = await api('listExpressions', {});
  assert.ok(library.length >= 1, 'the seeded library expression exists');
  await page.click(`${view} [data-od-id="expression-bind"]`);
  await page.waitForSelector('.dialog');
  const offered = await page.locator('.dialog select').first().locator('option').count();
  assert.equal(offered, library.length, 'every library expression is offered');
  if (library.length > 0) {
    await submitDialog();
    await page.waitForSelector(`${view} [data-od-id="character-expressions"] .item .t`);
    const bound = await api('listCharacterExpressions', { characterId: shen.id });
    assert.equal(bound.length, 1);
    const chips = await page
      .locator(`${view} [data-od-id="character-expressions"] .au`)
      .allTextContents();
    assert.deepEqual(chips, ['AU4', 'AU5']);
    assert.ok(
      (await page.locator(`${view} [data-od-id="character-expressions"]`).textContent()).includes(
        '已同步',
      ),
    );
  } else {
    await page.click('.dialog .foot button:has-text("取消")');
  }
  step('expressions', { library: library.length });

  await page.click(`${view} .tab[data-v="move"]`);
  await page.waitForSelector(`${view} [data-od-id="movement-add"]`);
  const actions = await api('listActions', {});
  await page.click(`${view} [data-od-id="movement-add"]`);
  await page.waitForSelector('.dialog');
  assert.equal(
    await page.locator('.dialog select').first().locator('option').count(),
    actions.length,
  );
  if (actions.length > 0) {
    await submitDialog();
    await page.waitForSelector(`${view} [data-od-id="character-movements"] .item .t`);
    const after = await api('getCharacterState', { projectId, stateId: shen.defaultStateId });
    assert.equal((after.state ?? after).actionLinks.length, 1);
    const seededId = seededAction.action?.id ?? seededAction.id;
    await api('updateAction', { id: seededId, name: '库中改名后的动作' });
    await page.reload();
    await page.waitForSelector('#u1 a[data-mod]');
    await page.click('#u1 a[data-mod="characters"]');
    await page.click(`${view} .tab[data-v="move"]`);
    await page.waitForSelector(`${view} [data-od-id="character-movements"] .item .t`);
    const snapshot = await page
      .locator(`${view} [data-od-id="character-movements"] .item .t`)
      .textContent();
    assert.ok(snapshot.includes('转动录音笔') && snapshot.includes('大类 · 手部'), snapshot);
    assert.ok(
      !snapshot.includes('库中改名后的动作'),
      'the library change never rewrites the snapshot',
    );
  } else {
    await page.click('.dialog .foot button:has-text("取消")');
  }
  step('movements', { library: actions.length });

  await page.click(`${view} .tab[data-v="tl"]`);
  await page.waitForSelector(`${view} .pending, ${view} .tline`);
  step('timeline');

  // ---- reload: the page comes back where it was, from the engine
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await page.click('#u1 a[data-mod="characters"]');
  await page.waitForSelector(`${view} .chead h1:has-text("沈昭")`);
  assert.equal(
    await page.locator(`${view} .tab[aria-selected="true"]`).textContent(),
    '角色时间线',
  );
  await page.click(`${view} .tab[data-v="base"]`);
  await page.waitForSelector(`${view} [data-bind="c-fears"]`);
  assert.equal(await page.inputValue(`${view} [data-bind="c-fears"]`), '深水');
  assert.equal(await page.inputValue(`${view} [data-bind="c-age"]`), '31');
  step('restored-after-reload');

  // ---- copy as an independent character with its own profile
  await page.click(`${view} .chead [data-act="copy"]`);
  await page.waitForSelector(`${view} .chead h1:has-text("沈昭 副本")`);
  assert.equal(await page.inputValue(`${view} [data-bind="c-fears"]`), '深水');
  step('copied');

  // ---- delete through the guard dialog
  await page
    .locator(`${view} .u2 .nav-row.char`, { hasText: '沈昭 副本' })
    .locator('.row-act')
    .click();
  await page.waitForSelector('.dialog input[type="checkbox"]');
  await page.check('.dialog input[type="checkbox"]');
  await page.click('.dialog .foot .btn-danger');
  await sleep(500);
  const afterDelete = (await api('listCharactersByProject', { projectId })).characters;
  const namesAfter = (Array.isArray(afterDelete) ? afterDelete : afterDelete.records).map(
    (c) => c.name,
  );
  assert.ok(namesAfter.includes('沈昭') && !namesAfter.includes('沈昭 副本'));
  step('deleted', { names: namesAfter });

  // ---- a project opened read-only cannot be changed from the page or from the API
  await api('closeProject');
  await page.evaluate(
    (id) => window.hairuiboAPI.openProjectById({ projectId: id, readOnly: true }),
    projectId,
  );
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await page.click('#u1 a[data-mod="characters"]');
  await page.waitForSelector(`${view} .u2 .nav-row`);
  const readOnlyWrite = await rejection('updateCharacterState', {
    projectId,
    stateId: shen.defaultStateId,
    profileFields: { gender: '男' },
  });
  assert.ok(readOnlyWrite?.includes('只读'), String(readOnlyWrite));
  assert.equal(await page.locator(`${view} [data-od-id="add-character"]:disabled`).count(), 1);
  const stillThere = await api('getCharacterState', { projectId, stateId: shen.defaultStateId });
  assert.equal((stillThere.state ?? stillThere).profileFields.gender, '女');
  step('read-only', { refused: readOnlyWrite.slice(0, 40) });

  const counts = monitor.assertClean();
  report.errors = counts;
  step('runtime-errors', counts);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  await page.screenshot({ path: resolve(shots, 'characters-failure.png') }).catch(() => undefined);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/characters-runtime-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await application.close().catch(() => undefined);
  process.exit(process.exitCode ?? 0);
}
