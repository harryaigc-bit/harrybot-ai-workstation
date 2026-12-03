import { CharacterService, CharacterAssetService } from '@hairuibo/character-core';
import { AssetRepository, AssetReferenceService } from '@hairuibo/asset-core';
import { LocationService } from '@hairuibo/database';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { StoryService } from '@hairuibo/story-engine';
import {
  editWorkspacePromptVersion,
  compileWorkspaceModel,
  loadDirectorCore,
  mergeBatchedDirectorPlans,
} from '@hairuibo/prompt-engine';
import {
  PortfolioProductionService,
  PortfolioPromptFillService,
  PortfolioPromptBindingService,
  PortfolioShotService,
} from '@hairuibo/portfolio-production';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { populatedState } from '../../prompt-workspace/tests/populated-state.mjs';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { createPublicNeutralFixture } from '../../prompt-engine/tests/support/neutral-planning.mjs';
const f = useWorkspaceFixture();
async function seed(category = 'MOVIE') {
  const state = await populatedState(f.draft());
  state.executionPackages = [];
  const d = state.director;
  d.resultId = randomUUID();
  const clips = d.planning.directorIR.legacy.segments,
    total = clips.reduce((n, c) => n + c.durationSeconds, 0),
    shots = clips.flatMap((c) => c.shots);
  const p = new PortfolioProductionService(f.db);
  let saved = p.createWork(f.projectId, 0, category, '填充验证');
  const workId = saved.state.works[0].id;
  saved = p.createDivision(f.projectId, saved.revision, workId, '第一幕');
  let sceneId = saved.state.divisions[0].id;
  if (category === 'MOVIE') {
    const stories = new StoryService(f.db),
      actId = sceneId;
    const sequence = stories.createSequence({ projectId: f.projectId, actId, title: '序列' });
    const scene = stories.createScene({
      projectId: f.projectId,
      sequenceId: sequence.id,
      title: '第一场',
    });
    saved = p.mutate(f.projectId, saved.revision, (state) =>
      state.divisions.push({
        id: scene.id,
        projectId: f.projectId,
        workId,
        kind: 'SCENE',
        parentActId: actId,
      }),
    );
    sceneId = scene.id;
  }
  saved = p.createSegment(f.projectId, saved.revision, sceneId, total);
  const target = saved.state.segments[0];
  for (let n = 0; n < shots.length; n++)
    saved = p.createSegment(f.projectId, saved.revision, sceneId, total);
  const ids = [];
  for (const shot of shots) {
    const result = await compileWorkspaceModel({
      director: d,
      selection: d.context.configuration,
      createdAt: new Date().toISOString(),
      history: state.history,
      shotId: shot.id,
    });
    state.history = result.history;
    ids.push(result.version.id);
  }
  d.portfolioFill = {
    workId,
    actOrEpisodeId: sceneId,
    targets: [
      {
        segmentId: target.id,
        sourceRevision: target.sourceRevision,
        durationSeconds: total,
        startSeconds: 0,
        coreSegmentIds: clips.map((c) => c.id),
      },
    ],
  };
  state.history.needsRegeneration = true;
  state.selection.storyId = workId;
  state.selection.sceneId = sceneId;
  const prompts = new PromptWorkspaceRepository(f.db);
  await prompts.save(f.projectId, state, 0);
  return {
    state,
    p,
    saved,
    target,
    workId,
    sceneId,
    ids,
    shots,
    service: new PortfolioPromptFillService(f.db),
  };
}

