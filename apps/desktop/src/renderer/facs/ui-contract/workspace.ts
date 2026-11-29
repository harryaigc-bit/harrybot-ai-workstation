import {
  CF01_PRODUCTION_ASSET_ID,
  EXPRESSION_PHASE_TYPES,
  validateExpressionDraftContent,
} from '@hairuibo/ipc-contracts';
import type { ExpressionDraftRecordDto } from '@hairuibo/ipc-contracts';
import type { Expression, ExpressionPhaseType } from '@hairuibo/shared-types';
import type { HeadPreviewController } from '../head-preview-controller';
import type { AuthoringApi } from '../authoring/authoring-api';
import { browserAuthoringApi } from '../authoring/authoring-api';
import {
  createEmptyDraft,
  EMPTY_PERFORMANCE,
  draftFromRecord,
  draftFromBuiltIn,
  toSaveContent,
} from '../authoring/draft-model';
import type { DraftAu, ExpressionDraft } from '../authoring/draft-model';
import { initialState, isReadOnly, workspaceReducer } from '../authoring/draft-state';
import { buildFacialPreviewState } from '../authoring/facial-preview-driver';
import { FacsRuntimeError } from '../facs-morph-manifest';
import { isFacsCameraState } from './types';
import type {
  FacsAUViewModel,
  FacsCameraState,
  FacsExpressionDetail,
  FacsExpressionListItem,
  FacsPreviewState,
  FacsUIError,
  FacsWorkspaceCapabilities,
  FacsWorkspaceSnapshot,
} from './types';

export interface FacsLibraryApi extends AuthoringApi {
  listRows(): Promise<readonly Expression[]>;
  deleteRow(id: string): Promise<unknown>;
}
/** Only existing Expression/Knowledge preload routes; no caller-selectable database destination. */
export const browserFacsLibraryApi: FacsLibraryApi = {
  ...browserAuthoringApi,
  listRows: () => window.hairuiboAPI.listExpressions({}),
  deleteRow: (id) => window.hairuiboAPI.deleteExpression({ id }),
};
const capabilities: FacsWorkspaceCapabilities = {
  canonicalReadOnly: true,
  systemExpressionReadOnly: true,
  preciseIntensityInput: true,
  preview: 'THREE_JS',
  library: 'EXPRESSION',
  phases: EXPRESSION_PHASE_TYPES,
  durationUnit: 'SECONDS',
  automaticCorrectives: true,
};
function sides(au: DraftAu | undefined): { left: number; right: number } {
  if (!au?.enabled) return { left: 0, right: 0 };
  if (au.leftValue !== undefined && au.rightValue !== undefined)
    return { left: au.leftValue, right: au.rightValue };
  return {
    left: au.laterality === 'right' ? 0 : au.intensity,
    right: au.laterality === 'left' ? 0 : au.intensity,
  };
}
function phaseAus(draft: ExpressionDraft, phase: ExpressionPhaseType | null): readonly DraftAu[] {
  const map = new Map(draft.aus.filter((au) => au.enabled).map((au) => [au.auNumber, au]));
  if (draft.mode === 'DYNAMIC' && phase)
    for (const au of draft.phases.find((p) => p.phaseType === phase)?.aus ?? [])
      if (au.enabled) map.set(au.auNumber, au);
  return [...map.values()];
}
function dirty(workspace: ReturnType<typeof initialState>): boolean {
  return JSON.stringify(workspace.draft) !== JSON.stringify(workspace.baseline);
}
function diagnostic(error: unknown): FacsUIError {
  if (error instanceof FacsRuntimeError) return { code: error.code, message: error.message };
  return { code: 'FACS_WORKSPACE_ERROR', message: 'Expression workspace operation failed' };
}

