// Pre-M14 complete remediation — Electron smoke step 2 (Electron ABI). The BUILT app: real
// Main, Preload, sandboxed Renderer, BrowserWindow sender, SQLite, safeStorage. Only the native
// dialog's RESULT is injected. The AI endpoint is a local mock server (no network, no charge).
//   Launch 1: IPC error display → Movie project (provider settings with an encrypted key,
//             story, characters + relations, screenplay + versions, library, character AI,
//             asset → terrain → elevation mapping) → Short Drama project → close.
//   Launch 2 (restart, same userData): every record is still there; the key still works.
// Usage: node scripts/pre-m14/complete-runtime-smoke.mjs   (after complete-prepare-runtime.mjs)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const artifacts = resolve(root, '.tmp/pre-m14-complete/artifacts');
const config = JSON.parse(readFileSync(resolve(artifacts, 'runtime-config.json'), 'utf8'));
const SECRET = 'sk-smoke-NOT-A-REAL-KEY-7c1d';
const result = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const errors = { pageErrors: [], consoleErrors: [], fatal: [] };
const step = (name, detail = {}) => {
  result.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};

// Local OpenAI-compatible mock: lists one model, remembers the Authorization header.
const seenAuth = [];
const mock = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/v1/models') {
    seenAuth.push(request.headers.authorization ?? null);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ data: [{ id: 'smoke-model' }] }));
    return;
  }
  response.writeHead(404);
  response.end();
});
await new Promise((done) => mock.listen(0, '127.0.0.1', done));
const mockUrl = `http://127.0.0.1:${mock.address().port}`;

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
  /** Run source in the renderer; `fail(promise)` returns what the Renderer can see of a rejection. */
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

const leaks = (value, label) => {
  const text = JSON.stringify(value);
  assert.ok(!text.includes(SECRET), `${label} must never contain the API key`);
  assert.ok(!text.includes(config.root), `${label} must not contain a filesystem path`);
};
const chinese = /[一-鿿]/u;

