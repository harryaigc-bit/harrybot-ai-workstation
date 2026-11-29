import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  planEmptyPortfolioSegments,
  selectPortfolioFillTargets,
  assignPortfolioClips,
  mapClipsToPortfolioTargets,
  planH3SegmentDurations,
  alignSceneTimelineInState,
  H3_MAX_SEGMENT_SECONDS,
} from '@hairuibo/portfolio-production';
import { assertPortfolioProductionState } from '@hairuibo/portfolio-domain';
import { productionFixture } from '../../../../../packages/portfolio-domain/src/testing/production-fixture';
import { assertPortfolioHistory } from '../../../../../packages/portfolio-production/src/production-history';
it('uses only existing empty segments without mutating nodes or duration', () => {
  const s = productionFixture();
  s.promptBindings = [];
  s.characterBindings = [];
  s.shots = [];
  s.shotPromptBindings = [];
  s.generationSegments = [];
  s.packageBindings = [];
  s.results = [];
  for (const p of s.segments) delete p.adoptedPromptBindingId;
  const p = s.segments[0];
  if (!p) throw Error('fixture');
  const before = JSON.stringify(s);
  const layout = planEmptyPortfolioSegments(s, p.workId, p.actOrEpisodeId);
  expect(layout.length).toBeGreaterThan(0);
  expect(layout[0]?.segmentId).toBe(p.id);
  expect(JSON.stringify(s)).toBe(before);
  s.shots.push({ segmentId: p.id } as (typeof s.shots)[number]);
  expect(
    planEmptyPortfolioSegments(s, p.workId, p.actOrEpisodeId).some((x) => x.segmentId === p.id),
  ).toBe(false);
});
it('allows two H3 clips inside one existing 30s segment and rejects crossing a target boundary', () => {
  const targets = [
    { segmentId: 'a', sourceRevision: 1, durationSeconds: 30, startSeconds: 0 },
    { segmentId: 'b', sourceRevision: 1, durationSeconds: 10, startSeconds: 30 },
  ];
  expect(
    assignPortfolioClips(targets, [
      { id: 'c1', durationSeconds: 15 },
      { id: 'c2', durationSeconds: 15 },
      { id: 'c3', durationSeconds: 10 },
    ]).map((t) => t.coreSegmentIds),
  ).toEqual([['c1', 'c2'], ['c3']]);
  expect(() =>
    assignPortfolioClips(targets, [
      { id: 'c1', durationSeconds: 15 },
      { id: 'c2', durationSeconds: 14 },
      { id: 'c3', durationSeconds: 11 },
    ]),
  ).toThrow();
  expect(() =>
    assignPortfolioClips(targets, [
      { id: 'c1', durationSeconds: 30 },
      { id: 'c2', durationSeconds: 10 },
    ]),
  ).toThrow();
});

it('a manual batch can only select complete existing slots', () => {
  const targets = [
    { segmentId: 'a', sourceRevision: 1, durationSeconds: 30, startSeconds: 0 },
    { segmentId: 'b', sourceRevision: 1, durationSeconds: 10, startSeconds: 30 },
    { segmentId: 'c', sourceRevision: 1, durationSeconds: 20, startSeconds: 40 },
  ];
  expect(selectPortfolioFillTargets(targets, 40).map((t) => t.segmentId)).toEqual(['a', 'b']);
  expect(() => selectPortfolioFillTargets(targets, 35)).toThrow();
  expect(selectPortfolioFillTargets(targets)).toHaveLength(3);
});

it('plans exact H3 segment durations <= 15s and >= 5s summing cleanly to scene totals', () => {
  expect(H3_MAX_SEGMENT_SECONDS).toBe(15);
  const s480 = planH3SegmentDurations(480);
  expect(s480).toHaveLength(32);
  expect(s480.every((d) => d === 15)).toBe(true);
  expect(s480.reduce((sum, d) => sum + d, 0)).toBe(480);

  const s420 = planH3SegmentDurations(420);
  expect(s420).toHaveLength(28);
  expect(s420.every((d) => d === 15)).toBe(true);

  expect(planH3SegmentDurations(18)).toEqual([9, 9]);
  expect(planH3SegmentDurations(50)).toEqual([15, 15, 15, 5]);
  expect(planH3SegmentDurations(5)).toEqual([5]);
  expect(planH3SegmentDurations(33.3).reduce((a, b) => Math.round((a + b) * 10) / 10, 0)).toBe(33.3);
  expect(() => planH3SegmentDurations(4.9)).toThrow();
});

