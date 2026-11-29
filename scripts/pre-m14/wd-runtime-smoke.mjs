// Pre-M14 Writing Desk — Electron smoke step 2 (Electron ABI). The BUILT app: real Main, Preload,
// sandboxed Renderer, BrowserWindow sender, SQLite. Only the native dialog's RESULT is injected.
// No AI endpoint is configured or contacted.
//   Launch 1: IPC error display → Movie project (作品 lock, outline, characters, world, events,
//             character state changes, notes with an Asset, overview, read-only) → Short Drama
//             project (same domain on its own story) → close.
//   Launch 2 (restart, same userData): everything is still there; the two projects stay apart.
// Usage: node scripts/pre-m14/wd-runtime-smoke.mjs   (after wd-prepare-runtime.mjs)
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const artifacts = resolve(root, '.tmp/pre-m14-writing-desk/artifacts');
const config = JSON.parse(readFileSync(resolve(artifacts, 'runtime-config.json'), 'utf8'));
const result = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const errors = { pageErrors: [], consoleErrors: [], fatal: [] };
const step = (name, detail = {}) => {
  result.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};
const chinese = /[一-鿿]/u;

async function launch() {
  const application = await _electron.launch({
    executablePath: req('electron'),
    args: [resolve(root, 'scripts/pre-m14/electron-bootstrap.cjs')],
    env: {
      ...process.env,
      HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
      PRE_M14_RUNTIME_USER_DATA: config.userData,
    },
  });
  application.process().stderr.on('data', (chunk) => {
    if (/FATAL ERROR|uncaught exception/iu.test(String(chunk))) errors.fatal.push(String(chunk));
  });
  await application.firstWindow();
  let page;
  const deadline = Date.now() + 30000;
  while (!page || !/\/renderer\/index\.html$/u.test(page.url())) {
    page = application.windows().find((item) => /\/renderer\/index\.html$/u.test(item.url()));
    if (Date.now() > deadline) throw new Error('main window not found');
    await new Promise((done) => setTimeout(done, 250));
  }
  page.setDefaultTimeout(60000);
  page.on('pageerror', (error) => errors.pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.consoleErrors.push(message.text());
  });
  await page.waitForSelector('h1');
  await assertRendererSandbox(page);
  const run = (source, arg) =>
    page.evaluate(
      new Function(
        'arg',
        `const api = window.hairuiboAPI;
         const fail = async (promise) => {
           try { await promise; return { resolved: true }; }
           catch (e) {
             const raw = String(e?.message ?? e);
             return { raw, payload: JSON.parse(raw.slice(raw.indexOf('{'))) };
           }
         };
         return (async () => { ${source} })();`,
      ),
      arg,
    );
  const nextDialog = (outcome) =>
    application.evaluate(({ dialog }, value) => {
      dialog.showOpenDialog = async () => value;
    }, outcome);
  return { application, page, run, nextDialog };
}

/** One 作品 with an outline, two characters, a relation and a location. */
async function buildStory({ run, nextDialog }, name, type, withAsset) {
  await nextDialog({ canceled: false, filePaths: [config.parent] });
  const created = await run(
    `return api.createProjectWithDialog({ name: arg.name, type: arg.type });`,
    {
      name,
      type,
    },
  );
  assert.equal(created.status, 'CREATED');
  const P = created.project.projectId;
  const work = await run(`return api.createWork({ projectId: arg, title: '雾港纪事' });`, P);
  await run(
    `return api.setWorkCategory({ projectId: arg.P, storyId: arg.id, category: arg.type });`,
    {
      P,
      id: work.storyId,
      type,
    },
  );
  const act = (
    await run(`return api.createAct({ projectId: arg.P, storyId: arg.id, title: '第一幕' });`, {
      P,
      id: work.storyId,
    })
  ).act;
  const sequence = (
    await run(`return api.createSequence({ projectId: arg.P, actId: arg.id, title: '序列' });`, {
      P,
      id: act.id,
    })
  ).sequence;
  const scenes = [];
  for (const title of ['码头', '仓库', '灯塔']) {
    scenes.push(
      (
        await run(
          `return api.createScene({ projectId: arg.P, sequenceId: arg.id, title: arg.title });`,
          {
            P,
            id: sequence.id,
            title,
          },
        )
      ).scene.id,
    );
  }
  const collection = (
    await run(`return api.createCharacterCollection({ projectId: arg, name: '主角' });`, P)
  ).collection.id;
  const character = async (characterName) =>
    (
      await run(
        `return api.createCharacter({ projectId: arg.P, collectionId: arg.c, name: arg.name });`,
        { P, c: collection, name: characterName },
      )
    ).character;
  const lin = await character('林夏');
  const zhou = await character('周叙');
  const relation = await run(
    `return api.createCharacterRelation({ projectId: arg.P, fromCharacterId: arg.a, toCharacterId: arg.b, label: '旧识' });`,
    { P, a: lin.id, b: zhou.id },
  );
  const location = await run(`return api.createLocation({ projectId: arg, name: '灯塔岛' });`, P);
  let assetId = null;
  if (withAsset) {
    await nextDialog({ canceled: false, filePaths: [config.reference] });
    const imported = await run(`return api.importAsset({ projectId: arg });`, P);
    assert.equal(imported.status, 'IMPORTED');
    assetId = imported.assetId;
  }
  return {
    P,
    storyId: work.storyId,
    scenes,
    lin,
    zhou,
    relationId: relation.id,
    locationId: location.id,
    assetId,
  };
}

