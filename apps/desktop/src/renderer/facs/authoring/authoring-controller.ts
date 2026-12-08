import { errorMessageZh } from '../ui-contract/zh-messages';
import { validateExpressionDraftContent } from '@hairuibo/ipc-contracts';
import type { FacsBuiltInExpressionDto } from '@hairuibo/ipc-contracts';
import type { ExpressionMode, ExpressionPhaseType } from '@hairuibo/shared-types';
import type { AuthoringApi } from './authoring-api';
import type { AuthoringTarget } from './authoring-target';
import {
  addAu,
  addPhase,
  addPhaseAu,
  createEmptyDraft,
  draftFromBuiltIn,
  removeAu,
  removePhase,
  removePhaseAu,
  setMode,
  setPerformance,
  toSaveContent,
  updateAu,
  updatePhase,
  updatePhaseAu,
} from './draft-model';
import type { AuPatch, DraftOpError, ExpressionDraft, PhasePatch } from './draft-model';
import { initialState, isDirty, isReadOnly, workspaceReducer } from './draft-state';
import type { WorkspaceAction, WorkspaceState } from './draft-state';
import type { ExpressionDraftPerformanceDto } from '@hairuibo/ipc-contracts';
import type { PreviewStageStatus } from '../ui-contract/preview-stage';
import type { FacsWorkspaceSnapshot } from '../ui-contract/types';
export type RightPanelTab = 'active-au' | 'expression-info';
export type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready' }
  | { readonly status: 'error'; readonly message: string };
