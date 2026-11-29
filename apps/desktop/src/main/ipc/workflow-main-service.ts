import type { DatabaseClient } from '@hairuibo/database';
import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync, existsSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, join, resolve, parse, sep, isAbsolute } from 'node:path';
import { TextDecoder } from 'node:util';
import { Buffer } from 'node:buffer';
import { WORKFLOW_CHANNELS } from '@hairuibo/ipc-contracts';
import type {
  WorkflowIpcRequestMap,
  WorkflowViewMap,
  WorkflowRequestScope,
  WorkflowRecordView,
  WorkflowSourceView,
  WorkflowTemplateInspection,
} from '@hairuibo/ipc-contracts';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type {
  WorkflowTemplate,
  WorkflowExportPlan,
  WorkflowExportRecord,
} from '@hairuibo/workflow-domain';
import {
  WorkflowSourceResolver,
  WorkflowRepository,
  createImportedTemplate,
  recognizeWorkflowInputs,
  approveTemplateMapping,
  inspectTemplateCapability,
  compileWorkflowPlan,
  writeWorkflowPackage,
  verifyWorkflowPackage,
  createWorkflowRecord,
  MAX_WORKFLOW_JSON_BYTES,
} from '@hairuibo/workflow-production';
import type { ResolvedWorkflowSource } from '@hairuibo/workflow-production';
import { listWorkspaceModels } from '@hairuibo/prompt-engine';
import { validateWorkflowRequest, workflowSessionGuard } from './workflow-boundary';
import type { WorkflowActiveSession } from './workflow-boundary';
export interface WorkflowMainDependencies {
  db: ReturnType<DatabaseClient['getDb']>;
  projectRoot: string;
  current: () => WorkflowActiveSession | null;
  chooseFile: () => Promise<string | null>;
  chooseDirectory: () => Promise<string | null>;
  openPath: (path: string) => Promise<string>;
}
interface PendingPlan {
  plan: WorkflowExportPlan;
  source: ResolvedWorkflowSource;
  templates: WorkflowTemplate[];
}
interface PendingImport {
  template: WorkflowTemplate;
  expectedVersion: number;
}
const writeChannels: readonly string[] = [
  WORKFLOW_CHANNELS.IMPORT,
  WORKFLOW_CHANNELS.SAVE_TEMPLATE,
  WORKFLOW_CHANNELS.EXPORT,
];
function tokenMissing(): never {
  throw new WorkflowContractError(
    'WORKFLOW_TOKEN_EXPIRED',
    '本次操作已过期，请重新选择源或导入文件。',
  );
}
function safePath(path: string, file: boolean): string {
  if (!isAbsolute(path)) throw new WorkflowContractError('UNSAFE_OUTPUT', '文件或目录位置不安全。');
  const absolute = resolve(path),
    root = parse(absolute).root;
  let current = root;
  for (const part of absolute.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, part);
    const stat = lstatSync(current);
    if (
      stat.isSymbolicLink() ||
      (current !== absolute && !stat.isDirectory()) ||
      (current === absolute && (file ? !stat.isFile() : !stat.isDirectory()))
    )
      throw new WorkflowContractError('UNSAFE_OUTPUT', '文件或目录包含不安全的链接。');
  }
  if (realpathSync(absolute).toLowerCase() !== absolute.toLowerCase())
    throw new WorkflowContractError('UNSAFE_OUTPUT', '文件或目录位置已变化。');
  return absolute;
}
/** Session-owned Main capability store; no raw graph, bytes or filesystem authority in Renderer DTOs. */
export class WorkflowMainService {
  private readonly imports = new Map<string, PendingImport>();
  private readonly sources = new Map<string, ResolvedWorkflowSource>();
  private readonly plans = new Map<string, PendingPlan>();
  private readonly active = new Set<string>();
  private readonly cancelled = new Set<string>();
  private sourceEpoch = 0;
  private planEpoch = 0;
  private expiredAt = Date.now() + 30 * 60 * 1000;
  private session: string | null = null;
  constructor(private readonly deps: WorkflowMainDependencies) {}
  dispose(): void {
    this.imports.clear();
    this.sources.clear();
    this.plans.clear();
    for (const id of this.active) this.cancelled.add(id);
    this.sourceEpoch++;
    this.planEpoch++;
  }
  async run<T extends keyof WorkflowIpcRequestMap>(
    channel: T,
    value: unknown,
  ): Promise<WorkflowViewMap[T]> {
    const request: unknown = globalThis.structuredClone(value);
    validateWorkflowRequest(channel, request);
    const check = workflowSessionGuard(this.deps.current, request, writeChannels.includes(channel));
    if (this.session !== request.sessionId || Date.now() > this.expiredAt) {
      this.dispose();
      this.session = request.sessionId;
      this.expiredAt = Date.now() + 30 * 60 * 1000;
    }
    if (channel === WORKFLOW_CHANNELS.CANCEL) {
      const cancel = request as WorkflowIpcRequestMap[typeof WORKFLOW_CHANNELS.CANCEL];
      if (this.active.has(cancel.cancelRequestId)) this.cancelled.add(cancel.cancelRequestId);
      return { cancelled: true } as WorkflowViewMap[T];
    }
    if (this.active.has(request.requestId))
      throw new WorkflowContractError('WORKFLOW_BUSY', '此操作正在进行，请稍候。');
    const guard = (): void => {
      check();
      if (!this.deps.db.open || this.cancelled.has(request.requestId))
        throw new WorkflowContractError('WORKFLOW_CANCELLED', '操作已取消或项目已关闭。');
    };
    guard();
    this.active.add(request.requestId);
    try {
      const result = await this.dispatch(channel, request, guard);
      guard();
      return result as WorkflowViewMap[T];
    } finally {
      this.active.delete(request.requestId);
      this.cancelled.delete(request.requestId);
    }
  }
  private async dispatch(
    channel: keyof WorkflowIpcRequestMap,
    request: WorkflowRequestScope,
    guard: () => void,
  ): Promise<unknown> {
    const { db, projectRoot } = this.deps;
    const repo = new WorkflowRepository(db),
      resolver = new WorkflowSourceResolver(db, projectRoot, guard);
    switch (channel) {
      case WORKFLOW_CHANNELS.CONTEXT: {
        const catalog = resolver.list(request.projectId),
          templates = repo
            .listTemplates(request.projectId)
            .map(({ id, name, version }) => ({ id, name, version }));
        const models = await listWorkspaceModels();
        guard();
        return {
          catalog,
          templates,
          readOnly: this.deps.current()?.readOnly ?? true,
          models: models.map((option) => ({
            id: option.definition.id,
            name: option.definition.displayName,
          })),
        };
      }
      case WORKFLOW_CHANNELS.SOURCE: {
        const r = request as WorkflowIpcRequestMap[typeof WORKFLOW_CHANNELS.SOURCE],
          epoch = ++this.sourceEpoch;
        this.planEpoch++;
        this.plans.clear();
        this.sources.clear();
        const source = await resolver.resolve(r.selection);
        guard();
        if (epoch !== this.sourceEpoch) tokenMissing();
        const sourceToken = randomUUID();
        this.sources.set(sourceToken, source);
        return {
          sourceToken,
          selection: source.snapshot.selection,
          workKind: source.snapshot.workKind,
          segments: source.snapshot.segments.map((segment) => ({
            id: segment.segmentId,
            durationSeconds: segment.durationSeconds,
            generationCount: segment.units.length,
            units: segment.units.map((unit) => ({
              generationSegmentId: unit.generationSegmentId,
              shotId: unit.shotId,
              promptVersionId: unit.promptVersionId,
              executionPackageId: unit.executionPackageId,
              durationSeconds: unit.package.duration,
              shotOrder: unit.shotOrder,
              generationOrder: unit.generationOrder,
              capabilityVersion: unit.package.capabilityProfile.capabilityVersion,
              capabilitySource: unit.package.capabilitySource,
              assets: unit.assets.map((asset) => ({
                assetId: asset.assetId,
                assetVersionId: asset.assetVersionId,
                role: asset.role,
                order: asset.order,
                hashSha256: asset.hashSha256,
              })),
            })),
            models: [
              ...new Map(
                segment.units.map((unit) => [
                  `${unit.package.targetModel}/${unit.package.generationMode}`,
                  {
                    id: unit.package.targetModel,
                    mode: unit.package.generationMode,
                    version: unit.package.modelVersion,
                  },
                ]),
              ).values(),
            ],
          })),
          skipped: source.snapshot.skipped.map((item) => ({ ...item })),
        } satisfies WorkflowSourceView;
      }
      case WORKFLOW_CHANNELS.IMPORT: {
        const r = request as WorkflowIpcRequestMap[typeof WORKFLOW_CHANNELS.IMPORT],
          previous = r.templateId ? repo.getTemplate(request.projectId, r.templateId) : undefined;
        if (r.templateId && !previous) tokenMissing();
        const selected = await this.deps.chooseFile();
        guard();
        if (!selected) return { cancelled: true };
        const path = safePath(selected, true);
        if (!/\.json$/iu.test(basename(path)))
          throw new WorkflowContractError('INVALID_JSON', '请选择真实的 JSON 工作流文件。');
        const handle = await open(path, 'r');
        let text: string;
        try {
          guard();
          const stat = await handle.stat();
          guard();
          if (stat.size > MAX_WORKFLOW_JSON_BYTES || !stat.isFile())
            throw new WorkflowContractError('INVALID_JSON', '工作流文件过大或类型无效。');
          const bounded = Buffer.alloc(MAX_WORKFLOW_JSON_BYTES + 1);
          let size = 0;
          while (size < bounded.length) {
            const read = await handle.read(bounded, size, bounded.length - size, null);
            guard();
            if (!read.bytesRead) break;
            size += read.bytesRead;
          }
          const bytes = bounded.subarray(0, size);
          guard();
          safePath(path, true);
          if (bytes.length > MAX_WORKFLOW_JSON_BYTES)
            throw new WorkflowContractError('INVALID_JSON', '工作流文件超过大小限制。');
          text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
        } finally {
          await handle.close();
        }
        guard();
        const template = createImportedTemplate(
          request.projectId,
          text,
          basename(path),
          previous ?? undefined,
        );
        template.analysis = recognizeWorkflowInputs(template.analysis);
        if (this.imports.size >= 4) this.imports.clear();
        const importToken = randomUUID();
        this.imports.set(importToken, { template, expectedVersion: previous?.version ?? 0 });
        return {
          cancelled: false,
          importToken,
          sourceName: template.analysis.sourceName,
          hashSha256: template.analysis.sourceHashSha256,
          format: template.analysis.format,
          slots: template.analysis.slots,
          dependencies: template.analysis.dependencies,
          unresolvedSlotIds: template.analysis.unresolvedSlotIds,
        };
      }
      case WORKFLOW_CHANNELS.SAVE_TEMPLATE: {
        const r = request as WorkflowIpcRequestMap[typeof WORKFLOW_CHANNELS.SAVE_TEMPLATE],
          pending = this.imports.get(r.importToken);
        if (!pending) tokenMissing();
        const template = approveTemplateMapping(pending.template, r.choices);
        if (r.name) template.name = r.name.trim();
        guard();
        repo.saveTemplate(request.projectId, template, pending.expectedVersion);
        this.imports.delete(r.importToken);
        this.plans.clear();
        this.planEpoch++;
        return { id: template.id, name: template.name, version: template.version };
      }
      case WORKFLOW_CHANNELS.INSPECT_TEMPLATE: {
        const r = request as WorkflowIpcRequestMap[typeof WORKFLOW_CHANNELS.INSPECT_TEMPLATE],
          template = repo.getTemplate(request.projectId, r.templateId);
        if (!template) tokenMissing();
        return {
          template: { id: template.id, name: template.name, version: template.version },
          format: template.analysis.format,
          hashSha256: template.analysis.sourceHashSha256,
          slots: template.analysis.slots,
          mappings: template.mappings,
          dependencies: template.analysis.dependencies,
          capabilityVerified: inspectTemplateCapability(template) !== null,
          targetLoadVerified: false,
        } satisfies WorkflowTemplateInspection;
      }
      case WORKFLOW_CHANNELS.CHECK: {
        const epoch = ++this.planEpoch;
        this.plans.clear();
        const r = request as WorkflowIpcRequestMap[typeof WORKFLOW_CHANNELS.CHECK],
          source = this.sources.get(r.sourceToken);
        if (!source) tokenMissing();
        const templates = r.templateIds.map((id) => {
          const template = repo.getTemplate(request.projectId, id);
          if (!template) tokenMissing();
          return template;
        });
        await source.revalidate();
        guard();
        if (this.sources.get(r.sourceToken) !== source) tokenMissing();
        if (epoch !== this.planEpoch) tokenMissing();
        if (
          r.strategy.kind === 'PER_SEGMENT' &&
          r.strategy.segments.some(
            (segment) =>
              !source.snapshot.segments.some((item) => item.segmentId === segment.segmentId),
          )
        )
          throw new WorkflowContractError(
            'WORKFLOW_INVALID_REQUEST',
            '按段模型配置不属于当前选择。',
          );
        const plan = compileWorkflowPlan(source.snapshot, templates, r.strategy);
        this.plans.clear();
        const planToken = randomUUID();
        this.plans.set(planToken, { plan, source, templates });
        return { planToken, readiness: plan.readiness, generationCount: plan.units.length };
      }
      case WORKFLOW_CHANNELS.EXPORT: {
        const r = request as WorkflowIpcRequestMap[typeof WORKFLOW_CHANNELS.EXPORT],
          pending = this.plans.get(r.planToken);
        if (!pending) tokenMissing();
        if (!pending.plan.readiness.canExport)
          throw new WorkflowContractError('EXPORT_BLOCKED', '导出检查未通过，请先处理阻止项。');
        const selected = await this.deps.chooseDirectory();
        guard();
        if (!selected) return { cancelled: true };
        let record: WorkflowExportRecord | undefined;
        const witness = (): void => {
          guard();
          if (this.plans.get(r.planToken) !== pending) tokenMissing();
          pending.source.assertCurrent();
          for (const captured of pending.templates) {
            const current = repo.getTemplate(request.projectId, captured.id);
            if (
              !current ||
              current.version !== captured.version ||
              current.analysis.sourceHashSha256 !== captured.analysis.sourceHashSha256
            )
              throw new WorkflowContractError('TEMPLATE_CONFLICT', '模板已变化，请重新检查。');
          }
        };
        try {
          witness();
          await writeWorkflowPackage(
            pending.plan,
            selected,
            {
              ...pending.source,
              assertCurrent: witness,
              revalidate: async () => {
                await pending.source.revalidate();
                witness();
              },
            },
            (result) => {
              witness();
              record = createWorkflowRecord(pending.plan, result);
              repo.saveRecord(request.projectId, record);
            },
          );
        } catch (error) {
          guard();
          const failure = createWorkflowRecord(
            pending.plan,
            null,
            '导出未完成，文件、源内容或权限已变化。',
          );
          repo.saveRecord(request.projectId, failure);
          throw error;
        } finally {
          this.plans.delete(r.planToken);
        }
        if (!record) tokenMissing();
        return { cancelled: false, record: this.recordView(record) };
      }
      case WORKFLOW_CHANNELS.RECORDS: {
        const r = request as WorkflowIpcRequestMap[typeof WORKFLOW_CHANNELS.RECORDS],
          rows = repo.listRecords(request.projectId, { offset: r.offset ?? 0, limit: 51 });
        return {
          records: rows.slice(0, 50).map((record) => this.recordView(record)),
          hasMore: rows.length > 50,
        };
      }
      case WORKFLOW_CHANNELS.OPEN_RECORD: {
        const r = request as WorkflowIpcRequestMap[typeof WORKFLOW_CHANNELS.OPEN_RECORD],
          record = repo.getRecord(request.projectId, r.recordId);
        if (!record || !record.result || record.locationAuthority !== 'CURRENT_PROJECT')
          throw new WorkflowContractError(
            'OUTPUT_UNAVAILABLE',
            '该记录没有当前项目可打开的导出包，请重新选择源并导出。',
          );
        const verified = await verifyWorkflowPackage(record.result.location);
        guard();
        if (
          verified.manifestHashSha256 !== record.result.manifestHashSha256 ||
          verified.checksumsHashSha256 !== record.result.checksumsHashSha256
        )
          throw new WorkflowContractError('PACKAGE_INTEGRITY', '导出包校验与记录不一致。');
        const path =
          r.action === 'MANIFEST'
            ? safePath(join(record.result.location, 'manifest.json'), true)
            : safePath(record.result.location, false);
        guard();
        const error = await this.deps.openPath(path);
        guard();
        if (error)
          throw new WorkflowContractError(
            'OUTPUT_UNAVAILABLE',
            '无法打开导出文件，请检查本地系统设置。',
          );
        return { opened: true };
      }
      default:
        tokenMissing();
    }
  }
  private recordView(record: WorkflowExportRecord): WorkflowRecordView {
    let locationState: WorkflowRecordView['locationState'] =
      record.status === 'FAILED'
        ? 'FAILED'
        : record.locationAuthority === 'HISTORICAL_ORIGIN'
          ? 'HISTORICAL_ORIGIN'
          : 'MISSING';
    if (
      record.status === 'COMPLETED' &&
      record.locationAuthority === 'CURRENT_PROJECT' &&
      record.result &&
      existsSync(record.result.location)
    ) {
      try {
        safePath(record.result.location, false);
        safePath(join(record.result.location, 'manifest.json'), true);
        locationState = 'AVAILABLE';
      } catch {
        locationState = 'UNSAFE';
      }
    }
    return {
      id: record.id,
      createdAt: record.createdAt,
      status: record.status,
      workKind: record.sourceSnapshot.workKind,
      selection: record.selection,
      generationCount: record.generationCount,
      includedSegmentCount: record.includedSegmentCount,
      skippedCount: record.skipped.length,
      failureReason: record.failureReason,
      issues: record.issues,
      locationState,
      manifestHashSha256: record.result?.manifestHashSha256 ?? null,
    };
  }
}