test('each planned clip group occupies its targeted slot without node or duration changes, with idempotent saves', async () => {
  const s = await seed(),
    before = structuredClone(s.saved.state);
  const saved = await s.service.fill(
    f.projectId,
    s.saved.revision,
    s.workId,
    s.sceneId,
    s.state.director.resultId,
    s.ids,
  );
  assert.equal(saved.state.shots.length, s.shots.length);
  assert.equal(saved.state.promptBindings.length, s.ids.length);
  assert.equal(
    new Set(saved.state.shots.map((x) => x.segmentId)).size,
    s.state.director.portfolioFill.targets.length,
  );
  assert.deepEqual(saved.state.nodes, before.nodes);
  assert.deepEqual(
    saved.state.segments.map(({ adoptedPromptBindingId, linkedAssetIds, ...x }) => x),
    before.segments.map(({ linkedAssetIds, ...x }) => x),
  );
  const again = await s.service.fill(
    f.projectId,
    saved.revision,
    s.workId,
    s.sceneId,
    s.state.director.resultId,
    s.ids,
  );
  assert.equal(again.revision, saved.revision);
});
test('backfilling a planned slot preserves its manual shot', async () => {
  const s = await seed();
  s.saved = new PortfolioShotService(f.db).create(
    f.projectId,
    s.saved.revision,
    s.target.id,
    '手工镜头',
  );
  const saved = await s.service.fill(
    f.projectId,
    s.saved.revision,
    s.workId,
    s.sceneId,
    s.state.director.resultId,
    s.ids,
  );
  assert(saved.state.shots.some((shot) =>
    shot.segmentId === s.target.id && shot.label === '手工镜头' && shot.state === 'ACTIVE',
  ));
  assert(saved.state.promptBindings.length > 0);
});
test('missing versions and a foreign scene refuse atomically even if the timeline has manual shots', async () => {
  const s = await seed();
  for (const segment of s.saved.state.segments)
    s.saved = new PortfolioShotService(f.db).create(
      f.projectId,
      s.saved.revision,
      segment.id,
      '手工镜头',
    );
  const before = JSON.stringify(s.saved);
  for (const [unit, ids] of [
    [s.sceneId, []],
    [randomUUID(), s.ids],
  ])
    await assert.rejects(() =>
      s.service.fill(f.projectId, s.saved.revision, s.workId, unit, s.state.director.resultId, ids),
    );
  assert.equal(JSON.stringify(s.p.repository.load(f.projectId)), before);
});
test('an explicit episode destination remains independent of the source script scene', async () => {
  const s = await seed('SHORT_DRAMA');
  s.state.input = { kind: 'SCRIPT', portfolioUnit: { id: s.sceneId, kind: 'EPISODE' } };
  s.state.selection.sceneId = randomUUID();
  const repository = new PromptWorkspaceRepository(f.db),
    old = await repository.load(f.projectId);
  await repository.save(f.projectId, s.state, old.revision);
  const saved = await s.service.fill(
    f.projectId,
    s.saved.revision,
    s.workId,
    s.sceneId,
    s.state.director.resultId,
    s.ids,
  );
  assert.equal(saved.state.promptBindings.length, s.ids.length);
});
test('old results without generation-time segment bindings save without planning', async () => {
  const s = await seed();
  delete s.state.director.portfolioFill;
  delete s.state.selection.sceneId;
  const repository = new PromptWorkspaceRepository(f.db),
    old = await repository.load(f.projectId);
  await repository.save(f.projectId, s.state, old.revision);
  const saved = await s.service.fill(
    f.projectId,
    s.saved.revision,
    s.workId,
    s.sceneId,
    s.state.director.resultId,
    s.ids,
  );
  assert.equal(saved.state.promptBindings.length, s.ids.length);
  const preserved = new Set(saved.state.segments.map((segment) => segment.id));
  assert(s.saved.state.segments.every((segment) => preserved.has(segment.id)));
});

