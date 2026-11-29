import { describe, expect, it } from 'vitest';
import type { WorkspaceDirectorResult } from '@hairuibo/prompt-domain';
import { compileWorkspaceModel, loadDirectorCore, mergeBatchedDirectorPlans } from './index';
import type { WorkspacePromptContext } from './context-adapter';
// @ts-expect-error untyped mjs fixture helper
import { createPublicNeutralFixture } from '../tests/support/neutral-planning.mjs';

describe('mergeBatchedDirectorPlans', () => {
  it('merges multiple DirectorPlanningResult batches into a single compilable frozen plan', async () => {
    const core = await loadDirectorCore();
    const fixOne = (await createPublicNeutralFixture('t2v')) as {
      director: WorkspaceDirectorResult;
    };
    const fixTwo = (await createPublicNeutralFixture(
      't2v',
      fixOne.director.context.coreContext.project?.id,
    )) as {
      director: WorkspaceDirectorResult;
    };
    const batchOne = fixOne.director;
    const batchTwo = fixTwo.director;

    const fullCoreContext = {
      ...batchOne.context.coreContext,
      targetDuration:
        batchOne.planning.directorIR.legacy.segments.reduce((s, item) => s + item.durationSeconds, 0) +
        batchTwo.planning.directorIR.legacy.segments.reduce((s, item) => s + item.durationSeconds, 0),
    };
    const fullContext = {
      ...batchOne.context,
      sourceFingerprint: core.createContextFingerprint(fullCoreContext),
      coreContext: fullCoreContext,
    } as WorkspacePromptContext;

    const merged = await mergeBatchedDirectorPlans(
      [batchOne.planning, batchTwo.planning],
      fullContext,
    );

    const legacySegs = merged.planning.directorIR.legacy.segments;
    const expectedCount =
      batchOne.planning.directorIR.legacy.segments.length +
      batchTwo.planning.directorIR.legacy.segments.length;
    expect(legacySegs).toHaveLength(expectedCount);
    expect(new Set(legacySegs.map((s) => s.id)).size).toBe(expectedCount);

    const v2Shots = merged.planning.directorIR.scenes.flatMap((scene) => scene.shots);
    const legacyShots = legacySegs.flatMap((segment) => segment.shots);
    expect(v2Shots).toHaveLength(legacyShots.length);
    expect(new Set(legacyShots.map((shot) => shot.id)).size).toBe(legacyShots.length);

    // Every segment starts right where the previous one ended.
    let expectedStart = 0;
    for (const segment of legacySegs) {
      expect(segment.startSeconds).toBeCloseTo(expectedStart, 1);
      expectedStart = Math.round((expectedStart + segment.durationSeconds) * 10) / 10;
    }

    // Core validators must accept the merged Director IR.
    expect(core.inspectDirectorIR(merged.planning.directorIR.legacy)).toEqual([]);
    expect(core.validateDirectorIRV2(merged.planning.directorIR).valid).toBe(true);

    // Compile one shot from Batch 1 and one shot from Batch 2 using compileWorkspaceModel.
    const mergedDirector = {
      resultId: 'res-merged-1',
      planning: merged.planning,
      sourceFingerprint: fullContext.sourceFingerprint,
      context: fullContext,
      generationPlanning: merged.generationPlanning,
    };
    const createdAt = '2026-11-22T15:00:00.000Z';
    const firstBatchShotId = legacySegs[0]!.shots[0]!.id;
    const secondBatchSegStartIdx = batchOne.planning.directorIR.legacy.segments.length;
    const secondBatchShotId = legacySegs[secondBatchSegStartIdx]!.shots[0]!.id;

    const compiledFirst = await compileWorkspaceModel({
      director: mergedDirector,
      selection: fullContext.configuration,
      createdAt,
      shotId: firstBatchShotId,
    });
    expect(compiledFirst.version.shotId).toBe(firstBatchShotId);

    const compiledSecond = await compileWorkspaceModel({
      director: mergedDirector,
      selection: fullContext.configuration,
      createdAt,
      history: compiledFirst.history,
      shotId: secondBatchShotId,
    });
    expect(compiledSecond.version.shotId).toBe(secondBatchShotId);
    expect(compiledSecond.history.core.versions).toHaveLength(2);
  }, 60_000);

  it('produces identical Batch 1 IDs and compilable IR with forceBatchNumbering across incremental merges', async () => {
    const core = await loadDirectorCore();
    const fixOne = (await createPublicNeutralFixture('t2v')) as {
      director: WorkspaceDirectorResult;
    };
    const fixTwo = (await createPublicNeutralFixture(
      't2v',
      fixOne.director.context.coreContext.project?.id,
    )) as {
      director: WorkspaceDirectorResult;
    };
    const batchOne = fixOne.director;
    const batchTwo = fixTwo.director;
    const fullCoreContext = {
      ...batchOne.context.coreContext,
      targetDuration:
        batchOne.planning.directorIR.legacy.segments.reduce((s, item) => s + item.durationSeconds, 0) +
        batchTwo.planning.directorIR.legacy.segments.reduce((s, item) => s + item.durationSeconds, 0),
    };
    const fullContext = {
      ...batchOne.context,
      sourceFingerprint: core.createContextFingerprint(fullCoreContext),
      coreContext: fullCoreContext,
    } as WorkspacePromptContext;

    const incrementalBatch1 = await mergeBatchedDirectorPlans([batchOne.planning], fullContext, {
      forceBatchNumbering: true,
    });
    const fullMerged = await mergeBatchedDirectorPlans(
      [batchOne.planning, batchTwo.planning],
      fullContext,
      { forceBatchNumbering: true },
    );

    const b1Segs = incrementalBatch1.planning.directorIR.legacy.segments;
    const finalB1Segs = fullMerged.planning.directorIR.legacy.segments.slice(0, b1Segs.length);
    expect(b1Segs.map((seg) => seg.id)).toEqual(finalB1Segs.map((seg) => seg.id));
    expect(b1Segs.flatMap((seg) => seg.shots.map((shot) => shot.id))).toEqual(
      finalB1Segs.flatMap((seg) => seg.shots.map((shot) => shot.id)),
    );
    expect(core.inspectDirectorIR(incrementalBatch1.planning.directorIR.legacy)).toEqual([]);
    expect(core.validateDirectorIRV2(incrementalBatch1.planning.directorIR).valid).toBe(true);

    const compiledBatch1 = await compileWorkspaceModel({
      director: {
        resultId: 'res-incremental-1',
        planning: incrementalBatch1.planning,
        sourceFingerprint: fullContext.sourceFingerprint,
        context: fullContext,
        generationPlanning: incrementalBatch1.generationPlanning,
      },
      selection: fullContext.configuration,
      createdAt: '2026-11-23T15:00:00.000Z',
      shotId: b1Segs[0]!.shots[0]!.id,
    });
    expect(compiledBatch1.version.shotId).toBe(b1Segs[0]!.shots[0]!.id);
  }, 60_000);
});
