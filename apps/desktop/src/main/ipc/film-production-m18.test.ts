import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';

const mocked = vi.hoisted(() => ({
  handles: new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>(),
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (
      channel: string,
      handler: (event: unknown, payload: unknown) => Promise<unknown>,
    ) => mocked.handles.set(channel, handler),
    removeHandler: (channel: string) => mocked.handles.delete(channel),
    on: vi.fn(),
  },
  app: { getVersion: () => '0.0.0-test', getPath: () => '.', on: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { AssetRepository } from '@hairuibo/asset-core';
import {
  DATABASE_SCOPES,
  DailiesTakeRepository,
  MigrationRunner,
  SceneDpLockRepository,
  getMigrationsForScope,
} from '@hairuibo/database';
import {
  FILM_PRODUCTION_CHANNELS as F,
  FILM_PRODUCTION_WRITE_CHANNELS,
  type VideoPreparationScene,
} from '@hairuibo/ipc-contracts';
import {
  PortfolioCoverageService,
  PortfolioShotService,
  PortfolioStructureSync,
  WorkLinkService,
} from '@hairuibo/portfolio-production';
import { ProjectManifestService, ProjectRepository } from '@hairuibo/project-core';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { StoryService } from '@hairuibo/story-engine';
import { populatedState } from '../../../../../packages/prompt-workspace/tests/populated-state.mjs';
import { applyExchangePatches } from '../exchange/apply-patches';
import { registerFilmProductionHandlers } from './film-production-handlers';
import type { ProjectScopedDeps } from './project-scoped-ipc';
import { readVideoPreparation } from './video-preparation';

const NOW = '2026-12-06T00:00:00.000Z';
const TRUSTED_SENDER = { id: 'trusted-renderer' };

function invoke(channel: string, payload: unknown): Promise<unknown> {
  const fn = mocked.handles.get(channel);
  if (!fn) throw new Error(`Missing handler for ${channel}`);
  return fn({ sender: TRUSTED_SENDER }, payload);
}

function seedPromptDraft(projectId: string) {
  return {
    schemaVersion: 'hairuibo-prompt-workspace/1' as const,
    projectId,
    configuration: {
      professionalLevel: 'director' as const,
      tokenMode: 'balanced' as const,
      generationMode: 't2v' as const,
      targetModel: 'minimax_h3' as const,
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3' as const,
    },
    input: { kind: 'NATURAL_LANGUAGE' as const, text: '雨夜码头对峙镜头' },
    controls: {},
    selection: { characters: [], assets: [] },
    context: null,
    director: null,
    history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
    executionPackages: [],
  };
}

describe('M18 Film Production IPC, VideoPreparation & MCP DP Lock', () => {
  const baseDir = resolve('../../.tmp/m18-desktop-ipc-tests');
  let root: string;
  let db: Database.Database;
  let projectId: string;
  let readOnlyFlag: boolean;
  let disposeHandlers: () => void;

  beforeEach(() => {
    mkdirSync(baseDir, { recursive: true });
    root = mkdtempSync(join(baseDir, 'case-'));
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);

    const project = new ProjectRepository(db).create({
      name: 'M18 Film Test',
      type: 'MOVIE',
      storagePath: root,
    });
    projectId = project.id;
    const manifests = new ProjectManifestService();
    manifests.writeManifest(root, manifests.createManifestFromProject(project));

    readOnlyFlag = false;
    mocked.handles.clear();
    const deps: ProjectScopedDeps = {
      isTrustedSender: (sender) => sender === TRUSTED_SENDER,
      getActiveProject: () => ({
        projectId,
        sessionId: 'sess-1',
        readOnly: readOnlyFlag,
        projectRoot: root,
      }),
      getProjectDb: () => db,
    };
    disposeHandlers = registerFilmProductionHandlers(deps);
  });

  afterEach(() => {
    disposeHandlers();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('enforces readOnly blocking on all 8 write channels while allowing read channels', async () => {
    const works = new WorkLinkService(db);
    const stories = new StoryService(db);
    const movie = works.createWithCategory(projectId, '长夜电影', 'MOVIE');
    const act = stories.createAct({ projectId, storyId: movie.storyId, title: '第一幕' });
    const seq = stories.createSequence({ projectId, actId: act.id, title: 'S1' });
    const scene = stories.createScene({ projectId, sequenceId: seq.id, title: '第1场 码头' });

    const bytes = Buffer.from('mp4-ro-test');
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'assets/ro.mp4'), bytes);
    const asset = new AssetRepository(db).create({
      projectId,
      type: 'VIDEO',
      name: 'ro.mp4',
      mimeType: 'video/mp4',
      storagePath: 'assets/ro.mp4',
      sizeBytes: bytes.length,
      hashSha256: createHash('sha256').update(bytes).digest('hex'),
    });

    readOnlyFlag = true;

    expect(await invoke(F.DP_LOCK_GET, { projectId, sceneId: scene.id })).toEqual({ dpLock: null });
    expect(await invoke(F.DAILIES_LIST, { projectId, workId: movie.storyId })).toEqual({ takes: [] });

    const writePayloads: Record<string, Record<string, unknown>> = {
      [F.DP_LOCK_UPSERT]: { projectId, sceneId: scene.id, enabled: true },
      [F.DP_LOCK_COPY]: { projectId, fromSceneId: scene.id, toSceneId: scene.id },
      [F.DP_LOCK_SYNC_FROM_SCENE]: { projectId, sceneId: scene.id },
      [F.DAILIES_CREATE]: {
        projectId,
        workId: movie.storyId,
        divisionId: scene.id,
        scope: 'SCENE',
        assetId: asset.id,
        label: 'Take 1',
        sourceKind: 'IMPORTED',
      },
      [F.DAILIES_SET_CIRCLE]: { projectId, takeId: 'take-1' },
      [F.DAILIES_UPDATE_REVIEW]: { projectId, takeId: 'take-1', rating: 5 },
      [F.DAILIES_ARCHIVE]: { projectId, takeId: 'take-1' },
      [F.DAILIES_MIGRATE_LEGACY]: {
        projectId,
        workId: movie.storyId,
        divisionId: scene.id,
        clips: [],
      },
      [F.ASSEMBLY_CUT_CREATE]: { projectId, workId: movie.storyId, name: 'RO' },
      [F.ASSEMBLY_CUT_INIT_FROM_DAILIES]: { projectId, cutId: 'cut-1' },
      [F.ASSEMBLY_CUT_UPDATE]: { projectId, cutId: 'cut-1', name: 'RO2' },
      [F.ASSEMBLY_CUT_REPLACE_CLIPS]: { projectId, cutId: 'cut-1', clips: [] },
      [F.ASSEMBLY_CUT_ARCHIVE]: { projectId, cutId: 'cut-1' },
      [F.LUT_IMPORT_CUSTOM]: { projectId, label: 'Custom LUT' },
      [F.AUDIO_FIRST_SYNTHESIZE]: { projectId, workId: movie.storyId, divisionId: scene.id },
      [F.AUDIO_RESYNTHESIZE_LINE]: {
        projectId,
        workId: movie.storyId,
        divisionId: scene.id,
        cutId: 'cut-1',
        clipId: 'clip-1',
      },
      [F.AUDIO_REPLACE_LINE_ASSET]: {
        projectId,
        workId: movie.storyId,
        divisionId: scene.id,
        cutId: 'cut-1',
        clipId: 'clip-1',
        audioAssetId: asset.id,
      },
      [F.FFMPEG_INSTALL]: { projectId },
      [F.SCENE_COMPOSE_VIDEO]: { projectId, workId: movie.storyId, divisionId: scene.id },
      [F.CONCAT_SCENES_EXPORT]: { projectId, workId: movie.storyId },
    };

    expect(Object.keys(writePayloads).sort()).toEqual([...FILM_PRODUCTION_WRITE_CHANNELS].sort());
    for (const channel of FILM_PRODUCTION_WRITE_CHANNELS) {
      await expect(invoke(channel, writePayloads[channel])).rejects.toThrow();
    }
  });

  it('handles DP_LOCK_SYNC_FROM_SCENE, [FIX-5] DP_LOCK_COPY isolation, and rejects SHORT_DRAMA', async () => {
    const works = new WorkLinkService(db);
    const stories = new StoryService(db);
    const movie = works.createWithCategory(projectId, '雨夜追凶', 'MOVIE');
    const mAct = stories.createAct({ projectId, storyId: movie.storyId, title: '第一幕' });
    const mSeq = stories.createSequence({ projectId, actId: mAct.id, title: 'S1' });
    const scene1 = stories.createScene({
      projectId,
      sequenceId: mSeq.id,
      title: '第1场 码头',
      location: '老码头',
      timeOfDay: 'NIGHT',
    });
    const scene2 = stories.createScene({
      projectId,
      sequenceId: mSeq.id,
      title: '第2场 审讯室',
      location: '审讯室',
      timeOfDay: 'INDOOR',
    });

    const locId = randomUUID();
    const presetId = randomUUID();
    const camId = randomUUID();
    db.prepare(
      'INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(locId, projectId, '老码头', 'SCENE', 'OUTDOOR', '', NOW, NOW);
    db.prepare(
      'INSERT INTO t_blocking_preset (id, project_id, location_id, name, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)',
    ).run(presetId, projectId, locId, '码头默认调度', NOW, NOW);
    db.prepare(
      'INSERT INTO t_blocking_camera_setup (id, preset_id, camera_slot, shot_size, lens_ref) VALUES (?, ?, ?, ?, ?)',
    ).run(camId, presetId, 'CAM_A', 'WIDE', '50mm');

    const imgBytes = Buffer.from('img-anchor');
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'assets/anchor.png'), imgBytes);
    const anchorAsset = new AssetRepository(db).create({
      projectId,
      type: 'IMAGE',
      name: 'anchor.png',
      mimeType: 'image/png',
      storagePath: 'assets/anchor.png',
      sizeBytes: imgBytes.length,
      hashSha256: createHash('sha256').update(imgBytes).digest('hex'),
    });
    db.prepare(
      `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role, created_at)
       VALUES (?, ?, ?, 'LOCATION', 'LOCATION', ?, 'REFERENCE', ?)`,
    ).run(randomUUID(), projectId, anchorAsset.id, locId, NOW);

    const synced = (await invoke(F.DP_LOCK_SYNC_FROM_SCENE, {
      projectId,
      sceneId: scene1.id,
    })) as { dpLock: { colorTempKelvin: number | null; defaultFocalMm: number | null; blockingPresetId: string | null; spatialAnchorAssetIds: string[] } };

    expect(synced.dpLock.colorTempKelvin).toBe(4200);
    expect(synced.dpLock.defaultFocalMm).toBe(50);
    expect(synced.dpLock.blockingPresetId).toBe(presetId);
    expect(synced.dpLock.spatialAnchorAssetIds).toEqual([anchorAsset.id]);

    await invoke(F.DP_LOCK_UPSERT, {
      projectId,
      sceneId: scene1.id,
      keyLightDirection: 'LEFT_45_HIGH',
      aspectRatio: '2.39:1',
      axisRuleNote: '摄影机保持在二人连线南侧',
    });

    // [FIX-5] Default copy does NOT carry blockingPresetId or spatialAnchorAssetIds across different locations.
    const copiedDefault = (await invoke(F.DP_LOCK_COPY, {
      projectId,
      fromSceneId: scene1.id,
      toSceneId: scene2.id,
    })) as { dpLock: { aspectRatio: string; keyLightDirection: string | null; blockingPresetId: string | null; spatialAnchorAssetIds: string[] } };

    expect(copiedDefault.dpLock.aspectRatio).toBe('2.39:1');
    expect(copiedDefault.dpLock.keyLightDirection).toBe('LEFT_45_HIGH');
    expect(copiedDefault.dpLock.blockingPresetId).toBeNull();
    expect(copiedDefault.dpLock.spatialAnchorAssetIds).toEqual([]);

    const copiedSpatial = (await invoke(F.DP_LOCK_COPY, {
      projectId,
      fromSceneId: scene1.id,
      toSceneId: scene2.id,
      includeSpatialAnchors: true,
    })) as { dpLock: { blockingPresetId: string | null; spatialAnchorAssetIds: string[] } };

    expect(copiedSpatial.dpLock.blockingPresetId).toBe(presetId);
    expect(copiedSpatial.dpLock.spatialAnchorAssetIds).toEqual([anchorAsset.id]);

    const drama = works.createWithCategory(projectId, '霸总短剧', 'SHORT_DRAMA');
    const dAct = stories.createAct({ projectId, storyId: drama.storyId, title: '第1集' });
    const dSeq = stories.createSequence({ projectId, actId: dAct.id, title: 'S1' });
    const dScene = stories.createScene({ projectId, sequenceId: dSeq.id, title: '第1集 办公室' });

    await expect(
      invoke(F.DP_LOCK_UPSERT, { projectId, sceneId: dScene.id, aspectRatio: '9:16' }),
    ).rejects.toThrow();
  });

  it('isolates SHORT_DRAMA readVideoPreparation and flags [FIX-3b] setupSpecHash staleness on MOVIE lens edits', async () => {
    const works = new WorkLinkService(db);
    const stories = new StoryService(db);

    const drama = works.createWithCategory(projectId, '线性短剧', 'SHORT_DRAMA');
    const dAct = stories.createAct({ projectId, storyId: drama.storyId, title: '第1集' });
    const dSeq = stories.createSequence({ projectId, actId: dAct.id, title: 'S1' });
    stories.createScene({ projectId, sequenceId: dSeq.id, title: '第1集 开场' });

    const movie = works.createWithCategory(projectId, '多机位电影', 'MOVIE');
    const mAct = stories.createAct({ projectId, storyId: movie.storyId, title: '第一幕' });
    const mSeq = stories.createSequence({ projectId, actId: mAct.id, title: 'S1' });
    const mScene = stories.createScene({ projectId, sequenceId: mSeq.id, title: '第1场 茶室' });
    const beat = stories.createBeat({
      projectId,
      sceneId: mScene.id,
      beatType: 'DIALOGUE',
      content: '林夏与顾沉在茶室对峙。',
    });

    const synced = new PortfolioStructureSync(db).reconcile(projectId);
    if (!synced) throw new Error('Expected reconciled portfolio state');
    const coverage = new PortfolioCoverageService(db);
    const applied = coverage.applyCoverageSheet(projectId, synced.revision, movie.storyId, mScene.id, {
      beats: [
        {
          sourceBeatId: beat.id,
          durationSeconds: 8,
          setups: [
            {
              label: 'A机 全景Master',
              coverageRole: 'MASTER',
              cameraSlot: 'A机',
              lensMm: 35,
              axisSide: 'LEFT',
              coverageStartOffsetSec: 0,
              coverageDurationSec: 8,
            },
            {
              label: 'B机 反打OTS',
              coverageRole: 'OTS',
              cameraSlot: 'B机',
              lensMm: 85,
              axisSide: 'LEFT',
              coverageStartOffsetSec: 2,
              coverageDurationSec: 6,
            },
          ],
        },
      ],
    });

    new SceneDpLockRepository(db).upsert({
      projectId,
      sceneId: mScene.id,
      aspectRatio: '21:9',
      keyLightDirection: 'RIGHT_REMBRANDT',
    });

    const promptsRepo = new PromptWorkspaceRepository(db);
    const state = await populatedState(seedPromptDraft(projectId));
    const savedPrompt = await promptsRepo.save(projectId, state, 0);
    const versionId = savedPrompt.state.history.core.versions[0]!.id;

    const seg = applied.state.segments.find(
      (s) => s.workId === movie.storyId && s.actOrEpisodeId === mScene.id && s.state === 'ACTIVE',
    )!;
    const shots = applied.state.shots
      .filter((sh) => sh.segmentId === seg.id && sh.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    expect(shots).toHaveLength(2);

    const adopted = await coverage.adoptShotPromptsBatch(projectId, applied.revision, [
      { segmentId: seg.id, shotId: shots[0]!.shotId, promptVersionId: versionId },
      { segmentId: seg.id, shotId: shots[1]!.shotId, promptVersionId: versionId },
    ]);

    const vidBytes = Buffer.from('mp4-circle');
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'assets/circle.mp4'), vidBytes);
    const vidAsset = new AssetRepository(db).create({
      projectId,
      type: 'VIDEO',
      name: 'circle.mp4',
      mimeType: 'video/mp4',
      storagePath: 'assets/circle.mp4',
      sizeBytes: vidBytes.length,
      hashSha256: createHash('sha256').update(vidBytes).digest('hex'),
    });
    const circleTake = new DailiesTakeRepository(db).create({
      projectId,
      workId: movie.storyId,
      divisionId: mScene.id,
      segmentId: seg.id,
      shotId: shots[0]!.shotId,
      scope: 'SETUP',
      assetId: vidAsset.id,
      label: 'A机 Take 1',
      sourceKind: 'GENERATED',
      isCircleTake: true,
    });

    // SHORT_DRAMA must expose zero M18 coverage / DP lock fields
    const dramaPrep = readVideoPreparation(db, projectId, drama.storyId);
    const dramaScene: VideoPreparationScene = dramaPrep.work!.scenes[0]!;
    expect(dramaScene.dpLock).toBeUndefined();
    expect(dramaScene.coverageSummary).toBeUndefined();
    for (const s of dramaScene.segments) {
      expect(s.productionMode).toBeUndefined();
      expect(s.setups).toBeUndefined();
    }

    // MOVIE exposes DP Lock, coverage summary, circleTakeId, and 'ready' setup prompts
    const moviePrepBefore = readVideoPreparation(db, projectId, movie.storyId);
    const movieSceneBefore = moviePrepBefore.work!.scenes[0]!;
    expect(movieSceneBefore.dpLock?.aspectRatio).toBe('21:9');
    expect(movieSceneBefore.coverageSummary).toEqual({
      totalSetups: 2,
      circledSetups: 1,
      readyPrompts: 2,
      coverageBeats: 1,
    });
    expect(movieSceneBefore.segments[0]?.productionMode).toBe('COVERAGE');
    expect(movieSceneBefore.segments[0]?.setups?.[0]).toMatchObject({
      shotId: shots[0]!.shotId,
      prompt: 'ready',
      circleTakeId: circleTake.id,
      takeCount: 1,
    });
    expect(movieSceneBefore.segments[0]?.setups?.[1]?.prompt).toBe('ready');

    // [FIX-3b] Editing lensMm on shot 0 mutates setupSpecHash -> shot 0 becomes 'stale', shot 1 stays 'ready'
    new PortfolioShotService(db).edit(projectId, adopted.revision, seg.id, shots[0]!.shotId, {
      lensMm: 50,
    });
    const moviePrepAfter = readVideoPreparation(db, projectId, movie.storyId);
    const setupsAfter = moviePrepAfter.work!.scenes[0]!.segments[0]!.setups!;
    expect(setupsAfter[0]?.prompt).toBe('stale');
    expect(setupsAfter[1]?.prompt).toBe('ready');
  });

  it('applies sceneDpLockPatches via applyExchangePatches for MOVIE and blocks SHORT_DRAMA', () => {
    const works = new WorkLinkService(db);
    const stories = new StoryService(db);
    const movie = works.createWithCategory(projectId, '交换电影', 'MOVIE');
    const mAct = stories.createAct({ projectId, storyId: movie.storyId, title: '第一幕' });
    const mSeq = stories.createSequence({ projectId, actId: mAct.id, title: 'S1' });
    const mScene = stories.createScene({ projectId, sequenceId: mSeq.id, title: '第1场 实验室' });

    const drama = works.createWithCategory(projectId, '交换短剧', 'SHORT_DRAMA');
    const dAct = stories.createAct({ projectId, storyId: drama.storyId, title: '第1集' });
    const dSeq = stories.createSequence({ projectId, actId: dAct.id, title: 'S1' });
    const dScene = stories.createScene({ projectId, sequenceId: dSeq.id, title: '第1集 客厅' });

    applyExchangePatches(db, projectId, movie.storyId, {
      sceneDpLockPatches: [
        {
          sceneId: mScene.id,
          keyLightDirection: 'TOP_COOL',
          colorTempKelvin: 4800,
          defaultFocalMm: 40,
          dofStyle: 'SHALLOW',
          aspectRatio: '2.39:1',
          axisRuleNote: '机位固定北侧',
        },
      ],
    });

    const saved = new SceneDpLockRepository(db).findBySceneId(projectId, mScene.id);
    expect(saved).toMatchObject({
      sceneId: mScene.id,
      enabled: true,
      keyLightDirection: 'TOP_COOL',
      colorTempKelvin: 4800,
      defaultFocalMm: 40,
      dofStyle: 'SHALLOW',
      aspectRatio: '2.39:1',
      axisRuleNote: '机位固定北侧',
    });

    expect(() =>
      applyExchangePatches(db, projectId, drama.storyId, {
        sceneDpLockPatches: [
          {
            sceneId: dScene.id,
            aspectRatio: '9:16',
          },
        ],
      }),
    ).toThrow(/短剧台/);
    expect(new SceneDpLockRepository(db).findBySceneId(projectId, dScene.id)).toBeNull();
  });

  it('supports M19 NLE_EXPORT_PREVIEW on read-only projects and rejects arbitrary destination paths on NLE_EXPORT_RUN', async () => {
    const works = new WorkLinkService(db);
    const stories = new StoryService(db);
    const movie = works.createWithCategory(projectId, '导出边界电影', 'MOVIE');
    const act = stories.createAct({ projectId, storyId: movie.storyId, title: '第一幕' });
    const seq = stories.createSequence({ projectId, actId: act.id, title: 'S1' });
    stories.createScene({ projectId, sequenceId: seq.id, title: '第1场' });
    new PortfolioStructureSync(db).reconcile(projectId);

    readOnlyFlag = true;
    const preview = (await invoke(F.NLE_EXPORT_PREVIEW, {
      projectId,
      workId: movie.storyId,
      scope: 'WORK',
      fps: 24,
    })) as { workTitle: string; width: number; height: number };
    expect(preview.workTitle).toBe('导出边界电影');
    expect(preview.width).toBe(1920);
    expect(preview.height).toBe(1080);

    // Raw destination paths from renderer must be rejected by strict schema
    await expect(
      invoke(F.NLE_EXPORT_RUN, {
        projectId,
        workId: movie.storyId,
        formats: ['FCPXML'],
        mediaTransferMode: 'copy',
        exportDir: '/tmp/arbitrary',
      }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/不支持/) });
  });

  it('keeps SHORT_DRAMA completely isolated across Dailies, NLE Export, Assembly Cut, Audio-First, and DI Compose IPC', async () => {
    const works = new WorkLinkService(db);
    const stories = new StoryService(db);
    const drama = works.createWithCategory(projectId, '纯线性短剧', 'SHORT_DRAMA');
    const dAct = stories.createAct({ projectId, storyId: drama.storyId, title: '第1集' });
    const dSeq = stories.createSequence({ projectId, actId: dAct.id, title: 'S1' });
    stories.createScene({ projectId, sequenceId: dSeq.id, title: '第1集 客厅' });

    const bytes = Buffer.from('mp4-drama-test');
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'assets/drama.mp4'), bytes);
    const asset = new AssetRepository(db).create({
      projectId,
      type: 'VIDEO',
      name: 'drama.mp4',
      mimeType: 'video/mp4',
      storagePath: 'assets/drama.mp4',
      sizeBytes: bytes.length,
      hashSha256: createHash('sha256').update(bytes).digest('hex'),
    });

    expect(await invoke(F.DAILIES_LIST, { projectId, workId: drama.storyId })).toEqual({ takes: [] });
    expect(await invoke(F.DAILIES_LIST, { projectId, divisionId: dAct.id })).toEqual({ takes: [] });
    expect(await invoke(F.ASSEMBLY_CUT_LIST, { projectId, workId: drama.storyId })).toEqual({
      cuts: [],
    });

    await expect(
      invoke(F.DAILIES_CREATE, {
        projectId,
        workId: drama.storyId,
        divisionId: dAct.id,
        scope: 'SEGMENT',
        assetId: asset.id,
        label: 'Should block',
        sourceKind: 'IMPORTED',
      }),
    ).rejects.toThrow(/短剧台/);

    await expect(
      invoke(F.NLE_EXPORT_PREVIEW, {
        projectId,
        workId: drama.storyId,
      }),
    ).rejects.toThrow(/短剧台/);

    await expect(
      invoke(F.ASSEMBLY_CUT_CREATE, {
        projectId,
        workId: drama.storyId,
        name: 'Should block',
      }),
    ).rejects.toThrow(/短剧台/);

    await expect(
      invoke(F.AUDIO_FIRST_SYNTHESIZE, {
        projectId,
        workId: drama.storyId,
        divisionId: dAct.id,
      }),
    ).rejects.toThrow(/短剧台/);

    await expect(
      invoke(F.SCENE_COMPOSE_VIDEO, {
        projectId,
        workId: drama.storyId,
        divisionId: dAct.id,
        transition: 'cut',
        quality: 'source',
        clips: [{ assetId: asset.id, label: 'Seg 1' }],
      }),
    ).rejects.toThrow(/短剧台/);

    await expect(
      invoke(F.AUDIO_SCENE_INSPECT, {
        projectId,
        workId: drama.storyId,
        divisionId: dAct.id,
      }),
    ).rejects.toThrow(/短剧台/);

    await expect(
      invoke(F.CONCAT_SCENES_PREVIEW, {
        projectId,
        workId: drama.storyId,
      }),
    ).rejects.toThrow(/短剧台/);
  });

  it('autoCircleIfFirst marks only the first take as circled and initFromDailies preserves A1/A2/V2 tracks', async () => {
    const works = new WorkLinkService(db);
    const stories = new StoryService(db);
    const movie = works.createWithCategory(projectId, '保底与四轨保留测试', 'MOVIE');
    const act = stories.createAct({ projectId, storyId: movie.storyId, title: '第一幕' });
    const seq = stories.createSequence({ projectId, actId: act.id, title: 'S1' });
    const scene = stories.createScene({ projectId, sequenceId: seq.id, title: '第1场' });
    const beat = stories.createBeat({ projectId, sceneId: scene.id, beatType: 'ACTION', content: '测试镜头' });
    const sync = new PortfolioStructureSync(db).reconcile(projectId)!;
    const cov = new PortfolioCoverageService(db).applyCoverageSheet(
      projectId,
      sync.revision,
      movie.storyId,
      scene.id,
      {
        beats: [
          {
            sourceBeatId: beat.id,
            durationSeconds: 5,
            setups: [{ label: 'A机', coverageRole: 'MASTER', cameraSlot: 'A机', lensMm: 35 }],
          },
        ],
      },
    );
    const segId = cov.state.segments.find((s) => s.actOrEpisodeId === scene.id)!.id;

    mkdirSync(join(root, 'assets'), { recursive: true });
    const vidBytes = Buffer.from('mp4-1');
    writeFileSync(join(root, 'assets/v1.mp4'), vidBytes);
    const vAsset = new AssetRepository(db).create({
      projectId,
      type: 'VIDEO',
      name: 'v1.mp4',
      mimeType: 'video/mp4',
      storagePath: 'assets/v1.mp4',
      sizeBytes: vidBytes.length,
      hashSha256: createHash('sha256').update(vidBytes).digest('hex'),
    });
    const audBytes = Buffer.from('wav-1');
    writeFileSync(join(root, 'assets/a1.wav'), audBytes);
    const aAsset = new AssetRepository(db).create({
      projectId,
      type: 'AUDIO',
      name: 'a1.wav',
      mimeType: 'audio/wav',
      storagePath: 'assets/a1.wav',
      sizeBytes: audBytes.length,
      hashSha256: createHash('sha256').update(audBytes).digest('hex'),
    });

    const first = (await invoke(F.DAILIES_CREATE, {
      projectId,
      workId: movie.storyId,
      divisionId: scene.id,
      segmentId: segId,
      scope: 'SEGMENT',
      assetId: vAsset.id,
      label: 'Take 1',
      sourceKind: 'GENERATED',
      autoCircleIfFirst: true,
    })) as { take: { isCircleTake: boolean } };
    expect(first.take.isCircleTake).toBe(true);

    const second = (await invoke(F.DAILIES_CREATE, {
      projectId,
      workId: movie.storyId,
      divisionId: scene.id,
      segmentId: segId,
      scope: 'SEGMENT',
      assetId: vAsset.id,
      label: 'Take 2',
      sourceKind: 'GENERATED',
      autoCircleIfFirst: true,
    })) as { take: { isCircleTake: boolean } };
    expect(second.take.isCircleTake).toBe(false);

    const createdCut = (await invoke(F.ASSEMBLY_CUT_CREATE, {
      projectId,
      workId: movie.storyId,
      divisionId: scene.id,
      name: '测试序列',
    })) as { cut: { id: string } };

    await invoke(F.ASSEMBLY_CUT_REPLACE_CLIPS, {
      projectId,
      cutId: createdCut.cut.id,
      clips: [
        {
          trackId: 'A1',
          clipOrder: 0,
          assetId: aAsset.id,
          label: '对白保留',
          timelineStartMs: 0,
          sourceInMs: 0,
          sourceOutMs: 2500,
          hasAudio: true,
        },
        {
          trackId: 'A2',
          clipOrder: 0,
          assetId: aAsset.id,
          label: 'BGM保留',
          timelineStartMs: 0,
          sourceInMs: 0,
          sourceOutMs: 5000,
          hasAudio: true,
        },
      ],
    });

    const resynced = (await invoke(F.ASSEMBLY_CUT_INIT_FROM_DAILIES, {
      projectId,
      cutId: createdCut.cut.id,
      divisionId: scene.id,
    })) as { clips: Array<{ trackId: string; label: string }> };

    expect(resynced.clips.some((c) => c.trackId === 'V1')).toBe(true);
    expect(resynced.clips.some((c) => c.trackId === 'A1' && c.label === '对白保留')).toBe(true);
    expect(resynced.clips.some((c) => c.trackId === 'A2' && c.label === 'BGM保留')).toBe(true);
  });
});
