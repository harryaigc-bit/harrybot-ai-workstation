import type { DraftIssue, ExpressionDraftRecordDto } from '@hairuibo/ipc-contracts';
import { createEmptyDraft, draftFromRecord, draftsEqual } from './draft-model';
import type { ExpressionDraft } from './draft-model';
export type DraftStatus = 'NEW' | 'LOADED' | 'DIRTY' | 'SAVING' | 'SAVED' | 'ERROR';
export type DraftOrigin =
  | { readonly kind: 'new' }
  | { readonly kind: 'user'; readonly id: string }
  /** A Knowledge-pack built-in seed shown as a read-only reference. */
  | { readonly kind: 'builtin-seed'; readonly id: string }
  /** A built-in row in the user store: viewable, never updatable. */
  | { readonly kind: 'builtin-row'; readonly id: string };
export interface SaveFailure {
  readonly message: string;
  readonly issues: readonly DraftIssue[];
}
export interface WorkspaceState {
  readonly origin: DraftOrigin;
  readonly draft: ExpressionDraft;
  readonly baseline: ExpressionDraft;
  readonly status: DraftStatus;
  readonly cleanStatus: 'NEW' | 'LOADED' | 'SAVED';
  readonly failure: SaveFailure | null;
}
export type WorkspaceAction =
  | { readonly type: 'edit'; readonly draft: ExpressionDraft }
  | { readonly type: 'newDraft' }
  | { readonly type: 'userLoaded'; readonly record: ExpressionDraftRecordDto }
  | { readonly type: 'builtInSeedLoaded'; readonly id: string; readonly draft: ExpressionDraft }
  /** Start a NEW user draft from a built-in (unsaved content → DIRTY against an empty baseline). */
  | { readonly type: 'createUserCopy'; readonly draft: ExpressionDraft }
  | { readonly type: 'saveStarted' }
  | { readonly type: 'saveSucceeded'; readonly record: ExpressionDraftRecordDto }
  | { readonly type: 'saveFailed'; readonly failure: SaveFailure }
  | { readonly type: 'reset' };
export function initialState(): WorkspaceState {
  const empty = createEmptyDraft();
  return {
    origin: { kind: 'new' },
    draft: empty,
    baseline: empty,
    status: 'NEW',
    cleanStatus: 'NEW',
    failure: null,
  };
}
export function isReadOnly(state: WorkspaceState): boolean {
  return state.origin.kind === 'builtin-seed' || state.origin.kind === 'builtin-row';
}
export function isDirty(state: WorkspaceState): boolean {
  return state.status === 'DIRTY' || state.status === 'ERROR';
}
function fromRecord(record: ExpressionDraftRecordDto, status: 'LOADED' | 'SAVED'): WorkspaceState {
  const draft = draftFromRecord(record);
  return {
    origin: record.isBuiltIn
      ? { kind: 'builtin-row', id: record.id }
      : { kind: 'user', id: record.id },
    draft,
    baseline: draft,
    status,
    cleanStatus: status,
    failure: null,
  };
}
export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'edit': {
      if (isReadOnly(state) || state.status === 'SAVING') return state;
      const same = draftsEqual(action.draft, state.baseline);
      return {
        ...state,
        draft: action.draft,
        status: same ? state.cleanStatus : 'DIRTY',
        failure: same ? null : state.failure,
      };
    }
    case 'newDraft':
      return initialState();
    case 'userLoaded':
      return fromRecord(action.record, 'LOADED');
    case 'builtInSeedLoaded':
      return {
        origin: { kind: 'builtin-seed', id: action.id },
        draft: action.draft,
        baseline: action.draft,
        status: 'LOADED',
        cleanStatus: 'LOADED',
        failure: null,
      };
    case 'createUserCopy': {
      const base = createEmptyDraft();
      return {
        origin: { kind: 'new' },
        draft: action.draft,
        baseline: base,
        status: draftsEqual(action.draft, base) ? 'NEW' : 'DIRTY',
        cleanStatus: 'NEW',
        failure: null,
      };
    }
    case 'saveStarted':
      return isReadOnly(state) ? state : { ...state, status: 'SAVING', failure: null };
    case 'saveSucceeded':
      return fromRecord(action.record, 'SAVED');
    case 'saveFailed':
      return { ...state, status: 'ERROR', failure: action.failure };
    case 'reset':
      return { ...state, draft: state.baseline, status: state.cleanStatus, failure: null };
  }
}
