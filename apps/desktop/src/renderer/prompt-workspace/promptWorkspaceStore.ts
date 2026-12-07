import type {
  PromptWorkspaceApi,
  PromptWorkspaceDraft,
  PromptWorkspaceView,
  PromptRequestScope,
} from '@hairuibo/ipc-contracts';
import type { PromptConfiguration, PromptInputControls } from '@hairuibo/prompt-domain';
import { resolvePromptOutputLanguages } from '@hairuibo/prompt-domain';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { decodeIpcError } from '@hairuibo/ipc-contracts';
import {
  draftFromView,
  type PromptCallLogLine,
  type PromptPageApi,
  type PromptUiState,
} from './promptUiState';
import { savePromptDraft } from './promptSave';
import { nextPromptVersionSelection } from './promptVersionSelection';
import { ANTIGRAVITY_PLANNING_MODEL_ID, CODEX_PLANNING_MODEL_ID, isCliPlanning } from '../../shared/prompt-planning';
import {
  readAntigravityPlanningModel,
} from '../settings/settings-preferences';
import {
  resolvePromptPlanningModelFromRoute,
  writeCapabilityRoute,
} from '../settings/capability-routing';
import { emitStructureChanged } from '../shell/structure-events';
import { publishPromptActivity } from '../shell/workflow-task-events';
import { versionsOfPlan } from './plan-versions';
export type { PromptPageApi, PromptUiState } from './promptUiState';
export { draftFromView } from './promptUiState';
const AUTOSAVE_ERROR_MESSAGE = '自动保存没有成功，请稍后重试。';
/** What the prompt service itself said (key / model / address / balance / network / reply): shown as is. */
const providerFailureCodes = (): ReadonlySet<string> =>
  new Set<string>([
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_AUTH_REJECTED,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_MODEL_UNAVAILABLE,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_ENDPOINT_INVALID,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_QUOTA_EXCEEDED,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_UNREACHABLE,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_BAD_REPLY,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_TIMEOUT,
    PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
    PROMPT_ERROR_CODES.PROMPT_CREDENTIAL_UNAVAILABLE,
    PROMPT_ERROR_CODES.PROMPT_MISSING_SOURCE,
    PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
    PROMPT_ERROR_CODES.PROMPT_REQUIRED_GAP,
  ]);
