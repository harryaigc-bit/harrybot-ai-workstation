// Types for the AUTHORED M13 source fixture (source-fixture.mjs).
import type { DatabaseClient } from '@hairuibo/database';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
import type { WorkflowExportRecord, WorkflowExportResult } from '@hairuibo/workflow-domain';

type Snapshot = WorkflowExportRecord['sourceSnapshot'];
export type ExportedUnit = Snapshot['segments'][number]['units'][number];

export function exportWorkflow(
  fixture: {
    projectId: string;
    root: string;
    db: ReturnType<DatabaseClient['getDb']>;
    draft(): PromptWorkspaceState;
  },
  options?: { kind?: 'MOVIE' | 'SHORT_DRAMA'; multiUnit?: boolean },
): Promise<{
  record: WorkflowExportRecord & { result: WorkflowExportResult };
  result: WorkflowExportResult;
  units: ExportedUnit[];
}>;
