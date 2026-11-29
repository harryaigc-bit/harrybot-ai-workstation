import { randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type {
  ImmutableWorkflowExportSnapshot,
  WorkflowTemplate,
  WorkflowModelStrategy,
  WorkflowExportPlan,
  WorkflowIssue,
} from '@hairuibo/workflow-domain';
import { resolveWorkflowTemplate } from './template-resolution';
import { serializeComfyUIUnit } from './comfyui-serializer';

export function compileWorkflowPlan(
  snapshot: ImmutableWorkflowExportSnapshot,
  templates: readonly WorkflowTemplate[],
  strategy: WorkflowModelStrategy,
): WorkflowExportPlan {
  const plan: WorkflowExportPlan = {
    id: randomUUID(),
    snapshot,
    strategy: globalThis.structuredClone(strategy),
    units: [],
    readiness: {
      canExport: false,
      includedSegmentIds: [],
      skipped: snapshot.skipped.map((item) => ({ ...item })),
      issues: [],
    },
  };
  const issues = plan.readiness.issues;
  const requestedUnits = snapshot.segments.flatMap((segment) => segment.units);
  const largestGraph = Math.max(
    0,
    ...templates.map((template) => Buffer.byteLength(template.analysis.originalJson)),
  );
  const estimatedBytes = requestedUnits.reduce(
    (total, unit) => total + largestGraph + Buffer.byteLength(unit.prompt) + 4096,
    0,
  );
  if (requestedUnits.length > 2048 || estimatedBytes > 64 * 1024 * 1024) {
    issues.push({
      severity: 'BLOCKING',
      code: 'PLAN_SIZE',
      message: '本次工作流展开超过本地安全容量，请选择更少的业务段后重试。',
    });
    return plan;
  }
  for (const segment of snapshot.segments) {
    const override =
      strategy.kind === 'UNIFORM'
        ? strategy
        : strategy.kind === 'PER_SEGMENT'
          ? strategy.segments.find((item) => item.segmentId === segment.segmentId)
          : undefined;
    for (const unit of segment.units) {
      try {
        const pkg = unit.package;
        if (
          override &&
          (override.modelId !== pkg.targetModel ||
            (override.generationMode !== undefined &&
              override.generationMode !== pkg.generationMode) ||
            (override.target !== undefined && String(override.target) !== 'COMFYUI'))
        )
          throw new WorkflowContractError(
            'ADAPTATION_REQUIRED',
            '需要重新适配生成内容，请前往作品集或提示词工作区生成并采纳新的执行包。',
          );
        const template = resolveWorkflowTemplate(
          templates,
          snapshot.selection.projectId,
          pkg.targetModel,
          pkg.modelVersion,
          pkg.generationMode,
        );
        plan.units.push(serializeComfyUIUnit(unit, template, plan.id));
      } catch (error) {
        if (!(error instanceof WorkflowContractError)) throw error;
        issues.push({
          severity: 'BLOCKING',
          code: error.code,
          message: error.message,
          segmentId: segment.segmentId,
          generationSegmentId: unit.generationSegmentId,
        });
      }
    }
    if (segment.units.length && !issues.some((issue) => issue.segmentId === segment.segmentId))
      plan.readiness.includedSegmentIds.push(segment.segmentId);
  }
  if (!plan.units.length)
    issues.push({
      severity: 'BLOCKING',
      code: 'NO_ELIGIBLE_SOURCE',
      message: '没有可导出的生成内容。',
    });
  const warning = (code: string, message: string): WorkflowIssue => ({
    severity: 'WARNING',
    code,
    message,
  });
  if (plan.units.length)
    issues.push(
      warning(
        'DEPENDENCIES_UNVERIFIED',
        '外部节点和模型尚未验证安装状态；本包不会自动安装或执行。',
      ),
    );
  if (snapshot.skipped.length)
    issues.push(warning('PARTIAL_EXPORT', `将明确跳过 ${snapshot.skipped.length} 个未完成的段。`));
  plan.readiness.canExport =
    plan.units.length > 0 && !issues.some((issue) => issue.severity === 'BLOCKING');
  return plan;
}
