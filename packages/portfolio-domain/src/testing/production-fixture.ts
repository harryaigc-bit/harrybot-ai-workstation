export function first<T>(items: readonly T[]): T {
  const item = items[0];
  if (item === undefined) throw new Error('Missing fixture record.');
  return item;
}
export function sourceId(value: number): string {
  return `${value.toString(16).padStart(8, '0')}-1000-4000-8000-000000000000`;
}
export function productionFixture(): PortfolioProductionState {
  const projectId = sourceId(1),
    workId = sourceId(2),
    actOrEpisodeId = sourceId(3);
  const scope = { projectId, workId, actOrEpisodeId };
  const segmentScope = { ...scope, segmentId: sourceId(7) };
  const provenance = {
    sourceId: 'source-1',
    sourceRevision: '1',
    createdAt: '2026-10-10T00:00:00.000Z',
    confirmed: true,
  };
  return {
    schemaVersion: 'hairuibo-portfolio-production/1',
    projectId,
    works: [{ id: workId, projectId, kind: 'MOVIE' }],
    divisions: [{ id: actOrEpisodeId, projectId, workId, kind: 'ACT' }],
    timelines: [{ id: sourceId(4), ...scope, totalDurationSeconds: 600, displayScale: 1 }],
    nodes: [
      {
        id: sourceId(5),
        ...scope,
        timelineId: sourceId(4),
        order: 0,
        timeSeconds: 0,
        label: '开场',
        state: 'ACTIVE',
      },
      {
        id: sourceId(6),
        ...scope,
        timelineId: sourceId(4),
        order: 1,
        timeSeconds: 600,
        label: '尾声',
        state: 'ACTIVE',
      },
    ],
    segments: [
      {
        id: sourceId(7),
        ...scope,
        timelineId: sourceId(4),
        startNodeId: sourceId(5),
        endNodeId: sourceId(6),
        order: 0,
        durationSeconds: 600,
        sourceRevision: 1,
        state: 'ACTIVE',
      },
    ],
    promptBindings: [
      {
        id: sourceId(8),
        ...segmentScope,
        promptVariantId: 'pvar_model_1',
        promptVersionId: 'pver_model_1',
        provenance,
        stale: false,
        needsRegeneration: false,
      },
    ],
    characterBindings: [
      {
        id: sourceId(9),
        ...segmentScope,
        characterId: sourceId(10),
        role: 'LEAD',
        usage: '主角',
        selectedAssetIds: [sourceId(11)],
        provenance,
      },
    ],
    shots: [
      {
        shotId: sourceId(12),
        ...segmentScope,
        order: 0,
        coreShotId: 'shot-1',
        label: '镜头',
        notes: '',
        linkedAssetIds: [],
        manualConfirmed: false,
        state: 'ACTIVE',
        provenance,
      },
    ],
    shotPromptBindings: [
      {
        id: sourceId(13),
        ...segmentScope,
        shotId: sourceId(12),
        promptBindingId: sourceId(8),
        provenance,
      },
    ],
    generationSegments: [
      {
        generationSegmentId: sourceId(14),
        ...segmentScope,
        shotId: sourceId(12),
        coreGenerationSegmentId: 'segment-1',
        order: 0,
        durationSeconds: 15,
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        generationMode: 't2v',
        promptBindingId: sourceId(8),
        assetIds: [],
        capabilityVersion: 'test-declared/1',
        capabilityLimitSeconds: 15,
        capabilitySource: 'host_override',
        status: 'PLANNED',
        provenance,
      },
    ],
    packageBindings: [
      {
        id: sourceId(15),
        ...segmentScope,
        shotId: sourceId(12),
        generationSegmentId: sourceId(14),
        executionPackageId: sourceId(16),
        promptBindingId: sourceId(8),
        promptVersionId: 'pver_model_1',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        capabilityVersion: 'test-declared/1',
        status: 'PREPARED',
        createdAt: provenance.createdAt,
        provenance,
      },
    ],
    results: [
      {
        resultId: sourceId(17),
        ...segmentScope,
        shotId: sourceId(12),
        generationSegmentId: sourceId(14),
        executionPackageBindingId: sourceId(15),
        executionPackageId: sourceId(16),
        status: 'FAILED',
        durationSeconds: null,
        createdAt: provenance.createdAt,
        provenance,
      },
    ],
  };
}
import type { PortfolioProductionState } from '../production-contract';
