import { describe, expect, it } from 'vitest';
import { createEmptyPortfolioProduction } from '@hairuibo/portfolio-domain';
import * as boundary from './index';

// Authored contract fixture; never an executable-template or production-source claim.
const projectId = '00000001-1000-4000-8000-000000000000';
const workId = '00000002-1000-4000-8000-000000000000';
const actOrEpisodeId = '00000003-1000-4000-8000-000000000000';
const segmentId = '00000004-1000-4000-8000-000000000000';
function fixture() {
  const state = createEmptyPortfolioProduction(projectId);
  state.works.push({ id: workId, projectId, kind: 'MOVIE' });
  state.divisions.push({ id: actOrEpisodeId, workId, projectId, kind: 'ACT' });
  state.timelines.push({
    id: 'timeline',
    projectId,
    workId,
    actOrEpisodeId,
    totalDurationSeconds: 600,
    displayScale: 1,
  });
  state.nodes.push(
    {
      id: 'start',
      projectId,
      workId,
      actOrEpisodeId,
      timelineId: 'timeline',
      order: 0,
      timeSeconds: 0,
      label: '开场',
      state: 'ACTIVE',
    },
    {
      id: 'end',
      projectId,
      workId,
      actOrEpisodeId,
      timelineId: 'timeline',
      order: 1,
      timeSeconds: 600,
      label: '结束',
      state: 'ACTIVE',
    },
  );
  state.segments.push({
    id: segmentId,
    projectId,
    workId,
    actOrEpisodeId,
    timelineId: 'timeline',
    startNodeId: 'start',
    endNodeId: 'end',
    order: 0,
    durationSeconds: 600,
    sourceRevision: 1,
    state: 'ACTIVE',
  });
  return state;
}
const selection = { projectId, workId, actOrEpisodeId, mode: 'DIVISION' as const };

describe('M11-A01 public domain boundaries', () => {
  it('exports callable public boundaries and a domain-specific failure type', () => {
    expect(boundary.assertWorkflowSelection).toBeTypeOf('function');
    expect(boundary.classifyWorkflowPlan).toBeTypeOf('function');
    expect(boundary.freezeWorkflowSnapshot).toBeTypeOf('function');
    expect(() => boundary.assertWorkflowSelection({}, fixture())).toThrow(
      boundary.WorkflowContractError,
    );
  });
  it('accepts a 600-second business interval without a generation cap', () => {
    const state = fixture();
    expect(
      boundary.assertWorkflowSelection({ ...selection, mode: 'SEGMENT', segmentId }, state),
    ).toBeUndefined();
    expect(state.segments[0]?.durationSeconds).toBe(600);
  });
  it('rejects a different project', () => {
    expect(() =>
      boundary.assertWorkflowSelection({ ...selection, projectId: workId }, fixture()),
    ).toThrow();
  });
  it('rejects a child from another work', () => {
    expect(() =>
      boundary.assertWorkflowSelection({ ...selection, workId: segmentId }, fixture()),
    ).toThrow();
  });
  it('rejects a Movie Episode and accepts actual Drama Episode', () => {
    const state = fixture();
    const division = state.divisions[0];
    const work = state.works[0];
    if (!division || !work) throw new Error('Fixture missing.');
    division.kind = 'EPISODE';
    expect(() => boundary.assertWorkflowSelection(selection, state)).toThrow();
    work.kind = 'SHORT_DRAMA';
    expect(boundary.assertWorkflowSelection(selection, state)).toBeUndefined();
  });
  it('rejects whole-work, extraneous segment and incomplete selection shapes', () => {
    for (const value of [
      { ...selection, mode: 'WORK' },
      { ...selection, segmentId },
      { ...selection, mode: 'SEGMENT' },
      { ...selection, path: 'C:/secret' },
    ]) {
      expect(() => boundary.assertWorkflowSelection(value, fixture())).toThrow();
    }
  });
  it('rejects an archived interval or nonadjacent source nodes', () => {
    const state = fixture();
    const segment = state.segments[0];
    const end = state.nodes[1];
    if (!segment || !end) throw new Error('Fixture missing.');
    segment.state = 'ARCHIVED';
    expect(() =>
      boundary.assertWorkflowSelection({ ...selection, mode: 'SEGMENT', segmentId }, state),
    ).toThrow();
    segment.state = 'ACTIVE';
    end.order = 3;
    expect(() =>
      boundary.assertWorkflowSelection({ ...selection, mode: 'SEGMENT', segmentId }, state),
    ).toThrow();
  });
  it('classifies unfinished intervals as explicit skips only for full scope', () => {
    const statuses = [
      { segmentId, status: 'READY' as const, issues: [] },
      {
        segmentId: 'unfinished',
        status: 'UNFINISHED' as const,
        issues: [
          { severity: 'BLOCKING' as const, code: 'SOURCE_UNFINISHED', message: '尚未准备好' },
        ],
      },
    ];
    const full = boundary.classifyWorkflowPlan('DIVISION', statuses);
    expect(full.canExport).toBe(true);
    expect(full.skipped).toEqual([{ segmentId: 'unfinished', reason: '尚未准备好' }]);
    expect(boundary.classifyWorkflowPlan('SEGMENT', statuses.slice(1)).canExport).toBe(false);
  });
  it('never skips completed incompatible content and blocks zero eligible units', () => {
    expect(boundary.classifyWorkflowPlan('DIVISION', []).canExport).toBe(false);
    const result = boundary.classifyWorkflowPlan('DIVISION', [
      { segmentId, status: 'READY', issues: [] },
      {
        segmentId: 'incompatible',
        status: 'BLOCKED',
        issues: [{ severity: 'BLOCKING', code: 'MODEL_MISMATCH', message: '需要重新适配生成内容' }],
      },
    ]);
    expect(result.canExport).toBe(false);
    expect(result.skipped).toEqual([]);
  });
  it('detaches and deeply freezes nested snapshot values without freezing owners', () => {
    const source = {
      scope: selection,
      units: [{ prompt: '真实绑定文本', assets: [{ role: 'first_frame' }] }],
    };
    const snapshot = boundary.freezeWorkflowSnapshot(source);
    source.units[0]?.assets.push({ role: 'last_frame' });
    expect(snapshot.units[0]?.assets).toHaveLength(1);
    expect(Object.isFrozen(snapshot.units[0]?.assets[0])).toBe(true);
    expect(Object.isFrozen(source)).toBe(false);
    expect(() => {
      Reflect.set(snapshot.units[0] ?? {}, 'prompt', '篡改');
    }).not.toThrow();
    expect(snapshot.units[0]?.prompt).toBe('真实绑定文本');
  });
});