async function savedWithoutCast() {
  const s = await seed();
  const ids = [];
  for (const [index, id] of s.ids.entries()) {
    s.state.history = await editWorkspacePromptVersion(
      s.state.history,
      id,
      s.ids.length > 1 && index === s.ids.length - 1
        ? '空镜：雨落在站台。'
        : '小岚收好手机，安静等待。',
      new Date().toISOString(),
    );
    ids.push(s.state.history.core.versions.at(-1).id);
  }
  s.ids = ids;
  const repository = new PromptWorkspaceRepository(f.db),
    old = await repository.load(f.projectId);
  await repository.save(f.projectId, s.state, old.revision);
  s.saved = await s.service.fill(
    f.projectId,
    s.saved.revision,
    s.workId,
    s.sceneId,
    s.state.director.resultId,
    s.ids,
  );
  assert.equal(s.saved.state.characterBindings.length, 0);
  const characters = new CharacterService(f.db),
    collection = characters.ensureDefaultCollection(f.projectId);
  s.character = characters.createCharacter({
    projectId: f.projectId,
    collectionId: collection.id,
    name: '林岚',
    aliases: '小岚',
  }).character;
  return s;
}
test('fills role profiles and portrait snapshots into already-saved prompts without duplicating shots or rewriting prompts', async () => {
  const s = await savedWithoutCast(),
    before = structuredClone(s.saved.state);
  const result = await s.service.fill(
    f.projectId,
    s.saved.revision,
    s.workId,
    s.sceneId,
    s.state.director.resultId,
    s.ids,
  );
  assert(result.state.characterBindings.length > 0);
  assert(
    result.state.characterBindings.every(
      (binding) => binding.characterId === s.character.id && binding.workCharacterSnapshotId,
    ),
  );
  assert.deepEqual(result.state.shots, before.shots);
  assert.deepEqual(result.state.promptBindings, before.promptBindings);
  assert.deepEqual(result.state.nodes, before.nodes);
  assert.deepEqual(result.state.segments, before.segments);
  const again = await s.service.fill(
    f.projectId,
    result.revision,
    s.workId,
    s.sceneId,
    s.state.director.resultId,
    s.ids,
  );
  assert.equal(again.revision, result.revision);
});
test('role snapshot capture and prompt publication roll back together when the final session witness rejects', async () => {
  const s = await savedWithoutCast();
  let checks = 0;
  await assert.rejects(() =>
    new PortfolioPromptFillService(f.db, () => {
      if (++checks === 2) throw Error('session changed');
    }).fill(f.projectId, s.saved.revision, s.workId, s.sceneId, s.state.director.resultId, s.ids),
  );
  assert.deepEqual(s.p.repository.load(f.projectId), s.saved);
  assert.equal(f.db.prepare('SELECT count(*) as n FROM t_portfolio_character_snapshot').get().n, 0);
});

