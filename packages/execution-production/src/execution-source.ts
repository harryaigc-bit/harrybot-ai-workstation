/**
 * Execution sources: one generation unit of a COMPLETED M11 workflow export of the current project.
 *
 * Resolution re-reads every owner and refuses drift: the M11 record and its package manifest (hash
 * from the record), the canonical M09 GenerationExecutionPackage (deep-equal to the snapshot M11
 * compiled), the M10 package binding and the immutable Prompt Version. Nothing is rebuilt here.
 */
import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { ExecutionFailureError } from '@hairuibo/execution-domain';
import type {
  ExecutionModelRef,
  ExecutionSourceRef,
  ExecutionTask,
  ExecutionWorkKind,
  RuntimeWorkflowUnit,
} from '@hairuibo/execution-domain';
import { PortfolioProductionService } from '@hairuibo/portfolio-production';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { WorkflowRepository } from '@hairuibo/workflow-production';
import type { WorkflowExportRecord } from '@hairuibo/workflow-domain';
import type { CanonicalExecutionPackage, WorkflowUnitDeclaration } from './execution-provider-gate';

type SnapshotUnit = WorkflowExportRecord['sourceSnapshot']['segments'][number]['units'][number];

export interface ExecutionSourceUnitView {
  generationSegmentId: string;
  segmentId: string;
  segmentOrder: number;
  unitOrder: number;
  shotOrder: number;
  generationOrder: number;
  targetModel: string;
  modelVersion: string;
  generationMode: string;
  durationSeconds: number;
  promptPreview: string;
}
export interface ExecutionSourceGroupView {
  workflowRecordId: string;
  workflowPackageId: string;
  createdAt: string;
  workKind: ExecutionWorkKind;
  workId: string;
  divisionId: string;
  units: ExecutionSourceUnitView[];
}

export interface ResolvedExecutionSource {
  source: ExecutionSourceRef;
  model: ExecutionModelRef;
  pkg: CanonicalExecutionPackage;
  unit: WorkflowUnitDeclaration;
  packageLocation: string;
  promptText: string;
}

