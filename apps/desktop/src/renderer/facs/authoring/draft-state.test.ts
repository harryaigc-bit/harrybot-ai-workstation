import { describe, expect, it } from 'vitest';
import type { ExpressionDraftRecordDto } from '@hairuibo/ipc-contracts';
import { addAu, createEmptyDraft, updateAu } from './draft-model';
import type { ExpressionDraft } from './draft-model';
import { initialState, isDirty, isReadOnly, workspaceReducer } from './draft-state';
import type { WorkspaceAction, WorkspaceState } from './draft-state';

const run = (state: WorkspaceState, ...actions: WorkspaceAction[]): WorkspaceState =>
  actions.reduce(workspaceReducer, state);

const withAu = (draft: ExpressionDraft, code: string): ExpressionDraft => {
  const result = addAu(draft, code);
  if (!result.ok) throw new Error(result.error);
  return result.draft;
};

const record = (overrides: Partial<ExpressionDraftRecordDto> = {}): ExpressionDraftRecordDto => ({
  id: 'u1',
  isBuiltIn: false,
  editable: true,
  createdAt: 't',
  updatedAt: 't',
  content: {
    name: 'Saved',
    description: null,
    category: null,
    mode: 'STATIC',
    emotionContext: null,
    narrativeContext: null,
    performanceDescription: null,
    promptDescription: null,
    metadata: null,
    performance: createEmptyDraft().performance,
    aus: [{ auNumber: 'AU1', intensity: 0.4, laterality: null, weight: null, notes: null }],
    phases: [],
  },
  ...overrides,
});

describe('draft lifecycle', () => {
  it('starts NEW and clean', () => {
    const state = initialState();
    expect(state).toMatchObject({ status: 'NEW', origin: { kind: 'new' } });
    expect(isDirty(state)).toBe(false);
  });

  it('NEW → DIRTY on edit, and back to NEW when the edit is undone', () => {
    const start = initialState();
    const edited = run(start, { type: 'edit', draft: { ...start.draft, name: 'x' } });
    expect(edited.status).toBe('DIRTY');
    expect(isDirty(edited)).toBe(true);
    const undone = run(edited, { type: 'edit', draft: start.draft });
    expect(undone.status).toBe('NEW');
  });

  it('NEW → DIRTY → SAVING → SAVED, and SAVED adopts the returned record as the new baseline', () => {
    const start = initialState();
    const dirty = run(start, { type: 'edit', draft: withAu(start.draft, 'AU1') });
    const saving = run(dirty, { type: 'saveStarted' });
    expect(saving.status).toBe('SAVING');
    const saved = run(saving, { type: 'saveSucceeded', record: record() });
    expect(saved.status).toBe('SAVED');
    expect(saved.origin).toEqual({ kind: 'user', id: 'u1' });
    expect(saved.draft).toEqual(saved.baseline);
    expect(isDirty(saved)).toBe(false);
  });

  it('LOADED → DIRTY → SAVING → SAVED; further edit → DIRTY; undo → SAVED', () => {
    const loaded = run(initialState(), { type: 'userLoaded', record: record() });
    expect(loaded.status).toBe('LOADED');
    const dirty = run(loaded, {
      type: 'edit',
      draft: updateAu(loaded.draft, 'AU1', { intensity: 0.9 }),
    });
    expect(dirty.status).toBe('DIRTY');
    const saved = run(dirty, { type: 'saveStarted' }, { type: 'saveSucceeded', record: record() });
    expect(saved.status).toBe('SAVED');
    const again = run(saved, {
      type: 'edit',
      draft: updateAu(saved.draft, 'AU1', { intensity: 0.1 }),
    });
    expect(again.status).toBe('DIRTY');
    expect(run(again, { type: 'edit', draft: saved.baseline }).status).toBe('SAVED');
  });

  it('a failed save becomes ERROR, keeps the draft and its issues, and an edit returns to DIRTY', () => {
    const start = initialState();
    const dirty = run(start, { type: 'edit', draft: { ...start.draft, name: 'x' } });
    const failed = run(
      dirty,
      {
        type: 'saveStarted',
      },
      {
        type: 'saveFailed',
        failure: {
          message: 'nope',
          issues: [{ path: 'name', code: 'NAME_REQUIRED', message: 'name is required' }],
        },
      },
    );
    expect(failed.status).toBe('ERROR');
    expect(failed.draft).toBe(dirty.draft);
    expect(failed.failure?.issues).toHaveLength(1);
    expect(isDirty(failed)).toBe(true);
    const fixed = run(failed, { type: 'edit', draft: { ...failed.draft, name: 'xy' } });
    expect(fixed.status).toBe('DIRTY');
  });

  it('edits are ignored while SAVING', () => {
    const start = initialState();
    const saving = run(
      start,
      { type: 'edit', draft: { ...start.draft, name: 'a' } },
      { type: 'saveStarted' },
    );
    expect(run(saving, { type: 'edit', draft: { ...saving.draft, name: 'b' } }).draft.name).toBe(
      'a',
    );
  });
});

