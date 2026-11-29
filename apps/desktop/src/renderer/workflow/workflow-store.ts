import type {
  WorkflowApi,
  ProjectContextResponse,
  WorkflowRequestScope,
  WorkflowContextView,
  WorkflowSourceView,
  WorkflowCheckView,
  WorkflowAnalysisView,
  WorkflowTemplateBrief,
  WorkflowTemplateInspection,
  WorkflowRecordView,
} from '@hairuibo/ipc-contracts';
import type {
  WorkflowExportSelection,
  WorkflowModelStrategy,
  MappingDefinition,
} from '@hairuibo/workflow-domain';
export interface WorkflowPageApi {
  workflow: WorkflowApi;
  getCurrentProjectContext(): Promise<ProjectContextResponse | null>;
}
export type WorkflowUiStatus =
  'IDLE' | 'READING' | 'CHECKING' | 'PACKAGING' | 'STALE' | 'SUCCESS' | 'FAILED';
export interface WorkflowUiState {
  project: ProjectContextResponse | null;
  context: WorkflowContextView | null;
  source: WorkflowSourceView | null;
  strategy: WorkflowModelStrategy;
  templateIds: string[];
  check: WorkflowCheckView | null;
  imported: WorkflowAnalysisView | null;
  savedTemplate: WorkflowTemplateBrief | null;
  inspection: WorkflowTemplateInspection | null;
  records: WorkflowRecordView[];
  hasMore: boolean;
  status: WorkflowUiStatus;
  error: string | null;
  completed: WorkflowRecordView | null;
}
function empty(): WorkflowUiState {
  return {
    project: null,
    context: null,
    source: null,
    strategy: { kind: 'INHERIT' },
    templateIds: [],
    check: null,
    imported: null,
    savedTemplate: null,
    inspection: null,
    records: [],
    hasMore: false,
    status: 'IDLE',
    error: null,
    completed: null,
  };
}
export function workflowMessage(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string' &&
    /[\u3400-\u9fff]/u.test(error.message) &&
    !/SELECT|INSERT|sqlite|apiKey|Bearer|[A-Z]:[\\/]/iu.test(error.message)
  )
    return error.message;
  return '工作流操作未完成，请检查项目和源内容后重试。';
}
/** Ephemeral view state over Preload; no project facts, paths or durable browser storage. */
export class WorkflowStore {
  private state = empty();
  private epoch = 0;
  private listeners = new Set<() => void>();
  private active = new Map<string, WorkflowRequestScope>();
  constructor(readonly api: WorkflowPageApi) {}
  getState = (): WorkflowUiState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private update(patch: Partial<WorkflowUiState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
  get busy(): boolean {
    return ['READING', 'CHECKING', 'PACKAGING'].includes(this.state.status);
  }
  private scope(): WorkflowRequestScope {
    const project = this.state.project;
    if (!project) throw new Error('请先在作品集中打开项目。');
    return {
      projectId: project.projectId,
      sessionId: project.sessionId,
      requestId: globalThis.crypto.randomUUID(),
    };
  }
  private cancelActive(): void {
    for (const scope of this.active.values())
      void this.api.workflow
        .CANCEL({
          ...scope,
          requestId: globalThis.crypto.randomUUID(),
          cancelRequestId: scope.requestId,
        })
        .catch(() => {});
  }
  dispose(): void {
    this.epoch++;
    this.cancelActive();
  }
  async init(): Promise<void> {
    this.dispose();
    const epoch = this.epoch;
    this.state = empty();
    this.update({ status: 'READING' });
    try {
      const project = await this.api.getCurrentProjectContext();
      if (epoch !== this.epoch) return;
      if (!project) {
        this.update({ status: 'IDLE' });
        return;
      }
      this.update({ project });
      const scope = this.scope();
      const [context, records] = await Promise.all([
        this.api.workflow.CONTEXT(scope),
        this.api.workflow.RECORDS({ ...scope, requestId: globalThis.crypto.randomUUID() }),
      ]);
      if (epoch !== this.epoch) return;
      const onlyTemplate = context.templates.at(0);
      this.update({
        context,
        records: records.records,
        hasMore: records.hasMore,
        templateIds: context.templates.length === 1 && onlyTemplate ? [onlyTemplate.id] : [],
        status: 'IDLE',
      });
    } catch (error) {
      if (epoch === this.epoch) this.update({ status: 'FAILED', error: workflowMessage(error) });
    }
  }
  async refreshSession(): Promise<void> {
    try {
      const project = await this.api.getCurrentProjectContext();
      if (
        project?.sessionId !== this.state.project?.sessionId ||
        project?.projectId !== this.state.project?.projectId
      )
        await this.init();
      else if (project) this.update({ project });
    } catch (error) {
      this.update({ error: workflowMessage(error) });
    }
  }
  /** Re-reads the catalog and the templates after another module changed them; keeps the selections that still exist. */
  async refreshContext(): Promise<void> {
    if (!this.state.project || this.busy) return;
    const epoch = this.epoch;
    try {
      const context = await this.api.workflow.CONTEXT(this.scope());
      if (epoch !== this.epoch) return;
      const known = new Set(context.templates.map((template) => template.id));
      this.update({
        context,
        templateIds: this.state.templateIds.filter((id) => known.has(id)),
      });
    } catch (error) {
      if (epoch === this.epoch) this.update({ error: workflowMessage(error) });
    }
  }
  /** Reads one template's details without touching the page state (used to label the template cards). */
  inspectQuietly(templateId: string): Promise<WorkflowTemplateInspection> {
    return this.api.workflow.INSPECT_TEMPLATE({ ...this.scope(), templateId });
  }
  private async run<T>(
    status: WorkflowUiStatus,
    operation: (scope: WorkflowRequestScope) => Promise<T>,
    publish: (value: T) => void,
  ): Promise<void> {
    if (this.busy) return;
    if (!this.state.project) {
      this.update({ error: '请先在作品集中打开项目。' });
      return;
    }
    const epoch = this.epoch,
      scope = this.scope();
    this.active.set(scope.requestId, scope);
    this.update({ status, error: null });
    try {
      const value = await operation(scope);
      if (epoch === this.epoch) publish(value);
    } catch (error) {
      if (epoch === this.epoch)
        this.update({ status: 'FAILED', check: null, error: workflowMessage(error) });
    } finally {
      this.active.delete(scope.requestId);
      if (epoch === this.epoch && this.state.status === status) this.update({ status: 'IDLE' });
    }
  }
  private invalidate(patch: Partial<WorkflowUiState>): void {
    if (this.state.status === 'PACKAGING') return;
    this.epoch++;
    this.cancelActive();
    this.update({ ...patch, check: null, completed: null, status: 'STALE', error: null });
  }
  setStrategy(strategy: WorkflowModelStrategy): void {
    this.invalidate({ strategy: globalThis.structuredClone(strategy) });
  }
  setTemplates(ids: string[]): void {
    this.invalidate({ templateIds: [...ids] });
  }
  async selectSource(selection: WorkflowExportSelection): Promise<void> {
    if (this.busy) return;
    this.invalidate({ source: null, strategy: { kind: 'INHERIT' } });
    await this.run(
      'READING',
      (scope) => this.api.workflow.SOURCE({ ...scope, selection }),
      (source) => this.update({ source, status: 'IDLE' }),
    );
  }
  async check(): Promise<void> {
    const source = this.state.source;
    if (!source || !this.state.templateIds.length) return;
    const strategy = globalThis.structuredClone(this.state.strategy),
      templateIds = [...this.state.templateIds];
    this.update({ check: null, completed: null });
    await this.run(
      'CHECKING',
      (scope) =>
        this.api.workflow.CHECK({
          ...scope,
          sourceToken: source.sourceToken,
          templateIds,
          strategy,
        }),
      (check) => this.update({ check, status: 'IDLE' }),
    );
  }
  async export(): Promise<void> {
    const check = this.state.check;
    if (!check?.readiness.canExport || this.state.project?.readOnly) return;
    await this.run(
      'PACKAGING',
      (scope) => this.api.workflow.EXPORT({ ...scope, planToken: check.planToken }),
      (result) => {
        if (result.cancelled) {
          this.update({ status: 'IDLE' });
          return;
        }
        if (!result.record || result.record.status !== 'COMPLETED') {
          this.update({ status: 'FAILED', check: null, error: '导出记录未完成，请重新检查。' });
          return;
        }
        this.update({
          status: 'SUCCESS',
          completed: result.record,
          check: null,
          records: [result.record, ...this.state.records],
        });
      },
    );
  }
  async importFile(templateId?: string): Promise<void> {
    this.update({ imported: null, savedTemplate: null });
    await this.run(
      'READING',
      (scope) => this.api.workflow.IMPORT({ ...scope, ...(templateId ? { templateId } : {}) }),
      (imported) => this.update({ imported: imported.cancelled ? null : imported, status: 'IDLE' }),
    );
  }
  dismissImport(): void {
    this.update({ imported: null, savedTemplate: null });
  }
  async saveImport(choices: MappingDefinition[], name?: string): Promise<void> {
    const token = this.state.imported?.importToken;
    if (!token) return;
    await this.run(
      'READING',
      (scope) =>
        this.api.workflow.SAVE_TEMPLATE({
          ...scope,
          importToken: token,
          choices,
          ...(name ? { name } : {}),
        }),
      (savedTemplate) => {
        const context = this.state.context;
        if (!context) return;
        this.update({
          savedTemplate,
          imported: null,
          check: null,
          completed: null,
          context: {
            ...context,
            templates: [
              ...context.templates.filter((template) => template.id !== savedTemplate.id),
              savedTemplate,
            ],
          },
          status: 'IDLE',
        });
      },
    );
  }
  async inspectTemplate(templateId: string): Promise<void> {
    await this.run(
      'READING',
      (scope) => this.api.workflow.INSPECT_TEMPLATE({ ...scope, templateId }),
      (inspection) => this.update({ inspection, status: 'IDLE' }),
    );
  }
  dismissInspection(): void {
    this.update({ inspection: null });
  }
  async records(more = false): Promise<void> {
    const offset = more ? this.state.records.length : 0;
    await this.run(
      'READING',
      (scope) => this.api.workflow.RECORDS({ ...scope, offset }),
      (result) =>
        this.update({
          records: more ? [...this.state.records, ...result.records] : result.records,
          hasMore: result.hasMore,
          status: 'IDLE',
        }),
    );
  }
  async openRecord(recordId: string, action: 'FOLDER' | 'MANIFEST'): Promise<void> {
    await this.run(
      'READING',
      (scope) => this.api.workflow.OPEN_RECORD({ ...scope, recordId, action }),
      () => this.update({ status: 'IDLE' }),
    );
  }
  cancel(): void {
    this.epoch++;
    this.cancelActive();
    this.update({ status: 'IDLE', check: null, error: '操作已取消。' });
  }
}