const changed = (detail: string): never => {
  throw new ExecutionFailureError('SOURCE_CHANGED', detail);
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Units in M11 package order: segment order, then unit order. */
function orderedUnits(
  record: WorkflowExportRecord,
): { unit: SnapshotUnit; segmentOrder: number; unitOrder: number }[] {
  const segments = [...record.sourceSnapshot.segments].sort((a, b) => a.order - b.order);
  const flat = segments.flatMap((segment) =>
    [...segment.units]
      .sort((a, b) => a.order - b.order)
      .map((unit) => ({ unit, segmentOrder: segment.order })),
  );
  return flat.map((item, unitOrder) => ({ ...item, unitOrder }));
}

export class ExecutionSourceResolver {
  constructor(private readonly db: Database.Database) {}

  /** Completed, current-project workflow exports with their executable units (newest first). */
  list(projectId: string): ExecutionSourceGroupView[] {
    return new WorkflowRepository(this.db)
      .listRecords(projectId, { offset: 0, limit: 50 })
      .filter(
        (record) =>
          record.status === 'COMPLETED' &&
          record.result !== null &&
          record.locationAuthority === 'CURRENT_PROJECT',
      )
      .map((record) => ({
        workflowRecordId: record.id,
        workflowPackageId: (record.result as NonNullable<WorkflowExportRecord['result']>).exportId,
        createdAt: record.createdAt,
        workKind: record.sourceSnapshot.workKind,
        workId: record.selection.workId,
        divisionId: record.selection.actOrEpisodeId,
        units: orderedUnits(record).map(({ unit, segmentOrder, unitOrder }) => ({
          generationSegmentId: unit.generationSegmentId,
          segmentId: unit.segmentId,
          segmentOrder,
          unitOrder,
          shotOrder: unit.shotOrder,
          generationOrder: unit.generationOrder,
          targetModel: unit.package.targetModel,
          modelVersion: unit.package.modelVersion,
          generationMode: unit.package.generationMode,
          durationSeconds: unit.package.duration,
          promptPreview: Array.from(unit.prompt).slice(0, 80).join(''),
        })),
      }));
  }

  async resolve(
    projectId: string,
    workflowRecordId: string,
    generationSegmentId: string,
  ): Promise<ResolvedExecutionSource> {
    const record = new WorkflowRepository(this.db).getRecord(projectId, workflowRecordId);
    if (!record) return changed('工作流导出记录不存在。');
    if (record.status !== 'COMPLETED' || !record.result)
      throw new ExecutionFailureError('WORKFLOW_INVALID', '工作流导出未完成，不能执行。');
    if (record.locationAuthority !== 'CURRENT_PROJECT')
      changed('来自其他项目的历史导出记录不能在本项目中执行。');
    const result = record.result;
    const entry = orderedUnits(record).find(
      (item) => item.unit.generationSegmentId === generationSegmentId,
    );
    if (!entry) return changed('工作流导出中没有此生成单元。');
    const { unit: snapshot, segmentOrder, unitOrder } = entry;

    // The package on disk must still be the one this record published.
    if (!isAbsolute(result.location)) changed('工作流包位置无效。');
    const manifestBytes = await readFile(join(result.location, 'manifest.json')).catch(() =>
      changed('工作流包已被移动或删除。'),
    );
    if (createHash('sha256').update(manifestBytes).digest('hex') !== result.manifestHashSha256)
      changed('工作流包清单已变化。');
    let manifest: unknown;
    try {
      manifest = JSON.parse(manifestBytes.toString('utf8')) as unknown;
    } catch {
      return changed('工作流包清单无效。');
    }
    const units = isRecord(manifest) && Array.isArray(manifest['units']) ? manifest['units'] : [];
    const declared = units.find(
      (item): item is Record<string, unknown> =>
        isRecord(item) && item['generationSegmentId'] === generationSegmentId,
    );
    if (!isRecord(manifest) || manifest['exportId'] !== result.exportId || !declared)
      return changed('工作流包清单与导出记录不一致。');
    const unit: WorkflowUnitDeclaration = {
      target: String(declared['target']),
      format: String(declared['format']),
      adapterVersion: String(declared['adapterVersion']),
    };

    // Canonical owners must still hold exactly what M11 compiled.
    const canonical = await new PromptWorkspaceRepository(this.db).load(projectId);
    const pkg = canonical?.state.executionPackages.find(
      (item) => item.id === snapshot.executionPackageId,
    );
    if (!canonical || !pkg) return changed('生成执行包已不存在。');
    if (
      !isDeepStrictEqual(
        JSON.parse(JSON.stringify(pkg)),
        JSON.parse(JSON.stringify(snapshot.package)),
      )
    )
      changed('生成执行包与导出时不一致。');
    if (!canonical.state.history.core.versions.some((item) => item.id === snapshot.promptVersionId))
      changed('提示词版本已不存在。');
    const binding = new PortfolioProductionService(this.db)
      .state(projectId)
      .packageBindings.find((item) => item.id === snapshot.packageBindingId);
    if (
      !binding ||
      binding.executionPackageId !== pkg.id ||
      binding.generationSegmentId !== snapshot.generationSegmentId
    )
      changed('作品集中的执行包绑定已变化。');

    return {
      source: {
        projectId,
        workKind: record.sourceSnapshot.workKind,
        workId: snapshot.workId,
        divisionId: snapshot.actOrEpisodeId,
        segmentId: snapshot.segmentId,
        segmentOrder,
        sceneId: pkg.sceneId,
        shotId: snapshot.shotId,
        coreShotId: pkg.shotId,
        generationSegmentId: snapshot.generationSegmentId,
        coreGenerationSegmentId: snapshot.coreGenerationSegmentId,
        generationPackageId: pkg.id,
        packageBindingId: snapshot.packageBindingId,
        workflowPackageId: result.exportId,
        workflowRecordId: record.id,
        workflowUnitOrder: unitOrder,
        promptBindingId: snapshot.promptBindingId,
        promptVersionId: snapshot.promptVersionId,
      },
      model: {
        targetModel: pkg.targetModel,
        modelVersion: pkg.modelVersion,
        generationMode: pkg.generationMode,
        capabilityVersion: pkg.capabilityProfile.capabilityVersion,
      },
      pkg: globalThis.structuredClone(pkg),
      unit,
      packageLocation: result.location,
      promptText: snapshot.prompt,
    };
  }
}

/** The task was created from exactly this resolved source. */
export function assertSameExecutionSource(
  task: ExecutionTask,
  resolved: ResolvedExecutionSource,
): void {
  const a = task.source;
  const b = resolved.source;
  if (
    a.generationPackageId !== b.generationPackageId ||
    a.packageBindingId !== b.packageBindingId ||
    a.workflowPackageId !== b.workflowPackageId ||
    a.promptVersionId !== b.promptVersionId ||
    task.model.targetModel !== resolved.model.targetModel ||
    task.model.modelVersion !== resolved.model.modelVersion
  )
    throw new ExecutionFailureError('SOURCE_CHANGED', '生成来源已变化。');
}

export function runtimeWorkflowUnit(
  task: ExecutionTask,
  resolved: ResolvedExecutionSource,
): RuntimeWorkflowUnit {
  return {
    taskId: task.id,
    workflowPackageId: resolved.source.workflowPackageId,
    packageLocation: resolved.packageLocation,
    generationSegmentId: resolved.source.generationSegmentId,
    promptText: resolved.promptText,
    label: task.name,
  };
}
