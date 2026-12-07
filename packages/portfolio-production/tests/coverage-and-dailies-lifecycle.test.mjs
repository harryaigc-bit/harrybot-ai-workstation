import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  DailiesTakeRepository,
  SceneDpLockRepository,
} from '@hairuibo/database';
import { AssetCloneContributor, AssetRepository } from '@hairuibo/asset-core';
import { CharacterCloneContributor, CharacterService } from '@hairuibo/character-core';
import {
  ProjectDuplicateService,
  remapOwnedProjectEntities,
} from '@hairuibo/project-core';
import { StoryCloneContributor, StoryService } from '@hairuibo/story-engine';
import {
  PortfolioCoverageService,
  PortfolioProductionLifecycleContributor,
  PortfolioProductionRepository,
  PortfolioProductionService,
  PortfolioShotService,
  PortfolioStructureSync,
} from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedPromptPortfolio } from './production-prompt-fixture.mjs';

const fixture = useWorkspaceFixture();

function seedLocationAndBlocking(db, projectId) {
  const now = '2026-12-06T00:00:00.000Z';
  const locId = randomUUID();
  const presetId = randomUUID();
  const camSetupId = randomUUID();
  db.prepare(
    'INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(locId, projectId, '雨夜码头', 'SCENE', 'OUTDOOR', '', now, now);
  db.prepare(
    'INSERT INTO t_blocking_preset (id, project_id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(presetId, projectId, locId, '码头对峙调度', now, now);
  db.prepare(
    'INSERT INTO t_blocking_camera_setup (id, preset_id, camera_slot, shot_size, lens_ref, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(camSetupId, presetId, 'CAM_A_MASTER', 'WIDE', '35mm', 0);
  return { locId, presetId, camSetupId };
}

function seedVideoAsset(db, root, projectId, suffix = '1') {
  const bytes = Buffer.from(`fake-mp4-take-${suffix}`);
  mkdirSync(join(root, 'assets'), { recursive: true });
  const storagePath = `assets/take_${suffix}.mp4`;
  writeFileSync(join(root, storagePath), bytes);
  const asset = new AssetRepository(db).create({
    projectId,
    type: 'VIDEO',
    name: `take_${suffix}.mp4`,
    mimeType: 'video/mp4',
    storagePath,
    sizeBytes: bytes.length,
    hashSha256: createHash('sha256').update(bytes).digest('hex'),
  });
  return asset.id;
}

test('Coverage mode rejects SHORT_DRAMA and applyCoverageSheet snapshots before replacing setups', () => {
  const production = new PortfolioProductionService(fixture.db);
  const coverage = new PortfolioCoverageService(fixture.db);
  const shotService = new PortfolioShotService(fixture.db);

  let drama = production.createWork(fixture.projectId, 0, 'SHORT_DRAMA', '短剧测试');
  drama = production.createDivision(fixture.projectId, drama.revision, drama.state.works[0].id, '第1集');
  drama = production.createSegment(fixture.projectId, drama.revision, drama.state.divisions[0].id, 10);

  assert.throws(() =>
    coverage.setSegmentProductionMode(
      fixture.projectId,
      drama.revision,
      drama.state.segments[0].id,
      'COVERAGE',
    ),
  );

  let movie = production.createWork(fixture.projectId, drama.revision, 'MOVIE', '电影实拍');
  const movieWorkId = movie.state.works[1].id;
  movie = production.createDivision(fixture.projectId, movie.revision, movieWorkId, '第一幕');
  const movieActId = movie.state.divisions[1].id;

  const stories = new StoryService(fixture.db);
  const seq = stories.createSequence({ projectId: fixture.projectId, actId: movieActId, title: 'S1' });
  const scene = stories.createScene({ projectId: fixture.projectId, sequenceId: seq.id, title: 'SC1' });
  const beat = stories.createBeat({
    projectId: fixture.projectId,
    sceneId: scene.id,
    beatType: 'DIALOGUE',
    content: '林夏压低声音问出暗号。',
  });
  movie = new PortfolioStructureSync(fixture.db).reconcile(fixture.projectId);
  const movieSceneDivId = scene.id;
  movie = production.createSegment(fixture.projectId, movie.revision, movieSceneDivId, 12);
  const charService = new CharacterService(fixture.db);
  const collection = charService.ensureDefaultCollection(fixture.projectId);
  const char = charService.createCharacter({
    projectId: fixture.projectId,
    collectionId: collection.id,
    name: '林夏',
  });
  const { camSetupId } = seedLocationAndBlocking(fixture.db, fixture.projectId);

  const applied = coverage.applyCoverageSheet(
    fixture.projectId,
    movie.revision,
    movieWorkId,
    movieSceneDivId,
    {
      beats: [
        {
          sourceBeatId: beat.id,
          durationSeconds: 10,
          plannedCharacters: ['林夏'],
          setups: [
            {
              label: 'Master 全景',
              coverageRole: 'MASTER',
              cameraSlot: 'CAM_A',
              blockingCameraSetupId: camSetupId,
              lensMm: 35,
              axisSide: 'LEFT',
              coverageStartOffsetSec: 0,
              coverageDurationSec: 10,
            },
            {
              label: '林夏特写',
              coverageRole: 'CU',
              cameraSlot: 'CAM_B',
              lensMm: 85,
              axisSide: 'LEFT',
              targetCharacterIds: [char.character.id],
              coverageStartOffsetSec: 2,
              coverageDurationSec: 6,
            },
          ],
        },
      ],
    },
  );

  const movieSegments = applied.state.segments.filter(
    (s) => s.workId === movieWorkId && s.state === 'ACTIVE',
  );
  assert.equal(movieSegments.length, 1);
  assert.equal(movieSegments[0].productionMode, 'COVERAGE');
  assert.equal(movieSegments[0].sourceBeatId, beat.id);
  assert.ok((applied.state.sceneSnapshots?.length ?? 0) >= 1);

  const setups = applied.state.shots.filter(
    (sh) => sh.segmentId === movieSegments[0].id && sh.state === 'ACTIVE',
  );
  assert.equal(setups.length, 2);
  assert.equal(setups[0].coverageRole, 'MASTER');
  assert.equal(setups[1].lensMm, 85);
  assert.deepEqual(setups[1].targetCharacterIds, [char.character.id]);

  // Edit setup validates cross-project characters and stamps updated lens
  const edited = shotService.edit(
    fixture.projectId,
    applied.revision,
    movieSegments[0].id,
    setups[1].shotId,
    { lensMm: 50, axisSide: 'RIGHT' },
  );
  const updatedShot = edited.state.shots.find((sh) => sh.shotId === setups[1].shotId);
  assert.equal(updatedShot.lensMm, 50);
  assert.equal(updatedShot.axisSide, 'RIGHT');

  const otherCharService = new CharacterService(fixture.db);
  const otherCollection = otherCharService.ensureDefaultCollection(fixture.otherId);
  const foreignChar = otherCharService.createCharacter({
    projectId: fixture.otherId,
    collectionId: otherCollection.id,
    name: '外部人物',
  });
  assert.throws(() =>
    shotService.edit(fixture.projectId, edited.revision, movieSegments[0].id, setups[1].shotId, {
      targetCharacterIds: [foreignChar.character.id],
    }),
  );
});

test('[FIX-4] adoptShotPromptsBatch commits multiple setup prompts in a single revision with setupSpecHash', async () => {
  const { saved, versions } = await seedPromptPortfolio(fixture);
  const coverage = new PortfolioCoverageService(fixture.db);
  const workId = saved.state.works[0].id;
  const actId = saved.state.divisions[0].id;
  const stories = new StoryService(fixture.db);
  const seq = stories.createSequence({ projectId: fixture.projectId, actId, title: 'S1' });
  const scene = stories.createScene({ projectId: fixture.projectId, sequenceId: seq.id, title: 'SC1' });
  const reconciled = new PortfolioStructureSync(fixture.db).reconcile(fixture.projectId);
  const divisionId = scene.id;

  const applied = coverage.applyCoverageSheet(fixture.projectId, reconciled.revision, workId, divisionId, {
    beats: [
      {
        durationSeconds: 10,
        setups: [
          {
            label: 'Master',
            coverageRole: 'MASTER',
            lensMm: 35,
            axisSide: 'LEFT',
            coverageStartOffsetSec: 0,
            coverageDurationSec: 10,
          },
          {
            label: 'CU',
            coverageRole: 'CU',
            lensMm: 85,
            axisSide: 'LEFT',
            coverageStartOffsetSec: 3,
            coverageDurationSec: 5,
          },
        ],
      },
    ],
  });

  const appliedSeg = applied.state.segments.find(
    (s) => s.actOrEpisodeId === divisionId && s.state === 'ACTIVE',
  );
  const activeShots = applied.state.shots.filter(
    (sh) => sh.segmentId === appliedSeg.id && sh.state === 'ACTIVE',
  );
  assert.ok(versions.length >= 1);

  const batched = await coverage.adoptShotPromptsBatch(fixture.projectId, applied.revision, [
    { segmentId: appliedSeg.id, shotId: activeShots[0].shotId, promptVersionId: versions[0].id },
    {
      segmentId: appliedSeg.id,
      shotId: activeShots[1].shotId,
      promptVersionId: versions[versions.length > 1 ? 1 : 0].id,
    },
  ]);

  assert.equal(batched.revision, applied.revision + 1);
  const adoptedShots = batched.state.shots.filter(
    (sh) => sh.segmentId === appliedSeg.id && sh.state === 'ACTIVE',
  );
  assert.ok(adoptedShots.every((sh) => Boolean(sh.adoptedShotPromptBindingId)));
  assert.equal(batched.state.shotPromptBindings.length, 2);
  assert.ok(batched.state.shotPromptBindings.every((b) => /^[a-f0-9]{64}$/.test(b.setupSpecHash ?? '')));
});

test('Project clone remaps t_scene_dp_lock, t_dailies_take, sourceBeatId, and setup foreign refs with empty PRAGMA foreign_key_check', async () => {
  fixture.db.prepare('DELETE FROM t_project WHERE id = ?').run(fixture.otherId);
  const production = new PortfolioProductionService(fixture.db);
  const coverage = new PortfolioCoverageService(fixture.db);
  const stories = new StoryService(fixture.db);

  let movie = production.createWork(fixture.projectId, 0, 'MOVIE', '克隆测试片');
  const workId = movie.state.works[0].id;
  movie = production.createDivision(fixture.projectId, movie.revision, workId, '第一幕');
  const actId = movie.state.divisions[0].id;
  const seq = stories.createSequence({ projectId: fixture.projectId, actId, title: '第一场次序列' });
  const scene = stories.createScene({ projectId: fixture.projectId, sequenceId: seq.id, title: '第1场 仓库' });
  const beat = stories.createBeat({
    projectId: fixture.projectId,
    sceneId: scene.id,
    beatType: 'ACTION',
    content: '推门进入仓库。',
  });
  movie = new PortfolioStructureSync(fixture.db).reconcile(fixture.projectId);
  const charService = new CharacterService(fixture.db);
  const collection = charService.ensureDefaultCollection(fixture.projectId);
  const char = charService.createCharacter({
    projectId: fixture.projectId,
    collectionId: collection.id,
    name: '陈默',
  });
  const { presetId, camSetupId } = seedLocationAndBlocking(fixture.db, fixture.projectId);
  const assetId = seedVideoAsset(fixture.db, fixture.root, fixture.projectId, 'clone');

  // Seed Scene division + coverage + DP Lock + Dailies Take
  movie = coverage.applyCoverageSheet(fixture.projectId, movie.revision, workId, scene.id, {
    beats: [
      {
        sourceBeatId: beat.id,
        durationSeconds: 8,
        setups: [
          {
            label: 'Master',
            coverageRole: 'MASTER',
            blockingCameraSetupId: camSetupId,
            lensMm: 35,
            axisSide: 'LEFT',
            targetCharacterIds: [char.character.id],
            coverageStartOffsetSec: 0,
            coverageDurationSec: 8,
          },
        ],
      },
    ],
  });

  const activeSeg = movie.state.segments.find((s) => s.state === 'ACTIVE');
  const activeShot = movie.state.shots.find((sh) => sh.segmentId === activeSeg.id && sh.state === 'ACTIVE');

  new SceneDpLockRepository(fixture.db).upsert({
    projectId: fixture.projectId,
    sceneId: scene.id,
    keyLightDirection: 'TOP_SOFT',
    colorTempKelvin: 4800,
    defaultFocalMm: 35,
    aspectRatio: '21:9',
    blockingPresetId: presetId,
    spatialAnchorAssetIds: [assetId],
  });

  new DailiesTakeRepository(fixture.db).create({
    projectId: fixture.projectId,
    workId,
    divisionId: scene.id,
    segmentId: activeSeg.id,
    segmentIds: [activeSeg.id],
    shotId: activeShot.shotId,
    scope: 'SETUP',
    assetId,
    label: 'Take 1',
    sourceKind: 'GENERATED',
    isCircleTake: true,
  });

  const locationContributor = {
    name: 'test-location-blocking',
    remapTables: [
      { table: 't_location' },
      { table: 't_blocking_preset' },
      { table: 't_blocking_camera_setup', parent: { column: 'preset_id', table: 't_blocking_preset' } },
    ],
    contributeClone: () => Promise.resolve(),
    remapProjectReferences: (_s, _t, db, remap) =>
      remapOwnedProjectEntities(db, remap, locationContributor.remapTables),
    validateClone: () => Promise.resolve(true),
  };

  const duplicateService = new ProjectDuplicateService();
  duplicateService.registerCloneContributor(new StoryCloneContributor());
  duplicateService.registerCloneContributor(new CharacterCloneContributor());
  duplicateService.registerCloneContributor(new AssetCloneContributor());
  duplicateService.registerCloneContributor(locationContributor);
  duplicateService.registerCloneContributor(new PortfolioProductionLifecycleContributor());

  const cloned = await duplicateService.duplicate({
    sourceProjectId: fixture.projectId,
    sourceProjectRoot: fixture.root,
    targetParent: join(fixture.root, 'clones'),
  });

  const targetClient = new DatabaseClient({
    scope: DATABASE_SCOPES.PROJECT,
    directoryPath: cloned.projectRoot,
  });
  targetClient.connect();
  try {
    const targetDb = targetClient.getDb();
    assert.deepEqual(targetDb.pragma('foreign_key_check'), []);
    assert.equal(targetDb.pragma('integrity_check', { simple: true }), 'ok');

    const copiedProd = new PortfolioProductionRepository(targetDb).load(cloned.projectId);
    const copiedSeg = copiedProd.state.segments.find((s) => s.state === 'ACTIVE');
    const copiedShot = copiedProd.state.shots.find((sh) => sh.state === 'ACTIVE');
    assert.notEqual(copiedSeg.sourceBeatId, beat.id);
    assert.notEqual(copiedShot.blockingCameraSetupId, camSetupId);
    assert.notEqual(copiedShot.targetCharacterIds[0], char.character.id);

    const copiedDpLock = new SceneDpLockRepository(targetDb).listByWorkId(
      cloned.projectId,
      copiedProd.state.works[0].id,
    );
    assert.equal(copiedDpLock.length, 1);
    assert.notEqual(copiedDpLock[0].sceneId, scene.id);
    assert.notEqual(copiedDpLock[0].blockingPresetId, presetId);
    assert.notEqual(copiedDpLock[0].spatialAnchorAssetIds[0], assetId);

    const copiedTakes = new DailiesTakeRepository(targetDb).listByWorkId(
      cloned.projectId,
      copiedProd.state.works[0].id,
    );
    assert.equal(copiedTakes.length, 1);
    assert.equal(copiedTakes[0].segmentId, copiedSeg.id);
    assert.equal(copiedTakes[0].shotId, copiedShot.shotId);
    assert.notEqual(copiedTakes[0].assetId, assetId);
  } finally {
    targetClient.disconnect();
  }
});