test('incremental multi-batch fill preserves Batch 1 segments in place while filling Batch 2 without conflicts or duplicates', async () => {
  const core = await loadDirectorCore();
  const fixOne = await createPublicNeutralFixture('t2v', f.projectId);
  const fixTwo = await createPublicNeutralFixture('t2v', f.projectId);
  const b1Clips = fixOne.director.planning.directorIR.legacy.segments;
  const b2Clips = fixTwo.director.planning.directorIR.legacy.segments;
  const b1Dur = b1Clips.reduce((sum, item) => sum + item.durationSeconds, 0);
  const b2Dur = b2Clips.reduce((sum, item) => sum + item.durationSeconds, 0);
  const fullCoreContext = {
    ...fixOne.director.context.coreContext,
    targetDuration: b1Dur + b2Dur,
  };
  const fullContext = {
    ...fixOne.director.context,
    sourceFingerprint: core.createContextFingerprint(fullCoreContext),
    coreContext: fullCoreContext,
  };

  const p = new PortfolioProductionService(f.db);
  let saved = p.createWork(f.projectId, 0, 'MOVIE', '分批实时入库验证');
  const workId = saved.state.works[0].id;
  saved = p.createDivision(f.projectId, saved.revision, workId, '第一幕');
  const actId = saved.state.divisions[0].id;
  const stories = new StoryService(f.db);
  const sequence = stories.createSequence({ projectId: f.projectId, actId, title: '序列' });
  const scene = stories.createScene({ projectId: f.projectId, sequenceId: sequence.id, title: '第一场' });
  saved = p.mutate(f.projectId, saved.revision, (state) =>
    state.divisions.push({
      id: scene.id,
      projectId: f.projectId,
      workId,
      kind: 'SCENE',
      parentActId: actId,
    }),
  );
  const sceneId = scene.id;
  saved = p.createSegment(f.projectId, saved.revision, sceneId, b1Dur);
  const seg1 = saved.state.segments[0];
  saved = p.createSegment(f.projectId, saved.revision, sceneId, b2Dur);
  const seg2 = saved.state.segments[1];

  const runResultId = randomUUID();
  const promptsRepo = new PromptWorkspaceRepository(f.db);
  const fillService = new PortfolioPromptFillService(f.db);
  let wsState = {
    ...f.draft(),
    configuration: fullContext.configuration,
    selection: { characters: [], assets: [], storyId: workId, sceneId },
    input: { kind: 'SCRIPT', portfolioUnit: { id: sceneId, kind: 'SCENE' } },
    context: fullContext,
  };

  // Batch 1 arrives: merge [b1], compile b1 shots, persist workspace, fillPortfolio (seg1 only)
  const m1 = await mergeBatchedDirectorPlans([fixOne.director.planning], fullContext, {
    forceBatchNumbering: true,
  });
  const m1Clips = m1.planning.directorIR.legacy.segments;
  const b1PlannedSegments = [
    {
      durationSeconds: b1Dur,
      startSeconds: 0,
      coreSegmentIds: m1Clips.map((c) => c.id),
    },
  ];
  const b1PortfolioFill = {
    workId,
    actOrEpisodeId: sceneId,
    targets: [
      {
        segmentId: seg1.id,
        sourceRevision: seg1.sourceRevision,
        durationSeconds: b1Dur,
        startSeconds: 0,
        coreSegmentIds: m1Clips.map((c) => c.id),
      },
    ],
  };
  wsState.director = {
    resultId: runResultId,
    planning: m1.planning,
    sourceFingerprint: fullContext.sourceFingerprint,
    context: fullContext,
    generationPlanning: m1.generationPlanning,
    plannedSegments: b1PlannedSegments,
    portfolioFill: b1PortfolioFill,
  };
  const b1VersionIds = [];
  for (const shot of m1Clips.flatMap((c) => c.shots)) {
    const compiled = await compileWorkspaceModel({
      director: wsState.director,
      selection: wsState.configuration,
      createdAt: new Date().toISOString(),
      history: wsState.history,
      shotId: shot.id,
    });
    const orig = compiled.history.origins[compiled.version.id];
    compiled.history.origins[compiled.version.id] = {
      ...orig,
      plannedSegments: structuredClone(b1PlannedSegments),
      portfolioFill: structuredClone(b1PortfolioFill),
    };
    wsState.history = compiled.history;
    b1VersionIds.push(compiled.version.id);
  }
  const wsSaved1 = await promptsRepo.save(f.projectId, wsState, 0);
  const ppSaved1 = await fillService.fill(
    f.projectId,
    saved.revision,
    workId,
    sceneId,
    runResultId,
    b1VersionIds,
    'update-existing',
  );
  assert.ok(ppSaved1.state.segments.find((s) => s.id === seg1.id)?.adoptedPromptBindingId);
  assert.equal(ppSaved1.state.segments.find((s) => s.id === seg2.id)?.adoptedPromptBindingId, undefined);

  // Batch 2 arrives: merge [b1, b2], compile only new shots, persist workspace (immutable origins intact), fill seg1+seg2
  const m2 = await mergeBatchedDirectorPlans(
    [fixOne.director.planning, fixTwo.director.planning],
    fullContext,
    { forceBatchNumbering: true },
  );
  const m2Clips = m2.planning.directorIR.legacy.segments;
  const b2NewClips = m2Clips.slice(m1Clips.length);
  const b2PlannedSegments = [
    ...b1PlannedSegments,
    {
      durationSeconds: b2Dur,
      startSeconds: b1Dur,
      coreSegmentIds: b2NewClips.map((c) => c.id),
    },
  ];
  const b2PortfolioFill = {
    workId,
    actOrEpisodeId: sceneId,
    targets: [
      ...b1PortfolioFill.targets,
      {
        segmentId: seg2.id,
        sourceRevision: seg2.sourceRevision,
        durationSeconds: b2Dur,
        startSeconds: b1Dur,
        coreSegmentIds: b2NewClips.map((c) => c.id),
      },
    ],
  };
  wsState.director = {
    resultId: runResultId,
    planning: m2.planning,
    sourceFingerprint: fullContext.sourceFingerprint,
    context: fullContext,
    generationPlanning: m2.generationPlanning,
    plannedSegments: b2PlannedSegments,
    portfolioFill: b2PortfolioFill,
  };
  const b2VersionIds = [];
  for (const shot of b2NewClips.flatMap((c) => c.shots)) {
    const compiled = await compileWorkspaceModel({
      director: wsState.director,
      selection: wsState.configuration,
      createdAt: new Date().toISOString(),
      history: wsState.history,
      shotId: shot.id,
    });
    const orig = compiled.history.origins[compiled.version.id];
    compiled.history.origins[compiled.version.id] = {
      ...orig,
      plannedSegments: structuredClone(b2PlannedSegments),
      portfolioFill: structuredClone(b2PortfolioFill),
    };
    wsState.history = compiled.history;
    b2VersionIds.push(compiled.version.id);
  }
  await promptsRepo.save(f.projectId, wsState, wsSaved1.revision);
  const ppSaved2 = await fillService.fill(
    f.projectId,
    ppSaved1.revision,
    workId,
    sceneId,
    runResultId,
    [...b1VersionIds, ...b2VersionIds],
    'update-existing',
  );
  const finalSeg1 = ppSaved2.state.segments.find((s) => s.id === seg1.id);
  const finalSeg2 = ppSaved2.state.segments.find((s) => s.id === seg2.id);
  assert.ok(finalSeg1?.adoptedPromptBindingId);
  assert.ok(finalSeg2?.adoptedPromptBindingId);
  assert.equal(ppSaved2.state.promptBindings.length, b1VersionIds.length + b2VersionIds.length);
  assert.equal(ppSaved2.state.shots.length, b1VersionIds.length + b2VersionIds.length);
});

