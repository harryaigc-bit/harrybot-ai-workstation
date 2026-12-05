import type { BreakpointCursor, ExchangeFormatTrack, ExchangeTask } from '@hairuibo/shared-types';
import type { CreativeCliProbe, CreativeFlowStatus, CreativeStageId } from './creative-flow';

export const EXCHANGE_SEGMENT_NOTE_PREFIX = '待确认分段与导演提示词草稿：';

export function readExchangeWardrobeBinding(value: string): { characterName: string; stateId: string } | null {
  const match = /^(.+?)\s*[:：]\s*([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/iu.exec(value.trim());
  return match ? { characterName: match[1]!.trim(), stateId: match[2]!.toLowerCase() } : null;
}

export const EXCHANGE_CHANNELS = {
  exportRequest: 'exchange:export-request-pack',
  exportTemplate: 'exchange:export-new-work-template',
  resolveResume: 'exchange:resolve-resume',
  previewReply: 'exchange:preview-reply-pack',
  applyReply: 'exchange:apply-reply-pack',
  showExport: 'exchange:show-request-pack',
  flowStatus: 'exchange:creative-flow-status',
  runFlow: 'exchange:creative-flow-run',
  cancelFlow: 'exchange:creative-flow-cancel',
  probeCreativeCli: 'exchange:creative-cli-probe',
  undoCandidate: 'exchange:undo-creative-candidate',
  applyCandidate: 'exchange:apply-creative-candidate',
  previewCandidate: 'exchange:preview-creative-candidate',
  listCandidates: 'exchange:list-creative-candidates',
} as const;

export type ExchangeConflictStrategy = 'non-conflicting' | 'keep-local' | 'overwrite';

export interface ExchangePreviewItem {
  readonly id: string;
  readonly label: string;
  readonly before: string;
  readonly after: string;
  readonly conflict: boolean;
}

export interface ExchangePreview {
  readonly previewId: string;
  readonly status: 'ready' | 'conflict' | 'new-project';
  readonly title: string;
  readonly summary: string;
  readonly downstreamImpacts: string[];
  readonly items: ExchangePreviewItem[];
  readonly previewMarkdown: string;
  readonly submissionMarkdown?: string;
  readonly citations: { table: string; id: number; reason: string }[];
  readonly targetKind?: 'new-work' | 'existing-work';
  readonly targetProjectId?: string;
  readonly targetProjectTitle?: string;
  readonly targetStoryId?: string;
  readonly missingFields?: readonly string[];
  readonly candidateOnly?: boolean;
  readonly candidateId?: string;
  readonly archivedRevision?: boolean;
  readonly candidateBlockingReason?: string;
}

export interface ExchangeApplyRequest {
  readonly previewId: string;
  readonly selectedPatchIds: string[];
  readonly conflictStrategy: ExchangeConflictStrategy;
  readonly applyCreativeResult?: boolean;
}

export interface ExchangeExportRequest {
  readonly storyId: string;
  readonly task: ExchangeTask;
  readonly taskBrief?: string;
  readonly resumeContext?: ExchangeResumeContext;
  readonly selectMaterials?: boolean;
  readonly creativeProtocol?: boolean;
}

export interface ExchangeTemplateRequest {
  readonly formatTrack?: ExchangeFormatTrack;
  readonly title?: string;
  readonly taskBrief?: string;
}

export interface ExchangeResumeRequest {
  readonly projectId: string;
  readonly request: string;
  readonly currentStoryId?: string;
}

export interface ExchangeResumeContext {
  readonly checkpointLabel?: string;
  readonly checkpointSceneId?: string;
  readonly targetLabel?: string;
}

export interface ExchangeResumeResult {
  readonly storyId: string;
  readonly title: string;
  readonly task: ExchangeTask;
  readonly resumeContext: ExchangeResumeContext;
}

export interface ExchangeExportResult {
  readonly fileName: string;
  readonly requestId: string;
  readonly baseRevision: number;
  readonly breakpoint?: BreakpointCursor;
}

export interface ExchangeSopStageEvidence {
  readonly id: NonNullable<BreakpointCursor['earliestIncompleteSopStage']>;
  readonly status: 'complete' | 'incomplete' | 'pending' | 'blocked';
  readonly missingSlots: readonly string[];
  readonly evidenceIds: readonly string[];
}

export interface ExchangeSopEvidence {
  readonly stages: readonly ExchangeSopStageEvidence[];
  readonly completedSopStages: readonly ExchangeSopStageEvidence['id'][];
  readonly earliestIncompleteSopStage: BreakpointCursor['earliestIncompleteSopStage'];
  readonly missingSlotsToFill: readonly string[];
}

export interface ExchangeApplyResult {
  readonly saved: boolean;
  readonly appliedPatchIds: string[];
  readonly scenes?: Record<string, string>;
  readonly storyId?: string;
  readonly sopEvidence?: ExchangeSopEvidence;
  readonly downstreamImpacts?: readonly string[];
  readonly candidateId?: string;
}

export interface ExchangeCandidateSummary {
  readonly id: string;
  readonly replyId: string;
  readonly baseRevision: number;
  readonly createdAt: string;
  readonly summary: string;
  readonly patchIds: readonly string[];
}

export interface HairuiboExchangeApi {
  exportRequest(request: ExchangeExportRequest): Promise<ExchangeExportResult | null>;
  exportTemplate(request?: ExchangeTemplateRequest): Promise<ExchangeExportResult | null>;
  resolveResume(request: ExchangeResumeRequest): Promise<ExchangeResumeResult>;
  previewReply(request: { storyId?: string; path?: string }): Promise<ExchangePreview | null>;
  applyReply(request: ExchangeApplyRequest): Promise<ExchangeApplyResult>;
  showExport(requestId: string): Promise<void>;
  flowStatus(storyId: string): Promise<CreativeFlowStatus>;
  runFlow(storyId: string, stage: CreativeStageId): Promise<CreativeFlowStatus>;
  cancelFlow(storyId: string): Promise<void>;
  probeCreativeCli(): Promise<CreativeCliProbe>;
  undoCandidate(storyId: string, candidateId: string): Promise<boolean>;
  applyCandidate(storyId: string, candidateId: string): Promise<ExchangeApplyResult>;
  previewCandidate(storyId: string, candidateId: string): Promise<ExchangePreview>;
  listCandidates(storyId: string): Promise<readonly ExchangeCandidateSummary[]>;
  pathForFile(file: File): string;
}
