import type {
  DeepReadonly,
  JsonValue,
  WorkflowExportSelection,
  WorkflowExportSnapshot,
  WorkflowSkippedSegment,
  WorkflowMaterialRole,
} from './source-contract';
import type {
  MappingDefinition,
  WorkflowDependency,
  WorkflowGraphFormat,
  WorkflowTarget,
} from './template-contract';

export interface WorkflowIssue {
  severity: 'BLOCKING' | 'WARNING';
  code: string;
  message: string;
  segmentId?: string;
  generationSegmentId?: string;
}
export interface WorkflowSegmentCheck {
  segmentId: string;
  status: 'READY' | 'UNFINISHED' | 'BLOCKED';
  issues: WorkflowIssue[];
}
export interface WorkflowReadiness {
  canExport: boolean;
  includedSegmentIds: string[];
  skipped: WorkflowSkippedSegment[];
  issues: WorkflowIssue[];
}
export type WorkflowModelStrategy =
  | { kind: 'INHERIT' }
  | { kind: 'UNIFORM'; modelId: string; generationMode?: string; target?: WorkflowTarget }
  | {
      kind: 'PER_SEGMENT';
      segments: {
        segmentId: string;
        modelId: string;
        generationMode?: string;
        target?: WorkflowTarget;
      }[];
    };
export interface WorkflowCompiledUnit {
  generationSegmentId: string;
  segmentId: string;
  templateId: string;
  templateVersion: number;
  templateHashSha256: string;
  target: WorkflowTarget;
  format: WorkflowGraphFormat;
  graph: JsonValue;
  parameters: Record<string, JsonValue>;
  parameterProvenance: Record<string, 'EXECUTION_PACKAGE' | 'TEMPLATE' | 'VERIFIED_ADAPTER'>;
  dependencies: WorkflowDependency[];
  bindings: { mapping: MappingDefinition; path: (string | number)[] }[];
  adapterVersion: string;
}
export interface WorkflowExportPlan {
  id: string;
  snapshot: DeepReadonly<WorkflowExportSnapshot>;
  strategy: WorkflowModelStrategy;
  units: WorkflowCompiledUnit[];
  readiness: WorkflowReadiness;
}
export interface WorkflowPackageFile {
  path: string;
  sizeBytes: number;
  hashSha256: string;
}
export interface WorkflowPackageManifest {
  schemaVersion: 'hairuibo-workflow-package/1';
  exportId: string;
  createdAt: string;
  snapshot: DeepReadonly<WorkflowExportSnapshot>;
  units: Omit<WorkflowCompiledUnit, 'graph'>[];
  materials: {
    generationSegmentId: string;
    assetId: string;
    assetVersionId: string;
    role: WorkflowMaterialRole;
    order: number;
    hashSha256: string;
    path: string;
    comfyUIInput: string;
  }[];
  liveTargetLoad: 'NOT_TESTED';
  cloudExecutionImplemented: false;
}
export interface WorkflowExportResult {
  exportId: string;
  location: string;
  manifestHashSha256: string;
  checksumsHashSha256: string;
  files: WorkflowPackageFile[];
}
export interface WorkflowExportRecord {
  id: string;
  projectId: string;
  selection: WorkflowExportSelection;
  createdAt: string;
  status: 'COMPLETED' | 'FAILED';
  strategy: WorkflowModelStrategy;
  includedSegmentCount: number;
  skipped: WorkflowSkippedSegment[];
  generationCount: number;
  sourceSnapshot: DeepReadonly<WorkflowExportSnapshot>;
  templates: { id: string; version: number; hashSha256: string }[];
  result: WorkflowExportResult | null;
  issues: WorkflowIssue[];
  failureReason: string | null;
  originProjectId?: string;
  locationAuthority: 'CURRENT_PROJECT' | 'HISTORICAL_ORIGIN';
}