let first;
let second;
const ids = {};
try {
  // ---------------- Launch 1 ----------------
  first = await launch();
  step('launch-1');
  const { run, page, nextDialog } = first;

  // IPC error display: no project open → readable Chinese in the real React UI.
  const notOpen = await run(`return fail(api.listStories({ projectId: 'no-project' }));`);
  assert.ok(!notOpen.raw.includes('[object Object]'), notOpen.raw);
  assert.equal(notOpen.payload.message, '当前没有打开的项目，请先打开项目');
  await page.getByRole('button', { name: '场景位置' }).click();
  await page.waitForSelector('p.error');
  assert.equal(await page.textContent('p.error'), '错误：当前没有打开的项目，请先打开项目');
  step('ipc-error-display');

  // ---- Movie project ----
  await nextDialog({ canceled: false, filePaths: [config.parent] });
  const movie = await run(
    `return api.createProjectWithDialog({ name: '电影运行项目', type: 'MOVIE' });`,
  );
  assert.equal(movie.status, 'CREATED');
  const M = movie.project.projectId;
  ids.movieProjectId = M;
  step('movie-project-created', { projectId: M });

  // Provider settings (no charge): local mock endpoint, key encrypted, never returned.
  assert.deepEqual(await run(`return api.getSecureStorageStatus({});`), { available: true });
  const saved = await run(
    `return api.savePromptApiConfig({ baseUrl: arg.url + '/v1', modelName: 'smoke-model', local: true });`,
    { url: mockUrl },
  );
  const providerId = saved.providerId;
  ids.providerId = providerId;
  const credential = await run(
    `return api.setAiCredential({ providerId: arg.providerId, secret: arg.secret });`,
    { providerId, secret: SECRET },
  );
  leaks(credential, 'credential status');
  assert.equal(credential.configured, true);
  const tested = await run(`return api.testAiProvider({ providerId: arg });`, providerId);
  leaks(tested, 'test result');
  assert.equal(tested.status ?? tested.result?.status, 'CONNECTED', JSON.stringify(tested));
  assert.deepEqual(seenAuth.at(-1), `Bearer ${SECRET}`);
  const config1 = await run(`return api.getPromptApiConfig({});`);
  leaks(config1, 'prompt api config');
  leaks(await run(`return api.listAiProviders({});`), 'provider list');
  const insecureCloud = await run(
    `return fail(api.savePromptApiConfig({ baseUrl: 'http://example.com/v1', modelName: 'x' }));`,
  );
  assert.ok(chinese.test(insecureCloud.payload.message), insecureCloud.raw);
  step('provider-settings', {
    status: 'CONNECTED',
    insecureCloudRefused: insecureCloud.payload.message,
  });

  // Story structure, characters, relations.
  const story = await run(`return api.createStory({ projectId: arg, title: '雾港' });`, M);
  const storyId = story.story.id;
  const act = await run(
    `return api.createAct({ projectId: arg.M, storyId: arg.storyId, title: '第一幕' });`,
    { M, storyId },
  );
  const seq = await run(
    `return api.createSequence({ projectId: arg.M, actId: arg.actId, title: '序列一' });`,
    { M, actId: act.act.id },
  );
  const scene = await run(
    `return api.createScene({ projectId: arg.M, sequenceId: arg.seqId, title: '码头' });`,
    { M, seqId: seq.sequence.id },
  );
  const collection = await run(
    `return api.createCharacterCollection({ projectId: arg, name: '主角' });`,
    M,
  );
  const collectionId = collection.collection.id;
  const makeCharacter = (name) =>
    run(
      `return api.createCharacter({ projectId: arg.M, collectionId: arg.collectionId, name: arg.name });`,
      { M, collectionId, name },
    );
  const lin = (await makeCharacter('林夏')).character.id;
  const zhou = (await makeCharacter('周叙')).character.id;
  const relation = await run(
    `return api.createCharacterRelation({ projectId: arg.M, fromCharacterId: arg.a, toCharacterId: arg.b, label: '旧识' });`,
    { M, a: lin, b: zhou },
  );
  ids.relationId = relation.id;
  const selfRelation = await run(
    `return fail(api.createCharacterRelation({ projectId: arg.M, fromCharacterId: arg.a, toCharacterId: arg.a, label: '自指' }));`,
    { M, a: lin },
  );
  assert.ok(chinese.test(selfRelation.payload.message), selfRelation.raw);
  const relations = await run(`return api.listCharacterRelations({ projectId: arg });`, M);
  assert.equal(relations.records.length, 1);
  // Character AI is honestly unavailable (no fake proposal).
  const ai = await run(
    `return fail(api.requestCharacterAIProposal({ projectId: arg.M, characterId: arg.id, proposalType: 'REFINE' }));`,
    { M, id: lin },
  );
  assert.ok(chinese.test(ai.payload.message), ai.raw);
  const aiApply = await run(
    `return fail(api.applyCharacterAIProposal({ projectId: arg, proposalId: 'p-1' }));`,
    M,
  );
  assert.equal(aiApply.payload.message, ai.payload.message);
  // Writing-desk fields (G-11): story profile, cast with 故事定位 / 目标, scene purpose, Beat title.
  await run(
    `return api.setStoryProfile({ projectId: arg.M, storyId: arg.storyId, theme: '迷雾中的选择', targetEpisodeCount: 12 });`,
    { M, storyId },
  );
  await run(
    `return api.setScenePurpose({ projectId: arg.M, sceneId: arg.sceneId, purpose: '让主角第一次怀疑搭档' });`,
    { M, sceneId: scene.scene.id },
  );
  await run(
    `return api.addCharacterToScene({ projectId: arg.M, sceneId: arg.sceneId, characterId: arg.id });`,
    { M, sceneId: scene.scene.id, id: lin },
  );
  const castMember = await run(
    `return api.addStoryCastMember({ projectId: arg.M, storyId: arg.storyId, characterId: arg.id, positioning: '灯塔看守人', goal: '找回失踪的哥哥' });`,
    { M, storyId, id: lin },
  );
  assert.equal(castMember.scenes.length, 1);
  const beat = await run(
    `return api.createBeat({ projectId: arg.M, sceneId: arg.sceneId, beatType: 'ACTION', content: '船靠岸' });`,
    { M, sceneId: scene.scene.id },
  );
  await run(`return api.setBeatTitle({ projectId: arg.M, beatId: arg.beatId, title: '靠岸' });`, {
    M,
    beatId: beat.beat.id,
  });
  ids.storyId = storyId;
  ids.sceneId = scene.scene.id;
  step('writing-desk-fields', { cast: castMember.name, scenes: castMember.scenes.length });

  // 作品 flow: new work without category → one-time lock binds a collection and the 作品集 work.
  const work = await run(`return api.createWork({ projectId: arg, title: '雾港纪事' });`, M);
  assert.equal(work.category, null);
  const lockedWork = await run(
    `return api.setWorkCategory({ projectId: arg.M, storyId: arg.id, category: 'MOVIE' });`,
    { M, id: work.storyId },
  );
  assert.equal(lockedWork.locked, true);
  assert.equal(lockedWork.inPortfolio, true);
  const relock = await run(
    `return fail(api.setWorkCategory({ projectId: arg.M, storyId: arg.id, category: 'SHORT_DRAMA' }));`,
    { M, id: work.storyId },
  );
  assert.equal(relock.payload.message, '作品类别已锁定，不能再修改');
  const renamedWork = await run(
    `return api.renameWork({ projectId: arg.M, storyId: arg.id, title: '雾港纪事 · 终稿' });`,
    { M, id: work.storyId },
  );
  assert.equal(renamedWork.title, '雾港纪事 · 终稿');
  // the bound collection exists in the character library under the same name, and the 作品集
  // contains the work with the locked kind
  const collections = await run(`return api.listCharacterCollections({ projectId: arg });`, M);
  assert.equal(
    collections.collections.find((item) => item.id === lockedWork.collectionId).name,
    '雾港纪事 · 终稿',
  );
  const portfolioNow = await run(
    `return api.portfolio.LOAD({ projectId: arg.M, sessionId: arg.sessionId, requestId: crypto.randomUUID(), revision: 0 });`,
    { M, sessionId: (await run(`return api.getCurrentProjectContext();`)).sessionId },
  );
  assert.deepEqual(
    portfolioNow.production.state.works.filter((item) => item.id === work.storyId),
    [{ id: work.storyId, projectId: M, kind: 'MOVIE' }],
  );
  ids.workStoryId = work.storyId;
  ids.workCollectionId = lockedWork.collectionId;
  step('work-lock-and-sync', { category: lockedWork.category, relock: relock.payload.message });
  ids.characters = { lin, zhou };
  step('story-characters-relations', {
    relationLabel: relations.records[0].label,
    ai: ai.payload.message,
  });

  // Screenplay: document, blocks, checkpoint, edit, restore.
  const doc = await run(
    `return api.createScriptDocument({ projectId: arg.M, storyId: arg.storyId, title: '雾港 · 主剧本' });`,
    { M, storyId },
  );
  const documentId = doc.id;
  ids.documentId = documentId;
  const addBlock = (index, type, text) =>
    run(
      `return api.addScriptBlock({ projectId: arg.M, documentId: arg.documentId, index: arg.index, type: arg.type, text: arg.text });`,
      { M, documentId, index, type, text },
    );
  await addBlock(0, 'SCENE_HEADING', '外景 码头 夜');
  await addBlock(1, 'ACTION', '雾从海面漫上来。');
  await addBlock(2, 'CHARACTER', '林夏');
  await addBlock(3, 'DIALOGUE', '你终于来了。');
  const checkpoint = await run(
    `return api.createScriptCheckpoint({ projectId: arg.M, documentId: arg.documentId, label: '初稿' });`,
    { M, documentId },
  );
  const afterCheckpoint = await run(
    `return api.getScriptDocument({ projectId: arg.M, documentId: arg.documentId });`,
    { M, documentId },
  );
  const firstBlock = (afterCheckpoint.blocks ?? afterCheckpoint.document?.blocks)[0];
  await run(
    `return api.updateScriptBlock({ projectId: arg.M, blockId: arg.blockId, text: '外景 灯塔 夜' });`,
    { M, documentId, blockId: firstBlock.id },
  );
  const versions = await run(
    `return api.listScriptVersions({ projectId: arg.M, documentId: arg.documentId });`,
    { M, documentId },
  );
  const versionId = checkpoint.id ?? checkpoint.version?.id ?? versions.records.at(-1).id;
  const restored = await run(
    `return api.restoreScriptVersion({ projectId: arg.M, documentId: arg.documentId, versionId: arg.versionId });`,
    { M, documentId, versionId },
  );
  const afterRestore = await run(
    `return api.getScriptDocument({ projectId: arg.M, documentId: arg.documentId });`,
    { M, documentId },
  );
  const restoredBlocks = afterRestore.blocks ?? afterRestore.document?.blocks;
  assert.equal(restoredBlocks[0].text, '外景 码头 夜');
  assert.equal(restoredBlocks.length, 4);
  ids.restoredReferences = { kept: restored.referencesKept, dropped: restored.referencesDropped };
  step('screenplay', { versions: versions.records.length, restored: restoredBlocks[0].text });

  // Library: ten libraries, category tree, generic entry.
  const overview = await run(`return api.getLibraryOverview({});`);
  assert.equal(overview.libraries.length, 10);
  const top = await run(
    `return api.createLibraryCategory({ libraryKey: 'SOUND', parentId: null, name: '环境音' });`,
  );
  const entry = await run(
    `return api.createLibraryEntry({ libraryKey: 'SOUND', categoryId: arg, name: '暴雨', description: '持续的大雨', fields: { usageNotes: '用于夜戏' }, tags: [{ namespace: 'mood', tag: '压抑' }] });`,
    top.id,
  );
  ids.libraryEntryId = entry.id ?? entry.entry?.id;
  const listed = await run(`return api.listLibraryEntries({ libraryKey: 'SOUND' });`);
  assert.equal(listed.records?.length ?? listed.entries?.length, 1);
  step('library', { libraries: overview.libraries.length });

  // Project guard: another project id is refused in Chinese, nothing written.
  const mismatch = await run(`return fail(api.listStories({ projectId: 'other-project' }));`);
  assert.equal(mismatch.payload.message, '请求的项目与当前打开的项目不一致');

  // Asset → terrain → elevation mapping (R-6): an STL is not a heightmap.
  const map = await run(`return api.createWorldMap({ projectId: arg, name: '运行时地图' });`, M);
  await nextDialog({ canceled: false, filePaths: [config.stl] });
  const imported = await run(`return api.importAsset({ projectId: arg });`, M);
  assert.equal(imported.status, 'IMPORTED');
  await run(
    `return api.bindWorldMapTerrainSource({ projectId: arg.M, worldMapId: arg.map, assetId: arg.asset });`,
    { M, map: map.id, asset: imported.assetId },
  );
  const normalized = await run(
    `return api.normalizeWorldMapTerrain({ projectId: arg.M, worldMapId: arg.map });`,
    { M, map: map.id },
  );
  assert.equal(normalized.operation, 'NORMALIZED');
  const elevation = await run(
    `return fail(api.setWorldMapElevationMapping({ projectId: arg.M, terrainId: arg.terrainId, mapping: { minElevationMeters: 0, maxElevationMeters: 1200, heightmapMinValue: 0, heightmapMaxValue: 255 } }));`,
    { M, terrainId: normalized.terrain.terrainId },
  );
  assert.equal(elevation.payload.message, '该地形不是高度图，无需设置高程映射');
  ids.worldMapId = map.id;
  ids.assetId = imported.assetId;
  step('asset-terrain-elevation', { elevation: elevation.payload.message });

  await run(`await api.closeProject();`);

  // ---- Short Drama project ----
  await nextDialog({ canceled: false, filePaths: [config.parent] });
  const drama = await run(
    `return api.createProjectWithDialog({ name: '短剧运行项目', type: 'SHORT_DRAMA' });`,
  );
  assert.equal(drama.status, 'CREATED');
  const D = drama.project.projectId;
  ids.dramaProjectId = D;
  const dramaStory = await run(`return api.createStory({ projectId: arg, title: '第一集' });`, D);
  const dramaDoc = await run(
    `return api.createScriptDocument({ projectId: arg.D, storyId: arg.storyId, title: '第一集剧本' });`,
    { D, storyId: dramaStory.story.id },
  );
  await run(
    `return api.addScriptBlock({ projectId: arg.D, documentId: arg.id, index: 0, type: 'ACTION', text: '清晨，地铁站。' });`,
    { D, id: dramaDoc.id },
  );
  // The other project's relations are not visible here.
  const dramaRelations = await run(`return api.listCharacterRelations({ projectId: arg });`, D);
  assert.equal(dramaRelations.records.length, 0);
  // Portfolio mapping: a short-drama work in the portfolio of this project.
  const context = await run(`return api.getCurrentProjectContext();`);
  const portfolio = await run(
    `const scope = () => ({ projectId: arg.D, sessionId: arg.sessionId, requestId: crypto.randomUUID(), revision: 0 });
     const loaded = await api.portfolio.LOAD(scope());
     // the one creation entry (work:create) with the platform as its category: Story + collection + 作品集 work
     const saved = await api.createWork({ projectId: arg.D, title: '都市短剧', category: 'SHORT_DRAMA' });
     const again = await api.portfolio.LOAD(scope());
     const state = again.production?.state ?? {};
     const works = state.works ?? [];
     return { loadedKeys: Object.keys(loaded), savedKeys: Object.keys(saved ?? {}), stateKeys: Object.keys(state), works: works.length, workKinds: works.map((w) => w.kind ?? w.workKind) };`,
    { D, sessionId: context.sessionId },
  );
  ids.portfolio = portfolio;
  // Observation (G-01c): Portfolio / Prompt reject with the M09–M13 envelope object, which
  // Electron reduces to "[object Object]" for the Renderer. Recorded as evidence, not changed.
  const portfolioReject = await run(
    `try { await api.portfolio.LOAD({ projectId: arg, apiKey: 'forbidden' }); return { resolved: true }; } catch (e) { return { raw: String(e?.message ?? e) }; }`,
    D,
  );
  ids.portfolioRejectionRaw = portfolioReject.raw?.slice(-40);
  step('short-drama-project', { projectId: D, portfolio });
  await run(`await api.closeProject();`);
  await first.application.close();
  first = undefined;

  // ---------------- Launch 2 (restart) ----------------
  second = await launch();
  step('launch-2-restart');
  const projects = await second.run(`return api.listProjects({});`);
  assert.deepEqual(
    projects.projects.map((p) => p.name).sort(),
    ['电影运行项目', '短剧运行项目'].sort(),
  );
  leaks(projects, 'project list');
  await second.run(`return api.openProjectById({ projectId: arg });`, M);
  const rel2 = await second.run(`return api.listCharacterRelations({ projectId: arg });`, M);
  assert.equal(rel2.records[0].label, '旧识');
  const doc2 = await second.run(
    `return api.getScriptDocument({ projectId: arg.M, documentId: arg.documentId });`,
    { M, documentId: ids.documentId },
  );
  assert.equal((doc2.blocks ?? doc2.document?.blocks)[0].text, '外景 码头 夜');
  const profile2 = await second.run(
    `return api.getStoryProfile({ projectId: arg.M, storyId: arg.storyId });`,
    { M, storyId: ids.storyId },
  );
  assert.equal(profile2.theme, '迷雾中的选择');
  assert.equal(profile2.targetEpisodeCount, 12);
  const cast2 = await second.run(
    `return api.listStoryCast({ projectId: arg.M, storyId: arg.storyId });`,
    { M, storyId: ids.storyId },
  );
  assert.equal(cast2.records[0].goal, '找回失踪的哥哥');
  const titles2 = await second.run(
    `return api.listBeatTitles({ projectId: arg.M, sceneId: arg.sceneId });`,
    { M, sceneId: ids.sceneId },
  );
  assert.equal(titles2.records[0].title, '靠岸');
  const works2 = await second.run(`return api.listWorks({ projectId: arg });`, M);
  const work2 = works2.records.find((item) => item.storyId === ids.workStoryId);
  assert.equal(work2.category, 'MOVIE');
  assert.equal(work2.title, '雾港纪事 · 终稿');
  assert.equal(work2.collectionId, ids.workCollectionId);
  const lib2 = await second.run(`return api.listLibraryEntries({ libraryKey: 'SOUND' });`);
  assert.equal(lib2.records?.length ?? lib2.entries?.length, 1);
  const status2 = await second.run(
    `return api.getAiCredentialStatus({ providerId: arg });`,
    ids.providerId,
  );
  leaks(status2, 'credential status after restart');
  const tested2 = await second.run(
    `return api.testAiProvider({ providerId: arg });`,
    ids.providerId,
  );
  assert.equal(tested2.status ?? tested2.result?.status, 'CONNECTED');
  assert.deepEqual(seenAuth.at(-1), `Bearer ${SECRET}`);
  const sources = await second.run(
    `return api.listWorldMapTerrainSources({ projectId: arg.M, worldMapId: arg.map });`,
    { M, map: ids.worldMapId },
  );
  assert.equal(sources.bindings[0].pin.state, 'PINNED_CURRENT');
  // World Map interfaces from earlier milestones still answer after the restart
  const maps2 = await second.run(`return api.listWorldMaps({ projectId: arg });`, M);
  assert.equal(maps2.records.length, 1);
  const limits2 = await second.run(`return api.getWorldMapLimits({ projectId: arg });`, M);
  assert.ok(limits2 && typeof limits2 === 'object');
  await second.run(`await api.closeProject();`);
  step('restart-persistence', { pin: sources.bindings[0].pin.state });

  assert.deepEqual(errors, { pageErrors: [], consoleErrors: [], fatal: [] });
  result.status = 'PASS';
  result.ids = { ...ids, folders: readdirSync(config.parent).sort() };
  result.secretPrefix = SECRET.slice(0, 9);
} catch (error) {
  result.status = 'FAIL';
  result.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  result.errors = errors;
  result.finishedAt = new Date().toISOString();
  await first?.application.close().catch(() => undefined);
  await second?.application.close().catch(() => undefined);
  await new Promise((done) => mock.close(done));
  writeFileSync(
    resolve(artifacts, 'electron-runtime-result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify({ status: result.status, errors, error: result.error }));
}
