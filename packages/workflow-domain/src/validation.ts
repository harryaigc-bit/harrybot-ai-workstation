import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
import type { DeepReadonly, WorkflowExportSelection } from './source-contract';
import type { WorkflowReadiness, WorkflowSegmentCheck } from './export-contract';

export class WorkflowContractError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'WorkflowContractError';
  }
}
function reject(): never {
  throw new WorkflowContractError('INVALID_SELECTION', '请选择当前项目内有效的作品、幕或集和段。');
}
export function assertWorkflowSelection(
  value: unknown,
  state: PortfolioProductionState,
): asserts value is WorkflowExportSelection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject();
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).some(
      (key) => !['projectId', 'workId', 'actOrEpisodeId', 'mode', 'segmentId'].includes(key),
    )
  )
    reject();
  if (
    row['projectId'] !== state.projectId ||
    !['DIVISION', 'SEGMENT'].includes(String(row['mode']))
  )
    reject();
  const work = state.works.find(
    (item) => item.id === row['workId'] && item.projectId === state.projectId,
  );
  const division = state.divisions.find(
    (item) =>
      item.id === row['actOrEpisodeId'] &&
      item.workId === work?.id &&
      item.projectId === state.projectId,
  );
  if (
    !work ||
    !division ||
    (work.kind === 'MOVIE' ? division.kind === 'EPISODE' : division.kind !== 'EPISODE')
  )
    reject();
  if (row['mode'] === 'DIVISION') {
    if ('segmentId' in row) reject();
    return;
  }
  const segment = state.segments.find(
    (item) =>
      item.id === row['segmentId'] &&
      item.projectId === state.projectId &&
      item.workId === work.id &&
      item.actOrEpisodeId === division.id &&
      item.state === 'ACTIVE',
  );
  if (!segment) reject();
  const timeline = state.timelines.find(
    (item) =>
      item.id === segment.timelineId &&
      item.projectId === state.projectId &&
      item.workId === work.id &&
      item.actOrEpisodeId === division.id,
  );
  const nodes = state.nodes
    .filter(
      (item) =>
        item.timelineId === timeline?.id &&
        item.projectId === state.projectId &&
        item.workId === work.id &&
        item.actOrEpisodeId === division.id &&
        item.state === 'ACTIVE',
    )
    .sort((a, b) => a.order - b.order);
  const startIndex = nodes.findIndex((item) => item.id === segment.startNodeId);
  const start = nodes[startIndex];
  const end = nodes[startIndex + 1];
  if (
    !timeline ||
    !start ||
    !end ||
    end.id !== segment.endNodeId ||
    end.order !== start.order + 1 ||
    !Number.isFinite(segment.durationSeconds) ||
    segment.durationSeconds <= 0 ||
    Math.abs(end.timeSeconds - start.timeSeconds - segment.durationSeconds) > 1e-6
  )
    reject();
}
export function freezeWorkflowSnapshot<T extends object>(value: T): DeepReadonly<T> {
  const detached: T = globalThis.structuredClone(value);
  const visited = new WeakSet<object>();
  function freeze(item: unknown): void {
    if (item !== null && typeof item === 'object' && !visited.has(item)) {
      visited.add(item);
      for (const child of Object.values(item)) freeze(child);
      Object.freeze(item);
    }
  }
  freeze(detached);
  return detached as DeepReadonly<T>;
}
export function classifyWorkflowPlan(
  mode: WorkflowExportSelection['mode'],
  segments: readonly WorkflowSegmentCheck[],
): WorkflowReadiness {
  const result: WorkflowReadiness = {
    canExport: false,
    includedSegmentIds: [],
    skipped: [],
    issues: [],
  };
  for (const segment of segments) {
    if (segment.status === 'UNFINISHED' && mode === 'DIVISION') {
      result.skipped.push({
        segmentId: segment.segmentId,
        reason: segment.issues[0]?.message ?? '尚未准备好',
      });
      continue;
    }
    result.issues.push(...segment.issues);
    if (
      segment.status === 'READY' &&
      !segment.issues.some((issue) => issue.severity === 'BLOCKING')
    )
      result.includedSegmentIds.push(segment.segmentId);
    else if (!segment.issues.some((issue) => issue.severity === 'BLOCKING'))
      result.issues.push({
        severity: 'BLOCKING',
        code: 'SOURCE_NOT_READY',
        message: '所选内容尚未准备好。',
        segmentId: segment.segmentId,
      });
  }
  if (!result.includedSegmentIds.length)
    result.issues.push({
      severity: 'BLOCKING',
      code: 'NO_ELIGIBLE_SOURCE',
      message: '没有可导出的段。',
    });
  if (result.skipped.length)
    result.issues.push({
      severity: 'WARNING',
      code: 'PARTIAL_EXPORT',
      message: `已明确跳过 ${result.skipped.length} 个未完成的段。`,
    });
  result.canExport =
    result.includedSegmentIds.length > 0 &&
    !result.issues.some((issue) => issue.severity === 'BLOCKING');
  return result;
}
