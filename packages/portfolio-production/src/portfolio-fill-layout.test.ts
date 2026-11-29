import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { assertPortfolioProductionState, type PortfolioProductionState } from '@hairuibo/portfolio-domain';
import { assertPortfolioHistory } from './production-history';
import {
  clearSceneSegmentsInState,
  ensureSceneSegmentsForFill,
  removeSegmentInState,
} from './scene-duration-plan';
import { normalizeTimelinePrecision } from './timeline-precision';

function createSceneFixture(durations: readonly number[]): {
  projectId: string;
  workId: string;
  actId: string;
  sceneId: string;
  state: PortfolioProductionState;
} {
  const projectId = randomUUID();
  const workId = randomUUID();
  const actId = randomUUID();
  const sceneId = randomUUID();
  const state: PortfolioProductionState = {
    schemaVersion: 'hairuibo-portfolio-production/1',
    projectId,
    works: [{ id: workId, projectId, kind: 'MOVIE' }],
    divisions: [
      { id: actId, projectId, workId, kind: 'ACT' },
      { id: sceneId, projectId, workId, kind: 'SCENE', parentActId: actId },
    ],
    timelines: [],
    nodes: [],
    segments: [],
    promptBindings: [],
    characterBindings: [],
    shots: [],
    shotPromptBindings: [],
    generationSegments: [],
    packageBindings: [],
    results: [],
  };
  ensureSceneSegmentsForFill(state, workId, sceneId, durations);
  assertPortfolioProductionState(state, projectId);
  return { projectId, workId, actId, sceneId, state };
}

