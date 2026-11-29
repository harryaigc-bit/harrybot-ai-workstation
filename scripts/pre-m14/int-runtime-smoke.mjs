// Pre-M14 integration acceptance — Electron smoke step 2 (Electron ABI). The BUILT app: real Main,
// Preload, sandboxed Renderer, BrowserWindow sender, SQLite, the application's STRICT path
// boundary. Only the native dialog's RESULT is injected. No AI endpoint is configured or contacted.
//   Launch 1: Movie + Short Drama projects with the same rich content (作品, outline, characters,
//             relation, library entry, Writing Desk world / events / note with an Asset, device
//             workspace state, World Map 2D place linked to the 作品, terrain bound to the Asset and
//             pinned, the Asset replaced) → ownership check between the two projects → lifecycle on
//             the Movie: export, backup, duplicate, import, mutate + restore, relocate, delete
//             safety → close.
//   Launch 2 (restart, same userData): registry and content survive; deleted projects stay gone.
// Usage: node scripts/pre-m14/int-runtime-smoke.mjs   (after int-prepare-runtime.mjs)
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const artifacts = resolve(root, '.tmp/pre-m14-integration/artifacts');
const config = JSON.parse(readFileSync(resolve(artifacts, 'runtime-config.json'), 'utf8'));
const result = { run: config.root, startedAt: new Date().toISOString(), steps: [], ids: {} };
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
  /** Main-owned picker: the dialog RESULT is injected, the Renderer receives only the grant. */
  const pick = async (purpose, path) => {
    await nextDialog({ canceled: false, filePaths: [path] });
    const picked = await run(`return api.pickProjectPath({ purpose: arg });`, purpose);
    assert.equal(picked.status, 'SELECTED', purpose);
    assert.ok(picked.grant.startsWith('hairuibo-grant:'));
    assert.ok(!JSON.stringify(picked).includes(config.root), 'the Renderer is not told the path');
    return picked.grant;
  };
  return { application, page, run, nextDialog, pick };
}

const first = await launch().catch((e) => {
  throw e;
});