/** Internal host adapter. UI receives this action surface and JSON snapshots, never the head. */
export class FacsWorkspaceController {
  #workspace = initialState();
  #selectedAU: string | null = null;
  #phase: ExpressionPhaseType | null = null;
  #error: FacsUIError | null = null;
  #loading = false;
  #revision = 0;
  #pending = 0;
  #disposed = false;
  #listeners = new Set<() => void>();
  #systemCopies = new Map<string, ExpressionDraft>();
  #head: HeadPreviewController;
  #api: FacsLibraryApi;
  #stopCamera: () => void;
  constructor(head: HeadPreviewController, api: FacsLibraryApi = browserFacsLibraryApi) {
    this.#head = head;
    this.#api = api;
    this.#stopCamera = head.subscribeCamera(() => this.emit());
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }
  private emit(): void {
    for (const listener of this.#listeners) listener();
  }
  private attempt(action: () => void): boolean {
    try {
      if (this.#disposed)
        throw new FacsRuntimeError('FACS_WORKSPACE_DISPOSED', 'Workspace is closed');
      action();
      this.#error = null;
      this.emit();
      return true;
    } catch (error) {
      this.#error = diagnostic(error);
      this.emit();
      return false;
    }
  }
  private editable(): void {
    if (this.#disposed)
      throw new FacsRuntimeError('FACS_WORKSPACE_DISPOSED', 'Workspace is closed');
    if (isReadOnly(this.#workspace))
      throw new FacsRuntimeError(
        'FACS_EXPRESSION_READ_ONLY',
        'Create a user copy before editing a system expression',
      );
    if (this.#workspace.status === 'SAVING')
      throw new FacsRuntimeError('FACS_SAVE_PENDING', 'Wait for the current save');
  }
  getCapabilities(): FacsWorkspaceCapabilities {
    return structuredClone(capabilities);
  }
  dispose(): void {
    this.#disposed = true;
    this.#revision++;
    this.#pending++;
    this.#listeners.clear();
    this.#stopCamera();
    this.#systemCopies.clear();
  }
  async loadFacsWorkspace(): Promise<FacsPreviewState> {
    if (this.#disposed) {
      this.attempt(() => undefined);
      return this.getPreviewState();
    }
    this.#loading = true;
    this.emit();
    try {
      await this.#head.setAsset(CF01_PRODUCTION_ASSET_ID);
      this.attempt(() =>
        this.#head.facs.applyFacialState(
          buildFacialPreviewState(this.#workspace.draft, this.#phase),
        ),
      );
    } catch (error) {
      this.#error = diagnostic(error);
    } finally {
      this.#loading = false;
      this.emit();
    }
    return this.getPreviewState();
  }
  getCanonicalAUs(): readonly FacsAUViewModel[] {
    const runtime = this.#head.facs.getCapabilities();
    const active = phaseAus(this.#workspace.draft, this.#phase);
    const baseline = phaseAus(this.#workspace.baseline, this.#phase);
    return runtime.aus.map((au) => {
      const current = active.find((a) => a.auNumber === au.id);
      const values = sides(current);
      return {
        auId: au.id,
        displayName: au.name,
        description: au.description,
        facialRegion: au.facialRegion,
        supportsLaterality: ['UNILATERAL_ONLY', 'UNILATERAL_OR_BILATERAL'].includes(au.sideSupport),
        allowedLateralities:
          au.sideSupport === 'UNILATERAL_ONLY'
            ? ['LEFT', 'RIGHT']
            : au.sideSupport === 'UNILATERAL_OR_BILATERAL'
              ? ['LEFT', 'RIGHT', 'BILATERAL']
              : [],
        currentValue: Math.max(values.left, values.right),
        leftValue: values.left,
        rightValue: values.right,
        enabled:
          !isReadOnly(this.#workspace) && this.#workspace.status !== 'SAVING' && runtime.loaded,
        runtimeAvailable: runtime.loaded,
        canonicalReadOnly: true,
        active: values.left > 0 || values.right > 0,
        dirty:
          JSON.stringify(current) !== JSON.stringify(baseline.find((a) => a.auNumber === au.id)),
      };
    });
  }
  getAUState(): readonly FacsAUViewModel[] {
    return this.getCanonicalAUs();
  }
  getActiveAUs(): readonly FacsAUViewModel[] {
    return this.getCanonicalAUs().filter((au) => au.active);
  }
  private writeAu(id: string, patch: Partial<DraftAu>, remove = false): void {
    this.editable();
    if (!this.#head.facs.getCapabilities().aus.some((au) => au.id === id))
      throw new FacsRuntimeError('FACS_UNKNOWN_AU', id);
    const draft = this.#workspace.draft;
    const edit = (list: readonly DraftAu[]): DraftAu[] => {
      const previous =
        list.find((au) => au.auNumber === id) ??
        phaseAus(draft, this.#phase).find((au) => au.auNumber === id);
      const next: DraftAu = {
        auNumber: id,
        intensity: 0,
        laterality: null,
        weight: null,
        notes: null,
        ...previous,
        ...patch,
        enabled: true,
      };
      const rest = list.filter((au) => au.auNumber !== id);
      return remove ? rest : [...rest, next];
    };
    const next =
      draft.mode === 'DYNAMIC' && this.#phase
        ? {
            ...draft,
            phases: draft.phases.map((phase) =>
              phase.phaseType === this.#phase ? { ...phase, aus: edit(phase.aus) } : phase,
            ),
          }
        : { ...draft, aus: edit(draft.aus) };
    this.commitDraft(next);
  }
  private commitDraft(draft: ExpressionDraft): void {
    this.validateDraft(draft);
    // The runtime validates all AUs/side values atomically before state is published.
    this.#head.facs.applyFacialState(buildFacialPreviewState(draft, this.#phase));
    this.#workspace = workspaceReducer(this.#workspace, { type: 'edit', draft });
    this.#revision++;
  }
  private validateDraft(draft: ExpressionDraft): void {
    const capabilities = this.#head.facs.getCapabilities();
    for (const au of [...draft.aus, ...draft.phases.flatMap((p) => p.aus)]) {
      if (!Number.isFinite(au.intensity) || au.intensity < 0 || au.intensity > 1)
        throw new FacsRuntimeError('FACS_INVALID_VALUE', 'Intensity must be finite and within 0–1');
      const canonical = capabilities.aus.find((c) => c.id === au.auNumber);
      if (!canonical) throw new FacsRuntimeError('FACS_UNKNOWN_AU', au.auNumber);
      if (au.leftValue !== undefined || au.rightValue !== undefined) {
        if (
          ![au.leftValue, au.rightValue].every(
            (value) =>
              typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1,
          )
        )
          throw new FacsRuntimeError(
            'FACS_INVALID_VALUE',
            'Both independent side values must be finite and within 0–1',
          );
        if (
          canonical.sideSupport === 'UNILATERAL_ONLY' &&
          (au.leftValue ?? 0) > 0 &&
          (au.rightValue ?? 0) > 0
        )
          throw new FacsRuntimeError('FACS_SIDE_UNSUPPORTED', au.auNumber);
      }
    }
    const checked = validateExpressionDraftContent({
      ...toSaveContent(draft),
      name: draft.name.trim() || 'Unsaved draft',
    });
    if (!checked.ok)
      throw new FacsRuntimeError(
        'FACS_DRAFT_INVALID',
        checked.issues[0]?.message ?? 'Invalid draft',
      );
  }
  setAU(id: string, value: number): boolean {
    return this.attempt(() =>
      this.writeAu(id, {
        intensity: value,
        laterality: 'bilateral',
        leftValue: undefined,
        rightValue: undefined,
      }),
    );
  }
  setAUSide(id: string, left: number, right: number): boolean {
    return this.attempt(() =>
      this.writeAu(id, {
        intensity: Math.max(left, right),
        laterality: 'bilateral',
        leftValue: left,
        rightValue: right,
      }),
    );
  }
  resetAU(id: string): boolean {
    return this.setAUSide(id, 0, 0);
  }
  removeActiveAU(id: string): boolean {
    return this.resetAU(id);
  }
  resetAll(): boolean {
    return this.attempt(() => {
      this.editable();
      const d = this.#workspace.draft;
      this.commitDraft({
        ...d,
        aus: [],
        phases: d.phases.map((p) => ({ ...p, aus: [] })),
        performance: { ...EMPTY_PERFORMANCE },
      });
    });
  }
  selectAU(id: string | null): boolean {
    return this.attempt(() => {
      if (id !== null && !this.getCanonicalAUs().some((au) => au.auId === id))
        throw new FacsRuntimeError('FACS_UNKNOWN_AU', id);
      this.#selectedAU = id;
    });
  }
  selectPhase(phase: ExpressionPhaseType | null): boolean {
    return this.attempt(() => {
      if (phase !== null && !EXPRESSION_PHASE_TYPES.includes(phase))
        throw new FacsRuntimeError('FACS_PHASE_INVALID', String(phase));
      if (
        phase !== null &&
        (this.#workspace.draft.mode !== 'DYNAMIC' ||
          !this.#workspace.draft.phases.some((p) => p.phaseType === phase))
      )
        throw new FacsRuntimeError('FACS_PHASE_INVALID', 'Phase is not in this expression');
      this.#head.facs.applyFacialState(buildFacialPreviewState(this.#workspace.draft, phase));
      this.#phase = phase;
    });
  }
  createExpressionDraft(mode: 'STATIC' | 'DYNAMIC' = 'STATIC'): boolean {
    return this.attempt(() => {
      const draft = {
        ...createEmptyDraft(),
        mode,
        phases:
          mode === 'DYNAMIC'
            ? EXPRESSION_PHASE_TYPES.map((phaseType) => ({
                phaseType,
                duration: 1,
                performanceNote: null,
                aus: [],
              }))
            : [],
      };
      this.#head.facs.resetAll();
      this.#workspace = initialState();
      this.#phase = null;
      this.#pending++;
      this.#loading = false;
      this.#revision++;
      this.#workspace = workspaceReducer(this.#workspace, { type: 'edit', draft });
    });
  }
  updateExpressionDraft(draft: ExpressionDraft): boolean {
    return this.attempt(() => {
      this.editable();
      this.commitDraft(structuredClone(draft));
    });
  }
  setPhaseDuration(phase: ExpressionPhaseType, durationSeconds: number): boolean {
    if (!this.#workspace.draft.phases.some((p) => p.phaseType === phase))
      return this.attempt(() => {
        throw new FacsRuntimeError('FACS_PHASE_INVALID', 'Phase is not in this expression');
      });
    return this.updateExpressionDraft({
      ...this.#workspace.draft,
      phases: this.#workspace.draft.phases.map((p) =>
        p.phaseType === phase ? { ...p, duration: durationSeconds } : p,
      ),
    });
  }
  async getExpressionDetail(
    id: string,
    storage: 'ROW' | 'KNOWLEDGE' = 'ROW',
  ): Promise<FacsExpressionDetail> {
    if (storage === 'KNOWLEDGE') {
      const response = await this.#api.getBuiltIn(id);
      if (!response.ok) throw new FacsRuntimeError(response.error.code, response.error.message);
      const copy = draftFromBuiltIn(response.data);
      this.#systemCopies.set(id, copy.draft);
      // Knowledge descriptors do not carry production intensities. The editable
      // defaults belong only to the explicit user-copy operation.
      return this.detail(
        id,
        'SYSTEM',
        {
          ...copy.draft,
          aus: [],
          name: response.data.name['zh'] ?? response.data.name['en'] ?? id,
        },
        null,
        null,
      );
    }
    const response = await this.#api.load(id);
    if (!response.ok) throw new FacsRuntimeError(response.error.code, response.error.message);
    const r = response.data;
    return this.detail(
      r.id,
      r.isBuiltIn ? 'SYSTEM' : 'USER',
      draftFromRecord(r),
      r.createdAt,
      r.updatedAt,
    );
  }
  private detail(
    id: string | null,
    source: 'SYSTEM' | 'USER',
    draft: ExpressionDraft,
    createdAt: string | null,
    updatedAt: string | null,
  ): FacsExpressionDetail {
    return structuredClone({
      id,
      source,
      editable: source === 'USER',
      createdAt,
      updatedAt,
      draft,
      phases: draft.phases.map((p) => ({
        phase: p.phaseType,
        order: EXPRESSION_PHASE_TYPES.indexOf(p.phaseType),
        durationSeconds: p.duration,
        aus: p.aus,
        performanceNote: p.performanceNote,
      })),
    });
  }
  async loadExpression(id: string, storage: 'ROW' | 'KNOWLEDGE' = 'ROW'): Promise<boolean> {
    const token = ++this.#pending;
    this.#loading = true;
    this.emit();
    const revision = this.#revision;
    try {
      const detail = await this.getExpressionDetail(id, storage);
      if (token !== this.#pending || revision !== this.#revision) return false;
      return this.attempt(() => {
        this.#head.facs.applyFacialState(buildFacialPreviewState(detail.draft, null));
        this.#phase = null;
        if (storage === 'KNOWLEDGE')
          this.#workspace = workspaceReducer(this.#workspace, {
            type: 'builtInSeedLoaded',
            id,
            draft: detail.draft,
          });
        else {
          const record: ExpressionDraftRecordDto = {
            id,
            isBuiltIn: detail.source === 'SYSTEM',
            editable: detail.editable,
            createdAt: detail.createdAt ?? '',
            updatedAt: detail.updatedAt ?? '',
            content: toSaveContent(detail.draft),
          };
          this.#workspace = workspaceReducer(this.#workspace, { type: 'userLoaded', record });
        }
        this.#revision++;
      });
    } catch (error) {
      if (token === this.#pending && revision === this.#revision) {
        this.#error = diagnostic(error);
        this.emit();
      }
      return false;
    } finally {
      if (token === this.#pending) {
        this.#loading = false;
        this.emit();
      }
    }
  }
  async saveExpression(): Promise<ExpressionDraftRecordDto | null> {
    if (!this.attempt(() => this.editable())) return null;
    const checked = validateExpressionDraftContent(toSaveContent(this.#workspace.draft));
    if (!checked.ok) {
      this.#error = {
        code: 'FACS_DRAFT_INVALID',
        message: checked.issues[0]?.message ?? 'Invalid draft',
      };
      this.emit();
      return null;
    }
    const revision = this.#revision;
    const id = this.#workspace.origin.kind === 'user' ? this.#workspace.origin.id : null;
    this.#workspace = workspaceReducer(this.#workspace, { type: 'saveStarted' });
    this.emit();
    try {
      const response = await this.#api.save(id, checked.value);
      if (revision !== this.#revision) return response.ok ? response.data : null;
      if (!response.ok) throw new FacsRuntimeError(response.error.code, response.error.message);
      this.#workspace = workspaceReducer(this.#workspace, {
        type: 'saveSucceeded',
        record: response.data,
      });
      this.#error = null;
      this.emit();
      return structuredClone(response.data);
    } catch (error) {
      if (revision === this.#revision) {
        this.#error = diagnostic(error);
        this.#workspace = workspaceReducer(this.#workspace, {
          type: 'saveFailed',
          failure: { message: this.#error.message, issues: [] },
        });
        this.emit();
      }
      return null;
    }
  }
  async getExpressionList(): Promise<readonly FacsExpressionListItem[]> {
    const [rows, seeds] = await Promise.all([this.#api.listRows(), this.#api.listBuiltIns()]);
    if (!seeds.ok) throw new FacsRuntimeError(seeds.error.code, seeds.error.message);
    return [
      ...rows.map((row) => ({
        id: row.id,
        source: row.isBuiltIn ? ('SYSTEM' as const) : ('USER' as const),
        storage: 'ROW' as const,
        name: row.name,
        editable: !row.isBuiltIn,
      })),
      ...seeds.data.map((seed) => ({
        id: seed.ref.id,
        source: 'SYSTEM' as const,
        storage: 'KNOWLEDGE' as const,
        name: seed.name['zh'] ?? seed.name['en'] ?? seed.ref.id,
        editable: false,
      })),
    ];
  }
  duplicateSystemExpressionToUser(): boolean {
    return this.attempt(() => {
      if (!isReadOnly(this.#workspace))
        throw new FacsRuntimeError(
          'FACS_NOT_SYSTEM_EXPRESSION',
          'Select a system expression first',
        );
      const origin = this.#workspace.origin;
      const seed = origin.kind === 'builtin-seed' ? this.#systemCopies.get(origin.id) : undefined;
      const draft = structuredClone(
        seed ?? { ...this.#workspace.draft, name: `${this.#workspace.draft.name} (copy)` },
      );
      this.#head.facs.applyFacialState(buildFacialPreviewState(draft, this.#phase));
      this.#workspace = workspaceReducer(this.#workspace, { type: 'createUserCopy', draft });
      this.#revision++;
    });
  }
  async deleteUserExpression(id: string): Promise<boolean> {
    try {
      const detail = await this.getExpressionDetail(id);
      if (!detail.editable)
        throw new FacsRuntimeError(
          'FACS_EXPRESSION_READ_ONLY',
          'System expressions cannot be deleted',
        );
      await this.#api.deleteRow(id);
      if (this.#workspace.origin.kind === 'user' && this.#workspace.origin.id === id)
        this.createExpressionDraft();
      return true;
    } catch (error) {
      this.#error = diagnostic(error);
      this.emit();
      return false;
    }
  }
  getPreviewState(): FacsPreviewState {
    const preview = this.#head.getState();
    const activeAUs = this.getActiveAUs();
    const origin = this.#workspace.origin;
    const error =
      preview.status === 'error'
        ? { code: preview.errorKind, message: preview.message }
        : this.#error;
    return {
      status: error
        ? 'error'
        : preview.status === 'loading' || this.#loading
          ? 'loading'
          : preview.status === 'loaded'
            ? 'ready'
            : 'empty',
      headLoaded: this.#head.facs.getCapabilities().loaded,
      loading: this.#loading || preview.status === 'loading',
      error,
      activeAUs,
      currentExpression: {
        id: 'id' in origin ? origin.id : null,
        source: isReadOnly(this.#workspace) ? 'SYSTEM' : 'USER',
        mode: this.#workspace.draft.mode,
      },
      cameraState: this.#head.hasRenderer() ? this.#head.getCameraState() : null,
      runtimeCapabilities: this.getCapabilities(),
      resetState: activeAUs.length ? 'ACTIVE' : 'NEUTRAL',
    };
  }
  getWorkspaceState(): FacsWorkspaceSnapshot {
    return structuredClone({
      version: 1,
      workspace: this.#workspace,
      selectedAU: this.#selectedAU,
      selectedPhase: this.#phase,
      cameraState: this.#head.getCameraState(),
      dirty: dirty(this.#workspace),
      loading: this.#loading,
      error: this.#error,
    });
  }
  restoreCameraState(camera: FacsCameraState): boolean {
    return this.attempt(() => this.#head.restoreCameraState(camera));
  }
  async restoreWorkspaceState(snapshot: FacsWorkspaceSnapshot): Promise<boolean> {
    // Reload persisted identity to avoid trusting an editable flag from serialized data.
    const revision = this.#revision;
    const token = ++this.#pending;
    try {
      // JSON snapshots may come from a different application version.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (snapshot.version !== 1)
        throw new FacsRuntimeError('FACS_SNAPSHOT_INVALID', 'Unsupported workspace version');
      const next = { ...structuredClone(snapshot) };
      const { origin } = next.workspace;
      if (!['new', 'user', 'builtin-row', 'builtin-seed'].includes(origin.kind))
        throw new FacsRuntimeError('FACS_SNAPSHOT_INVALID', 'Unknown expression origin');
      if (origin.kind !== 'new' && (typeof origin.id !== 'string' || !origin.id.trim()))
        throw new FacsRuntimeError('FACS_SNAPSHOT_INVALID', 'Missing expression identity');
      if (
        !['NEW', 'LOADED', 'DIRTY', 'SAVING', 'SAVED', 'ERROR'].includes(next.workspace.status) ||
        !['NEW', 'LOADED', 'SAVED'].includes(next.workspace.cleanStatus)
      )
        throw new FacsRuntimeError('FACS_SNAPSHOT_INVALID', 'Unknown draft status');
      if ('id' in origin) {
        const detail = await this.getExpressionDetail(
          origin.id,
          origin.kind === 'builtin-seed' ? 'KNOWLEDGE' : 'ROW',
        );
        if ((detail.source === 'SYSTEM') !== (origin.kind !== 'user'))
          throw new FacsRuntimeError('FACS_SNAPSHOT_INVALID', 'Expression identity changed');
        if (detail.source === 'SYSTEM')
          next.workspace = {
            ...next.workspace,
            draft: detail.draft,
            baseline: detail.draft,
            status: 'LOADED',
            cleanStatus: 'LOADED',
            failure: null,
          };
      }
      for (const draft of [next.workspace.draft, next.workspace.baseline]) {
        this.validateDraft(draft);
      }
      if (
        next.selectedAU !== null &&
        !this.getCanonicalAUs().some((au) => au.auId === next.selectedAU)
      )
        throw new FacsRuntimeError('FACS_UNKNOWN_AU', String(next.selectedAU));
      if (
        next.selectedPhase !== null &&
        (next.workspace.draft.mode !== 'DYNAMIC' ||
          !next.workspace.draft.phases.some((p) => p.phaseType === next.selectedPhase))
      )
        throw new FacsRuntimeError('FACS_PHASE_INVALID', 'Invalid restored phase');
      const camera = next.cameraState;
      if (camera && !isFacsCameraState(camera))
        throw new FacsRuntimeError('FACS_CAMERA_INVALID', 'Invalid restored camera');
      if (revision !== this.#revision || token !== this.#pending) return false;
      this.#head.facs.applyFacialState(
        buildFacialPreviewState(next.workspace.draft, next.selectedPhase),
      );
      if (camera) this.#head.restoreCameraState(camera);
      this.#workspace = next.workspace;
      if (this.#workspace.status === 'SAVING')
        this.#workspace = {
          ...this.#workspace,
          status: dirty(this.#workspace) ? 'DIRTY' : this.#workspace.cleanStatus,
        };
      this.#selectedAU = next.selectedAU;
      this.#phase = next.selectedPhase;
      this.#loading = false;
      this.#error = next.loading
        ? {
            code: 'FACS_OPERATION_INTERRUPTED',
            message: 'Previous operation was interrupted; retry it',
          }
        : next.error;
      this.#revision++;
      this.emit();
      return true;
    } catch (error) {
      this.#error = diagnostic(error);
      this.emit();
      return false;
    }
  }
}
