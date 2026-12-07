import { describe, expect, it } from 'vitest';
import { assertPortfolioProductionState, createEmptyPortfolioProduction } from './index';
import { productionFixture, sourceId, first } from './testing/production-fixture';

const projectId = sourceId(1);
function second<T>(items: readonly T[]): T {
  return first(items.slice(1));
}
function rejected(value: unknown, code: string): void {
  let thrown: unknown;
  try {
    assertPortfolioProductionState(value, projectId);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toMatchObject({ code });
}

describe('A01 public portfolio identity and parent contracts', () => {
  it('exports the one reusable pure production validator and empty contract', () => {
    expect(assertPortfolioProductionState).toBeTypeOf('function');
    expect(createEmptyPortfolioProduction).toBeTypeOf('function');
  });
  it('accepts the complete ID-only graph without changing stable IDs or data', () => {
    const value = productionFixture();
    const before = structuredClone(value);
    assertPortfolioProductionState(value, projectId);
    expect(value).toEqual(before);
    expect(value.segments[0]?.durationSeconds).toBe(600);
  });
  it('starts without business facts in an independent Workspace state', () => {
    const empty = createEmptyPortfolioProduction(projectId);
    assertPortfolioProductionState(empty, projectId);
    expect(empty).not.toHaveProperty('workspace');
    expect(empty).not.toHaveProperty('promptText');
  });
  it('rejects a different Project even when all internal references agree', () => {
    const value = productionFixture();
    value.projectId = sourceId(90);
    rejected(value, 'HAIRUIBO_PTF_E_0002');
  });
  it('rejects a child reference owned by another Project', () => {
    const value = productionFixture();
    first(value.shots).projectId = sourceId(90);
    rejected(value, 'HAIRUIBO_PTF_E_0002');
  });
  it('rejects a division with no matching work parent', () => {
    const value = productionFixture();
    first(value.divisions).workId = sourceId(90);
    rejected(value, 'HAIRUIBO_PTF_E_0003');
  });
  it('rejects movie episode and short-drama act mismatch', () => {
    const value = productionFixture();
    first(value.divisions).kind = 'EPISODE';
    rejected(value, 'HAIRUIBO_PTF_E_0003');
    first(value.works).kind = 'SHORT_DRAMA';
    first(value.divisions).kind = 'ACT';
    rejected(value, 'HAIRUIBO_PTF_E_0003');
  });
  it('rejects a cross-work child despite a real division ID', () => {
    const value = productionFixture();
    first(value.nodes).workId = sourceId(90);
    rejected(value, 'HAIRUIBO_PTF_E_0003');
  });
  it('rejects a generation binding under the wrong business segment', () => {
    const value = productionFixture();
    first(value.generationSegments).segmentId = sourceId(90);
    rejected(value, 'HAIRUIBO_PTF_E_0003');
  });
  it('rejects package/result provenance for a different generation parent', () => {
    const value = productionFixture();
    first(value.packageBindings).generationSegmentId = sourceId(90);
    rejected(value, 'HAIRUIBO_PTF_E_0003');
  });
  it('rejects duplicate business identity rather than overwriting history', () => {
    const value = productionFixture();
    value.nodes.push(structuredClone(first(value.nodes)));
    rejected(value, 'HAIRUIBO_PTF_E_0001');
  });
  it('rejects missing UUID and unsafe Core archive identifiers', () => {
    const value = productionFixture();
    first(value.nodes).id = 'node-1';
    rejected(value, 'HAIRUIBO_PTF_E_0001');
    const other = productionFixture();
    first(other.promptBindings).promptVersionId = '../private';
    rejected(other, 'HAIRUIBO_PTF_E_0001');
  });
  it('allows model-specific generation limits without changing the 600 second business segment', () => {
    const value = productionFixture();
    first(value.generationSegments).targetModel = 'seedance_2_0';
    first(value.generationSegments).modelVersion = '2.0';
    first(value.generationSegments).durationSeconds = 20;
    first(value.generationSegments).capabilityLimitSeconds = 20;
    first(value.packageBindings).targetModel = 'seedance_2_0';
    first(value.packageBindings).modelVersion = '2.0';
    assertPortfolioProductionState(value, projectId);
    expect(value.segments[0]?.durationSeconds).toBe(600);
  });
  it('rejects exceeding declared generation capability and negative timeline duration', () => {
    const value = productionFixture();
    first(value.generationSegments).durationSeconds = 16;
    rejected(value, 'HAIRUIBO_PTF_E_0001');
    const other = productionFixture();
    first(other.timelines).totalDurationSeconds = -1;
    rejected(other, 'HAIRUIBO_PTF_E_0001');
  });
  it('rejects nonadjacent boundaries and mismatched business duration', () => {
    const value = productionFixture();
    first(value.segments).durationSeconds = 15;
    rejected(value, 'HAIRUIBO_PTF_E_0003');
  });
  it('enforces 12 Unicode characters and does not accept crossed nodes', () => {
    const value = productionFixture();
    first(value.nodes).label = '甲'.repeat(13);
    rejected(value, 'HAIRUIBO_PTF_E_0001');
    const other = productionFixture();
    second(other.nodes).timeSeconds = 0;
    rejected(other, 'HAIRUIBO_PTF_E_0001');
  });
  it('rejects unknown or secret fields instead of becoming a second facts store', () => {
    rejected({ ...productionFixture(), apiKey: 'secret' }, 'HAIRUIBO_PTF_E_0001');
    rejected(
      { ...productionFixture(), workspace: { promptText: 'copied' } },
      'HAIRUIBO_PTF_E_0001',
    );
  });
  it('accepts a short-drama episode without creating a film/profile default', () => {
    const value = productionFixture();
    first(value.works).kind = 'SHORT_DRAMA';
    first(value.divisions).kind = 'EPISODE';
    assertPortfolioProductionState(value, projectId);
    expect(value).not.toHaveProperty('creativeProfile');
  });
  it('rejects choosing a failed Video Result as an adopted playable result', () => {
    const value = productionFixture();
    first(value.generationSegments).adoptedResultId = first(value.results).resultId;
    rejected(value, 'HAIRUIBO_PTF_E_0003');
  });
  it('rejects a self-referential previous-segment lineage', () => {
    const value = productionFixture();
    first(value.segments).previousSegmentIds = [first(value.segments).id];
    rejected(value, 'HAIRUIBO_PTF_E_0003');
  });
  it('accepts a cleared empty timeline with zero duration and rejects positive duration with zero active nodes', () => {
    const validCleared = productionFixture();
    first(validCleared.timelines).totalDurationSeconds = 0;
    for (const node of validCleared.nodes) node.state = 'ARCHIVED';
    for (const seg of validCleared.segments) seg.state = 'ARCHIVED';
    expect(() => assertPortfolioProductionState(validCleared, projectId)).not.toThrow();

    const invalidCleared = productionFixture();
    first(invalidCleared.timelines).totalDurationSeconds = 10;
    for (const node of invalidCleared.nodes) node.state = 'ARCHIVED';
    for (const seg of invalidCleared.segments) seg.state = 'ARCHIVED';
    rejected(invalidCleared, 'HAIRUIBO_PTF_E_0001');
  });
  it('validates optional sceneSnapshots shapes and parent references', () => {
    const valid = productionFixture();
    const div = first(valid.divisions);
    const tl = first(valid.timelines);
    const seg = first(valid.segments);
    valid.sceneSnapshots = [
      {
        id: '11111111-1111-4111-8111-111111111199',
        projectId,
        workId: div.workId,
        actOrEpisodeId: div.id,
        timelineId: tl.id,
        createdAt: '2026-11-23T09:00:00.000Z',
        reason: '覆盖生成前自动备份',
        totalDurationSeconds: seg.durationSeconds,
        nodes: valid.nodes.map((n) => ({
          id: n.id,
          order: n.order,
          timeSeconds: n.timeSeconds,
          label: n.label,
        })),
        segments: [
          {
            id: seg.id,
            order: seg.order,
            durationSeconds: seg.durationSeconds,
            ...(seg.adoptedPromptBindingId
              ? { adoptedPromptBindingId: seg.adoptedPromptBindingId }
              : {}),
          },
        ],
      },
    ];
    expect(() => assertPortfolioProductionState(valid, projectId)).not.toThrow();

    const badParent = structuredClone(valid);
    badParent.sceneSnapshots![0]!.nodes[0]!.id = '99999999-9999-4999-8999-999999999999';
    rejected(badParent, 'HAIRUIBO_PTF_E_0003');
  });

  it('validates optional plannedCharacters/plannedScenes/plannedProps string lists on segments and snapshots', () => {
    const valid = productionFixture();
    const div = first(valid.divisions);
    const tl = first(valid.timelines);
    const seg = first(valid.segments);
    seg.plannedCharacters = ['林之夏'];
    seg.plannedScenes = ['古城长街'];
    seg.plannedProps = [];
    valid.sceneSnapshots = [
      {
        id: '11111111-1111-4111-8111-111111111198',
        projectId,
        workId: div.workId,
        actOrEpisodeId: div.id,
        timelineId: tl.id,
        createdAt: '2026-11-23T09:00:00.000Z',
        reason: '分段实体持久化校验',
        totalDurationSeconds: seg.durationSeconds,
        nodes: valid.nodes.map((n) => ({
          id: n.id,
          order: n.order,
          timeSeconds: n.timeSeconds,
          label: n.label,
        })),
        segments: [
          {
            id: seg.id,
            order: seg.order,
            durationSeconds: seg.durationSeconds,
            plannedCharacters: ['林之夏'],
            plannedScenes: ['古城长街'],
            plannedProps: [],
          },
        ],
      },
    ];
    expect(() => assertPortfolioProductionState(valid, projectId)).not.toThrow();

    const dup = structuredClone(valid);
    first(dup.segments).plannedCharacters = ['林之夏', '林之夏'];
    rejected(dup, 'HAIRUIBO_PTF_E_0001');
  });

  it('enforces M18 coverage mode, focal length bounds, and segment offset limits while keeping linear states valid', () => {
    const movieState = productionFixture();
    const movieSeg = first(movieState.segments);
    movieSeg.productionMode = 'COVERAGE';
    movieSeg.sourceBeatId = sourceId(501);
    const setupShot = first(movieState.shots);
    setupShot.coverageRole = 'CU';
    setupShot.cameraSlot = 'CAM_B_35MM';
    setupShot.lensMm = 35;
    setupShot.axisSide = 'LEFT';
    setupShot.targetCharacterIds = [sourceId(502)];
    setupShot.coverageStartOffsetSec = 0;
    setupShot.coverageDurationSec = movieSeg.durationSeconds;
    expect(() => assertPortfolioProductionState(movieState, projectId)).not.toThrow();

    // SHORT_DRAMA must never enter COVERAGE mode
    const shortDramaState = productionFixture();
    first(shortDramaState.works).kind = 'SHORT_DRAMA';
    first(shortDramaState.divisions).kind = 'EPISODE';
    first(shortDramaState.segments).productionMode = 'COVERAGE';
    rejected(shortDramaState, 'HAIRUIBO_PTF_E_0001');

    // Lens out of [12, 300] rejected
    const badLens = structuredClone(movieState);
    first(badLens.shots).lensMm = 8;
    rejected(badLens, 'HAIRUIBO_PTF_E_0001');

    // Coverage offset + duration exceeding Beat duration rejected
    const badWindow = structuredClone(movieState);
    first(badWindow.shots).coverageStartOffsetSec = 4;
    first(badWindow.shots).coverageDurationSec = movieSeg.durationSeconds;
    rejected(badWindow, 'HAIRUIBO_PTF_E_0001');
  });
});
