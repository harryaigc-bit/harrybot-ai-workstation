import type { PortfolioSegmentScope } from '@hairuibo/portfolio-domain';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type DeepReadonly<T> = T extends readonly (infer U)[]
  ? readonly DeepReadonly<U>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;
export type WorkflowExportSelection = Omit<PortfolioSegmentScope, 'segmentId'> &
  ({ mode: 'DIVISION'; segmentId?: never } | { mode: 'SEGMENT'; segmentId: string });
export type CanonicalExecutionPackage = PromptWorkspaceState['executionPackages'][number];
export type CanonicalPromptVersion = PromptWorkspaceState['history']['core']['versions'][number];
export type WorkflowMaterialRole =
  | 'input_image'
  | 'first_frame'
  | 'last_frame'
  | 'reference_image'
  | 'reference_video'
  | 'reference_audio'
  | 'source_video';
export interface WorkflowAssetSnapshot {
  assetId: string;
  assetVersionId: string;
  hashSha256: string;
  mimeType: string;
  sizeBytes: number;
  role: WorkflowMaterialRole;
  order: number;
  referenceId: string;
  subjectIds: string[];
  purpose?: string;
}
export interface WorkflowGenerationSnapshot extends PortfolioSegmentScope {
  shotId: string;
  generationSegmentId: string;
  coreGenerationSegmentId: string;
  generationPlanId: string;
  packageBindingId: string;
  executionPackageId: string;
  promptBindingId: string;
  promptVersionId: string;
  order: number;
  shotOrder: number;
  generationOrder: number;
  prompt: string;
  negativePrompt?: string;
  package: CanonicalExecutionPackage;
  promptVersion: CanonicalPromptVersion;
  assets: WorkflowAssetSnapshot[];
}
export interface WorkflowSegmentSnapshot extends PortfolioSegmentScope {
  order: number;
  sourceRevision: number;
  startNodeId: string;
  endNodeId: string;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  units: WorkflowGenerationSnapshot[];
}
export interface WorkflowSkippedSegment {
  segmentId: string;
  reason: string;
}
export interface WorkflowExportSnapshot {
  schemaVersion: 'hairuibo-workflow-snapshot/1';
  id: string;
  selection: WorkflowExportSelection;
  workKind: 'MOVIE' | 'SHORT_DRAMA';
  portfolioRevision: number;
  promptRevision: number;
  createdAt: string;
  segments: WorkflowSegmentSnapshot[];
  skipped: WorkflowSkippedSegment[];
}
/** Transfer snapshots contain no filesystem read authority or raw media bytes. */
export type ImmutableWorkflowExportSnapshot = DeepReadonly<WorkflowExportSnapshot>;
export interface WorkflowSourceCatalog {
  revision: number;
  works: {
    id: string;
    kind: 'MOVIE' | 'SHORT_DRAMA';
    title: string;
    divisions: {
      id: string;
      kind: 'ACT' | 'EPISODE' | 'SCENE';
      title: string | null;
      segments: {
        id: string;
        order: number;
        durationSeconds: number;
        readiness: 'UNFINISHED' | 'CHECK_REQUIRED';
      }[];
    }[];
  }[];
}
