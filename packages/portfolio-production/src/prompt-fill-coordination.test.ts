import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { assertPortfolioProductionState } from '@hairuibo/portfolio-domain';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
import { productionFixture } from '../../portfolio-domain/src/testing/production-fixture';
import { assertPortfolioHistory } from './production-history';
import {
  bindPromptVersionToSegment,
  resolveSceneFillTargets,
} from './prompt-fill-coordination';
import { ensureSceneSegmentsForFill } from './scene-duration-plan';
import {
  overwriteSceneSegmentsInState,
  restoreSceneSnapshotInState,
  deleteSceneSnapshotInState,
} from './scene-snapshots';

function makeCoordinationFixture() {
  const state = productionFixture();
  const projectId = state.projectId;
  const workId = state.works[0]!.id;
  const actId = randomUUID();
  const sceneId = state.divisions[0]!.id;
  state.divisions.unshift({ id: actId, projectId, workId, kind: 'ACT' });
  state.divisions[1]!.kind = 'SCENE';
  state.divisions[1]!.parentActId = actId;
  state.promptBindings = [];
  state.characterBindings = [];
  state.shots = [];
  state.shotPromptBindings = [];
  state.generationSegments = [];
  state.packageBindings = [];
  state.results = [];
  for (const seg of state.segments) delete seg.adoptedPromptBindingId;

  // Align scene cleanly to [8, 12, 9, 11] empty segments.
  ensureSceneSegmentsForFill(state, workId, sceneId, [8, 12, 9, 11]);

  const durations = [8, 12, 9, 11];
  const makeVersion = (verNum: number, resultId: string, idx: number) => ({
    id: `pver_v${verNum}_${idx}`,
    shotId: `segment-${idx + 1}-shot-1`,
    modelId: 'minimax_h3',
    prompt: `V${verNum} 第${idx + 1}段提示词`,
    stale: false,
    createdAt: `2026-11-23T09:0${verNum}:00.000Z`,
    legacyVersion: {
      variantId: `var-${idx + 1}`,
      versionNumber: verNum,
      creation: { userEdited: false },
    },
    meta: { resultId },
  });

  const v1Ids = durations.map((_, i) => `pver_v1_${i}`);
  const v2Ids = durations.map((_, i) => `pver_v2_${i}`);
  const origins: PromptWorkspaceState['history']['origins'] = {};
  for (const id of v1Ids) {
    origins[id] = {
      resultId: 'res-v1',
      projectId,
      sourceFingerprint: 'fp-1',
      configuration: {} as never,
    };
  }
  for (const id of v2Ids) {
    origins[id] = {
      resultId: 'res-v2',
      projectId,
      sourceFingerprint: 'fp-1',
      configuration: {} as never,
    };
  }

  const promptsState = {
    projectId,
    history: {
      core: {
        versions: [
          ...durations.map((_, i) => makeVersion(1, 'res-v1', i)),
          ...durations.map((_, i) => makeVersion(2, 'res-v2', i)),
        ],
        descriptors: [],
      },
      origins,
      needsRegeneration: false,
    },
  } as unknown as PromptWorkspaceState;

  return { state, promptsState, projectId, workId, sceneId, durations, v1Ids, v2Ids };
}

