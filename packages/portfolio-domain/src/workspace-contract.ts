import { exact, finite, invalid, invalidOwner, uuid } from './validation-primitives';

export interface PortfolioWorkspaceState {
  schemaVersion: 'hairuibo-portfolio-workspace/1';
  projectId: string;
  workId: string | null;
  actOrEpisodeId: string | null;
  platform: 'MOVIE' | 'SHORT_DRAMA' | 'ADVERTISING';
  route: 'PLATFORM' | 'WORK_LIST' | 'WORK_CONTENT' | 'PRODUCTION';
  selectedSegmentId: string | null;
  selectedNodeId: string | null;
  managementOpen: boolean;
  scrollTop: number;
  timelineScrollLeft: number;
  timelineScale?: number;
  expandedPanels: ('PROMPT' | 'CHARACTER' | 'SHOT')[];
}
/** Business drafts deliberately live outside navigation Workspace. */
export interface PortfolioEditDraft {
  schemaVersion: 'hairuibo-portfolio-draft/1';
  projectId: string;
  workId: string;
  actOrEpisodeId: string;
  segmentId: string;
  nodeId?: string;
  label?: string;
  timeSeconds?: number;
  durationSeconds?: number;
}
export function createPortfolioWorkspace(
  projectId: string,
  workId: string | null = null,
  actOrEpisodeId: string | null = null,
): PortfolioWorkspaceState {
  const result: PortfolioWorkspaceState = {
    schemaVersion: 'hairuibo-portfolio-workspace/1',
    projectId,
    workId,
    actOrEpisodeId,
    platform: 'MOVIE',
    route: 'PLATFORM',
    selectedSegmentId: null,
    selectedNodeId: null,
    managementOpen: false,
    scrollTop: 0,
    timelineScrollLeft: 0,
    expandedPanels: ['PROMPT', 'CHARACTER', 'SHOT'],
  };
  assertPortfolioWorkspace(result, projectId);
  return result;
}
export function assertPortfolioWorkspace(
  value: unknown,
  projectId: string,
): asserts value is PortfolioWorkspaceState {
  uuid(projectId);
  const data = exact(value, [
    'schemaVersion',
    'projectId',
    'workId',
    'actOrEpisodeId',
    'platform',
    'route',
    'selectedSegmentId',
    'selectedNodeId',
    'managementOpen',
    'scrollTop',
    'timelineScrollLeft',
    'timelineScale',
    'expandedPanels',
  ]);
  if (data['projectId'] !== projectId) invalidOwner();
  if (data['schemaVersion'] !== 'hairuibo-portfolio-workspace/1') invalid();
  for (const key of ['workId', 'actOrEpisodeId', 'selectedSegmentId', 'selectedNodeId'])
    if (data[key] !== null) uuid(data[key]);
  if (data['actOrEpisodeId'] !== null && data['workId'] === null) invalid();
  if (
    (data['selectedSegmentId'] !== null || data['selectedNodeId'] !== null) &&
    data['actOrEpisodeId'] === null
  )
    invalid();
  if (
    typeof data['platform'] !== 'string' ||
    !['MOVIE', 'SHORT_DRAMA', 'ADVERTISING'].includes(data['platform'])
  )
    invalid();
  if (
    typeof data['route'] !== 'string' ||
    !['PLATFORM', 'WORK_LIST', 'WORK_CONTENT', 'PRODUCTION'].includes(data['route'])
  )
    invalid();
  if (typeof data['managementOpen'] !== 'boolean') invalid();
  finite(data['scrollTop']);
  finite(data['timelineScrollLeft']);
  if (data['timelineScale'] !== undefined) {
    finite(data['timelineScale'], 0.5);
    if ((data['timelineScale'] as number) > 8) invalid();
  }
  const panels = data['expandedPanels'];
  if (
    !Array.isArray(panels) ||
    panels.length > 3 ||
    new Set(panels).size !== panels.length ||
    panels.some(
      (item: unknown) =>
        typeof item !== 'string' || !['PROMPT', 'CHARACTER', 'SHOT'].includes(item),
    )
  )
    invalid();
}
export function assertPortfolioEditDraft(
  value: unknown,
  projectId: string,
): asserts value is PortfolioEditDraft {
  const data = exact(value, [
    'schemaVersion',
    'projectId',
    'workId',
    'actOrEpisodeId',
    'segmentId',
    'nodeId',
    'label',
    'timeSeconds',
    'durationSeconds',
  ]);
  uuid(projectId);
  if (data['projectId'] !== projectId) invalidOwner();
  if (data['schemaVersion'] !== 'hairuibo-portfolio-draft/1') invalid();
  for (const key of ['workId', 'actOrEpisodeId', 'segmentId']) uuid(data[key]);
  if (data['nodeId'] !== undefined) uuid(data['nodeId']);
  if (
    data['label'] !== undefined &&
    (typeof data['label'] !== 'string' ||
      !data['label'].trim() ||
      Array.from(data['label']).length > 12)
  )
    invalid();
  if (
    (data['label'] !== undefined || data['timeSeconds'] !== undefined) &&
    data['nodeId'] === undefined
  )
    invalid();
  if (data['timeSeconds'] !== undefined) finite(data['timeSeconds']);
  if (data['durationSeconds'] !== undefined) {
    finite(data['durationSeconds']);
    if (data['durationSeconds'] === 0) invalid();
  }
}