const ids = {};
let first;
let second;
try {
  // ---------------- Launch 1 ----------------
  first = await launch();
  step('launch-1');
  const { run } = first;

  // IPC error handling with no open project: readable Chinese, no raw object
  const noProject = await run(
    `return fail(api.listWritingWorld({ projectId: 'none', storyId: 'none' }));`,
  );
  assert.ok(!noProject.raw.includes('[object Object]'), noProject.raw);
  assert.equal(noProject.payload.message, '当前没有打开的项目，请先打开项目');
  step('ipc-error-display', { message: noProject.payload.message });

  // ---- Movie ----
  const m = await buildStory(first, '电影写作台', 'MOVIE', true);
  ids.movie = { projectId: m.P, storyId: m.storyId, assetId: m.assetId };
  const P = m.P;
  const storyId = m.storyId;
  const rule = await run(
    `return api.createWritingWorldEntry({ projectId: arg.P, storyId: arg.storyId, kind: 'RULE', title: '雾中不能点灯', body: '违者会被港务局带走' });`,
    { P, storyId },
  );
  const faction = await run(
    `return api.createWritingWorldEntry({ projectId: arg.P, storyId: arg.storyId, kind: 'FACTION', title: '港务局', subtype: '官方机构' });`,
    { P, storyId },
  );
  await run(
    `return api.addWritingWorldLink({ projectId: arg.P, entryId: arg.id, characterId: arg.c, role: '首领' });`,
    { P, id: faction.id, c: m.lin.id },
  );
  const factionLinked = await run(
    `return api.addWritingWorldLink({ projectId: arg.P, entryId: arg.id, locationId: arg.l });`,
    { P, id: faction.id, l: m.locationId },
  );
  assert.equal(factionLinked.links.length, 2);
  const draft = await run(
    `return api.createWritingWorldEntry({ projectId: arg.P, storyId: arg.storyId, kind: 'SETTING', title: '1998 年的雾港', subtype: '历史', status: 'DRAFT' });`,
    { P, storyId },
  );
  assert.equal(draft.confirmedAt, null);
  await run(
    `return api.updateWritingWorldEntry({ projectId: arg.P, entryId: arg.id, status: 'SUPERSEDED' });`,
    { P, id: draft.id },
  );
  const worldList = await run(
    `return api.listWritingWorld({ projectId: arg.P, storyId: arg.storyId });`,
    { P, storyId },
  );
  assert.deepEqual(
    worldList.records.map((entry) => entry.title).sort(),
    ['港务局', '雾中不能点灯'].sort(),
  );
  step('world', { entries: worldList.records.length });

  // the Renderer can not set the origin of a record: refused in Chinese, nothing written
  const forged = await run(
    `return fail(api.createWritingWorldEntry({ projectId: arg.P, storyId: arg.storyId, kind: 'RULE', title: '伪造', origin: 'AI_SUGGESTION' }));`,
    { P, storyId },
  );
  assert.equal(forged.payload.code, 'HAIRUIBO_PROJECT_E_0016');
  assert.ok(chinese.test(forged.payload.message));
  assert.equal(
    (
      await run(`return api.listWritingWorld({ projectId: arg.P, storyId: arg.storyId });`, {
        P,
        storyId,
      })
    ).records.length,
    2,
  );

  const early = await run(
    `return api.createWritingEvent({ projectId: arg.P, storyId: arg.storyId, title: '三年前：灯塔事故', timeLabel: '三年前', consequences: '哥哥失踪' });`,
    { P, storyId },
  );
  const late = await run(
    `return api.createWritingEvent({ projectId: arg.P, storyId: arg.storyId, title: '今夜：船靠岸', timeLabel: '第一天夜' });`,
    { P, storyId },
  );
  await run(
    `return api.addWritingEventLink({ projectId: arg.P, eventId: arg.id, sceneId: arg.s });`,
    { P, id: early.id, s: m.scenes[2] },
  );
  await run(
    `return api.addWritingEventLink({ projectId: arg.P, eventId: arg.id, sceneId: arg.s });`,
    { P, id: late.id, s: m.scenes[0] },
  );
  await run(
    `return api.addWritingEventLink({ projectId: arg.P, eventId: arg.id, characterId: arg.c });`,
    { P, id: early.id, c: m.zhou.id },
  );
  const events = await run(
    `return api.listWritingEvents({ projectId: arg.P, storyId: arg.storyId });`,
    { P, storyId },
  );
  assert.deepEqual(
    events.records.map((event) => [event.title, event.narrativeOrder]),
    [
      ['三年前：灯塔事故', 3],
      ['今夜：船靠岸', 1],
    ],
  );
  step('events', { chronological: events.records.map((event) => event.title) });

  const arc = await run(
    `return api.createWritingArcPoint({ projectId: arg.P, storyId: arg.storyId, characterId: arg.c, label: '信任周叙', dimension: 'RELATIONSHIP', sceneId: arg.s, relationId: arg.r, characterStateId: arg.st, eventId: arg.e });`,
    {
      P,
      storyId,
      c: m.lin.id,
      s: m.scenes[0],
      r: m.relationId,
      st: m.lin.defaultStateId,
      e: late.id,
    },
  );
  assert.equal(arc.narrativeOrder, 1);
  const mismatch = await run(
    `return fail(api.createWritingArcPoint({ projectId: arg.P, storyId: arg.storyId, characterId: arg.c, label: 'x', characterStateId: arg.st }));`,
    { P, storyId, c: m.lin.id, st: m.zhou.defaultStateId },
  );
  assert.ok(chinese.test(mismatch.payload.message), mismatch.raw);
  step('character-state-changes', { refusal: mismatch.payload.message });

  const research = await run(
    `return api.createWritingNote({ projectId: arg.P, storyId: arg.storyId, kind: 'RESEARCH', title: '港口参考模型' });`,
    { P, storyId },
  );
  const attached = await run(
    `return api.attachWritingNoteAsset({ projectId: arg.P, noteId: arg.id, assetId: arg.a });`,
    { P, id: research.id, a: m.assetId },
  );
  assert.equal(attached.attachments.length, 1);
  const comment = await run(
    `return api.createWritingNote({ projectId: arg.P, storyId: arg.storyId, kind: 'COMMENT', body: '名单要和角色库一致', sceneId: arg.s });`,
    { P, storyId, s: m.scenes[1] },
  );
  const resolved = await run(
    `return api.updateWritingNote({ projectId: arg.P, noteId: arg.id, resolved: true });`,
    { P, id: comment.id },
  );
  assert.ok(resolved.resolvedAt);
  const noteRefusal = await run(
    `return fail(api.createWritingNote({ projectId: arg.P, storyId: arg.storyId, kind: 'NOTE', body: 'x', sceneId: arg.s, characterId: arg.c }));`,
    { P, storyId, s: m.scenes[0], c: m.lin.id },
  );
  assert.ok(chinese.test(noteRefusal.payload.message), noteRefusal.raw);
  step('notes', { attachments: attached.attachments.length, refusal: noteRefusal.payload.message });

  const overview = await run(
    `return api.getWritingOverview({ projectId: arg.P, storyId: arg.storyId });`,
    { P, storyId },
  );
  assert.equal(overview.scenes, 3);
  assert.equal(overview.worldRules, 1);
  assert.equal(overview.factions, 1);
  assert.equal(overview.events, 2);
  assert.equal(overview.arcPoints, 1);
  assert.equal(overview.research, 1);
  assert.equal(overview.openRemarks, 0);
  ids.movieOverview = overview;
  step('overview');

  // ---- G-01c: sealed Portfolio / Prompt rejections reach the Renderer as a decodable Chinese payload ----
  const sealed = await run(
    `const probe = async (promise) => {
       try { await promise; return { resolved: true }; } catch (e) { return { raw: String(e?.message ?? e) }; }
     };
     return {
       portfolio: await probe(api.portfolio.LOAD({ projectId: arg, apiKey: 'forbidden' })),
       prompt: await probe(api.promptWorkspace.LOAD({ projectId: arg, apiKey: 'forbidden' })),
     };`,
    P,
  );
  for (const [name, outcome] of Object.entries(sealed)) {
    assert.ok(outcome.raw, name + ' must reject');
    assert.ok(!outcome.raw.includes('[object Object]'), outcome.raw);
    const payload = JSON.parse(outcome.raw.slice(outcome.raw.indexOf('{')));
    assert.ok(chinese.test(payload.message) && payload.code.startsWith('HAIRUIBO_'), outcome.raw);
  }
  step('sealed-rejections-decodable');

  // ---- DEC-03: device-local workspace state per Work ----
  const savedState = await run(
    `return api.setWritingWorkspaceState({ projectId: arg.P, storyId: arg.s, state: { tab: 'timeline', scroll: { timeline: 120 }, collapsedPanels: ['comments'], sidebarCollapsed: true } });`,
    { P, s: storyId },
  );
  assert.equal(savedState.state.tab, 'timeline');
  const badState = await run(
    `return fail(api.setWritingWorkspaceState({ projectId: arg.P, storyId: arg.s, state: { tab: 'settings' } }));`,
    { P, s: storyId },
  );
  assert.equal(badState.payload.message, '界面状态不符合要求');
  ids.workspaceState = savedState.state;
  step('workspace-state', { tab: savedState.state.tab });

  // ---- G-02: strict path boundary in the built application ----
  const recent = await run(`return api.listRecentProjects({});`);
  const movieEntry = (recent.projects ?? recent).find((entry) => entry.projectId === P);
  assert.ok(
    movieEntry?.projectPath,
    'the project list gives the registered path to the current Renderer',
  );
  const rawExport = await run(
    `return fail(api.exportProject({ projectRoot: arg.root, outputDir: arg.out, appVersion: '0.0.0-test' }));`,
    { root: movieEntry.projectPath, out: config.exports },
  );
  assert.equal(rawExport.payload.code, 'HAIRUIBO_PROJECT_E_0018');
  assert.equal(rawExport.payload.message, '请通过“选择位置”选择文件夹或文件');
  await first.nextDialog({ canceled: false, filePaths: [config.exports] });
  const picked = await run(`return api.pickProjectPath({ purpose: 'EXPORT_DIR' });`);
  assert.equal(picked.status, 'SELECTED');
  assert.ok(picked.grant.startsWith('hairuibo-grant:'));
  assert.ok(!JSON.stringify(picked).includes(config.root), 'the Renderer is not told the path');
  const exported = await run(
    `return api.exportProject({ projectRoot: arg.root, outputDir: arg.grant, appVersion: '0.0.0-test' });`,
    { root: movieEntry.projectPath, grant: picked.grant },
  );
  assert.ok(existsSync(exported.exportPath));
  const reused = await run(
    `return fail(api.exportProject({ projectRoot: arg.root, outputDir: arg.grant, appVersion: '0.0.0-test' }));`,
    { root: movieEntry.projectPath, grant: picked.grant },
  );
  assert.equal(reused.payload.code, 'HAIRUIBO_PROJECT_E_0019');
  const unregistered = await run(
    `return fail(api.openProject({ projectId: arg.id, projectRoot: arg.root }));`,
    { id: P, root: config.exports },
  );
  assert.equal(unregistered.payload.code, 'HAIRUIBO_PROJECT_E_0028');
  const uncPath = await run(
    `return fail(api.openProject({ projectId: arg.id, projectRoot: '//attacker/share/p' }));`,
    { id: P },
  );
  assert.equal(uncPath.payload.code, 'HAIRUIBO_PROJECT_E_0003');
  step('path-boundary', {
    raw: rawExport.payload.message,
    unregistered: unregistered.payload.message,
  });

  // read-only: reads work, every write is refused in Chinese
  await run(`await api.closeProject();`);
  const readOnly = await run(`return api.openProjectById({ projectId: arg, readOnly: true });`, P);
  assert.equal(readOnly.readOnly, true);
  assert.equal(
    (
      await run(`return api.listWritingWorld({ projectId: arg.P, storyId: arg.storyId });`, {
        P,
        storyId,
      })
    ).records.length,
    2,
  );
  const refused = await run(
    `return fail(api.createWritingNote({ projectId: arg.P, storyId: arg.storyId, kind: 'NOTE', body: '只读' }));`,
    { P, storyId },
  );
  assert.equal(refused.payload.code, 'HAIRUIBO_PROJECT_E_0004');
  assert.equal(refused.payload.message, '当前项目以只读方式打开，不能修改');
  step('read-only', { message: refused.payload.message });
  // the device-local preference can still be saved for a read-only project
  const roState = await run(
    `return api.setWritingWorkspaceState({ projectId: arg.P, storyId: arg.s, state: { tab: 'cast' } });`,
    { P, s: storyId },
  );
  assert.equal(roState.state.tab, 'cast');
  ids.workspaceState = roState.state;
  await run(`await api.closeProject();`);

  // ---- Short Drama ----
  const d = await buildStory(first, '短剧写作台', 'SHORT_DRAMA', false);
  ids.drama = { projectId: d.P, storyId: d.storyId };
  const dp = d.P;
  const ds = d.storyId;
  await run(
    `return api.createWritingWorldEntry({ projectId: arg.P, storyId: arg.s, kind: 'RULE', title: '地铁里不许说话' });`,
    { P: dp, s: ds },
  );
  const dEvent = await run(
    `return api.createWritingEvent({ projectId: arg.P, storyId: arg.s, title: '第一集：初遇', timeLabel: '周一早高峰' });`,
    { P: dp, s: ds },
  );
  await run(
    `return api.addWritingEventLink({ projectId: arg.P, eventId: arg.e, sceneId: arg.sc });`,
    { P: dp, e: dEvent.id, sc: d.scenes[1] },
  );
  await run(
    `return api.createWritingArcPoint({ projectId: arg.P, storyId: arg.s, characterId: arg.c, label: '防备', eventId: arg.e });`,
    { P: dp, s: ds, c: d.lin.id, e: dEvent.id },
  );
  await run(
    `return api.createWritingNote({ projectId: arg.P, storyId: arg.s, kind: 'COMMENT', body: '集尾要有钩子', sceneId: arg.sc });`,
    { P: dp, s: ds, sc: d.scenes[2] },
  );
  const dOverview = await run(
    `return api.getWritingOverview({ projectId: arg.P, storyId: arg.s });`,
    { P: dp, s: ds },
  );
  assert.deepEqual(
    [dOverview.worldRules, dOverview.events, dOverview.arcPoints, dOverview.openRemarks],
    [1, 1, 1, 1],
  );
  ids.dramaOverview = dOverview;
  const crossStory = await run(
    `return fail(api.listWritingWorld({ projectId: arg.P, storyId: arg.s }));`,
    { P: dp, s: m.storyId },
  );
  assert.equal(crossStory.payload.message, '故事不存在');
  step('short-drama', { overview: dOverview });
  await run(`await api.closeProject();`);
  await first.application.close();
  first = undefined;

  // ---------------- Launch 2 (restart) ----------------
  second = await launch();
  step('launch-2-restart');
  const projects = await second.run(`return api.listProjects({});`);
  assert.deepEqual(
    projects.projects.map((project) => project.name).sort(),
    ['电影写作台', '短剧写作台'].sort(),
  );

  await second.run(`return api.openProjectById({ projectId: arg });`, ids.movie.projectId);
  const mp = ids.movie.projectId;
  const ms = ids.movie.storyId;
  const world2 = await second.run(
    `return api.listWritingWorld({ projectId: arg.P, storyId: arg.s });`,
    { P: mp, s: ms },
  );
  assert.deepEqual(
    world2.records.map((entry) => entry.title).sort(),
    ['港务局', '雾中不能点灯'].sort(),
  );
  assert.equal(world2.records.find((entry) => entry.kind === 'FACTION').links.length, 2);
  const events2 = await second.run(
    `return api.listWritingEvents({ projectId: arg.P, storyId: arg.s });`,
    { P: mp, s: ms },
  );
  assert.deepEqual(
    events2.records.map((event) => [event.title, event.narrativeOrder]),
    [
      ['三年前：灯塔事故', 3],
      ['今夜：船靠岸', 1],
    ],
  );
  const arcs2 = await second.run(
    `return api.listWritingArcPoints({ projectId: arg.P, storyId: arg.s });`,
    { P: mp, s: ms },
  );
  assert.equal(
    arcs2.records[0].relationId !== null && arcs2.records[0].characterStateId !== null,
    true,
  );
  const notes2 = await second.run(
    `return api.listWritingNotes({ projectId: arg.P, storyId: arg.s });`,
    { P: mp, s: ms },
  );
  assert.equal(
    notes2.records.find((note) => note.kind === 'RESEARCH').attachments[0].assetId,
    ids.movie.assetId,
  );
  assert.ok(notes2.records.find((note) => note.kind === 'COMMENT').resolvedAt);
  assert.deepEqual(
    await second.run(`return api.getWritingOverview({ projectId: arg.P, storyId: arg.s });`, {
      P: mp,
      s: ms,
    }),
    ids.movieOverview,
  );
  const restoredState = await second.run(
    `return api.getWritingWorkspaceState({ projectId: arg.P, storyId: arg.s });`,
    { P: mp, s: ms },
  );
  assert.deepEqual(restoredState.state, ids.workspaceState);
  assert.ok(restoredState.updatedAt);
  await second.run(`await api.closeProject();`);

  await second.run(`return api.openProjectById({ projectId: arg });`, ids.drama.projectId);
  const dp2 = ids.drama.projectId;
  const ds2 = ids.drama.storyId;
  assert.deepEqual(
    await second.run(`return api.getWritingOverview({ projectId: arg.P, storyId: arg.s });`, {
      P: dp2,
      s: ds2,
    }),
    ids.dramaOverview,
  );
  const dWorld = await second.run(
    `return api.listWritingWorld({ projectId: arg.P, storyId: arg.s });`,
    { P: dp2, s: ds2 },
  );
  assert.deepEqual(
    dWorld.records.map((entry) => entry.title),
    ['地铁里不许说话'],
  );
  await second.run(
    `return api.setWritingWorkspaceState({ projectId: arg.P, storyId: arg.s, state: { tab: 'assets' } });`,
    { P: dp2, s: ds2 },
  );
  // delete the Short Drama project the way the current Renderer would (registered path): its
  // device-local workspace state goes with it, the Movie and its state stay
  const dramaEntry = (await second.run(`return api.listRecentProjects({});`)).projects.find(
    (entry) => entry.projectId === dp2,
  );
  await second.run(`await api.closeProject();`);
  await second.run(`return api.openProject({ projectId: arg.id, projectRoot: arg.root });`, {
    id: dp2,
    root: dramaEntry.projectPath,
  });
  const deleted = await second.run(
    `return api.deleteProject({ projectId: arg.id, projectRoot: arg.root });`,
    { id: dp2, root: dramaEntry.projectPath },
  );
  assert.equal(deleted.success, true);
  ids.dramaDeleted = true;
  step('restart-persistence');

  assert.deepEqual(errors, { pageErrors: [], consoleErrors: [], fatal: [] });
  result.status = 'PASS';
  result.ids = ids;
} catch (error) {
  result.status = 'FAIL';
  result.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  result.errors = errors;
  result.finishedAt = new Date().toISOString();
  await first?.application.close().catch(() => undefined);
  await second?.application.close().catch(() => undefined);
  writeFileSync(
    resolve(artifacts, 'electron-runtime-result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify({ status: result.status, errors, error: result.error }));
}
