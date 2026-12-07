import type {
  PortfolioProductionState,
  PortfolioScope,
  PortfolioSegmentScope,
} from './production-contract';
import { assertProductionShape } from './production-shape';
import { invalid, invalidOwner, invalidParent } from './validation-primitives';

function index<T>(items: readonly T[], id: (item: T) => string): Map<string, T> {
  const result = new Map(items.map((item) => [id(item), item]));
  if (result.size !== items.length) invalid();
  return result;
}
function get<T>(items: Map<string, T>, id: string): T {
  const item = items.get(id);
  if (!item) invalidParent();
  return item;
}
function sameScope(child: PortfolioScope, parent: PortfolioScope): void {
  if (child.workId !== parent.workId || child.actOrEpisodeId !== parent.actOrEpisodeId)
    invalidParent();
}
function sameSegment(child: PortfolioSegmentScope, parent: PortfolioSegmentScope): void {
  sameScope(child, parent);
  if (child.segmentId !== parent.segmentId) invalidParent();
}
function grouped<T>(items: readonly T[], parent: (item: T) => string): Map<string, T[]> {
  const result = new Map<string, T[]>();
  for (const item of items) {
    const key = parent(item);
    const group = result.get(key) ?? [];
    group.push(item);
    result.set(key, group);
  }
  return result;
}