function providerFailureMessage(error: unknown): string | null {
  const decoded = decodeIpcError(error);
  return providerFailureCodes().has(decoded.code) ? decoded.message : null;
}
export class PromptWorkspaceStore {
  private state: PromptUiState = {
    project: null,
    recent: [],
    view: null,
    draft: null,
    models: null,
    sources: null,
    planningModelId: '',
    targetModelProfileId: '',
    selectedVersionId: '',
    busy: false,
    dirty: false,
    error: null,
    notice: null,
    callLog: { status: 'idle', lines: [] },
    activeSegment: 0,
  };
  private listeners = new Set<() => void>();
  private epoch = 0;
  private draftEdits = 0;
  private pendingRequestId: string | null = null;
  constructor(private readonly api: PromptPageApi) {}
  getState = (): PromptUiState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private update(patch: Partial<PromptUiState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
  private scope(): PromptRequestScope {
    if (!this.state.project)
      throw new HairuiboError(PROMPT_ERROR_CODES.PROMPT_STALE_SESSION, '请先打开项目。');
    return {
      projectId: this.state.project.projectId,
      sessionId: this.state.project.sessionId,
      requestId: crypto.randomUUID(),
      revision: this.state.view?.revision ?? 0,
    };
  }
  async init(): Promise<void> {
    const epoch = ++this.epoch;
    this.update({ busy: true, error: null });
    try {
      const [project, recent] = await Promise.all([
        this.api.getCurrentProjectContext(),
        this.api.listRecentProjects({}),
      ]);
      if (epoch !== this.epoch) return;
      this.update({ project, recent: recent.projects, view: null, draft: null });
      if (!project) return;
      const [view, models] = await Promise.all([
        this.api.promptWorkspace.LOAD(this.scope()),
        this.api.promptWorkspace.MODEL_OPTIONS(this.scope()),
      ]);
      if (epoch !== this.epoch) return;
      this.publish(view, false);
      this.update({
        models,
        planningModelId: this.restorePlanning(models),
      });
      const sources = await this.api.promptWorkspace.SOURCE_OPTIONS({
        ...this.scope(),
        ...(view.state.selection.storyId ? { storyId: view.state.selection.storyId } : {}),
      });
      if (epoch !== this.epoch) return;
      this.update({ sources });
    } catch {
      if (epoch === this.epoch) this.update({ error: '工作区未能载入，请检查项目状态后重试。' });
    } finally {
      if (epoch === this.epoch) this.update({ busy: false });
    }
  }
  async open(projectId: string): Promise<void> {
    const project = this.state.recent.find((item) => item.projectId === projectId);
    if (!project) return;
    try {
      await this.api.openProject({ projectId, projectRoot: project.projectPath });
      await this.init();
    } catch {
      this.update({ error: '项目未能打开，请检查项目状态后重试。' });
    }
  }
  /** Refresh agent-produced results without overwriting a newer manual draft. */
  async refreshExternal(): Promise<void> {
    if (!this.state.project || this.state.dirty || this.state.busy) return;
    const epoch = this.epoch;
    const view = await this.api.promptWorkspace.LOAD(this.scope());
    const current = this.getState();
    if (epoch === this.epoch && !current.dirty && !current.busy) this.publish(view, false);
  }
  setDraft(draft: PromptWorkspaceDraft): void {
    this.draftEdits++;
    this.update({
      draft: structuredClone(draft),
      dirty: true,
      notice: null,
      ...(this.state.error === AUTOSAVE_ERROR_MESSAGE ? { error: null } : {}),
    });
  }
  dismissError(): void {
    if (this.state.error !== null) this.update({ error: null });
  }
  configure(patch: Partial<PromptConfiguration>): void {
    if (!this.state.draft) return;
    const configuration = { ...this.state.draft.configuration, ...patch };
    if (configuration.creativeProfile === undefined) delete configuration.creativeProfile;
    this.setDraft({ ...this.state.draft, configuration });
  }
  /** Generation controls (智能分段 …); an off switch is stored as absent, like every other optional control. */
  setControls(patch: Partial<PromptInputControls>): void {
    if (!this.state.draft) return;
    const controls = { ...this.state.draft.controls, ...patch };
    if (controls.smartSegmentation !== true) delete controls.smartSegmentation;
    if (controls.autoImportPortfolio !== false) delete controls.autoImportPortfolio;
    this.setDraft({ ...this.state.draft, controls });
  }
  private restorePlanning(models: NonNullable<PromptUiState['models']>): string {
    let saved: string | null = null;
    try {
      saved =
        globalThis.localStorage.getItem(
          'hairuibo.prompt.source.' + this.state.project?.projectId,
        ) ?? null;
    } catch {
      /* Device storage can be unavailable. */
    }
    if (saved === 'api')
      return models.planning.find((model) => !isCliPlanning(model.id) && model.available)?.id ?? '';
    if (saved && isCliPlanning(saved)) return saved;
    const routed = resolvePromptPlanningModelFromRoute(models);
    if (routed) return routed;
    return models.planning.find((model) => model.available)?.id ?? '';
  }
  choosePlanning(id: string): void {
    try {
      globalThis.localStorage.setItem(
        'hairuibo.prompt.source.' + this.state.project?.projectId,
        isCliPlanning(id) ? id : 'api',
      );
    } catch {
      /* The active choice still applies. */
    }
    writeCapabilityRoute(
      'prompt',
      id === CODEX_PLANNING_MODEL_ID
        ? { channel: 'cli', targetId: 'codex' }
        : id === ANTIGRAVITY_PLANNING_MODEL_ID
          ? { channel: 'cli', targetId: 'antigravity' }
          : { channel: 'api', targetId: 'prompt' },
    );
    this.update({ planningModelId: id });
  }
  chooseExecution(id: string): void {
    this.update({ targetModelProfileId: id });
  }
  selectVersion(id: string): void {
    this.update({ selectedVersionId: id });
  }
  async chooseStory(id: string): Promise<void> {
    if (!this.state.draft) return;
    const selection = { ...this.state.draft.selection };
    delete selection.sceneId;
    delete selection.storyId;
    const changingSource = this.state.draft.selection.storyId !== (id || undefined);
    if (changingSource) delete selection.scriptId;
    if (id) selection.storyId = id;
    const input =
      changingSource && this.state.draft.input.kind === 'SCRIPT'
        ? { kind: 'NATURAL_LANGUAGE' as const, text: this.state.draft.input.direction ?? '' }
        : this.state.draft.input;
    this.setDraft({ ...this.state.draft, selection, input });
    const epoch = this.epoch,
      sessionId = this.state.project?.sessionId;
    const current = (): boolean =>
      epoch === this.epoch &&
      sessionId === this.state.project?.sessionId &&
      this.state.draft?.selection.storyId === (id || undefined);
    try {
      const sources = await this.api.promptWorkspace.SOURCE_OPTIONS({
        ...this.scope(),
        ...(id ? { storyId: id } : {}),
      });
      if (current()) this.update({ sources });
    } catch {
      if (current()) this.update({ error: '场景选择未能载入。' });
    }
  }
  /** Reads the model options again (for example after the Prompt API was configured). */
  async refreshModels(discoverCliModels = false): Promise<void> {
    if (!this.state.project) return;
    try {
      const models = await this.api.promptWorkspace.MODEL_OPTIONS({
        ...this.scope(),
        ...(discoverCliModels ? { discoverCliModels } : {}),
      });
      const kept = models.planning.find(
        (model) => model.id === this.state.planningModelId && model.available,
      );
      this.update({
        models,
        planningModelId: kept?.id ?? this.restorePlanning(models),
      });
    } catch {
      this.update({ error: '模型能力未能载入。' });
    }
  }
  /** Reads the project's sources again (for example after a file was imported). */
  async refreshSources(): Promise<void> {
    if (!this.state.project) return;
    const storyId = this.state.draft?.selection.storyId;
    try {
      const sources = await this.api.promptWorkspace.SOURCE_OPTIONS({
        ...this.scope(),
        ...(storyId ? { storyId } : {}),
      });
      this.update({ sources });
    } catch {
      this.update({ error: '项目素材未能载入。' });
    }
  }
  /** What this page itself did, interleaved by time with the main process's lines. */
  private clientLines: PromptCallLogLine[] = [];
  private serverLines: PromptCallLogLine[] = [];
  private workflowPrompt: { id: string; projectId: string } | null = null;
  private setLog(status: PromptUiState['callLog']['status']): void {
    const lines = [...this.serverLines, ...this.clientLines].sort((a, b) =>
      a.at < b.at ? -1 : a.at > b.at ? 1 : 0,
    );
    this.update({ callLog: { status, lines } });
    if (this.workflowPrompt && status !== 'idle') {
      const { id, projectId } = this.workflowPrompt;
      publishPromptActivity(projectId, {
        id,
        status,
        title: '生成提示词',
        detail: this.clientLines.at(-1)?.text.slice(0, 240) ?? '正在生成提示词',
        updatedAt: new Date().toISOString(),
      });
      if (status !== 'running') this.workflowPrompt = null;
    }
  }
  private logLine(level: PromptCallLogLine['level'], text: string): void {
    this.clientLines.push({ at: new Date().toISOString(), level, text });
  }
  /** Reads the main process's call log every second while a generation runs; returns the stopper. */
  private followCallLog(logRequestId: string, epoch: number): () => Promise<void> {
    let reading = false;
    let lastStreamedCount = 0;
    const read = async (): Promise<void> => {
      const readLog = this.api.promptWorkspace.CALL_LOG as
        PromptWorkspaceApi['CALL_LOG'] | undefined;
      if (reading || typeof readLog !== 'function' || epoch !== this.epoch) return;
      reading = true;
      try {
        const view = await readLog({ ...this.scope(), logRequestId });
        if (epoch === this.epoch) {
          this.serverLines = view.entries.map((entry) => ({ ...entry }));
          this.setLog(this.state.callLog.status);
          const streamedCount = view.entries.filter((entry) =>
            entry.text.includes('已实时编译并入库作品集'),
          ).length;
          if (streamedCount > lastStreamedCount) {
            lastStreamedCount = streamedCount;
            if (this.state.project && this.state.draft?.selection.storyId) {
              emitStructureChanged({
                projectId: this.state.project.projectId,
                storyId: this.state.draft.selection.storyId,
                source: 'prompts',
              });
            }
          }
        }
      } catch {
        /* the log is a courtesy: a failed read never affects the generation */
      } finally {
        reading = false;
      }
    };
    const timer = setInterval(() => void read(), 1000);
    return async () => {
      clearInterval(timer);
      reading = false;
      await read();
    };
  }
  async generate(trackActivity = true): Promise<void> {
    let activityId: string | null = null;
    await this.run(async () => {
      if (!this.state.draft || !this.state.planningModelId)
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_CAPABILITY_UNAVAILABLE,
          '请选择可用规划模型。',
        );
      const request = {
        ...this.scope(),
        draft: this.state.draft,
        planningModelProfileId: this.state.planningModelId,
        ...(this.state.targetModelProfileId
          ? { targetModelProfileId: this.state.targetModelProfileId }
          : {}),
        ...(this.state.planningModelId === ANTIGRAVITY_PLANNING_MODEL_ID
          ? { antigravityModelId: readAntigravityPlanningModel() }
          : {}),
      };
      this.clientLines = [];
      this.serverLines = [];
      if (trackActivity) {
        activityId = request.requestId;
        this.workflowPrompt = { id: activityId, projectId: request.projectId };
      }
      this.logLine('info', '已提交：生成提示词');
      this.setLog('running');
      const epoch = this.epoch;
      const edits = this.draftEdits;
      const stop = this.followCallLog(request.requestId, epoch);
      let planned;
      try {
        planned = await this.call('GENERATE', request);
      } catch (error) {
        await stop();
        if (epoch === this.epoch) {
          if (typeof this.api.promptWorkspace.LOAD === 'function') {
            try {
              const latest = await this.api.promptWorkspace.LOAD(this.scope());
              if (epoch === this.epoch && latest.revision > (this.state.view?.revision ?? -1)) {
                this.publish(latest, this.draftEdits !== edits);
                if (this.state.project && this.state.draft?.selection.storyId) {
                  emitStructureChanged({
                    projectId: this.state.project.projectId,
                    storyId: this.state.draft.selection.storyId,
                    source: 'prompts',
                  });
                }
              }
            } catch {
              /* Best-effort sync of partially streamed batches on failure. */
            }
          }
          this.logLine(
            'error',
            `失败：${providerFailureMessage(error) ?? '操作未完成，请检查项目、来源或模型能力后重试。'}`,
          );
          this.setLog('failed');
        }
        throw error;
      }
      await stop();
      if (epoch !== this.epoch) return;
      if (planned.portfolioStreamed === true) {
        this.publish(planned, this.draftEdits !== edits);
        if (
          this.state.project &&
          this.state.draft?.input.kind === 'SCRIPT' &&
          this.state.draft.selection.storyId
        ) {
          emitStructureChanged({
            projectId: this.state.project.projectId,
            storyId: this.state.draft.selection.storyId,
            source: 'prompts',
          });
        }
        this.update({ activeSegment: 0 });
        this.logLine('ok', '全部完成：提示词已实时编译并导入作品集');
        this.setLog('done');
        return;
      }
      this.publish(planned, true);
      if (
        this.state.project &&
        this.state.draft?.input.kind === 'SCRIPT' &&
        this.state.draft.selection.storyId
      ) {
        emitStructureChanged({
          projectId: this.state.project.projectId,
          storyId: this.state.draft.selection.storyId,
          source: 'prompts',
        });
      }
      this.logLine('info', '开始编译提示词（按所选视频模型整理）');
      this.setLog('running');
      const compile = {
        ...this.scope(),
        configuration: planned.state.configuration,
        ...(this.state.targetModelProfileId
          ? { targetModelProfileId: this.state.targetModelProfileId }
          : {}),
      };
      try {
        this.publish(await this.call('COMPILE', compile), true);
      } catch (error) {
        this.logLine('error', '失败：提示词编译没有完成');
        this.setLog('failed');
        throw error;
      }
      try {
        await this.compileShots(this.missingShotIds(), true);
      } catch (error) {
        this.logLine('error', '失败：有的镜头没有编译成功');
        this.setLog('failed');
        throw error;
      }
      if (edits === this.draftEdits) await this.autoFillPortfolioIfNeeded(epoch);
      this.update({ activeSegment: 0 });
      this.logLine('ok', '全部完成：提示词已生成');
      this.setLog('done');
    });
    if (this.workflowPrompt?.id === activityId) {
      this.logLine('error', '生成提示词未完成');
      this.setLog('failed');
    }
  }
  private async autoFillPortfolioIfNeeded(epoch: number): Promise<void> {
    if (epoch !== this.epoch) return;
    const draft = this.state.draft;
    if (draft?.controls.autoImportPortfolio === false) return;
    const view = this.state.view;
    const project = this.state.project;
    const director = view?.state.director;
    const fill = director?.portfolioFill;
    if (
      draft?.input.kind !== 'SCRIPT' ||
      !project ||
      project.readOnly ||
      !view ||
      !director?.resultId ||
      !fill ||
      fill.targets.length === 0 ||
      !fill.targets.every((item) => Boolean(item.segmentId) && !item.segmentId.startsWith('beat-plan-')) ||
      typeof this.api.portfolio?.LOAD !== 'function' ||
      typeof this.api.portfolio?.MUTATE !== 'function'
    ) {
      return;
    }

    const shotIds = this.shotIdsOf(view);
    const hidden = new Set(view.state.history.hiddenVersionIds ?? []);
    const byShot = new Map<string, { id: string; version: number }>();
    for (const version of view.state.history.core.versions) {
      if (hidden.has(version.id) || version.stale || !version.shotId) continue;
      if (view.state.history.origins[version.id]?.resultId !== director.resultId) continue;
      const existing = byShot.get(version.shotId);
      if (!existing || version.version >= existing.version) {
        byShot.set(version.shotId, { id: version.id, version: version.version });
      }
    }
    const versionIds = shotIds
      .map((id) => byShot.get(id)?.id)
      .filter((id): id is string => Boolean(id));
    if (shotIds.length === 0 || versionIds.length !== shotIds.length) return;

    this.logLine('info', '正在自动写入作品集并补齐每段人物三视图、场景与道具素材');
    this.setLog('running');
    try {
      if (
        this.state.dirty &&
        this.state.draft &&
        typeof this.api.promptWorkspace.SAVE === 'function'
      ) {
        const saved = await savePromptDraft(
          view,
          this.state.draft,
          this.state.targetModelProfileId,
          {
            COMPILE: (request) => this.call('COMPILE', request),
            BUILD_CONTEXT: (request) => this.call('BUILD_CONTEXT', request),
            SAVE: (request) => this.call('SAVE', request),
          },
          () => this.scope(),
        );
        if (epoch !== this.epoch) return;
        this.publish(saved, this.state.draft !== draft);
        if (this.state.draft !== draft && this.state.dirty) return;
      }
      const loaded = await this.api.portfolio.LOAD({
        projectId: project.projectId,
        sessionId: project.sessionId,
        revision: 0,
        requestId: crypto.randomUUID(),
      });
      if (epoch !== this.epoch || !loaded.production) return;
      await this.api.portfolio.MUTATE({
        projectId: project.projectId,
        sessionId: project.sessionId,
        revision: loaded.production.revision,
        requestId: crypto.randomUUID(),
        command: {
          action: 'fill-prompts',
          workId: fill.workId,
          actOrEpisodeId: fill.actOrEpisodeId,
          resultId: director.resultId,
          versionIds,
          mode: 'update-existing',
        },
      });
      if (epoch !== this.epoch) return;
      this.logLine('ok', '已自动导入作品集并补齐每段人物形态三视图、场景与道具素材');
      emitStructureChanged({
        projectId: project.projectId,
        storyId: fill.workId,
        source: 'prompts',
      });
    } catch {
      if (epoch === this.epoch) {
        this.logLine(
          'info',
          '提示词已生成，自动补齐作品集素材未完成，可点击“保存到作品集”或在作品集点击“自动补齐本场素材”',
        );
      }
    }
  }
  /** The Core Shot ids of the plan, in order (segment by segment). */
  private shotIdsOf(view: PromptWorkspaceView | null): string[] {
    const segments = view?.state.director?.planning.directorIR.legacy.segments ?? [];
    return segments.flatMap((segment) => segment.shots.map((shot) => shot.id));
  }
  /** Shots of the plan that have no compiled prompt yet. */
  missingShotIds(): string[] {
    const view = this.state.view;
    if (
      view?.state.director &&
      this.state.draft &&
      JSON.stringify(
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Older stored Director records may lack context/configuration.
        resolvePromptOutputLanguages(view.state.director.context?.configuration?.outputLanguages),
      ) !==
        JSON.stringify(resolvePromptOutputLanguages(this.state.draft.configuration.outputLanguages))
    )
      return [];
    // only versions of THIS plan count: shot ids are positional and a new plan reuses them;
    // when resultId is known, all batches streamed under this resultId belong to the same run.
    const directorResultId = view?.state.director?.resultId;
    const candidateVersions =
      directorResultId !== undefined
        ? (view?.state.history.core.versions ?? []).filter(
            (item) => view?.state.history.origins[item.id]?.resultId === directorResultId,
          )
        : versionsOfPlan(
            view?.state.history.core.versions ?? [],
            view?.state.director?.planning.provenance.contentFingerprint,
          );
    const have = new Set(candidateVersions.map((item) => item.shotId));
    return this.shotIdsOf(view).filter((id) => !have.has(id));
  }
  /**
   * The workspace compiles one Core Shot per prompt version; the prompt box shows the whole plan, so every shot of every
   * segment is compiled (from the plan, no model call). `log`: report each in the call log.
   */
  private async compileShots(shotIds: readonly string[], log: boolean): Promise<void> {
    for (const [index, shotId] of shotIds.entries()) {
      if (!this.state.draft) return;
      if (log) this.logLine('info', `编译镜头 ${index + 1} / ${shotIds.length}`);
      if (log) this.setLog('running');
      this.publish(
        await this.call('COMPILE', {
          ...this.scope(),
          configuration: this.state.draft.configuration,
          shotId,
          ...(this.state.targetModelProfileId
            ? { targetModelProfileId: this.state.targetModelProfileId }
            : {}),
        }),
        true,
      );
    }
  }
  private completionTried = new Set<string>();
  /**
   * A plan made before every shot was compiled (or one that was only partly compiled) is completed once per plan, so
   * the prompt box shows the complete prompt.
   */
  async completeShots(): Promise<void> {
    const key = this.state.view?.state.director?.planning.provenance.contentFingerprint;
    const missing = this.missingShotIds();
    if (this.state.busy || !key || missing.length === 0 || this.completionTried.has(key)) return;
    const epoch = ++this.epoch;
    this.completionTried.add(key);
    // no error banner if it cannot be done (a plan whose source changed needs a new generation): the box says what is missing
    this.update({ busy: true });
    try {
      await this.compileShots(missing, false);
    } catch {
      /* the missing shots stay marked as not compiled */
    } finally {
      if (epoch === this.epoch) this.update({ busy: false });
    }
  }
  /** 智能分段: the segment whose versions / 采用 the page is about (the box shows all of them). */
  selectSegment(index: number): void {
    this.update({ activeSegment: index });
  }
  /** Edit one stored version (the prompt box splits an edit of the whole prompt into the versions it belongs to). */
  async editVersions(edits: readonly { versionId: string; text: string }[]): Promise<void> {
    await this.run(async () => {
      for (const edit of edits)
        this.publish(
          await this.call('EDIT', { ...this.scope(), versionId: edit.versionId, text: edit.text }),
          true,
        );
    });
  }
  /** 采用 every given version (the whole prompt is adopted together). */
  /**
   * 清除: keep only these versions (the ones the page shows) and delete the platform's other versions; the kept ones
   * are renumbered from 1. Returns how many versions were deleted.
   */
  async clearVersions(keepVersionIds: readonly string[]): Promise<number> {
    let removed = 0;
    await this.run(async () => {
      const before = this.state.view?.state.history.core.versions.length ?? 0;
      this.publish(
        await this.call('CLEAR_VERSIONS', {
          ...this.scope(),
          keepVersionIds: [...keepVersionIds],
        }),
        true,
      );
      removed = before - (this.state.view?.state.history.core.versions.length ?? 0);
    });
    return removed;
  }
  async adoptVersions(versionIds: readonly string[]): Promise<void> {
    await this.run(async () => {
      for (const versionId of versionIds)
        this.publish(await this.call('SET_ACTIVE', { ...this.scope(), versionId }), true);
    });
  }
  async compile(): Promise<void> {
    await this.run(async () => {
      if (!this.state.draft) return;
      const request = {
        ...this.scope(),
        configuration: this.state.draft.configuration,
        ...(this.state.targetModelProfileId
          ? { targetModelProfileId: this.state.targetModelProfileId }
          : {}),
      };
      this.publish(await this.call('COMPILE', request), true);
    });
  }
  async save(): Promise<void> {
    await this.run(async () => {
      if (!this.state.draft || !this.state.view) return;
      const previousDraft = this.state.draft;
      const saved = await savePromptDraft(
        this.state.view,
        this.state.draft,
        this.state.targetModelProfileId,
        {
          COMPILE: (request) => this.call('COMPILE', request),
          BUILD_CONTEXT: (request) => this.call('BUILD_CONTEXT', request),
          SAVE: (request) => this.call('SAVE', request),
        },
        () => this.scope(),
      );
      this.publish(saved, this.state.draft !== previousDraft);
      this.update({ notice: '已保存。' });
    });
  }
  /**
   * Saves the draft in the background (the page shows 已自动保存). It does not block the page and does
   * not replace what the author typed while it ran: only the saved view is taken over, and the draft
   * stays dirty when it changed meanwhile.
   */
  async autosave(): Promise<boolean> {
    const state = this.state;
    if (state.busy || !state.dirty || !state.draft || !state.view || state.project?.readOnly) {
      return false;
    }
    const snapshot = JSON.stringify(state.draft);
    const epoch = this.epoch;
    const sessionId = state.project?.sessionId;
    try {
      const saved = await savePromptDraft(
        state.view,
        state.draft,
        state.targetModelProfileId,
        {
          COMPILE: (request) => this.call('COMPILE', request),
          BUILD_CONTEXT: (request) => this.call('BUILD_CONTEXT', request),
          SAVE: (request) => this.call('SAVE', request),
        },
        () => this.scope(),
      );
      if (epoch !== this.epoch || this.state.project?.sessionId !== sessionId) return false;
      this.update({
        view: structuredClone(saved),
        dirty: JSON.stringify(this.state.draft) !== snapshot,
        selectedVersionId: nextPromptVersionSelection(this.state, saved),
        ...(this.state.error === AUTOSAVE_ERROR_MESSAGE ? { error: null } : {}),
      });
      return true;
    } catch {
      if (epoch === this.epoch) this.update({ error: AUTOSAVE_ERROR_MESSAGE });
      return false;
    }
  }
  async adopt(): Promise<void> {
    await this.run(async () => {
      this.publish(
        await this.call('SET_ACTIVE', {
          ...this.scope(),
          versionId: this.state.selectedVersionId,
        }),
        true,
      );
    });
  }
  async edit(text: string): Promise<void> {
    await this.run(async () => {
      this.publish(
        await this.call('EDIT', {
          ...this.scope(),
          versionId: this.state.selectedVersionId,
          text,
        }),
        true,
      );
    });
  }
  async stale(): Promise<void> {
    await this.run(async () => {
      this.publish(await this.call('EVALUATE_STALE', this.scope()), true);
    });
  }
  async execution(): Promise<void> {
    await this.run(async () => {
      const view = await this.call('BUILD_EXECUTION', {
        ...this.scope(),
        versionId: this.state.selectedVersionId,
        modelProfileId: this.state.targetModelProfileId,
      });
      this.publish(view, true);
      const pkg = view.state.executionPackages.at(-1);
      if (!pkg) return;
      const result = await this.call('RESOLVE_PROVIDER', {
        ...this.scope(),
        packageId: pkg.id,
        modelProfileId: this.state.targetModelProfileId,
      });
      this.update({
        notice:
          result.status === 'compatible' ? '执行包已创建，能力检查通过。' : '执行包能力尚未确认。',
      });
    });
  }
  async cancel(): Promise<void> {
    const id = this.pendingRequestId;
    const epoch = ++this.epoch;
    this.pendingRequestId = null;
    this.update({ busy: false, notice: '已取消。' });
    if (id && this.state.callLog.status === 'running') {
      this.logLine('info', '已取消');
      this.setLog('cancelled');
    }
    if (id && this.state.project) {
      await this.api.promptWorkspace.CANCEL({ ...this.scope(), cancelledRequestId: id });
      if (epoch === this.epoch && typeof this.api.promptWorkspace.LOAD === 'function') {
        try {
          const beforeRev = this.state.view?.revision ?? -1;
          const latest = await this.api.promptWorkspace.LOAD(this.scope());
          if (epoch === this.epoch && latest.revision > beforeRev) {
            this.publish(latest, this.state.dirty);
            this.update({ notice: '已取消。' });
            if (this.state.draft?.selection.storyId) {
              emitStructureChanged({
                projectId: this.state.project.projectId,
                storyId: this.state.draft.selection.storyId,
                source: 'prompts',
              });
            }
          }
        } catch {
          /* Best-effort sync of partially streamed batches on cancel. */
        }
      }
    }
  }
  async dispose(): Promise<void> {
    try {
      await this.cancel();
    } catch {
      /* View teardown has no data ownership. */
    }
    this.listeners.clear();
  }
  private publish(view: PromptWorkspaceView, dirty: boolean): void {
    this.update({
      view: structuredClone(view),
      draft: dirty && this.state.dirty && this.state.draft ? this.state.draft : draftFromView(view),
      dirty,
      selectedVersionId: nextPromptVersionSelection(this.state, view),
    });
  }
  private async call<TKey extends keyof PromptWorkspaceApi>(
    key: TKey,
    request: Parameters<PromptWorkspaceApi[TKey]>[0],
  ): Promise<Awaited<ReturnType<PromptWorkspaceApi[TKey]>>> {
    const epoch = this.epoch,
      sessionId = request.sessionId;
    this.pendingRequestId = request.requestId;
    const invoke = this.api.promptWorkspace[key] as (
      input: Parameters<PromptWorkspaceApi[TKey]>[0],
    ) => Promise<unknown>;
    const result = await invoke(request);
    if (epoch !== this.epoch || this.state.project?.sessionId !== sessionId)
      throw new HairuiboError(PROMPT_ERROR_CODES.PROMPT_STALE_SESSION, '页面请求已失效。');
    return result as Awaited<ReturnType<PromptWorkspaceApi[TKey]>>;
  }
  private async run(operation: () => Promise<void>): Promise<void> {
    if (this.state.project?.readOnly) {
      this.update({ error: '只读项目无法修改提示词工作区。' });
      return;
    }
    const epoch = ++this.epoch;
    this.update({ busy: true, error: null, notice: null });
    try {
      await operation();
    } catch (error) {
      if (epoch === this.epoch)
        this.update({
          error: providerFailureMessage(error) ?? '操作未完成，请检查项目、来源或模型能力后重试。',
        });
    } finally {
      if (epoch === this.epoch) {
        this.pendingRequestId = null;
        this.update({ busy: false });
      }
    }
  }
}
