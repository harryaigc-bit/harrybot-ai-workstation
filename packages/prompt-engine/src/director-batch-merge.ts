import type {
  DirectorBeat,
  DirectorPlanningResult,
  DirectorShot,
  GenerationPlanningDirectorContext,
} from '@prompt-skills/h3-prompt-director';
import type { WorkspacePromptContext } from './context-adapter';
import { loadDirectorCore } from './core-loader';
import { projectWorkspaceGenerationPlanning } from './generation-planning';

type LegacyDirectorIR = DirectorPlanningResult['directorIR']['legacy'];

const roundTenth = (value: number): number => Math.round(value * 10) / 10;

export interface MergedBatchDirectorResult {
  planning: DirectorPlanningResult;
  generationPlanning: GenerationPlanningDirectorContext[];
  segmentIdMaps: Map<string, string>[];
}

/**
 * Merges one or more sequential DirectorPlanningResult batches into a single frozen
 * DirectorPlanningResult whose segment/shot IDs are unique, timeline offsets are contiguous,
 * and source/content fingerprints match `fullContext`.
 */
export async function mergeBatchedDirectorPlans(
  batches: readonly DirectorPlanningResult[],
  fullContext: WorkspacePromptContext,
  options?: { forceBatchNumbering?: boolean },
): Promise<MergedBatchDirectorResult> {
  if (batches.length === 0) {
    throw new TypeError('Cannot merge zero Director planning batches.');
  }
  const core = await loadDirectorCore();
  const first = batches[0]!;
  const multiBatch = batches.length > 1 || options?.forceBatchNumbering === true;
  const contextFingerprint = core.createContextFingerprint(fullContext.coreContext);
  const sourceFingerprint = first.creativeStrategy
    ? core.directorIRHash({
        context: contextFingerprint,
        creativeStrategy: first.creativeStrategy,
      })
    : contextFingerprint;

  if (!multiBatch && first.provenance.sourceFingerprint === sourceFingerprint) {
    const idMap = new Map(
      first.directorIR.legacy.segments.map((segment) => [segment.id, segment.id]),
    );
    const generationPlanning = await projectWorkspaceGenerationPlanning(first, fullContext);
    return {
      planning: first,
      generationPlanning,
      segmentIdMaps: [idMap],
    };
  }

  const firstClone = globalThis.structuredClone(first) as unknown as {
    directorIR: {
      irVersion: 'hairuibo-director-ir/2';
      creativeStrategy?: unknown;
      scenes: { id: string; title?: string; location?: string; time?: string; beats: DirectorBeat[]; shots: DirectorShot[] }[];
      legacy: LegacyDirectorIR;
    };
    provenance: Record<string, unknown>;
    creativeStrategy?: unknown;
    [key: string]: unknown;
  };

  const mergedSegments: LegacyDirectorIR['segments'] = [];
  const mergedStoryBeats: LegacyDirectorIR['storyBeats'] = [];
  const mergedRelationships: LegacyDirectorIR['relationships'] = [];
  const mergedContinuityFacts: LegacyDirectorIR['continuity']['facts'] = [];
  const mergedV2Beats: DirectorBeat[] = [];
  const mergedV2Shots: DirectorShot[] = [];
  const emotionArcBySubject = new Map<string, LegacyDirectorIR['emotionArcs'][number]>();
  const facialPlanBySubject = new Map<string, LegacyDirectorIR['facialPerformancePlans'][number]>();
  const subjectById = new Map<string, LegacyDirectorIR['subjects'][number]>();
  const refById = new Map<string, LegacyDirectorIR['references'][number]>();
  const constraintById = new Map<string, LegacyDirectorIR['constraints'][number]>();
  const segmentIdMaps: Map<string, string>[] = [];

  let timeOffset = 0;
  let globalSegOrder = 0;

  for (const [batchIndex, rawBatch] of batches.entries()) {
    const batch = globalThis.structuredClone(rawBatch);
    const legacy = batch.directorIR.legacy;
    const batchPrefix = multiBatch ? `b${batchIndex + 1}-` : '';

    for (const subject of legacy.subjects) {
      if (!subjectById.has(subject.id)) subjectById.set(subject.id, subject);
    }
    for (const ref of legacy.references) {
      if (!refById.has(ref.id)) refById.set(ref.id, ref);
    }
    for (const constraint of legacy.constraints) {
      if (!constraintById.has(constraint.id)) constraintById.set(constraint.id, constraint);
    }

    const relIdMap = new Map<string, string>();
    for (const rel of legacy.relationships) {
      const nextRelId = `${batchPrefix}${rel.id}`;
      relIdMap.set(rel.id, nextRelId);
      mergedRelationships.push({ ...rel, id: nextRelId });
    }

    const beatIdMap = new Map<string, string>();
    for (const beat of legacy.storyBeats) {
      const nextBeatId = `${batchPrefix}${beat.id}`;
      beatIdMap.set(beat.id, nextBeatId);
      mergedStoryBeats.push({
        ...beat,
        id: nextBeatId,
        order: mergedStoryBeats.length + 1,
        ...(beat.timeStart !== undefined ? { timeStart: roundTenth(beat.timeStart + timeOffset) } : {}),
        ...(beat.timeEnd !== undefined ? { timeEnd: roundTenth(beat.timeEnd + timeOffset) } : {}),
      });
    }

    const segIdMap = new Map<string, string>();
    const shotIdMap = new Map<string, string>();
    let batchDuration = 0;

    for (const segment of legacy.segments) {
      globalSegOrder += 1;
      const nextSegId = multiBatch ? `segment-${globalSegOrder}` : segment.id;
      segIdMap.set(segment.id, nextSegId);
      const nextSegStart = roundTenth(timeOffset + batchDuration);

      const remappedShots = segment.shots.map((shot, shotIdx) => {
        const nextShotId =
          multiBatch ? `${nextSegId}-shot-${shotIdx + 1}` : shot.id;
        shotIdMap.set(shot.id, nextShotId);
        return {
          ...shot,
          id: nextShotId,
          order: shotIdx + 1,
          timing: {
            ...shot.timing,
            globalStart: roundTenth(nextSegStart + shot.timing.start),
            globalEnd: roundTenth(nextSegStart + shot.timing.end),
          },
          actions: {
            ...shot.actions,
            events: shot.actions.events.map((evt, evtIdx) => ({
              ...evt,
              id: `${nextShotId}-action-${evtIdx + 1}`,
            })),
          },
          relationships: shot.relationships.map((rel) => ({
            ...rel,
            relationshipId: relIdMap.get(rel.relationshipId) ?? rel.relationshipId,
          })),
        };
      });

      mergedSegments.push({
        ...segment,
        id: nextSegId,
        order: globalSegOrder,
        startSeconds: nextSegStart,
        storyBeatIds: segment.storyBeatIds.map((bid) => beatIdMap.get(bid) ?? bid),
        shots: remappedShots,
      });

      batchDuration = roundTenth(batchDuration + segment.durationSeconds);
    }

    segmentIdMaps.push(segIdMap);

    for (const fact of legacy.continuity.facts) {
      mergedContinuityFacts.push({
        ...fact,
        segmentId: segIdMap.get(fact.segmentId) ?? fact.segmentId,
      });
    }

    for (const arc of legacy.emotionArcs) {
      const shiftedStages = arc.stages.map((stage) => ({
        ...stage,
        timeStart: roundTenth(stage.timeStart + timeOffset),
        timeEnd: roundTenth(stage.timeEnd + timeOffset),
      }));
      const existing = emotionArcBySubject.get(arc.subjectId);
      if (existing) {
        existing.stages.push(...shiftedStages);
      } else {
        emotionArcBySubject.set(arc.subjectId, {
          subjectId: arc.subjectId,
          stages: shiftedStages,
        });
      }
    }

    for (const facialPlan of legacy.facialPerformancePlans) {
      const shiftedStages = facialPlan.stages.map((stage) => ({
        ...stage,
        timeStart: roundTenth(stage.timeStart + timeOffset),
        timeEnd: roundTenth(stage.timeEnd + timeOffset),
      }));
      const existing = facialPlanBySubject.get(facialPlan.subjectId);
      if (existing) {
        existing.stages.push(...shiftedStages);
      } else {
        facialPlanBySubject.set(facialPlan.subjectId, {
          subjectId: facialPlan.subjectId,
          stages: shiftedStages,
        });
      }
    }

    for (const scene of batch.directorIR.scenes) {
      for (const beat of scene.beats) {
        mergedV2Beats.push({
          ...beat,
          id: beatIdMap.get(beat.id) ?? `${batchPrefix}${beat.id}`,
        });
      }
      for (const shot of scene.shots) {
        mergedV2Shots.push({
          ...shot,
          id: shotIdMap.get(shot.id) ?? `${batchPrefix}${shot.id}`,
        });
      }
    }

    timeOffset = roundTenth(timeOffset + batchDuration);
  }

  const baseLegacy = firstClone.directorIR.legacy;
  const { metadata: baseMetadata, ...restLegacy } = baseLegacy;
  const legacyBody = {
    ...restLegacy,
    sourceContext: {
      ...baseLegacy.sourceContext,
      targetDurationSeconds: fullContext.coreContext.targetDuration ?? timeOffset,
    },
    subjects: [...subjectById.values()],
    references: [...refById.values()],
    constraints: [...constraintById.values()],
    relationships: mergedRelationships,
    storyBeats: mergedStoryBeats,
    emotionArcs: [...emotionArcBySubject.values()],
    facialPerformancePlans: [...facialPlanBySubject.values()],
    segments: mergedSegments,
    globalDirection: {
      ...baseLegacy.globalDirection,
      narrativePriority: {
        ...baseLegacy.globalDirection.narrativePriority,
        beats: mergedStoryBeats.map((beat: LegacyDirectorIR['storyBeats'][number]) => beat.event),
      },
    },
    continuity: {
      ...baseLegacy.continuity,
      facts: mergedContinuityFacts,
    },
  };

  const contentFingerprint = core.directorIRContentFingerprint(
    legacyBody as unknown as Parameters<typeof core.directorIRContentFingerprint>[0],
  );
  const mergedLegacy = {
    ...legacyBody,
    metadata: {
      ...baseMetadata,
      sourceFingerprint,
      contentFingerprint,
    },
  } as unknown as LegacyDirectorIR;

  const legacyIssues = core.inspectDirectorIR(mergedLegacy);
  if (legacyIssues.length > 0) {
    throw new TypeError(
      `Invalid merged legacy Director IR: ${legacyIssues.map((e) => `${e.path}: ${e.message}`).join('; ')}`,
    );
  }

  const baseScene = firstClone.directorIR.scenes[0]!;
  const sceneId = fullContext.coreContext.chapter?.id ?? baseScene.id;
  const mergedDirectorIR = {
    ...firstClone.directorIR,
    scenes: [
      {
        ...baseScene,
        id: sceneId,
        beats: mergedV2Beats,
        shots: mergedV2Shots,
      },
    ],
    legacy: mergedLegacy,
  };

  const v2Validation = core.validateDirectorIRV2(mergedDirectorIR);
  if (!v2Validation.valid) {
    throw new TypeError(
      `Invalid merged Director IR v2: ${v2Validation.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`,
    );
  }

  const mergedPlanning = core.deepFreezeDirectorIR({
    ...firstClone,
    directorIR: mergedDirectorIR,
    provenance: {
      ...firstClone.provenance,
      sourceFingerprint,
      contentFingerprint,
    },
  }) as unknown as DirectorPlanningResult;

  const generationPlanning = await projectWorkspaceGenerationPlanning(mergedPlanning, fullContext);
  return {
    planning: mergedPlanning,
    generationPlanning,
    segmentIdMaps,
  };
}