describe('reset', () => {
  it('new draft → empty initial state', () => {
    const start = initialState();
    const dirty = run(start, { type: 'edit', draft: withAu(start.draft, 'AU4') });
    const reset = run(dirty, { type: 'reset' });
    expect(reset.draft).toEqual(createEmptyDraft());
    expect(reset.status).toBe('NEW');
  });

  it('loaded user expression → last saved state', () => {
    const loaded = run(initialState(), { type: 'userLoaded', record: record() });
    const dirty = run(loaded, {
      type: 'edit',
      draft: updateAu(loaded.draft, 'AU1', { intensity: 1 }),
    });
    const reset = run(dirty, { type: 'reset' });
    expect(reset.draft).toEqual(loaded.draft);
    expect(reset.status).toBe('LOADED');
    expect(reset.failure).toBeNull();
  });

  it('after a save, reset returns to the newly saved state (not the older load)', () => {
    const loaded = run(initialState(), { type: 'userLoaded', record: record() });
    const newer = record({
      content: {
        ...record().content,
        aus: [{ auNumber: 'AU1', intensity: 0.8, laterality: null, weight: null, notes: null }],
      },
    });
    const saved = run(loaded, { type: 'saveStarted' }, { type: 'saveSucceeded', record: newer });
    const dirty = run(saved, {
      type: 'edit',
      draft: updateAu(saved.draft, 'AU1', { intensity: 0.2 }),
    });
    expect(run(dirty, { type: 'reset' }).draft.aus[0]?.intensity).toBe(0.8);
  });
});

describe('built-in handling', () => {
  it('a built-in seed reference is read-only and ignores edits and saves', () => {
    const seed = run(initialState(), {
      type: 'builtInSeedLoaded',
      id: 'EXP-C01',
      draft: { ...createEmptyDraft(), name: 'Built-in' },
    });
    expect(isReadOnly(seed)).toBe(true);
    expect(run(seed, { type: 'edit', draft: { ...seed.draft, name: 'x' } })).toBe(seed);
    expect(run(seed, { type: 'saveStarted' })).toBe(seed);
    expect(isDirty(seed)).toBe(false);
  });

  it('a built-in row in the user store is read-only', () => {
    const row = run(initialState(), {
      type: 'userLoaded',
      record: record({ isBuiltIn: true, editable: false }),
    });
    expect(row.origin.kind).toBe('builtin-row');
    expect(isReadOnly(row)).toBe(true);
    expect(run(row, { type: 'edit', draft: { ...row.draft, name: 'x' } })).toBe(row);
  });

  it('create user copy → a NEW user draft with unsaved content (DIRTY against an empty baseline)', () => {
    const seed = run(initialState(), {
      type: 'builtInSeedLoaded',
      id: 'EXP-C01',
      draft: createEmptyDraft(),
    });
    const copied = run(seed, {
      type: 'createUserCopy',
      draft: { ...withAu(createEmptyDraft(), 'AU12'), name: 'Copy' },
    });
    expect(copied.origin).toEqual({ kind: 'new' });
    expect(isReadOnly(copied)).toBe(false);
    expect(copied.status).toBe('DIRTY');
    expect(run(copied, { type: 'reset' }).draft).toEqual(createEmptyDraft());
  });
});