/** Checks business shape/parents only; Main also resolves every canonical fact and Core ID. */
export function assertPortfolioProductionState(
  value: unknown,
  projectId: string,
): asserts value is PortfolioProductionState {
  assertProductionShape(value);
  const state = value as PortfolioProductionState;
  if (state.projectId !== projectId) invalidOwner();
  const collections = [
    state.works,
    state.divisions,
    state.timelines,
    state.nodes,
    state.segments,
    state.promptBindings,
    state.characterBindings,
    state.shots,
    state.shotPromptBindings,
    state.generationSegments,
    state.packageBindings,
    state.results,
  ];
  for (const rows of collections)
    for (const row of rows) if (row.projectId !== projectId) invalidOwner();
  const works = index(state.works, (row) => row.id);
  const divisions = index(state.divisions, (row) => row.id);
  const timelines = index(state.timelines, (row) => row.id);
  const nodes = index(state.nodes, (row) => row.id);
  const segments = index(state.segments, (row) => row.id);
  const prompts = index(state.promptBindings, (row) => row.id);
  index(state.characterBindings, (row) => row.id);
  const shots = index(state.shots, (row) => row.shotId);
  const shotPrompts = index(state.shotPromptBindings, (row) => row.id);
  const generation = index(state.generationSegments, (row) => row.generationSegmentId);
  const packages = index(state.packageBindings, (row) => row.id);
  const results = index(state.results, (row) => row.resultId);
  for (const active of grouped(
    state.shots.filter((shot) => shot.state === 'ACTIVE'),
    (shot) => shot.segmentId,
  ).values()) {
    for (const [position, shot] of active.sort((a, b) => a.order - b.order).entries())
      if (shot.order !== position) invalid();
  }
  for (const shot of state.shots) {
    if (
      shot.adoptedShotPromptBindingId &&
      get(shotPrompts, shot.adoptedShotPromptBindingId).shotId !== shot.shotId
    )
      invalidParent();
    if (shot.lensMm !== undefined && (shot.lensMm < 12 || shot.lensMm > 300)) invalid();
    const parentSegment = get(segments, shot.segmentId);
    if (
      shot.coverageStartOffsetSec !== undefined &&
      shot.coverageStartOffsetSec > parentSegment.durationSeconds + 1e-6
    )
      invalid();
    if (
      shot.coverageDurationSec !== undefined &&
      (shot.coverageStartOffsetSec ?? 0) + shot.coverageDurationSec >
        parentSegment.durationSeconds + 1e-6
    )
      invalid();
  }
  for (const division of state.divisions) {
    const work = get(works, division.workId);
    if (division.kind === 'SCENE') {
      if (work.kind !== 'MOVIE' || !division.parentActId) invalidParent();
      if (!division.detachedAt) {
        const act = get(divisions, division.parentActId!);
        if (act.kind !== 'ACT' || act.workId !== division.workId) invalidParent();
      }
    } else if (
      division.parentActId ||
      division.kind !== (work.kind === 'MOVIE' ? 'ACT' : 'EPISODE')
    )
      invalidParent();
  }
  const scoped = [
    ...state.timelines,
    ...state.nodes,
    ...state.segments,
    ...state.promptBindings,
    ...state.characterBindings,
    ...state.shots,
    ...state.shotPromptBindings,
    ...state.generationSegments,
    ...state.packageBindings,
    ...state.results,
  ];
  for (const child of scoped) {
    get(works, child.workId);
    if (get(divisions, child.actOrEpisodeId).workId !== child.workId) invalidParent();
  }
  for (const node of state.nodes) sameScope(node, get(timelines, node.timelineId));
  for (const item of state.segments) {
    sameScope(item, get(timelines, item.timelineId));
    for (const id of [item.startNodeId, item.endNodeId]) {
      if (get(nodes, id).timelineId !== item.timelineId) invalidParent();
    }
    for (const id of item.previousSegmentIds ?? []) {
      const previous = get(segments, id);
      if (previous.id === item.id || previous.state !== 'ARCHIVED') invalidParent();
      sameScope(item, previous);
    }
    if (get(works, item.workId).kind === 'SHORT_DRAMA' && item.productionMode === 'COVERAGE') {
      invalid();
    }
    if (item.sourceRevision < 1) invalid();
    if (item.adoptedPromptBindingId !== undefined) {
      const binding = get(prompts, item.adoptedPromptBindingId);
      if (binding.segmentId !== item.id) invalidParent();
    }
  }
  const segmentChildren = [
    ...state.promptBindings,
    ...state.characterBindings,
    ...state.shots,
    ...state.shotPromptBindings,
    ...state.generationSegments,
    ...state.packageBindings,
    ...state.results,
  ];
  for (const child of segmentChildren) sameScope(child, get(segments, child.segmentId));
  for (const child of [
    ...state.shotPromptBindings,
    ...state.generationSegments,
    ...state.packageBindings,
    ...state.results,
  ])
    sameSegment(child, get(shots, child.shotId));
  for (const child of [
    ...state.shotPromptBindings,
    ...state.generationSegments,
    ...state.packageBindings,
  ])
    sameSegment(child, get(prompts, child.promptBindingId));
  for (const pkg of state.packageBindings) {
    const parent = get(generation, pkg.generationSegmentId);
    sameSegment(pkg, parent);
    if (
      pkg.shotId !== parent.shotId ||
      pkg.promptBindingId !== parent.promptBindingId ||
      pkg.targetModel !== parent.targetModel ||
      pkg.modelVersion !== parent.modelVersion ||
      pkg.capabilityVersion !== parent.capabilityVersion ||
      pkg.promptVersionId !== get(prompts, pkg.promptBindingId).promptVersionId
    )
      invalidParent();
  }
  for (const result of state.results) {
    const parent = get(packages, result.executionPackageBindingId);
    sameSegment(result, parent);
    if (
      result.shotId !== parent.shotId ||
      result.generationSegmentId !== parent.generationSegmentId ||
      result.executionPackageId !== parent.executionPackageId
    )
      invalidParent();
    if (
      result.status === 'FAILED' &&
      (result.assetId !== undefined || result.assetVersionId !== undefined)
    )
      invalid();
    if (
      result.status === 'SUCCEEDED' &&
      (result.assetId === undefined || result.assetVersionId === undefined)
    )
      invalid();
  }
  for (const child of state.generationSegments) {
    if (
      child.adoptedPackageBindingId !== undefined &&
      get(packages, child.adoptedPackageBindingId).generationSegmentId !== child.generationSegmentId
    )
      invalidParent();
    if (child.adoptedResultId !== undefined) {
      const adopted = get(results, child.adoptedResultId);
      if (adopted.generationSegmentId !== child.generationSegmentId || adopted.status === 'FAILED')
        invalidParent();
    }
  }
  const timelineNodes = grouped(
    state.nodes.filter((node) => node.state === 'ACTIVE'),
    (node) => node.timelineId,
  );
  const timelineSegments = grouped(
    state.segments.filter((item) => item.state === 'ACTIVE'),
    (item) => item.timelineId,
  );
  const occupiedDivisions = new Set<string>();
  for (const timeline of state.timelines) {
    if (occupiedDivisions.has(timeline.actOrEpisodeId)) invalid();
    occupiedDivisions.add(timeline.actOrEpisodeId);
    const active = (timelineNodes.get(timeline.id) ?? []).sort((a, b) => a.order - b.order);
    const parts = (timelineSegments.get(timeline.id) ?? []).sort((a, b) => a.order - b.order);
    if (active.length === 0 && parts.length === 0) {
      if (timeline.totalDurationSeconds !== 0) invalid();
      continue;
    }
    if (timeline.totalDurationSeconds <= 0) invalid();
    if (active.length < 2 || parts.length !== active.length - 1) invalidParent();
    for (const [position, node] of active.entries()) {
      const previous = active[position - 1];
      if (
        node.order !== position ||
        node.timeSeconds > timeline.totalDurationSeconds ||
        (previous && node.timeSeconds <= previous.timeSeconds)
      )
        invalid();
      if (previous) {
        const part = parts[position - 1];
        if (
          !part ||
          part.order !== position - 1 ||
          part.startNodeId !== previous.id ||
          part.endNodeId !== node.id ||
          Math.abs(part.durationSeconds - (node.timeSeconds - previous.timeSeconds)) > 1e-9
        )
          invalidParent();
      }
    }
  }
  if (state.sceneSnapshots !== undefined) {
    const snapshots = index(state.sceneSnapshots, (snap) => snap.id);
    for (const snap of snapshots.values()) {
      if (snap.projectId !== projectId) invalidOwner();
      get(works, snap.workId);
      if (get(divisions, snap.actOrEpisodeId).workId !== snap.workId) invalidParent();
      sameScope(snap, get(timelines, snap.timelineId));
      for (const n of snap.nodes) {
        if (get(nodes, n.id).timelineId !== snap.timelineId) invalidParent();
      }
      for (const s of snap.segments) {
        if (get(segments, s.id).timelineId !== snap.timelineId) invalidParent();
        if (
          s.adoptedPromptBindingId !== undefined &&
          get(prompts, s.adoptedPromptBindingId).segmentId !== s.id
        )
          invalidParent();
      }
      for (const sh of snap.shots ?? []) {
        const shotRow = get(shots, sh.shotId);
        if (
          shotRow.segmentId !== sh.segmentId ||
          get(segments, sh.segmentId).timelineId !== snap.timelineId
        )
          invalidParent();
        if (
          sh.adoptedShotPromptBindingId !== undefined &&
          get(shotPrompts, sh.adoptedShotPromptBindingId).shotId !== sh.shotId
        )
          invalidParent();
      }
    }
  }
}