describe('multi-version prompt fill coordination', () => {
  it('updates occupied segments in-place across V1 -> V2 -> V1 without duplicating segments or shots', () => {
    const f = makeCoordinationFixture();
    const groupsV1 = f.durations.map((durationSeconds, i) => ({
      durationSeconds,
      allowOccupiedPreferred: true,
      shotId: `segment-${i + 1}-shot-1`,
      versionId: f.v1Ids[i]!,
    }));

    // Save V1 into empty [8, 12, 9, 11] scene.
    let prev = structuredClone(f.state);
    const planV1 = resolveSceneFillTargets({
      state: f.state,
      workId: f.workId,
      actOrEpisodeId: f.sceneId,
      groups: groupsV1,
      owned: new Set(),
      alreadyPlaced: false,
      groupSegmentsIfPlaced: [],
      planCoversAllClips: false,
      plannedCoversAllClips: true,
      mode: 'auto',
    });
    expect(planV1.inPlaceUpdate).toBe(false);
    planV1.placed.forEach((entry, idx) => {
      bindPromptVersionToSegment({
        state: f.state,
        promptsState: f.promptsState,
        projectId: f.projectId,
        workId: f.workId,
        actOrEpisodeId: f.sceneId,
        target: entry.target,
        shot: { id: entry.shotId },
        versionId: entry.versionId,
        resultId: 'res-v1',
        sourceFingerprint: 'fp-1',
        itemIndex: 0,
        globalShotCounter: idx + 1,
        inPlaceUpdate: planV1.inPlaceUpdate,
      });
    });
    assertPortfolioProductionState(f.state, f.projectId);
    assertPortfolioHistory(prev, f.state);

    const activeAfterV1 = f.state.segments
      .filter((s) => s.actOrEpisodeId === f.sceneId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    expect(activeAfterV1.map((s) => s.durationSeconds)).toEqual([8, 12, 9, 11]);
    expect(f.state.shots).toHaveLength(4);
    expect(f.state.promptBindings).toHaveLength(4);

    // Generate V2 with matching [8, 12, 9, 11] layout and save into now-occupied segments.
    const groupsV2 = f.durations.map((durationSeconds, i) => ({
      durationSeconds,
      allowOccupiedPreferred: true,
      shotId: `segment-${i + 1}-shot-1`,
      versionId: f.v2Ids[i]!,
    }));
    prev = structuredClone(f.state);
    const planV2 = resolveSceneFillTargets({
      state: f.state,
      workId: f.workId,
      actOrEpisodeId: f.sceneId,
      groups: groupsV2,
      owned: new Set(),
      alreadyPlaced: false,
      groupSegmentsIfPlaced: [],
      planCoversAllClips: false,
      plannedCoversAllClips: true,
      mode: 'update-existing',
    });
    expect(planV2.inPlaceUpdate).toBe(true);
    expect(planV2.placed.map((p) => p.target.id)).toEqual(activeAfterV1.map((s) => s.id));
    planV2.placed.forEach((entry, idx) => {
      bindPromptVersionToSegment({
        state: f.state,
        promptsState: f.promptsState,
        projectId: f.projectId,
        workId: f.workId,
        actOrEpisodeId: f.sceneId,
        target: entry.target,
        shot: { id: entry.shotId },
        versionId: entry.versionId,
        resultId: 'res-v2',
        sourceFingerprint: 'fp-1',
        itemIndex: 0,
        globalShotCounter: idx + 1,
        inPlaceUpdate: planV2.inPlaceUpdate,
      });
    });
    assertPortfolioProductionState(f.state, f.projectId);
    assertPortfolioHistory(prev, f.state);

    // Still 4 segments & 4 shots; promptBindings keeps V1+V2 history (8), each segment adopts V2.
    const activeAfterV2 = f.state.segments
      .filter((s) => s.actOrEpisodeId === f.sceneId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    expect(activeAfterV2.map((s) => s.durationSeconds)).toEqual([8, 12, 9, 11]);
    expect(f.state.shots).toHaveLength(4);
    expect(f.state.promptBindings).toHaveLength(8);
    expect(
      activeAfterV2.map(
        (s) => f.state.promptBindings.find((b) => b.id === s.adoptedPromptBindingId)?.promptVersionId,
      ),
    ).toEqual(f.v2Ids);

    // Switch back to V1: reuses existing V1 bindings/links cleanly without creating duplicates.
    prev = structuredClone(f.state);
    const planBackV1 = resolveSceneFillTargets({
      state: f.state,
      workId: f.workId,
      actOrEpisodeId: f.sceneId,
      groups: groupsV1,
      owned: new Set(),
      alreadyPlaced: false,
      groupSegmentsIfPlaced: [],
      planCoversAllClips: false,
      plannedCoversAllClips: true,
      mode: 'update-existing',
    });
    expect(planBackV1.inPlaceUpdate).toBe(true);
    planBackV1.placed.forEach((entry, idx) => {
      bindPromptVersionToSegment({
        state: f.state,
        promptsState: f.promptsState,
        projectId: f.projectId,
        workId: f.workId,
        actOrEpisodeId: f.sceneId,
        target: entry.target,
        shot: { id: entry.shotId },
        versionId: entry.versionId,
        resultId: 'res-v1',
        sourceFingerprint: 'fp-1',
        itemIndex: 0,
        globalShotCounter: idx + 1,
        inPlaceUpdate: planBackV1.inPlaceUpdate,
      });
    });
    assertPortfolioProductionState(f.state, f.projectId);
    assertPortfolioHistory(prev, f.state);
    expect(f.state.promptBindings).toHaveLength(8);
    expect(f.state.shots).toHaveLength(4);
    expect(
      activeAfterV2.map(
        (s) => f.state.promptBindings.find((b) => b.id === s.adoptedPromptBindingId)?.promptVersionId,
      ),
    ).toEqual(f.v1Ids);
  });

  it('rejects mismatched segments on occupied scene unless mode is explicitly append', () => {
    const f = makeCoordinationFixture();
    // Occupy segment 0.
    const firstSeg = f.state.segments.find(
      (s) => s.actOrEpisodeId === f.sceneId && s.state === 'ACTIVE' && s.order === 0,
    )!;
    bindPromptVersionToSegment({
      state: f.state,
      promptsState: f.promptsState,
      projectId: f.projectId,
      workId: f.workId,
      actOrEpisodeId: f.sceneId,
      target: firstSeg,
      shot: { id: 'segment-1-shot-1' },
      versionId: f.v1Ids[0]!,
      resultId: 'res-v1',
      sourceFingerprint: 'fp-1',
      itemIndex: 0,
      globalShotCounter: 1,
      inPlaceUpdate: false,
    });

    const mismatchedGroups = [{ durationSeconds: 15 }, { durationSeconds: 15 }, { durationSeconds: 10 }];
    expect(() =>
      resolveSceneFillTargets({
        state: f.state,
        workId: f.workId,
        actOrEpisodeId: f.sceneId,
        groups: mismatchedGroups,
        owned: new Set(),
        alreadyPlaced: false,
        groupSegmentsIfPlaced: [],
        planCoversAllClips: false,
        plannedCoversAllClips: true,
        mode: 'auto',
      }),
    ).toThrow(/不一致/);

    const appended = resolveSceneFillTargets({
      state: f.state,
      workId: f.workId,
      actOrEpisodeId: f.sceneId,
      groups: mismatchedGroups,
      owned: new Set(),
      alreadyPlaced: false,
      groupSegmentsIfPlaced: [],
      planCoversAllClips: false,
      plannedCoversAllClips: true,
      mode: 'append',
    });
    expect(appended.inPlaceUpdate).toBe(false);
    expect(appended.placed.map((p) => p.target.durationSeconds)).toEqual([15, 15, 10]);
  });

  it('snapshots before overwrite and restores original segments, prompts, shots and assets losslessly', () => {
    const f = makeCoordinationFixture();
    const initialSegments = f.state.segments
      .filter((s) => s.actOrEpisodeId === f.sceneId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    const groupsV1 = f.durations.map((durationSeconds, i) => ({
      durationSeconds,
      shotId: `segment-${i + 1}-shot-1`,
      versionId: f.v1Ids[i]!,
    }));
    const planV1 = resolveSceneFillTargets({
      state: f.state,
      workId: f.workId,
      actOrEpisodeId: f.sceneId,
      groups: groupsV1,
      owned: new Set(),
      alreadyPlaced: false,
      groupSegmentsIfPlaced: [],
      planCoversAllClips: false,
      plannedCoversAllClips: true,
      mode: 'auto',
    });
    planV1.placed.forEach((entry, idx) => {
      bindPromptVersionToSegment({
        state: f.state,
        promptsState: f.promptsState,
        projectId: f.projectId,
        workId: f.workId,
        actOrEpisodeId: f.sceneId,
        target: entry.target,
        shot: { id: entry.shotId },
        versionId: entry.versionId,
        resultId: 'res-v1',
        sourceFingerprint: 'fp-1',
        itemIndex: 0,
        globalShotCounter: idx + 1,
        inPlaceUpdate: false,
      });
    });
    const assetId = randomUUID();
    initialSegments[1]!.linkedAssetIds = [assetId];
    const oldSegIds = initialSegments.map((s) => s.id);
    const oldAdopted = initialSegments.map((s) => s.adoptedPromptBindingId);

    // Overwrite via fill mode 'overwrite' (snapshots old state, creates brand-new [14, 16] layout).
    let prev = structuredClone(f.state);
    const overwritten = resolveSceneFillTargets({
      state: f.state,
      workId: f.workId,
      actOrEpisodeId: f.sceneId,
      groups: [
        { durationSeconds: 14, shotId: 'segment-1-shot-1', versionId: f.v2Ids[0]! },
        { durationSeconds: 16, shotId: 'segment-2-shot-1', versionId: f.v2Ids[1]! },
      ],
      owned: new Set(),
      alreadyPlaced: false,
      groupSegmentsIfPlaced: [],
      planCoversAllClips: false,
      plannedCoversAllClips: true,
      mode: 'overwrite',
    });
    expect(overwritten.placed.map((p) => p.target.durationSeconds)).toEqual([14, 16]);
    overwritten.placed.forEach((entry, idx) => {
      bindPromptVersionToSegment({
        state: f.state,
        promptsState: f.promptsState,
        projectId: f.projectId,
        workId: f.workId,
        actOrEpisodeId: f.sceneId,
        target: entry.target,
        shot: { id: entry.shotId },
        versionId: entry.versionId,
        resultId: 'res-v2',
        sourceFingerprint: 'fp-1',
        itemIndex: 0,
        globalShotCounter: idx + 1,
        inPlaceUpdate: false,
      });
    });
    assertPortfolioProductionState(f.state, f.projectId);
    assertPortfolioHistory(prev, f.state);

    const backupSnap = f.state.sceneSnapshots![0]!;
    expect(backupSnap.segments.map((s) => s.id)).toEqual(oldSegIds);

    // Roll back to snapshot: archives [14, 16] and reactivates exact [8, 12, 9, 11] + bindings + assets + shots.
    prev = structuredClone(f.state);
    const restoreMeta = restoreSceneSnapshotInState(f.state, f.workId, f.sceneId, backupSnap.id);
    assertPortfolioProductionState(f.state, f.projectId);
    assertPortfolioHistory(prev, f.state, undefined, undefined, restoreMeta);

    const restoredActive = f.state.segments
      .filter((s) => s.actOrEpisodeId === f.sceneId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    expect(restoredActive.map((s) => s.id)).toEqual(oldSegIds);
    expect(restoredActive.map((s) => s.adoptedPromptBindingId)).toEqual(oldAdopted);
    expect(restoredActive[1]!.linkedAssetIds).toEqual([assetId]);
    expect(f.state.sceneSnapshots).toHaveLength(2);

    // Can also roll forward again to the [14, 16] state captured before rollback.
    prev = structuredClone(f.state);
    const forwardSnap = f.state.sceneSnapshots![1]!;
    const forwardMeta = restoreSceneSnapshotInState(f.state, f.workId, f.sceneId, forwardSnap.id);
    assertPortfolioProductionState(f.state, f.projectId);
    assertPortfolioHistory(prev, f.state, undefined, undefined, forwardMeta);
    const forwardActive = f.state.segments
      .filter((s) => s.actOrEpisodeId === f.sceneId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    expect(forwardActive.map((s) => s.durationSeconds)).toEqual([14, 16]);
  });

  it('targets a single empty segment via preferredSegmentId without wiping sibling empty segments', () => {
    const f = makeCoordinationFixture();
    const initialSegments = f.state.segments
      .filter((s) => s.actOrEpisodeId === f.sceneId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    const targetSeg = initialSegments[2]!;

    const prev = structuredClone(f.state);
    const singlePlan = resolveSceneFillTargets({
      state: f.state,
      workId: f.workId,
      actOrEpisodeId: f.sceneId,
      groups: [{ preferredSegmentId: targetSeg.id, durationSeconds: targetSeg.durationSeconds }],
      owned: new Set(),
      alreadyPlaced: false,
      groupSegmentsIfPlaced: [],
      planCoversAllClips: false,
      plannedCoversAllClips: true,
      mode: 'update-existing',
    });
    expect(singlePlan.inPlaceUpdate).toBe(true);
    expect(singlePlan.placed).toHaveLength(1);
    expect(singlePlan.placed[0]!.target.id).toBe(targetSeg.id);
    assertPortfolioProductionState(f.state, f.projectId);
    assertPortfolioHistory(prev, f.state);

    // All 4 sibling segments stay active and intact.
    const activeAfter = f.state.segments
      .filter((s) => s.actOrEpisodeId === f.sceneId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    expect(activeAfter.map((s) => s.id)).toEqual(initialSegments.map((s) => s.id));

    // Also verify overwriteSceneSegmentsInState direct API enforces maxSegmentSeconds.
    expect(() =>
      overwriteSceneSegmentsInState(f.state, f.workId, f.sceneId, [25], { maxSegmentSeconds: 15 }),
    ).toThrow(/超过单段上限/);
  });

  it('deletes an unneeded scene snapshot without touching active segments or other snapshots', () => {
    const f = makeCoordinationFixture();
    const { snapshot: snap1 } = overwriteSceneSegmentsInState(f.state, f.workId, f.sceneId, [20, 20], {
      reason: '第一次覆盖',
    });
    const { snapshot: snap2 } = overwriteSceneSegmentsInState(f.state, f.workId, f.sceneId, [15, 25], {
      reason: '第二次覆盖',
    });
    expect(f.state.sceneSnapshots).toHaveLength(2);

    const prev = structuredClone(f.state);
    deleteSceneSnapshotInState(f.state, f.workId, f.sceneId, snap1!.id);
    assertPortfolioProductionState(f.state, f.projectId);
    assertPortfolioHistory(prev, f.state);

    expect(f.state.sceneSnapshots?.map((s) => s.id)).toEqual([snap2!.id]);
    expect(
      f.state.segments.filter((s) => s.actOrEpisodeId === f.sceneId && s.state === 'ACTIVE'),
    ).toHaveLength(2);
    expect(() =>
      deleteSceneSnapshotInState(f.state, f.workId, f.sceneId, snap1!.id),
    ).toThrow(/未找到要删除/);
  });
});
