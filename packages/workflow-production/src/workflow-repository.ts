import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type {
  WorkflowTemplate,
  WorkflowExportRecord,
  WorkflowExportPlan,
  WorkflowExportResult,
} from '@hairuibo/workflow-domain';
import { recognizeWorkflowInputs } from './mapping-analysis';
import { inspectTemplateCapability } from './template-resolution';
export function workflowId(value: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value))
    throw new WorkflowContractError('WORKFLOW_OWNERSHIP', '工作流标识或项目归属无效。');
}
function invalid(): never {
  throw new WorkflowContractError('WORKFLOW_PERSISTENCE', '工作流记录无效，请检查项目数据。');
}
function parse<T>(text: unknown): T {
  if (typeof text !== 'string' || text.length > 64 * 1024 * 1024) invalid();
  try {
    return JSON.parse(text) as T;
  } catch {
    invalid();
  }
}
export class WorkflowRepository {
  constructor(private readonly db: Database.Database) {}
  private project(projectId: string): void {
    workflowId(projectId);
    if (
      !this.db.prepare('SELECT id FROM t_project WHERE id=? AND deleted_at IS NULL').get(projectId)
    )
      throw new WorkflowContractError('WORKFLOW_OWNERSHIP', '当前项目不存在或已删除。');
  }
  saveTemplate(projectId: string, template: WorkflowTemplate, expectedVersion: number): void {
    this.project(projectId);
    workflowId(template.id);
    if (template.projectId !== projectId)
      throw new WorkflowContractError('WORKFLOW_OWNERSHIP', '模板不属于当前项目。');
    if (
      !Number.isSafeInteger(expectedVersion) ||
      expectedVersion < 0 ||
      !Number.isSafeInteger(template.version) ||
      template.version <= expectedVersion ||
      !template.name.trim() ||
      template.name.length > 256
    )
      invalid();
    const analysis = recognizeWorkflowInputs(template.analysis);
    if (analysis.sourceHashSha256 !== template.analysis.sourceHashSha256) invalid();
    const normalized = {
      ...globalThis.structuredClone(template),
      analysis,
      capability: inspectTemplateCapability(template),
    };
    this.db.transaction(() => {
      const existing = this.db
        .prepare('SELECT current_version FROM t_workflow_template WHERE project_id=? AND id=?')
        .get(projectId, template.id) as { current_version: number } | undefined;
      if ((existing?.current_version ?? 0) !== expectedVersion)
        throw new WorkflowContractError('TEMPLATE_CONFLICT', '模板版本已变化，请重新打开。');
      if (existing)
        this.db
          .prepare(
            'UPDATE t_workflow_template SET current_version=?,name=? WHERE project_id=? AND id=?',
          )
          .run(template.version, template.name, projectId, template.id);
      else
        this.db
          .prepare(
            'INSERT INTO t_workflow_template(id,project_id,current_version,name) VALUES (?,?,?,?)',
          )
          .run(template.id, projectId, template.version, template.name);
      this.db
        .prepare(
          'INSERT INTO t_workflow_template_revision(id,project_id,template_id,version,content_json) VALUES (?,?,?,?,?)',
        )
        .run(randomUUID(), projectId, template.id, template.version, JSON.stringify(normalized));
    })();
  }
  getTemplate(projectId: string, id: string, version?: number): WorkflowTemplate | null {
    this.project(projectId);
    workflowId(id);
    if (version !== undefined && (!Number.isSafeInteger(version) || version < 1)) invalid();
    const row = this.db
      .prepare(
        `SELECT r.content_json,r.version FROM t_workflow_template_revision r JOIN t_workflow_template t ON t.id=r.template_id AND t.project_id=r.project_id WHERE r.project_id=? AND t.id=? AND r.version=${version === undefined ? 't.current_version' : '?'}`,
      )
      .get(...(version === undefined ? [projectId, id] : [projectId, id, version])) as
      { content_json: string; version: number } | undefined;
    if (!row) return null;
    const template = parse<WorkflowTemplate>(row.content_json);
    if (template.projectId !== projectId || template.id !== id || template.version !== row.version)
      invalid();
    const analysis = recognizeWorkflowInputs(template.analysis);
    if (analysis.sourceHashSha256 !== template.analysis.sourceHashSha256) invalid();
    return { ...template, analysis, capability: inspectTemplateCapability(template) };
  }
  listTemplates(projectId: string): WorkflowTemplate[] {
    this.project(projectId);
    const rows = this.db
      .prepare('SELECT id FROM t_workflow_template WHERE project_id=? ORDER BY name,id')
      .all(projectId) as { id: string }[];
    return rows.map((row) => {
      const template = this.getTemplate(projectId, row.id);
      if (!template) invalid();
      return template;
    });
  }
  saveRecord(projectId: string, record: WorkflowExportRecord): void {
    this.project(projectId);
    workflowId(record.id);
    if (
      record.projectId !== projectId ||
      record.selection.projectId !== projectId ||
      record.sourceSnapshot.selection.projectId !== projectId ||
      record.locationAuthority !== 'CURRENT_PROJECT'
    )
      throw new WorkflowContractError('WORKFLOW_OWNERSHIP', '导出记录不属于当前项目。');
    if (
      (record.status === 'COMPLETED' && !record.result) ||
      (record.status === 'FAILED' && (record.result || !record.failureReason))
    )
      invalid();
    const serialized = JSON.stringify(record);
    if (serialized.length > 64 * 1024 * 1024) invalid();
    this.db.transaction(() => {
      this.project(projectId);
      this.db
        .prepare(
          'INSERT INTO t_workflow_export_record(id,project_id,created_at,record_json) VALUES (?,?,?,?)',
        )
        .run(record.id, projectId, record.createdAt, serialized);
    })();
  }
  listRecords(
    projectId: string,
    page: { offset?: number; limit?: number } = {},
  ): WorkflowExportRecord[] {
    this.project(projectId);
    const offset = page.offset ?? 0,
      limit = page.limit ?? 51;
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > 100000 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 51
    )
      invalid();
    const rows = this.db
      .prepare(
        'SELECT id,record_json FROM t_workflow_export_record WHERE project_id=? ORDER BY created_at DESC,id LIMIT ? OFFSET ?',
      )
      .all(projectId, limit, offset) as { id: string; record_json: string }[];
    return rows.map((row) => this.readRecord(projectId, row));
  }
  getRecord(projectId: string, recordId: string): WorkflowExportRecord | null {
    this.project(projectId);
    workflowId(recordId);
    const row = this.db
      .prepare('SELECT id,record_json FROM t_workflow_export_record WHERE project_id=? AND id=?')
      .get(projectId, recordId) as { id: string; record_json: string } | undefined;
    return row ? this.readRecord(projectId, row) : null;
  }
  private readRecord(
    projectId: string,
    row: { id: string; record_json: string },
  ): WorkflowExportRecord {
    const record = parse<WorkflowExportRecord>(row.record_json);
    if (
      record.id !== row.id ||
      record.projectId !== projectId ||
      !['CURRENT_PROJECT', 'HISTORICAL_ORIGIN'].includes(record.locationAuthority)
    )
      invalid();
    return record;
  }
}
export function createWorkflowRecord(
  plan: WorkflowExportPlan,
  result: WorkflowExportResult | null,
  failureReason: string | null = null,
): WorkflowExportRecord {
  if (!result && !failureReason) invalid();
  return {
    id: randomUUID(),
    projectId: plan.snapshot.selection.projectId,
    selection: globalThis.structuredClone(plan.snapshot.selection),
    createdAt: new Date().toISOString(),
    status: result ? 'COMPLETED' : 'FAILED',
    strategy: globalThis.structuredClone(plan.strategy),
    includedSegmentCount: plan.snapshot.segments.length,
    skipped: plan.snapshot.skipped.map((item) => ({ ...item })),
    generationCount: plan.units.length,
    sourceSnapshot: globalThis.structuredClone(plan.snapshot),
    templates: [
      ...new Map(
        plan.units.map((unit) => [
          `${unit.templateId}/${unit.templateVersion}`,
          {
            id: unit.templateId,
            version: unit.templateVersion,
            hashSha256: unit.templateHashSha256,
          },
        ]),
      ).values(),
    ],
    result,
    issues: globalThis.structuredClone(plan.readiness.issues),
    failureReason,
    locationAuthority: 'CURRENT_PROJECT',
  };
}