test('non-focus NATURAL_LANGUAGE fill-prompts and single-segment syncSceneAssets align characters, locations, props/costumes, and reference images', async () => {
  const state = await populatedState(f.draft());
  state.executionPackages = [];
  const d = state.director;
  d.resultId = randomUUID();
  const clips = d.planning.directorIR.legacy.segments;
  const total = clips.reduce((n, c) => n + c.durationSeconds, 0);
  const shots = clips.flatMap((c) => c.shots);

  const p = new PortfolioProductionService(f.db);
  let saved = p.createWork(f.projectId, 0, 'MOVIE', '文字创作素材对齐');
  const workId = saved.state.works[0].id;
  saved = p.createDivision(f.projectId, saved.revision, workId, '第一幕');
  const actId = saved.state.divisions[0].id;
  const stories = new StoryService(f.db);
  const seq = stories.createSequence({ projectId: f.projectId, actId, title: '序列' });
  const scene = stories.createScene({ projectId: f.projectId, sequenceId: seq.id, title: '第二场' });
  saved = p.mutate(f.projectId, saved.revision, (st) =>
    st.divisions.push({
      id: scene.id,
      projectId: f.projectId,
      workId,
      kind: 'SCENE',
      parentActId: actId,
    }),
  );
  const sceneId = scene.id;
  saved = p.createSegment(f.projectId, saved.revision, sceneId, total);
  const seg1 = saved.state.segments[0];
  saved = p.createSegment(f.projectId, saved.revision, sceneId, total);
  const seg2 = saved.state.segments[1];

  const assetsRepo = new AssetRepository(f.db);
  const refs = new AssetReferenceService(f.db);
  const createImg = (name, hashChar) =>
    assetsRepo.create({
      projectId: f.projectId,
      type: 'IMAGE',
      name,
      mimeType: 'image/png',
      storagePath: `assets/${name}.png`,
      sizeBytes: 12,
      hashSha256: hashChar.repeat(64),
    });

  const turnaroundAsset = createImg('林澈四视图', '1');
  const portraitAsset = createImg('林澈特写', '2');
  const locAsset = createImg('旧码头全景', '3');
  const propAsset = createImg('青铜古剑图', '4');
  const costumeAsset = createImg('黑色风衣图', '5');
  const looseRefAsset = createImg('光影参考图', '6');

  const characters = new CharacterService(f.db);
  const col = characters.ensureDefaultCollection(f.projectId);
  const hero = characters.createCharacter({
    projectId: f.projectId,
    collectionId: col.id,
    name: '林澈',
  });
  const charAssets = new CharacterAssetService(f.db, refs);
  charAssets.bindAssetToState(f.projectId, turnaroundAsset.id, hero.defaultState.id, 'TURNAROUND');

  const location = new LocationService(f.db).createLocation({
    projectId: f.projectId,
    name: '旧码头',
    description: '雾夜港口',
    dimensions: { width: 10, depth: 10, height: 4 },
  });
  refs.attach(f.projectId, locAsset.id, 'DATABASE', 'LOCATION', location.id, 'COVER');

  f.db
    .prepare(
      `INSERT INTO t_work_entry (id, project_id, work_id, library_key, category_path, name, description, fields_json, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run('we-prop-align', f.projectId, workId, 'PROP', '/道具', '青铜古剑', '', '{}', '[]', '2026-01-01', '2026-01-01');
  f.db
    .prepare(
      `INSERT INTO t_work_entry (id, project_id, work_id, library_key, category_path, name, description, fields_json, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run('we-costume-align', f.projectId, workId, 'COSTUME', '/服装', '黑色风衣', '', '{}', '[]', '2026-01-01', '2026-01-01');
  refs.attach(f.projectId, propAsset.id, 'WORK_LIBRARY', 'WORK_ENTRY', 'we-prop-align', 'COVER');
  refs.attach(f.projectId, costumeAsset.id, 'WORK_LIBRARY', 'WORK_ENTRY', 'we-costume-align', 'COVER');

  const ids = [];
  for (const shot of shots) {
    const compiled = await compileWorkspaceModel({
      director: d,
      selection: d.context.configuration,
      createdAt: new Date().toISOString(),
      history: state.history,
      shotId: shot.id,
    });
    // Rewrite compiled prompt text to English without Chinese entity names to test brief/selection alignment.
    state.history = await editWorkspacePromptVersion(
      compiled.history,
      compiled.version.id,
      'A lone figure stands at the misty pier holding an ancient sword.',
      new Date().toISOString(),
    );
    ids.push(state.history.core.versions.at(-1).id);
  }

  state.input = {
    kind: 'NATURAL_LANGUAGE',
    text: '夜雨码头，@林澈 身穿 @黑色风衣 手持 @青铜古剑 现身。',
  };
  // Deliberately omit storyId (non-Focus NATURAL_LANGUAGE mode).
  state.selection = {
    characters: [{ characterId: hero.character.id }],
    assets: [portraitAsset.id, looseRefAsset.id],
    locationId: location.id,
  };
  state.assetSelections = [
    { id: portraitAsset.id, owner: 'asset', subjectBindings: [hero.character.id] },
    { id: looseRefAsset.id, owner: 'asset' },
  ];
  d.portfolioFill = {
    workId,
    actOrEpisodeId: sceneId,
    targets: [
      {
        segmentId: seg1.id,
        sourceRevision: seg1.sourceRevision,
        durationSeconds: total,
        startSeconds: 0,
        coreSegmentIds: clips.map((c) => c.id),
      },
    ],
  };

  const prompts = new PromptWorkspaceRepository(f.db);
  await prompts.save(f.projectId, state, 0);

  // 1) fill-prompts in non-Focus mode (no selection.storyId) aligns all referenced entities onto seg1.
  saved = await new PortfolioPromptFillService(f.db).fill(
    f.projectId,
    saved.revision,
    workId,
    sceneId,
    d.resultId,
    ids,
  );
  const updatedSeg1 = saved.state.segments.find((s) => s.id === seg1.id);
  assert.ok(updatedSeg1);
  assert.ok(updatedSeg1.linkedAssetIds?.includes(turnaroundAsset.id));
  assert.ok(updatedSeg1.linkedAssetIds?.includes(locAsset.id));
  assert.ok(updatedSeg1.linkedAssetIds?.includes(propAsset.id));
  assert.ok(updatedSeg1.linkedAssetIds?.includes(costumeAsset.id));
  assert.ok(updatedSeg1.linkedAssetIds?.includes(looseRefAsset.id));
  const seg1Char = saved.state.characterBindings.find(
    (b) => b.segmentId === seg1.id && b.characterId === hero.character.id && b.state !== 'ARCHIVED',
  );
  assert.ok(seg1Char);
  assert.ok(seg1Char.selectedAssetIds.includes(portraitAsset.id));

  // 2) Single-segment bind-prompt into seg2 + targeted syncSceneAssets(..., seg2.id) aligns seg2 cleanly.
  saved = await new PortfolioPromptBindingService(f.db).bind(
    f.projectId,
    saved.revision,
    seg2.id,
    ids[0],
    { adopt: true },
  );
  saved = await p.syncSceneAssets(f.projectId, saved.revision, workId, sceneId, seg2.id);
  const updatedSeg2 = saved.state.segments.find((s) => s.id === seg2.id);
  assert.ok(updatedSeg2);
  assert.ok(updatedSeg2.linkedAssetIds?.includes(turnaroundAsset.id));
  assert.ok(updatedSeg2.linkedAssetIds?.includes(locAsset.id));
  assert.ok(updatedSeg2.linkedAssetIds?.includes(propAsset.id));
  assert.ok(updatedSeg2.linkedAssetIds?.includes(costumeAsset.id));
  assert.ok(updatedSeg2.linkedAssetIds?.includes(looseRefAsset.id));
  const seg2Char = saved.state.characterBindings.find(
    (b) => b.segmentId === seg2.id && b.characterId === hero.character.id && b.state !== 'ARCHIVED',
  );
  assert.ok(seg2Char);
  assert.ok(seg2Char.selectedAssetIds.includes(portraitAsset.id));
});
