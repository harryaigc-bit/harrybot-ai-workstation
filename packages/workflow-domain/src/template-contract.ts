import type { JsonValue, WorkflowMaterialRole } from './source-contract';

export type WorkflowTarget = 'COMFYUI';
export type WorkflowGraphFormat = 'COMFYUI_UI' | 'COMFYUI_API';
export type WorkflowBindingRole =
  'positive_prompt' | 'negative_prompt' | WorkflowMaterialRole | 'parameter';
export interface WorkflowInputSlot {
  id: string;
  nodeId: string;
  inputName: string;
  path: (string | number)[];
  valueType: 'STRING' | 'NUMBER' | 'BOOLEAN';
  semantic: WorkflowBindingRole | 'UNKNOWN';
  required: boolean;
  linked: boolean;
  evidence: string;
  minimum?: number;
  maximum?: number;
  step?: number;
}
export interface MappingDefinition {
  slotId: string;
  role: WorkflowBindingRole;
  parameter?: string;
  assetOrder?: number;
  approvedBy: 'RECOGNIZED_SCHEMA' | 'USER';
  evidence: string;
}
export interface WorkflowDependency {
  kind: 'NODE' | 'MODEL';
  name: string;
  version: string | null;
  sourceUrl: string | null;
  installed: 'UNKNOWN' | 'VERIFIED';
}
export interface WorkflowTargetCapability {
  target: WorkflowTarget;
  adapterVersion: string;
  format: WorkflowGraphFormat;
  modelId: string;
  modelVersion: string | null;
  generationMode: string;
  evidence: string[];
  graphValidated: boolean;
  targetLoadVerified: boolean;
}
export interface TemplateImportAnalysis {
  schemaVersion: 'hairuibo-template-analysis/1';
  sourceName: string;
  sourceHashSha256: string;
  originalJson: string;
  graph: JsonValue;
  format: WorkflowGraphFormat;
  slots: WorkflowInputSlot[];
  dependencies: WorkflowDependency[];
  unresolvedSlotIds: string[];
  claimedModels: string[];
  claimedModes: string[];
}
export interface WorkflowTemplate {
  id: string;
  projectId: string;
  name: string;
  version: number;
  createdAt: string;
  origin: 'USER_IMPORT';
  analysis: TemplateImportAnalysis;
  mappings: MappingDefinition[];
  capability: WorkflowTargetCapability | null;
}
export interface WorkflowSerializer {
  readonly target: WorkflowTarget;
  readonly version: string;
  serialize(template: WorkflowTemplate, variables: Readonly<Record<string, JsonValue>>): JsonValue;
}
/** Explicit disabled extension point; not an execution queue or Provider replacement. */
export interface FutureWorkflowExecutionHandoff {
  enabled: false;
  reason: 'NOT_IMPLEMENTED';
}