describe('portfolio segment removal, scene clear, and auto-fill segment layout', () => {
  it('removes first, middle (with stitch), last, and final remaining segment cleanly', () => {
    const { projectId, workId, sceneId, state } = createSceneFixture([10, 12, 8, 15]);
    const active = () =>
      state.segments
        .filter((s) => s.actOrEpisodeId === sceneId && s.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order);

    // Bind something onto the 2nd and 4th segments so we verify bindings stay attached on remaining segments.
    const secondId = active()[1]!.id;
    const fourthId = active()[3]!.id;
    state.segments.find((s) => s.id === secondId)!.linkedAssetIds = [randomUUID()];
    state.segments.find((s) => s.id === fourthId)!.linkedAssetIds = [randomUUID()];

    // Remove middle segment (3rd, order 2, duration 8s).
    let prev = structuredClone(state);
    const middleId = active()[2]!.id;
    const stitch = removeSegmentInState(state, middleId, true);
    expect(stitch).toBeDefined();
    assertPortfolioProductionState(state, projectId);
    assertPortfolioHistory(prev, state, undefined, stitch);
    expect(active().map((s) => s.durationSeconds)).toEqual([10, 12, 15]);
    expect(state.timelines[0]?.totalDurationSeconds).toBe(37);
    expect(active()[2]!.id).toBe(fourthId);

    // Remove first segment (10s).
    prev = structuredClone(state);
    const firstStitch = removeSegmentInState(state, active()[0]!.id, true);
    expect(firstStitch).toBeUndefined();
    assertPortfolioProductionState(state, projectId);
    assertPortfolioHistory(prev, state, undefined, firstStitch);
    expect(active().map((s) => s.durationSeconds)).toEqual([12, 15]);
    expect(state.nodes.filter((n) => n.state === 'ACTIVE').map((n) => n.timeSeconds)).toEqual([0, 12, 27]);
    expect(state.timelines[0]?.totalDurationSeconds).toBe(27);

    // Remove last segment (15s).
    prev = structuredClone(state);
    const lastStitch = removeSegmentInState(state, fourthId, true);
    expect(lastStitch).toBeUndefined();
    assertPortfolioProductionState(state, projectId);
    assertPortfolioHistory(prev, state, undefined, lastStitch);
    expect(active().map((s) => s.durationSeconds)).toEqual([12]);
    expect(state.timelines[0]?.totalDurationSeconds).toBe(12);

    // Remove final remaining segment -> timeline has 0 active segments & 0 duration, and remains valid!
    prev = structuredClone(state);
    const finalStitch = removeSegmentInState(state, secondId, true);
    expect(finalStitch).toBeUndefined();
    normalizeTimelinePrecision(state);
    assertPortfolioProductionState(state, projectId);
    assertPortfolioHistory(prev, state, undefined, finalStitch);
    expect(active()).toHaveLength(0);
    expect(state.timelines[0]?.totalDurationSeconds).toBe(0);

    // Recreate segments on the cleared timeline via ensureSceneSegmentsForFill.
    const rebuilt = ensureSceneSegmentsForFill(state, workId, sceneId, [15, 15, 10]);
    assertPortfolioProductionState(state, projectId);
    expect(rebuilt.map((s) => s.durationSeconds)).toEqual([15, 15, 10]);
    expect(state.timelines[0]?.totalDurationSeconds).toBe(40);
  });

  it('clears all active segments and preserves history, and preserves occupied segments during fill layout', () => {
    const { projectId, workId, sceneId, state } = createSceneFixture([10, 10, 10]);
    const prev = structuredClone(state);
    const changed = clearSceneSegmentsInState(state, workId, sceneId, true);
    expect(changed).toBe(true);
    assertPortfolioProductionState(state, projectId);
    assertPortfolioHistory(prev, state);
    expect(state.segments.filter((s) => s.state === 'ACTIVE')).toHaveLength(0);
    expect(state.nodes.filter((n) => n.state === 'ACTIVE')).toHaveLength(0);
    expect(state.timelines[0]?.totalDurationSeconds).toBe(0);

    // Fill when empty creates exact segments, and when one is occupied it preserves occupied + appends new.
    const firstFill = ensureSceneSegmentsForFill(state, workId, sceneId, [12, 15]);
    assertPortfolioProductionState(state, projectId);
    expect(firstFill.map((s) => s.durationSeconds)).toEqual([12, 15]);

    // Mark first segment as occupied and leave second empty; second fill must keep first untouched and replace/append after it.
    firstFill[0]!.linkedAssetIds = [randomUUID()];
    const secondFill = ensureSceneSegmentsForFill(state, workId, sceneId, [15, 8]);
    assertPortfolioProductionState(state, projectId);
    const active = state.segments
      .filter((s) => s.actOrEpisodeId === sceneId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    expect(active.map((s) => s.durationSeconds)).toEqual([12, 15, 8]);
    expect(active[0]!.id).toBe(firstFill[0]!.id);
    expect(secondFill.map((s) => s.durationSeconds)).toEqual([15, 8]);
    expect(state.timelines[0]?.totalDurationSeconds).toBe(35);
  });

  it('alignSceneTimelineInState honors explicit uneven segmentDurations and stays idempotent', async () => {
    const { alignSceneTimelineInState } = await import('./scene-duration-plan');
    const { projectId, workId, sceneId, state } = createSceneFixture([15, 15, 10]);

    const firstChanged = alignSceneTimelineInState(state, workId, sceneId, 40, {
      maxSegmentSeconds: 15,
      segmentDurations: [8, 12, 9, 11],
      replaceEmptySegments: true,
    });
    expect(firstChanged).toBe(true);
    assertPortfolioProductionState(state, projectId);
    const active = state.segments
      .filter((s) => s.actOrEpisodeId === sceneId && s.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    expect(active.map((s) => s.durationSeconds)).toEqual([8, 12, 9, 11]);
    expect(state.timelines[0]?.totalDurationSeconds).toBe(40);

    const secondChanged = alignSceneTimelineInState(state, workId, sceneId, 40, {
      maxSegmentSeconds: 15,
      segmentDurations: [8, 12, 9, 11],
      replaceEmptySegments: true,
    });
    expect(secondChanged).toBe(false);
  });
});