export interface AuthoringUiState {
  readonly selectedAuCode: string | null;
  readonly activePhase: ExpressionPhaseType;
  readonly selectedPhaseAuCode: string | null;
  readonly activeRightPanelTab: RightPanelTab;
  readonly previewStatus: PreviewStageStatus;
}
export interface AuthoringSnapshot {
  readonly workspace: WorkspaceState;
  readonly load: LoadState;
  readonly reference: FacsBuiltInExpressionDto | null;
  readonly skippedDescriptors: readonly string[];
  readonly ui: AuthoringUiState;
}
export const INITIAL_AUTHORING_UI_STATE: AuthoringUiState = {
  selectedAuCode: null,
  activePhase: 'ONSET',
  selectedPhaseAuCode: null,
  activeRightPanelTab: 'active-au',
  previewStatus: 'idle',
};
function initialSnapshot(): AuthoringSnapshot {
  return {
    workspace: initialState(),
    load: { status: 'loading' },
    reference: null,
    skippedDescriptors: [],
    ui: INITIAL_AUTHORING_UI_STATE,
  };
}
export class AuthoringController {
  private snapshot: AuthoringSnapshot = initialSnapshot();
  private readonly listeners = new Set<() => void>();
  private loadToken = 0;
  constructor(private readonly api: AuthoringApi) {}
  readonly getSnapshot = (): AuthoringSnapshot => this.snapshot;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private set(patch: Partial<AuthoringSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
  private setUi(patch: Partial<AuthoringUiState>): void {
    this.set({ ui: { ...this.snapshot.ui, ...patch } });
  }
  private dispatch(action: WorkspaceAction): void {
    this.set({ workspace: workspaceReducer(this.snapshot.workspace, action) });
  }
  private get draft(): ExpressionDraft {
    return this.snapshot.workspace.draft;
  }
  private edit(next: ExpressionDraft): void {
    this.dispatch({ type: 'edit', draft: next });
  }
  get isReadOnly(): boolean {
    return isReadOnly(this.snapshot.workspace);
  }
  get isDirty(): boolean {
    return isDirty(this.snapshot.workspace);
  }
  restore(session: FacsWorkspaceSnapshot): void {
    const saved = session.workspace;
    this.loadToken += 1;
    this.set({
      workspace: saved.status === 'SAVING' ? { ...saved, status: 'DIRTY' } : saved,
      load: { status: 'ready' },
      reference: null,
      skippedDescriptors: [],
      ui: {
        ...this.snapshot.ui,
        selectedAuCode: session.selectedAU,
        activePhase: session.selectedPhase ?? 'ONSET',
        selectedPhaseAuCode: null,
      },
    });
  }
  cancelLoad(): void {
    this.loadToken += 1;
  }
  loadTarget(target: AuthoringTarget): void {
    const token = ++this.loadToken;
    const current = (): boolean => token === this.loadToken;
    const fail = (message: string): void => {
      if (current()) this.set({ load: { status: 'error', message } });
    };
    this.set({
      load: { status: 'loading' },
      reference: null,
      skippedDescriptors: [],
      ui: { ...this.snapshot.ui, selectedAuCode: null, selectedPhaseAuCode: null },
    });
    if (target.kind === 'new') {
      this.dispatch({ type: 'newDraft' });
      this.set({ load: { status: 'ready' } });
      return;
    }
    if (target.kind === 'user') {
      this.api
        .load(target.id)
        .then((response) => {
          if (!current()) return;
          if (!response.ok) return fail(errorMessageZh(response.error, '无法加载这个表情。'));
          this.dispatch({ type: 'userLoaded', record: response.data });
          this.set({ load: { status: 'ready' } });
        })
        .catch(() => {
          fail('无法加载这个表情。');
        });
      return;
    }
    const seedId = target.id;
    this.api
      .getBuiltIn(seedId)
      .then((response) => {
        if (!current()) return;
        if (!response.ok) return fail(errorMessageZh(response.error, '无法加载这个系统表情。'));
        const copy = draftFromBuiltIn(response.data);
        const reference: ExpressionDraft = {
          ...createEmptyDraft(),
          name: response.data.name['zh'] ?? response.data.name['en'] ?? response.data.id,
          description: copy.draft.description,
          emotionContext: copy.draft.emotionContext,
        };
        this.dispatch({ type: 'builtInSeedLoaded', id: seedId, draft: reference });
        this.set({
          reference: response.data,
          skippedDescriptors: copy.skippedDescriptors,
          load: { status: 'ready' },
        });
      })
      .catch(() => {
        fail('无法加载这个系统表情。');
      });
  }
  selectAu(code: string | null): void {
    this.setUi({ selectedAuCode: code });
  }
  selectPhase(phase: ExpressionPhaseType): void {
    this.setUi({ activePhase: phase, selectedPhaseAuCode: null });
  }
  selectPhaseAu(code: string | null): void {
    this.setUi({ selectedPhaseAuCode: code });
  }
  setRightPanelTab(tab: RightPanelTab): void {
    this.setUi({ activeRightPanelTab: tab });
  }
  setPreviewStatus(status: PreviewStageStatus): void {
    if (this.snapshot.ui.previewStatus !== status) this.setUi({ previewStatus: status });
  }
  addAu(code: string): DraftOpError | null {
    const result = addAu(this.draft, code);
    if (!result.ok) return result.error;
    this.edit(result.draft);
    this.setUi({ selectedAuCode: code, activeRightPanelTab: 'active-au' });
    return null;
  }
  removeAu(code: string): void {
    this.edit(removeAu(this.draft, code));
    if (this.snapshot.ui.selectedAuCode === code) this.setUi({ selectedAuCode: null });
  }
  updateAu(code: string, patch: AuPatch): void {
    this.edit(updateAu(this.draft, code, patch));
  }
  setAuIntensity(code: string, intensity: number): void {
    this.updateAu(code, { intensity });
  }
  setAuLaterality(code: string, laterality: AuPatch['laterality']): void {
    this.updateAu(code, { laterality });
  }
  setAuEnabled(code: string, enabled: boolean): void {
    this.updateAu(code, { enabled });
  }
  setMode(mode: ExpressionMode): void {
    this.edit(setMode(this.draft, mode));
  }
  patchFields(
    patch: Partial<
      Pick<
        ExpressionDraft,
        | 'name'
        | 'description'
        | 'category'
        | 'emotionContext'
        | 'narrativeContext'
        | 'promptDescription'
      >
    >,
  ): void {
    this.edit({ ...this.draft, ...patch });
  }
  setPerformance(patch: Partial<ExpressionDraftPerformanceDto>): void {
    this.edit(setPerformance(this.draft, patch));
  }
  setActingNotes(value: string): void {
    this.edit({ ...this.draft, actingNotes: value });
  }
  addPhase(phase: ExpressionPhaseType): void {
    const result = addPhase(this.draft, phase);
    if (result.ok) this.edit(result.draft);
  }
  removePhase(phase: ExpressionPhaseType): void {
    this.edit(removePhase(this.draft, phase));
    this.setUi({ selectedPhaseAuCode: null });
  }
  updatePhase(phase: ExpressionPhaseType, patch: PhasePatch): void {
    this.edit(updatePhase(this.draft, phase, patch));
  }
  addPhaseAu(phase: ExpressionPhaseType, code: string): void {
    const result = addPhaseAu(this.draft, phase, code);
    if (!result.ok) return;
    this.edit(result.draft);
    this.setUi({ selectedPhaseAuCode: code });
  }
  updatePhaseAu(phase: ExpressionPhaseType, code: string, patch: AuPatch): void {
    this.edit(updatePhaseAu(this.draft, phase, code, patch));
  }
  removePhaseAu(phase: ExpressionPhaseType, code: string): void {
    this.edit(removePhaseAu(this.draft, phase, code));
    this.setUi({ selectedPhaseAuCode: null });
  }
  reset(): void {
    this.dispatch({ type: 'reset' });
  }
  createUserCopy(): void {
    const reference = this.snapshot.reference;
    if (reference === null) return;
    const copy = draftFromBuiltIn(reference);
    this.set({ skippedDescriptors: copy.skippedDescriptors, reference: null });
    this.dispatch({ type: 'createUserCopy', draft: copy.draft });
  }
  async save(): Promise<string | null> {
    const token = this.loadToken;
    const state = this.snapshot.workspace;
    if (isReadOnly(state) || state.status === 'SAVING') return null;
    const checked = validateExpressionDraftContent(toSaveContent(state.draft));
    if (!checked.ok) {
      this.dispatch({
        type: 'saveFailed',
        failure: { message: '请先修正下面列出的问题，再保存。', issues: checked.issues },
      });
      return null;
    }
    this.dispatch({ type: 'saveStarted' });
    const expressionId = state.origin.kind === 'user' ? state.origin.id : null;
    try {
      const response = await this.api.save(expressionId, checked.value);
      if (token !== this.loadToken) return null;
      if (response.ok) {
        this.dispatch({ type: 'saveSucceeded', record: response.data });
        return response.data.id;
      }
      this.dispatch({
        type: 'saveFailed',
        failure: {
          message: errorMessageZh(response.error, '无法保存这个表情。'),
          issues: response.error.issues ?? [],
        },
      });
    } catch {
      if (token !== this.loadToken) return null;
      this.dispatch({
        type: 'saveFailed',
        failure: { message: '无法保存这个表情。', issues: [] },
      });
    }
    return null;
  }
}