it('aligns empty and partially-occupied scene timelines to estimated duration while keeping production history valid', () => {
  const s = productionFixture();
  const unit = s.divisions[0]!;
  const actId = randomUUID();
  s.divisions.unshift({ id: actId, projectId: s.projectId, workId: s.works[0]!.id, kind: 'ACT' });
  unit.kind = 'SCENE';
  unit.parentActId = actId;

  // Clear bindings so all segments are empty, align to 480s.
  s.promptBindings = [];
  s.characterBindings = [];
  s.shots = [];
  s.shotPromptBindings = [];
  s.generationSegments = [];
  s.packageBindings = [];
  s.results = [];
  for (const seg of s.segments) delete seg.adoptedPromptBindingId;

  const beforeEmpty = structuredClone(s);
  expect(alignSceneTimelineInState(s, s.works[0]!.id, unit.id, 480)).toBe(true);
  assertPortfolioProductionState(s, s.projectId);
  assertPortfolioHistory(beforeEmpty, s);
  const activeEmptyAligned = s.segments
    .filter((seg) => seg.actOrEpisodeId === unit.id && seg.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  expect(activeEmptyAligned).toHaveLength(32);
  expect(activeEmptyAligned.reduce((sum, seg) => sum + seg.durationSeconds, 0)).toBe(480);
  // Idempotent when already aligned.
  expect(alignSceneTimelineInState(s, s.works[0]!.id, unit.id, 480)).toBe(false);

  // Occupy segment 0 and align total down to 60s; occupied segment 0 remains untouched.
  const firstSeg = activeEmptyAligned[0]!;
  const pbId = randomUUID();
  const pvId = randomUUID();
  const pverId = `pver_${randomUUID()}`;
  firstSeg.adoptedPromptBindingId = pbId;
  s.promptBindings.push({
    id: pbId,
    projectId: s.projectId,
    workId: s.works[0]!.id,
    actOrEpisodeId: unit.id,
    segmentId: firstSeg.id,
    promptVariantId: pvId,
    promptVersionId: pverId,
    stale: false,
    needsRegeneration: false,
    provenance: { sourceId: pverId, sourceRevision: '1', createdAt: '2026-11-22T00:00:00.000Z', confirmed: true },
  });
  const beforePartial = structuredClone(s);
  expect(alignSceneTimelineInState(s, s.works[0]!.id, unit.id, 60)).toBe(true);
  assertPortfolioProductionState(s, s.projectId);
  assertPortfolioHistory(beforePartial, s);
  const partialAligned = s.segments
    .filter((seg) => seg.actOrEpisodeId === unit.id && seg.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  expect(partialAligned[0]?.id).toBe(firstSeg.id);
  expect(partialAligned.reduce((sum, seg) => sum + seg.durationSeconds, 0)).toBe(60);
});

it('creates a new timeline from scratch when a scene has no timeline yet', () => {
  const s = productionFixture();
  s.works[0]!.kind = 'SHORT_DRAMA';
  const unit = s.divisions[0]!;
  unit.kind = 'EPISODE';
  s.timelines = [];
  s.nodes = [];
  s.segments = [];
  s.promptBindings = [];
  s.characterBindings = [];
  s.shots = [];
  s.shotPromptBindings = [];
  s.generationSegments = [];
  s.packageBindings = [];
  s.results = [];
  const before = structuredClone(s);
  expect(alignSceneTimelineInState(s, s.works[0]!.id, unit.id, 120)).toBe(true);
  assertPortfolioProductionState(s, s.projectId);
  assertPortfolioHistory(before, s);
  expect(
    s.segments
      .filter((seg) => seg.actOrEpisodeId === unit.id && seg.state === 'ACTIVE')
      .reduce((sum, seg) => sum + seg.durationSeconds, 0),
  ).toBe(120);
});

it('maps clips to targets cleanly on exact match or proportional boundary drift and rejects under-generated clips', () => {
  const targets = [
    { segmentId: 'a', sourceRevision: 1, durationSeconds: 15, startSeconds: 0 },
    { segmentId: 'b', sourceRevision: 1, durationSeconds: 15, startSeconds: 15 },
    { segmentId: 'c', sourceRevision: 1, durationSeconds: 15, startSeconds: 30 },
  ];
  expect(
    mapClipsToPortfolioTargets(targets, [
      { id: 'c1', durationSeconds: 15 },
      { id: 'c2', durationSeconds: 15 },
      { id: 'c3', durationSeconds: 15 },
    ]),
  ).toEqual({
    mode: 'exact',
    targets: [
      { ...targets[0], coreSegmentIds: ['c1'] },
      { ...targets[1], coreSegmentIds: ['c2'] },
      { ...targets[2], coreSegmentIds: ['c3'] },
    ],
  });

  const drifted1to1 = mapClipsToPortfolioTargets(targets, [
    { id: 'c1', durationSeconds: 12 },
    { id: 'c2', durationSeconds: 14 },
    { id: 'c3', durationSeconds: 13 },
  ]);
  expect(drifted1to1.mode).toBe('proportional');
  expect(drifted1to1.targets.map((t) => t.coreSegmentIds)).toEqual([['c1'], ['c2'], ['c3']]);

  const multiClip = mapClipsToPortfolioTargets(targets, [
    { id: 'c1', durationSeconds: 8 },
    { id: 'c2', durationSeconds: 7 },
    { id: 'c3', durationSeconds: 15 },
    { id: 'c4', durationSeconds: 6 },
    { id: 'c5', durationSeconds: 9 },
  ]);
  expect(multiClip.mode).toBe('exact');
  expect(multiClip.targets.map((t) => t.coreSegmentIds)).toEqual([['c1', 'c2'], ['c3'], ['c4', 'c5']]);

  expect(() =>
    mapClipsToPortfolioTargets(targets, [
      { id: 'c1', durationSeconds: 10 },
      { id: 'c2', durationSeconds: 10 },
    ]),
  ).toThrow();
});