/** One 作品 with an outline, characters, a relation, a library entry and the Writing Desk domain. */
async function populate(h, name, type, withAsset) {
  const { run, nextDialog } = h;
  await nextDialog({ canceled: false, filePaths: [config.parent] });
  const created = await run(
    `return api.createProjectWithDialog({ name: arg.name, type: arg.type });`,
    { name, type },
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
  const scene = (
    await run(`return api.createScene({ projectId: arg.P, sequenceId: arg.id, title: '码头' });`, {
      P,
      id: sequence.id,
    })
  ).scene.id;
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
  await run(
    `return api.createCharacterRelation({ projectId: arg.P, fromCharacterId: arg.a, toCharacterId: arg.b, label: '旧识' });`,
    { P, a: lin.id, b: zhou.id },
  );
  const top = await run(
    `return api.createLibraryCategory({ libraryKey: 'SOUND', parentId: null, name: arg });`,
    '环境音-' + name,
  );
  await run(
    `return api.createLibraryEntry({ libraryKey: 'SOUND', categoryId: arg, name: '暴雨', description: '持续的大雨', fields: { usageNotes: '用于夜戏' }, tags: [] });`,
    top.id,
  );
  const S = work.storyId;
  await run(
    `return api.createWritingWorldEntry({ projectId: arg.P, storyId: arg.S, kind: 'RULE', title: '雾中不能点灯', body: '违者会被港务局带走' });`,
    { P, S },
  );
  await run(
    `return api.createWritingEvent({ projectId: arg.P, storyId: arg.S, title: '今夜：船靠岸', timeLabel: '第一天夜' });`,
    { P, S },
  );
  let assetId = null;
  if (withAsset) {
    await nextDialog({ canceled: false, filePaths: [config.reference] });
    const imported = await run(`return api.importAsset({ projectId: arg });`, P);
    assert.equal(imported.status, 'IMPORTED');
    assetId = imported.assetId;
    const note = await run(
      `return api.createWritingNote({ projectId: arg.P, storyId: arg.S, kind: 'RESEARCH', title: '港口参考模型' });`,
      { P, S },
    );
    const attached = await run(
      `return api.attachWritingNoteAsset({ projectId: arg.P, noteId: arg.id, assetId: arg.a });`,
      { P, id: note.id, a: assetId },
    );
    assert.equal(attached.attachments.length, 1);
  }
  const state = (
    await run(
      `return api.setWritingWorkspaceState({ projectId: arg.P, storyId: arg.S, state: { tab: 'world', scroll: { world: 80 } } });`,
      { P, S },
    )
  ).state;
  return { P, S, scene, collection, lin, zhou, assetId, state };
}

/** The numbers that must match after clone / export → import / restore. */
async function snapshot(h, ctx) {
  const { run } = h;
  const { P, S } = ctx;
  const count = (value) => {
    if (Array.isArray(value)) return value.length;
    const list = Object.values(value ?? {}).find(Array.isArray);
    return list ? list.length : -1;
  };
  const works = await run(`return api.listWorks({ projectId: arg });`, P);
  const characters = await run(`return api.listCharacters({ projectId: arg });`, P);
  const relations = await run(`return api.listCharacterRelations({ projectId: arg });`, P);
  const world = await run(`return api.listWritingWorld({ projectId: arg.P, storyId: arg.S });`, {
    P,
    S,
  });
  const events = await run(`return api.listWritingEvents({ projectId: arg.P, storyId: arg.S });`, {
    P,
    S,
  });
  const notes = await run(
    `return api.listWritingNotes({ projectId: arg.P, storyId: arg.S, kind: 'RESEARCH' });`,
    { P, S },
  );
  const assets = await run(`return api.listAssets({ projectId: arg });`, P);
  const noteList = notes.records ?? notes.notes ?? [];
  return {
    works: count(works),
    characters: count(characters),
    relations: count(relations),
    world: count(world),
    events: count(events),
    notes: noteList.length,
    attachments: noteList.reduce((sum, n) => sum + (n.attachments?.length ?? 0), 0),
    assets: count(assets),
  };
}

const projectEntry = async (h, projectId) =>
  (await h.run(`return api.listRecentProjects({});`)).projects.find(
    (entry) => entry.projectId === projectId,
  );

const ids = result.ids;
try {
  step('launch-1');
  const h = first;
  const { run, pick } = h;

  // ---------------- two projects, same content ----------------
  const movie = await populate(h, '电影集成', 'MOVIE', true);
  ids.movie = movie;
  // World Map 2D on the Movie: map, place, link to the 作品, terrain bound to the Asset, pinned
  const map = await run(
    `return api.createWorldMap({ projectId: arg, name: '雾港地图' });`,
    movie.P,
  );
  const placed = await run(
    `return api.applyWorldMapEdit({ projectId: arg.P, worldMapId: arg.m, edit: { kind: 'PLACE_CREATE', place: { name: '灯塔岛', position: { x: 10, y: 20 } } } });`,
    { P: movie.P, m: map.id },
  );
  assert.equal(placed.result.entityKind, 'PLACE');
  await run(
    `return api.linkWorldMapToWork({ projectId: arg.P, worldMapId: arg.m, workId: arg.S });`,
    {
      P: movie.P,
      m: map.id,
      S: movie.S,
    },
  );
  const byWork = await run(`return api.listWorldMapsByWork({ projectId: arg.P, workId: arg.S });`, {
    P: movie.P,
    S: movie.S,
  });
  assert.ok(JSON.stringify(byWork).includes(map.id), 'the map is found through its 作品');
  await run(
    `return api.bindWorldMapTerrainSource({ projectId: arg.P, worldMapId: arg.m, assetId: arg.a });`,
    {
      P: movie.P,
      m: map.id,
      a: movie.assetId,
    },
  );
  const normalized = await run(
    `return api.normalizeWorldMapTerrain({ projectId: arg.P, worldMapId: arg.m });`,
    {
      P: movie.P,
      m: map.id,
    },
  );
  assert.equal(normalized.operation, 'NORMALIZED');
  const pinBefore = JSON.stringify(
    await run(`return api.listWorldMapTerrainSources({ projectId: arg.P, worldMapId: arg.m });`, {
      P: movie.P,
      m: map.id,
    }),
  );
  await h.nextDialog({ canceled: false, filePaths: [config.replacement] });
  const replaced = await run(`return api.replaceAsset({ projectId: arg.P, assetId: arg.a });`, {
    P: movie.P,
    a: movie.assetId,
  });
  assert.equal(replaced.status, 'REPLACED');
  const pinAfter = JSON.stringify(
    await run(`return api.listWorldMapTerrainSources({ projectId: arg.P, worldMapId: arg.m });`, {
      P: movie.P,
      m: map.id,
    }),
  );
  const pinned = JSON.parse(pinBefore);
  const stillPinned = JSON.parse(pinAfter);
  assert.equal(pinned.bindings[0].boundContentIsCurrent, true);
  assert.equal(
    stillPinned.bindings[0].boundContentIsCurrent,
    false,
    'the view reports that a newer Asset version exists',
  );
  assert.equal(
    stillPinned.currentTerrainVersionId,
    pinned.currentTerrainVersionId,
    'the pinned TerrainVersion did not move',
  );
  assert.equal(
    stillPinned.bindings[0].boundHashSha256,
    pinned.bindings[0].boundHashSha256,
    'the pinned source bytes did not change',
  );
  assert.equal(stillPinned.bindings[0].currentAssetVersion.versionNumber, 2);
  ids.map = map.id;
  step('movie-built', { map: map.id, replacedVersion: replaced.storedFile?.versionId ?? null });

  const drama = await populate(h, '短剧集成', 'SHORT_DRAMA', false);
  ids.drama = drama;
  step('drama-built');

  // ownership: nothing of the Movie is visible from the Short Drama project (and vice versa)
  await run(`await api.closeProject();`);
  await run(`return api.openProjectById({ projectId: arg });`, movie.P);
  const movieSnap = await snapshot(h, movie);
  assert.deepEqual(
    {
      works: movieSnap.works,
      characters: movieSnap.characters,
      world: movieSnap.world,
      notes: movieSnap.notes,
      assets: movieSnap.assets,
    },
    { works: 1, characters: 2, world: 1, notes: 1, assets: 1 },
  );
  ids.movieSnapshot = movieSnap;
  const foreign = await run(
    `return fail(api.listWritingWorld({ projectId: arg.D, storyId: arg.S }));`,
    { D: drama.P, S: movie.S },
  );
  assert.ok(chinese.test(foreign.payload.message), foreign.raw);
  assert.equal((await run(`return api.getCurrentProjectContext();`)).projectId, movie.P);
  step('ownership', { movie: movieSnap, foreignRefusal: foreign.payload.message });

  // ---------------- lifecycle on the Movie (open) ----------------
  const movieEntry = await projectEntry(h, movie.P);
  assert.ok(movieEntry?.projectPath);

  // export
  const exported = await run(
    `return api.exportProject({ projectRoot: arg.root, outputDir: arg.grant, appVersion: '0.0.0-test' });`,
    { root: movieEntry.projectPath, grant: await pick('EXPORT_DIR', config.exports) },
  );
  assert.ok(existsSync(exported.exportPath) && exported.size > 0);
  // backup
  const backed = await run(
    `return api.backupProject({ projectId: arg.P, projectRoot: arg.root, outputDir: arg.grant, appVersion: '0.0.0-test' });`,
    { P: movie.P, root: movieEntry.projectPath, grant: await pick('BACKUP_DIR', config.backups) },
  );
  assert.ok(existsSync(backed.backupPath) && backed.size > 0);
  step('export-backup', { exportBytes: exported.size, backupBytes: backed.size });

  // duplicate: registered, listed, own ids, same content, no copied device preference
  const dup = await run(
    `return api.duplicateProject({ sourceProjectId: arg.P, sourceProjectRoot: arg.root, newName: '电影集成-副本', targetParent: arg.grant });`,
    {
      P: movie.P,
      root: movieEntry.projectPath,
      grant: await pick('DUPLICATE_PARENT', config.copies),
    },
  );
  assert.notEqual(dup.projectId, movie.P);
  const dupEntry = await projectEntry(h, dup.projectId);
  assert.ok(dupEntry, 'the duplicate is registered and listed (G-02c)');
  ids.duplicate = dup.projectId;
  await run(`await api.closeProject();`);
  await run(`return api.openProjectById({ projectId: arg });`, dup.projectId);
  const dupStories = await run(`return api.listWorks({ projectId: arg });`, dup.projectId);
  const dupStoryId = dupStories.records[0].storyId;
  assert.ok(dupStoryId && dupStoryId !== movie.S, 'the copy has its own 作品 id');
  ids.dupStoryId = dupStoryId;
  const dupSnap = await snapshot(h, { P: dup.projectId, S: dupStoryId });
  assert.deepEqual(dupSnap, movieSnap, 'the duplicate carries the same content');
  const dupState = await run(
    `return api.getWritingWorkspaceState({ projectId: arg.P, storyId: arg.S });`,
    { P: dup.projectId, S: dupStoryId },
  );
  assert.deepEqual(dupState.state, {}, 'the device-local workspace state is not copied');
  step('duplicate', { duplicate: dup.projectId, snapshot: dupSnap });

  // import the exported archive: registered under a new id, same content
  await run(`await api.closeProject();`);
  const imported = await run(
    `return api.importProject({ archivePath: arg.archive, targetParent: arg.parent, newName: '电影集成-导入', appVersion: '0.0.0-test' });`,
    {
      archive: await pick('IMPORT_ARCHIVE', exported.exportPath),
      parent: await pick('IMPORT_PARENT', config.imports),
    },
  );
  assert.notEqual(imported.projectId, movie.P);
  assert.ok(
    await projectEntry(h, imported.projectId),
    'the imported project is registered and listed (G-02c)',
  );
  ids.imported = imported.projectId;
  await run(`return api.openProjectById({ projectId: arg });`, imported.projectId);
  const impWorks = await run(`return api.listWorks({ projectId: arg });`, imported.projectId);
  const impStoryId = impWorks.records[0].storyId;
  const impSnap = await snapshot(h, { P: imported.projectId, S: impStoryId });
  assert.deepEqual(impSnap, movieSnap, 'export → import keeps every row');
  step('import', { imported: imported.projectId, snapshot: impSnap });

  // restore: damage the Movie, restore from the backup through grants + the registered root
  await run(`await api.closeProject();`);
  await run(`return api.openProjectById({ projectId: arg });`, movie.P);
  const worldNow = await run(`return api.listWritingWorld({ projectId: arg.P, storyId: arg.S });`, {
    P: movie.P,
    S: movie.S,
  });
  const entryId = (worldNow.records ?? [])[0].id;
  await run(`return api.deleteWritingWorldEntry({ projectId: arg.P, entryId: arg.id });`, {
    P: movie.P,
    id: entryId,
  });
  assert.equal((await snapshot(h, movie)).world, 0, 'the Movie was damaged');
  await run(`await api.closeProject();`);
  const restored = await run(
    `return api.restoreProject({ archivePath: arg.archive, targetProjectRoot: arg.root, expectedProjectId: arg.P, createPreRestoreBackup: false, appVersion: '0.0.0-test' });`,
    {
      archive: await pick('RESTORE_ARCHIVE', backed.backupPath),
      root: movieEntry.projectPath,
      P: movie.P,
    },
  );
  assert.equal(restored.projectId, movie.P);
  await run(`return api.openProjectById({ projectId: arg });`, movie.P);
  assert.deepEqual(await snapshot(h, movie), movieSnap, 'restore brings every row back');
  step('restore', { world: 1 });

  // relocate the duplicate to the chosen folder; it stays registered at the new place
  // the native folder dialog can create the folder: it exists, empty, when it returns
  const relocateTarget = join(config.moved, 'relocated-copy');
  mkdirSync(relocateTarget, { recursive: true });
  const relocated = await run(
    `return api.relocateProject({ projectId: arg.P, sourceProjectRoot: arg.root, targetProjectRoot: arg.grant });`,
    {
      P: dup.projectId,
      root: dupEntry.projectPath,
      grant: await pick('RELOCATE_TARGET', relocateTarget),
    },
  ).catch((e) => ({ failed: String(e?.message ?? e) }));
  step('relocate', {
    outcome: relocated.failed ?? 'RELOCATED',
    root: relocated.projectRoot ? 'returned' : 'n/a',
  });
  ids.relocate = relocated.failed ?? 'RELOCATED';

  // delete safety: unregistered root, wrong id, raw path → refused; correct delete works
  const wrongRoot = await run(
    `return fail(api.deleteProject({ projectId: arg.P, projectRoot: arg.root }));`,
    { P: imported.projectId, root: config.exports },
  );
  assert.ok(
    ['HAIRUIBO_PROJECT_E_0028', 'HAIRUIBO_PROJECT_E_0018', 'HAIRUIBO_PROJECT_E_0019'].includes(
      wrongRoot.payload.code,
    ),
    JSON.stringify(wrongRoot.payload),
  );
  const importedEntry = await projectEntry(h, imported.projectId);
  await run(`await api.closeProject();`);
  await run(`return api.openProject({ projectId: arg.id, projectRoot: arg.root });`, {
    id: imported.projectId,
    root: importedEntry.projectPath,
  });
  const crossed = await run(
    `return fail(api.deleteProject({ projectId: arg.id, projectRoot: arg.root }));`,
    { id: imported.projectId, root: movieEntry.projectPath },
  );
  assert.ok(crossed.payload, "another project's root is refused for this project id");
  assert.ok(
    existsSync(movieEntry.projectPath),
    'the Movie folder is untouched by the refused delete',
  );
  const deleted = await run(
    `return api.deleteProject({ projectId: arg.id, projectRoot: arg.root });`,
    { id: imported.projectId, root: importedEntry.projectPath },
  );
  assert.equal(deleted.success, true);
  assert.equal(await projectEntry(h, imported.projectId), undefined);
  assert.ok(!existsSync(importedEntry.projectPath));
  ids.importedDeleted = true;
  step('delete-safety', { wrongRoot: wrongRoot.payload.message, crossed: crossed.payload.message });

  // the Short Drama project was never touched by any of it
  await run(`await api.closeProject();`);
  await run(`return api.openProjectById({ projectId: arg });`, drama.P);
  const dramaSnap = await snapshot(h, drama);
  assert.deepEqual(
    { works: dramaSnap.works, characters: dramaSnap.characters, notes: dramaSnap.notes },
    { works: 1, characters: 2, notes: 0 },
  );
  await run(`await api.closeProject();`);
  step('short-drama-intact', dramaSnap);

  await h.application.close();

  // ---------------- Launch 2: restart ----------------
  const second = await launch();
  step('launch-2-restart');
  const list = (await second.run(`return api.listProjects({});`)).projects;
  const listed = list.map((entry) => entry.projectId).sort();
  const expected = [movie.P, drama.P, dup.projectId].sort();
  assert.deepEqual(
    listed,
    expected,
    'registry after restart: Movie, Short Drama and the duplicate only',
  );
  // the relocated copy is registered at its new place, opens there and keeps its content
  const relocatedEntry = (await second.run(`return api.listRecentProjects({});`)).projects.find(
    (entry) => entry.projectId === dup.projectId,
  );
  assert.ok(
    relocatedEntry.projectPath.includes('relocated-copy'),
    'registered at the relocation target',
  );
  await second.run(`return api.openProjectById({ projectId: arg });`, dup.projectId);
  assert.deepEqual(await snapshot(second, { P: dup.projectId, S: ids.dupStoryId }), movieSnap);
  await second.run(`await api.closeProject();`);
  await second.run(`return api.openProjectById({ projectId: arg });`, movie.P);
  assert.deepEqual(await snapshot(second, movie), movieSnap);
  const kept = await second.run(
    `return api.getWritingWorkspaceState({ projectId: arg.P, storyId: arg.S });`,
    { P: movie.P, S: movie.S },
  );
  assert.deepEqual(kept.state, movie.state);
  await second.run(`await api.closeProject();`);
  await second.run(`return api.openProjectById({ projectId: arg });`, drama.P);
  assert.equal((await snapshot(second, drama)).characters, 2);
  await second.run(`await api.closeProject();`);
  step('restart-persistence', { listed: listed.length });
  await second.application.close();

  const failed = errors.pageErrors.length + errors.consoleErrors.length + errors.fatal.length;
  result.status = failed === 0 ? 'PASS' : 'FAIL';
  result.errors = errors;
  writeFileSync(resolve(artifacts, 'runtime-result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ status: result.status, errors }));
  if (failed !== 0) process.exitCode = 1;
} catch (error) {
  result.status = 'FAIL';
  result.error = String(error?.stack ?? error);
  writeFileSync(resolve(artifacts, 'runtime-result.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({
      status: 'FAIL',
      errors,
      error: String(error?.message ?? error).slice(0, 1500),
    }),
  );
  process.exitCode = 1;
  try {
    await first.application.close();
  } catch {
    /* already closed */
  }
}
