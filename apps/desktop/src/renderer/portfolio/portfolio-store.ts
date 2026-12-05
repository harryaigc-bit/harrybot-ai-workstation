import type { PortfolioWorkspaceState, PortfolioEditDraft } from '@hairuibo/portfolio-domain';
import type {
  PortfolioCommand,
  PortfolioRequestScope,
  ProjectWorkEntry,
} from '@hairuibo/ipc-contracts';
import { emptyPortfolioUi, selectedPortfolioScope } from './portfolio-ui-state';
import type { PortfolioPageApi, PortfolioUiState } from './portfolio-ui-state';
import { navigatePortfolio, initializePortfolio } from './portfolio-navigation';
import { cancelWorkOpen, requestWorkOpen } from './portfolio-other-works';
import { STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { decodeIpcError } from '@hairuibo/ipc-contracts';
import { emitStructureChanged } from '../shell/structure-events';
import type { PortfolioHost } from './portfolio-other-works';

/** Returned views and write acknowledgements only; Project DB owns business facts. */
export class PortfolioStore {
  private state = emptyPortfolioUi();
  private listeners = new Set<() => void>();
  private epoch = 0;
  private retryAction: (() => Promise<unknown>) | null = null;
  private navigationWrites: Promise<unknown> = Promise.resolve();
  private draftWrites: Promise<unknown> = Promise.resolve();
  private contextTransitions: Promise<unknown> = Promise.resolve();
  workspaceRevision = 0;
  sourceVersion: string | undefined = undefined;
  /** A refusal the author can act on (for example a taken name); shown instead of the generic save message. */
  private refusal: string | null = null;
  constructor(
    readonly api: PortfolioPageApi,
    private readonly host: PortfolioHost | null = null,
  ) {}
  getState = (): PortfolioUiState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  update(patch: Partial<PortfolioUiState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
  scope(revision = this.state.production?.revision ?? 0): PortfolioRequestScope {
    const project = this.state.project;
    if (!project) throw new Error('请先打开项目。');
    return {
      projectId: project.projectId,
      sessionId: project.sessionId,
      revision,
      requestId: crypto.randomUUID(),
    };
  }
  async init(): Promise<void> {
    const epoch = ++this.epoch;
    this.retryAction = null;
    this.sourceVersion = undefined;
    this.update({ ...emptyPortfolioUi(), busy: true });
    const current = (): boolean => epoch === this.epoch;
    try {
      await initializePortfolio(this, current);
    } catch {
      if (current()) this.update({ error: '作品集未能载入，请重试。', saveStatus: 'error' });
    } finally {
      if (current()) this.update({ busy: false });
    }
  }
  async open(projectId: string): Promise<void> {
    const entry = this.state.recent.find((item) => item.projectId === projectId);
    if (!entry) return;
    await this.operation(async () => {
      await this.api.openProject({ projectId, projectRoot: entry.projectPath });
      await this.init();
    });
  }
  /**
   * Opens a work that belongs to another internal project. The shell switches the project (unsaved work is
   * asked about first, the read-only choice is kept); on any refusal nothing changes and the reason is shown.
   */
  async openOtherWork(entry: ProjectWorkEntry): Promise<void> {
    if (!this.host || this.state.busy) return;
    this.update({ busy: true, error: null });
    requestWorkOpen(entry);
    try {
      // the open project's own position is saved while its session is still the current one
      await this.flushNavigation(true);
      const refusal = await this.host.switchToProject(entry.projectId);
      if (refusal !== null) {
        cancelWorkOpen();
        this.update({ error: refusal });
      }
    } catch (error) {
      cancelWorkOpen();
      this.update({ error: error instanceof Error ? error.message : '没有打开这个作品，请重试。' });
    } finally {
      this.update({ busy: false });
    }
  }
  async operation(action: () => Promise<unknown>, blocking = true): Promise<boolean> {
    const epoch = this.epoch;
    this.update({ ...(blocking ? { busy: true } : {}), error: null, saveStatus: 'saving' });
    try {
      await action();
      if (epoch !== this.epoch) return false;
      this.retryAction = null;
      this.update({ saveStatus: 'saved' });
      return true;
    } catch {
      if (epoch === this.epoch) {
        this.retryAction = action;
        this.update({
          error: this.refusal ?? '保存失败，编辑内容已保留。请检查来源、采用冲突或项目状态后重试。',
          saveStatus: 'error',
        });
        this.refusal = null;
      }
      return false;
    } finally {
      if (epoch === this.epoch && blocking) this.update({ busy: false });
    }
  }
  async retry(): Promise<void> {
    if (this.retryAction) await this.operation(this.retryAction);
    else await this.init();
  }
  /** Keeps a refusal the author can act on (a taken name, a work that did not bind) for the error line. */
  private noteRefusal(error: unknown): void {
    const decoded = decodeIpcError(error);
    if (decoded.code.startsWith('HAIRUIBO_PTF_') && /[\u4e00-\u9fff]/.test(decoded.message))
      this.refusal = decoded.message;
    if (
      decoded.code === STORY_ERROR_CODES.WORK_COLLECTION_NAME_TAKEN ||
      decoded.code === STORY_ERROR_CODES.WORK_BINDING_MISMATCH
    )
      this.refusal = decoded.message;
  }

  /**
   * Creates a work through the ONE creation entry (`work:create`, with the platform as its category): Story,
   * 角色库 collection and 作品集 work are made together, then this module re-reads the production and the
   * other modules are told. The 作品集 has no creation command of its own.
   */
  async createWork(kind: 'MOVIE' | 'SHORT_DRAMA', title: string): Promise<boolean> {
    const project = this.state.project;
    const create = this.api.createWork;
    if (!project || !create) return false;
    return this.operation(async () => {
      let made;
      try {
        made = await create({ projectId: project.projectId, title, category: kind });
      } catch (error) {
        this.noteRefusal(error);
        throw error;
      }
      const loaded = await this.api.portfolio.LOAD(this.scope());
      if (this.getState().project?.sessionId !== project.sessionId) return;
      this.update({ production: loaded.production, sources: loaded.sources });
      emitStructureChanged({
        projectId: project.projectId,
        storyId: made.storyId,
        scope: 'work',
        source: 'portfolio',
      });
    });
  }
  async mutate(command: PortfolioCommand, { retryOnRevision = true } = {}): Promise<boolean> {
    let request = { ...this.scope(), command: structuredClone(command) };
    let acknowledged = false;
    return this.operation(async () => {
      if (!acknowledged) {
        let saved;
        try {
          saved = await this.api.portfolio.MUTATE(request);
        } catch (error) {
          this.noteRefusal(error);
          if (!retryOnRevision) throw error;
          // The stored structure moved on since this module last read it (a unit made elsewhere is stored
          // before this module hears of it): read it again and, only if the revision really changed, retry once.
          const fresh = await this.api.portfolio.LOAD(this.scope());
          if (
            this.getState().project?.sessionId !== request.sessionId ||
            !fresh.production ||
            fresh.production.revision === request.revision
          )
            throw error;
          this.update({ production: fresh.production, sources: fresh.sources });
          request = {
            ...request,
            revision: fresh.production.revision,
            requestId: crypto.randomUUID(),
          };
          saved = await this.api.portfolio.MUTATE(request);
        }
        acknowledged = true;
        if (this.getState().project?.sessionId !== request.sessionId) return;
        this.update({ production: saved });
        // a unit made here is a Story act: the 写作台 outline shows it at once
        if (command.action === 'create-division')
          emitStructureChanged({
            projectId: request.projectId,
            storyId: command.workId,
            source: 'portfolio',
          });
      }
      const loaded = await this.api.portfolio.LOAD(this.scope());
      if (this.getState().project?.sessionId !== request.sessionId) return;
      this.update({ sources: loaded.sources });
      const nav = this.state.navigation;
      if (nav) {
        const restored = await this.api.portfolio.WORKSPACE_LOAD({
          ...this.scope(),
          ...(nav.workId ? { workId: nav.workId } : {}),
          ...(nav.actOrEpisodeId ? { actOrEpisodeId: nav.actOrEpisodeId } : {}),
        });
        if (this.getState().project?.sessionId !== request.sessionId) return;
        if (restored) {
          this.workspaceRevision = restored.revision;
          this.update({ navigation: restored.state });
        }
      }
      await this.readSegment();
    });
  }
  /**
   * Re-reads the stored production and its source titles after the work's structure changed elsewhere (a
   * unit created, renamed or removed in the 写作台). Skipped while this module is busy or has unsaved
   * navigation work in flight; the store is the only view of the stored structure, never a second copy.
   */
  async refreshStructureIfChanged(current: () => boolean): Promise<void> {
    const project = this.state.project;
    if (!project || this.state.busy) return;
    if (this.sourceVersion !== undefined) {
      const remote = await this.api.portfolio.SOURCE_VERSION(this.scope()).catch(() => null);
      if (this.state.project?.sessionId !== project.sessionId || remote === this.sourceVersion)
        return;
    }
    if (current()) await this.refreshStructure();
  }

  async refreshStructure(): Promise<void> {
    const project = this.state.project;
    if (!project || this.state.busy) return;
    const loaded = await this.api.portfolio.LOAD(this.scope());
    if (this.state.project?.sessionId !== project.sessionId) return;
    this.sourceVersion = loaded.sourceVersion;
    this.update({ production: loaded.production, sources: loaded.sources });
    // the unit the author was in is gone (removed elsewhere, nothing hung on it): back to the work's overview
    const nav = this.state.navigation;
    const units = loaded.production?.state.divisions ?? [];
    if (nav?.actOrEpisodeId && !units.some((item) => item.id === nav.actOrEpisodeId)) {
      await this.navigate({
        actOrEpisodeId: null,
        selectedSegmentId: null,
        selectedNodeId: null,
        route: 'WORK_CONTENT',
      });
      return;
    }
    if (nav && typeof this.api.portfolio.WORKSPACE_LOAD === 'function') {
      const restored = await this.api.portfolio
        .WORKSPACE_LOAD({
          ...this.scope(),
          ...(nav.workId ? { workId: nav.workId } : {}),
          ...(nav.actOrEpisodeId ? { actOrEpisodeId: nav.actOrEpisodeId } : {}),
        })
        .catch(() => null);
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Project can close while the workspace request is pending.
      if (this.state.project?.sessionId !== project.sessionId) return;
      const baseNav = restored?.state ?? this.state.navigation ?? nav;
      if (restored) this.workspaceRevision = restored.revision;
      const activeSegments =
        loaded.production?.state.segments
          .filter(
            (item) => item.actOrEpisodeId === baseNav.actOrEpisodeId && item.state === 'ACTIVE',
          )
          .sort((a, b) => a.order - b.order) ?? [];
      const validSegment = activeSegments.find((item) => item.id === baseNav.selectedSegmentId);
      const nextSegmentId = validSegment?.id ?? activeSegments[0]?.id ?? null;
      const activeNodes =
        loaded.production?.state.nodes.filter(
          (item) => item.actOrEpisodeId === baseNav.actOrEpisodeId && item.state === 'ACTIVE',
        ) ?? [];
      const nextNodeId = activeNodes.some((item) => item.id === baseNav.selectedNodeId)
        ? baseNav.selectedNodeId
        : null;
      this.update({
        navigation: {
          ...baseNav,
          selectedSegmentId: nextSegmentId,
          selectedNodeId: nextNodeId,
        },
      });
    }
    if (
      typeof this.api.portfolio.SEGMENT_VIEW === 'function' &&
      typeof this.api.portfolio.DRAFT_LOAD === 'function'
    ) {
      await this.readSegment().catch(() => undefined);
    }
  }
  async readSegment(): Promise<void> {
    const selection = selectedPortfolioScope(this.state);
    const request = this.state.project ? this.scope() : null;
    if (!selection || !request) {
      this.update({ segmentView: null, draft: null });
      return;
    }
    const [segmentView, draft] = await Promise.all([
      this.api.portfolio.SEGMENT_VIEW({ ...request, ...selection }),
      this.api.portfolio.DRAFT_LOAD({ ...request, ...selection }),
    ]);
    if (
      this.state.project?.sessionId === request.sessionId &&
      this.state.navigation?.selectedSegmentId === selection.segmentId
    )
      this.update({ segmentView, draft });
  }
  async navigate(patch: Partial<PortfolioWorkspaceState>): Promise<void> {
    const epoch = this.epoch,
      snapshot = structuredClone(patch);
    const transition = async (): Promise<void> => {
      if (epoch === this.epoch) await this.operation(() => navigatePortfolio(this, snapshot));
    };
    const pending = this.contextTransitions.then(transition, transition);
    this.contextTransitions = pending;
    await pending;
  }
  async selectSegment(segmentId: string, managementOpen = false): Promise<void> {
    const segment = this.state.production?.state.segments.find(
      (item) => item.id === segmentId && item.state === 'ACTIVE',
    );
    if (!segment) return;
    await this.navigate({
      workId: segment.workId,
      actOrEpisodeId: segment.actOrEpisodeId,
      route: 'PRODUCTION',
      selectedSegmentId: segmentId,
      selectedNodeId: null,
      managementOpen,
    });
  }
  viewport(
    patch: Partial<
      Pick<PortfolioWorkspaceState, 'scrollTop' | 'timelineScrollLeft' | 'timelineScale'>
    >,
  ): void {
    if (this.state.navigation) this.update({ navigation: { ...this.state.navigation, ...patch } });
  }
  async flushNavigation(force = false): Promise<void> {
    const nav = this.state.navigation;
    if (!nav || !this.state.project || this.state.project.readOnly || (!force && this.state.busy))
      return;
    try {
      await this.saveNavigation(nav);
    } catch {
      this.update({ saveStatus: 'error', error: '工作区位置未保存，请重试。' });
    }
  }
  async saveNavigation(nav: PortfolioWorkspaceState): Promise<void> {
    const snapshot = structuredClone(nav),
      request = this.scope();
    const write = async (): Promise<void> => {
      const saved = await this.api.portfolio.WORKSPACE_SAVE({
        ...request,
        revision: this.workspaceRevision,
        state: snapshot,
      });
      if (this.state.project?.sessionId === request.sessionId)
        this.workspaceRevision = saved.revision;
    };
    const pending = this.navigationWrites.then(write, write);
    this.navigationWrites = pending;
    await pending;
  }
  async saveDraft(
    draft: PortfolioEditDraft,
    acknowledged?: (revision: number) => void,
  ): Promise<boolean> {
    const snapshot = structuredClone(draft),
      scope = this.scope();
    return this.operation(async () => {
      const write = async (): Promise<void> => {
        const selection = {
          workId: snapshot.workId,
          actOrEpisodeId: snapshot.actOrEpisodeId,
          segmentId: snapshot.segmentId,
        };
        const current = await this.api.portfolio.DRAFT_LOAD({ ...scope, ...selection });
        const saved = await this.api.portfolio.DRAFT_SAVE({
          ...scope,
          ...selection,
          revision: current?.revision ?? 0,
          state: snapshot,
        });
        acknowledged?.(saved.revision);
        if (
          this.getState().project?.sessionId === scope.sessionId &&
          this.getState().navigation?.selectedSegmentId === snapshot.segmentId
        )
          this.update({ draft: saved });
      };
      const pending = this.draftWrites.then(write, write);
      this.draftWrites = pending;
      await pending;
    }, false);
  }
}
