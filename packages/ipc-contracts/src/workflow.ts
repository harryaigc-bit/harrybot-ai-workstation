import type {
  WorkflowSourceCatalog,
  WorkflowExportSelection,
  WorkflowModelStrategy,
  WorkflowReadiness,
  WorkflowInputSlot,
  WorkflowDependency,
  MappingDefinition,
  WorkflowGraphFormat,
  WorkflowIssue,
} from '@hairuibo/workflow-domain';
export const WORKFLOW_CHANNELS = {
  CONTEXT: 'hairuibo:workflow:context',
  SOURCE: 'hairuibo:workflow:source',
  IMPORT: 'hairuibo:workflow:import',
  SAVE_TEMPLATE: 'hairuibo:workflow:save-template',
  INSPECT_TEMPLATE: 'hairuibo:workflow:inspect-template',
  CHECK: 'hairuibo:workflow:check',
  EXPORT: 'hairuibo:workflow:export',
  RECORDS: 'hairuibo:workflow:records',
  OPEN_RECORD: 'hairuibo:workflow:open-record',
  CANCEL: 'hairuibo:workflow:cancel',
} as const;
export interface WorkflowRequestScope {
  projectId: string;
  sessionId: string;
  requestId: string;
}
export interface WorkflowTemplateBrief {
  id: string;
  name: string;
  version: number;
}
export interface WorkflowContextView {
  catalog: WorkflowSourceCatalog;
  templates: WorkflowTemplateBrief[];
  readOnly: boolean;
  models: { id: string; name: string }[];
}
export interface WorkflowSourceView {
  sourceToken: string;
  selection: WorkflowExportSelection;
  workKind: 'MOVIE' | 'SHORT_DRAMA';
  segments: {
    id: string;
    durationSeconds: number;
    generationCount: number;
    models: { id: string; mode: string; version: string }[];
    units: {
      generationSegmentId: string;
      shotId: string;
      promptVersionId: string;
      executionPackageId: string;
      durationSeconds: number;
      shotOrder: number;
      generationOrder: number;
      capabilityVersion: string;
      capabilitySource: string;
      assets: {
        assetId: string;
        assetVersionId: string;
        role: string;
        order: number;
        hashSha256: string;
      }[];
    }[];
  }[];
  skipped: { segmentId: string; reason: string }[];
}
export interface WorkflowAnalysisView {
  cancelled: boolean;
  importToken?: string;
  sourceName?: string;
  hashSha256?: string;
  format?: WorkflowGraphFormat;
  slots?: WorkflowInputSlot[];
  dependencies?: WorkflowDependency[];
  unresolvedSlotIds?: string[];
}
export interface WorkflowTemplateInspection {
  template: WorkflowTemplateBrief;
  format: WorkflowGraphFormat;
  hashSha256: string;
  slots: WorkflowInputSlot[];
  mappings: MappingDefinition[];
  dependencies: WorkflowDependency[];
  capabilityVerified: boolean;
  targetLoadVerified: false;
}
export interface WorkflowCheckView {
  planToken: string;
  readiness: WorkflowReadiness;
  generationCount: number;
}
export interface WorkflowRecordView {
  id: string;
  createdAt: string;
  status: 'COMPLETED' | 'FAILED';
  workKind: 'MOVIE' | 'SHORT_DRAMA';
  selection: WorkflowExportSelection;
  generationCount: number;
  includedSegmentCount: number;
  skippedCount: number;
  failureReason: string | null;
  issues: WorkflowIssue[];
  locationState: 'AVAILABLE' | 'MISSING' | 'HISTORICAL_ORIGIN' | 'FAILED' | 'UNSAFE';
  manifestHashSha256: string | null;
}
export interface WorkflowIpcRequestMap {
  'hairuibo:workflow:context': WorkflowRequestScope;
  'hairuibo:workflow:source': WorkflowRequestScope & { selection: WorkflowExportSelection };
  'hairuibo:workflow:import': WorkflowRequestScope & { templateId?: string };
  'hairuibo:workflow:save-template': WorkflowRequestScope & {
    importToken: string;
    choices: MappingDefinition[];
    name?: string;
  };
  'hairuibo:workflow:inspect-template': WorkflowRequestScope & { templateId: string };
  'hairuibo:workflow:check': WorkflowRequestScope & {
    sourceToken: string;
    templateIds: string[];
    strategy: WorkflowModelStrategy;
  };
  'hairuibo:workflow:export': WorkflowRequestScope & { planToken: string };
  'hairuibo:workflow:records': WorkflowRequestScope & { offset?: number };
  'hairuibo:workflow:open-record': WorkflowRequestScope & {
    recordId: string;
    action: 'FOLDER' | 'MANIFEST';
  };
  'hairuibo:workflow:cancel': WorkflowRequestScope & { cancelRequestId: string };
}
export interface WorkflowViewMap {
  'hairuibo:workflow:context': WorkflowContextView;
  'hairuibo:workflow:source': WorkflowSourceView;
  'hairuibo:workflow:import': WorkflowAnalysisView;
  'hairuibo:workflow:save-template': WorkflowTemplateBrief;
  'hairuibo:workflow:inspect-template': WorkflowTemplateInspection;
  'hairuibo:workflow:check': WorkflowCheckView;
  'hairuibo:workflow:export': { cancelled: boolean; record?: WorkflowRecordView };
  'hairuibo:workflow:records': { records: WorkflowRecordView[]; hasMore: boolean };
  'hairuibo:workflow:open-record': { opened: true };
  'hairuibo:workflow:cancel': { cancelled: true };
}
export type WorkflowIpcResponseMap = {
  [Channel in keyof WorkflowViewMap]:
    | { ok: true; value: WorkflowViewMap[Channel] }
    | { ok: false; error: { code: string; message: string } };
};
export type WorkflowApi = {
  [Key in keyof typeof WORKFLOW_CHANNELS]: (
    request: WorkflowIpcRequestMap[(typeof WORKFLOW_CHANNELS)[Key]],
  ) => Promise<WorkflowViewMap[(typeof WORKFLOW_CHANNELS)[Key]]>;
};
