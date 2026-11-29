/**
 * M08-B13 Map Edit Session tests (pure state machine, fake commands)
 *
 * A. Preview: memory only, never persisted
 * B. Commit: persists, becomes an undo step, autosave status
 * C. Failed commit: nothing recorded
 * D. Undo / redo semantics, divergent edit clears redo
 * E. Failed undo / redo
 * F. Scope isolation (cross-project / cross-map)
 * G. Command validation, re-entrancy
 * H. Depth guard, reset
 * I. Subscriptions
 * J. Registry
 */

import { describe, it, expect, vi } from 'vitest';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { MapEditKind, MapEditScope } from '@hairuibo/shared-types';
import {
  MAP_EDIT_DEFAULT_MAX_UNDO_DEPTH,
  MapEditSession,
  MapEditSessionRegistry,
  type MapEditCommand,
} from './index';

const SCOPE: MapEditScope = { projectId: 'proj-1', worldMapId: 'wm-1' };

/** A tiny "database": the persisted truth the fake commands mutate. */
class FakeStore {
  value = 0;
  writes = 0;
  failNext: Error | null = null;
  failUndo: Error | null = null;
  failRedo: Error | null = null;
}

function addCommand(
  store: FakeStore,
  delta: number,
  scope: MapEditScope = SCOPE,
  kind: MapEditKind = 'PLACE_UPDATE',
): MapEditCommand<number> {
  return {
    kind,
    label: `add ${delta}`,
    scope,
    execute() {
      if (store.failNext) {
        const e = store.failNext;
        store.failNext = null;
        throw e;
      }
      store.value += delta;
      store.writes += 1;
      return store.value;
    },
    undo() {
      if (store.failUndo) throw store.failUndo;
      store.value -= delta;
      store.writes += 1;
    },
    redo() {
      if (store.failRedo) throw store.failRedo;
      store.value += delta;
      store.writes += 1;
    },
  };
}

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError');
}

describe('B13 A. preview (memory only)', () => {
  it('begin/update/cancel never touch persisted state or the undo stack', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    s.beginPreview({ kind: 'PLACE_UPDATE', targetId: 'p1', payload: { x: 1, y: 1 } });
    s.updatePreview({ x: 2, y: 2 });
    s.updatePreview({ x: 3, y: 3 });
    expect(s.state().preview).toEqual({
      kind: 'PLACE_UPDATE',
      targetId: 'p1',
      payload: { x: 3, y: 3 },
    });
    expect(store.writes).toBe(0);
    expect(s.state().canUndo).toBe(false);
    expect(s.state().autosave.status).toBe('IDLE');
    expect(s.state().autosave.revision).toBe(0);
    s.cancelPreview();
    expect(s.state().preview).toBeNull();
    expect(store.writes).toBe(0);
  });

  it('a new beginPreview replaces the previous preview', () => {
    const s = new MapEditSession(SCOPE);
    s.beginPreview({ kind: 'PLACE_UPDATE', targetId: 'a', payload: 1 });
    s.beginPreview({ kind: 'WAYPOINT_EDIT', targetId: 'b', payload: 2 });
    expect(s.state().preview?.targetId).toBe('b');
  });

  it('updatePreview without an active preview is rejected', () => {
    const s = new MapEditSession(SCOPE);
    expect(code(() => s.updatePreview({}))).toBe(WORLD_MAP_ERROR_CODES.MAP_EDIT_PREVIEW_INVALID);
  });

  it('beginPreview without a kind is rejected', () => {
    const s = new MapEditSession(SCOPE);
    expect(code(() => s.beginPreview({ kind: '' as any, targetId: null, payload: null }))).toBe(
      WORLD_MAP_ERROR_CODES.MAP_EDIT_PREVIEW_INVALID,
    );
  });

  it('cancelPreview without a preview is a no-op', () => {
    const s = new MapEditSession(SCOPE);
    expect(() => s.cancelPreview()).not.toThrow();
  });

  it('a successful commit clears the preview', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    s.beginPreview({ kind: 'PLACE_UPDATE', targetId: 'p', payload: 1 });
    s.commit(addCommand(store, 1));
    expect(s.state().preview).toBeNull();
  });
});

describe('B13 B. commit', () => {
  it('persists, returns the command result and becomes the next undo step', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    expect(s.commit(addCommand(store, 5))).toBe(5);
    expect(store.value).toBe(5);
    expect(s.state()).toMatchObject({
      canUndo: true,
      canRedo: false,
      undoDepth: 1,
      nextUndoLabel: 'add 5',
      nextRedoLabel: null,
    });
  });

  it('autosave: SAVED with a timestamp and a monotonically increasing revision', () => {
    const store = new FakeStore();
    let t = Date.parse('2026-03-01T00:00:00.000Z');
    const s = new MapEditSession(SCOPE, { now: () => t });
    s.commit(addCommand(store, 1));
    expect(s.state().autosave).toEqual({
      status: 'SAVED',
      lastSavedAt: '2026-03-01T00:00:00.000Z',
      lastError: null,
      revision: 1,
    });
    t += 1000;
    s.commit(addCommand(store, 1));
    expect(s.state().autosave).toMatchObject({
      lastSavedAt: '2026-03-01T00:00:01.000Z',
      revision: 2,
    });
  });

  it('autosave passes through SAVING while the command runs', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    const seen: string[] = [];
    s.subscribe((st) => seen.push(st.autosave.status));
    s.commit(addCommand(store, 1));
    expect(seen).toEqual(['SAVING', 'SAVED']);
  });
});

describe('B13 C. failed commit', () => {
  it('records nothing: no undo entry, no revision bump, redo preserved, preview kept', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    s.commit(addCommand(store, 1));
    s.undo();
    s.beginPreview({ kind: 'PLACE_UPDATE', targetId: 'p', payload: 9 });
    const before = s.state();

    store.failNext = new Error('disk full');
    expect(code(() => s.commit(addCommand(store, 100)))).toBe(
      WORLD_MAP_ERROR_CODES.MAP_EDIT_COMMIT_FAILED,
    );

    const after = s.state();
    expect(after.undoDepth).toBe(0);
    expect(after.redoDepth).toBe(1);
    expect(after.autosave.revision).toBe(before.autosave.revision);
    expect(after.autosave.status).toBe('FAILED');
    expect(after.autosave.lastError).toContain('disk full');
    expect(after.preview).toEqual(before.preview);
    expect(store.value).toBe(0); // the failed command changed nothing
  });

  it('the next successful persist clears the error', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    store.failNext = new Error('boom');
    expect(() => s.commit(addCommand(store, 1))).toThrow();
    s.commit(addCommand(store, 1));
    expect(s.state().autosave).toMatchObject({ status: 'SAVED', lastError: null });
  });

  it('domain HairuiboErrors keep their own code', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    store.failNext = new HairuiboError(WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND, 'gone');
    expect(code(() => s.commit(addCommand(store, 1)))).toBe(WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND);
    expect(s.state().undoDepth).toBe(0);
  });
});

describe('B13 D. undo / redo', () => {
  it('undo one', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    s.commit(addCommand(store, 5));
    expect(s.undo()).toBe(true);
    expect(store.value).toBe(0);
    expect(s.state()).toMatchObject({ canUndo: false, canRedo: true, nextRedoLabel: 'add 5' });
  });

  it('undo multiple in LIFO order, redo in reverse', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    s.commit(addCommand(store, 1));
    s.commit(addCommand(store, 10));
    s.commit(addCommand(store, 100));
    expect(store.value).toBe(111);
    s.undo();
    expect(store.value).toBe(11);
    s.undo();
    expect(store.value).toBe(1);
    expect(s.state().nextUndoLabel).toBe('add 1');
    s.redo();
    expect(store.value).toBe(11);
    s.redo();
    expect(store.value).toBe(111);
    expect(s.state()).toMatchObject({ undoDepth: 3, redoDepth: 0 });
  });

  it('undo/redo on empty stacks return false and change nothing', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    expect(s.undo()).toBe(false);
    expect(s.redo()).toBe(false);
    expect(s.state().autosave.revision).toBe(0);
    expect(store.writes).toBe(0);
  });

  it('a divergent edit after undo clears the redo branch', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    s.commit(addCommand(store, 1));
    s.commit(addCommand(store, 2));
    s.undo();
    expect(s.state().canRedo).toBe(true);
    s.commit(addCommand(store, 50));
    expect(s.state()).toMatchObject({ canRedo: false, redoDepth: 0, undoDepth: 2 });
    expect(s.redo()).toBe(false);
    expect(store.value).toBe(51);
  });

  it('undo and redo each count as a persisted revision', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    s.commit(addCommand(store, 1));
    s.undo();
    s.redo();
    expect(s.state().autosave.revision).toBe(3);
  });

  it('redo re-applies the same command, not a fresh one', () => {
    const store = new FakeStore();
    const cmd = addCommand(store, 7);
    const redoSpy = vi.spyOn(cmd, 'redo');
    const executeSpy = vi.spyOn(cmd, 'execute');
    const s = new MapEditSession(SCOPE);
    s.commit(cmd);
    s.undo();
    s.redo();
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(redoSpy).toHaveBeenCalledTimes(1);
  });
});

describe('B13 E. failed undo / redo', () => {
  it('a failed undo keeps the entry on the undo stack and flags autosave FAILED', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    s.commit(addCommand(store, 5));
    store.failUndo = new Error('locked');
    expect(code(() => s.undo())).toBe(WORLD_MAP_ERROR_CODES.MAP_EDIT_UNDO_FAILED);
    expect(s.state()).toMatchObject({ undoDepth: 1, redoDepth: 0 });
    expect(s.state().autosave.status).toBe('FAILED');
    store.failUndo = null;
    expect(s.undo()).toBe(true); // retry works
    expect(store.value).toBe(0);
  });

  it('a failed redo keeps the entry on the redo stack', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    s.commit(addCommand(store, 5));
    s.undo();
    store.failRedo = new Error('locked');
    expect(code(() => s.redo())).toBe(WORLD_MAP_ERROR_CODES.MAP_EDIT_REDO_FAILED);
    expect(s.state()).toMatchObject({ undoDepth: 0, redoDepth: 1 });
    store.failRedo = null;
    expect(s.redo()).toBe(true);
    expect(store.value).toBe(5);
  });
});

describe('B13 F. scope isolation', () => {
  it('rejects a command built for another project and runs nothing', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    const foreign = addCommand(store, 1, { projectId: 'proj-2', worldMapId: 'wm-1' });
    const execute = vi.spyOn(foreign, 'execute');
    expect(code(() => s.commit(foreign))).toBe(WORLD_MAP_ERROR_CODES.MAP_EDIT_SCOPE_MISMATCH);
    expect(execute).not.toHaveBeenCalled();
    expect(s.state().undoDepth).toBe(0);
    expect(store.writes).toBe(0);
  });

  it('rejects a command built for another map of the same project', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    expect(
      code(() => s.commit(addCommand(store, 1, { projectId: 'proj-1', worldMapId: 'wm-2' }))),
    ).toBe(WORLD_MAP_ERROR_CODES.MAP_EDIT_SCOPE_MISMATCH);
  });

  it('a session needs both ids', () => {
    expect(() => new MapEditSession({ projectId: '', worldMapId: 'm' })).toThrow();
    expect(() => new MapEditSession({ projectId: 'p', worldMapId: '' })).toThrow();
  });
});

describe('B13 G. command validation and re-entrancy', () => {
  it('rejects malformed commands', () => {
    const s = new MapEditSession(SCOPE);
    for (const bad of [
      null,
      {},
      { kind: 'PLACE_UPDATE', label: 'x', scope: SCOPE },
      { kind: 'PLACE_UPDATE', label: '', scope: SCOPE, execute() {}, undo() {}, redo() {} },
    ]) {
      expect(code(() => s.commit(bad as any))).toBe(WORLD_MAP_ERROR_CODES.MAP_EDIT_COMMAND_INVALID);
    }
  });

  it('refuses to commit from inside a running command', () => {
    const s = new MapEditSession(SCOPE);
    const store = new FakeStore();
    const reentrant: MapEditCommand = {
      kind: 'PLACE_UPDATE',
      label: 'nested',
      scope: SCOPE,
      execute() {
        s.commit(addCommand(store, 1));
      },
      undo() {},
      redo() {},
    };
    expect(code(() => s.commit(reentrant))).toBe(WORLD_MAP_ERROR_CODES.MAP_EDIT_COMMAND_INVALID);
    expect(s.state().undoDepth).toBe(0);
    expect(store.writes).toBe(0);
  });
});

describe('B13 H. depth guard and reset', () => {
  it('drops the oldest undo entries beyond maxUndoDepth', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE, { maxUndoDepth: 3 });
    for (let i = 1; i <= 5; i++) s.commit(addCommand(store, i));
    expect(s.state()).toMatchObject({ undoDepth: 3, droppedUndoCount: 2, nextUndoLabel: 'add 5' });
    while (s.undo()) {
      /* drain */
    }
    expect(store.value).toBe(1 + 2); // add 1 and add 2 can no longer be undone
  });

  it('default depth is 100 and invalid depths are rejected', () => {
    expect(MAP_EDIT_DEFAULT_MAX_UNDO_DEPTH).toBe(100);
    for (const d of [0, -1, 1.5, Number.NaN]) {
      expect(() => new MapEditSession(SCOPE, { maxUndoDepth: d })).toThrow();
    }
  });

  it('reset clears stacks, preview and autosave', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    s.commit(addCommand(store, 1));
    s.commit(addCommand(store, 1));
    s.undo();
    s.beginPreview({ kind: 'PLACE_UPDATE', targetId: 'p', payload: 1 });
    s.reset();
    expect(s.state()).toMatchObject({
      canUndo: false,
      canRedo: false,
      preview: null,
      droppedUndoCount: 0,
      autosave: { status: 'IDLE', lastSavedAt: null, lastError: null, revision: 0 },
    });
    expect(s.undo()).toBe(false);
    expect(store.value).toBe(1); // reset never rolls anything back
  });
});

describe('B13 I. subscriptions', () => {
  it('notifies listeners and stops after unsubscribe', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    const listener = vi.fn();
    const off = s.subscribe(listener);
    s.commit(addCommand(store, 1));
    const calls = listener.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    off();
    s.commit(addCommand(store, 1));
    expect(listener.mock.calls.length).toBe(calls);
  });

  it('state() returns immutable snapshots', () => {
    const store = new FakeStore();
    const s = new MapEditSession(SCOPE);
    const first = s.state();
    s.commit(addCommand(store, 1));
    expect(first.undoDepth).toBe(0);
    expect(s.state().undoDepth).toBe(1);
  });
});

describe('B13 J. session registry', () => {
  it('returns the same session for the same scope and distinct ones otherwise', () => {
    const r = new MapEditSessionRegistry();
    const a = r.getOrCreate(SCOPE);
    expect(r.getOrCreate({ ...SCOPE })).toBe(a);
    expect(r.getOrCreate({ projectId: 'proj-1', worldMapId: 'wm-2' })).not.toBe(a);
    expect(r.getOrCreate({ projectId: 'proj-2', worldMapId: 'wm-1' })).not.toBe(a);
    expect(r.size).toBe(3);
  });

  it('undo state is isolated per map and per project', () => {
    const store = new FakeStore();
    const r = new MapEditSessionRegistry();
    const a = r.getOrCreate(SCOPE);
    const b = r.getOrCreate({ projectId: 'proj-1', worldMapId: 'wm-2' });
    const c = r.getOrCreate({ projectId: 'proj-2', worldMapId: 'wm-1' });
    a.commit(addCommand(store, 1));
    expect(b.state().canUndo).toBe(false);
    expect(c.state().canUndo).toBe(false);
    expect(b.undo()).toBe(false);
  });

  it('dispose / disposeProject / clear reset and remove sessions', () => {
    const store = new FakeStore();
    const r = new MapEditSessionRegistry();
    const a = r.getOrCreate(SCOPE);
    a.commit(addCommand(store, 1));
    r.getOrCreate({ projectId: 'proj-1', worldMapId: 'wm-2' });
    r.getOrCreate({ projectId: 'proj-2', worldMapId: 'wm-1' });

    expect(r.dispose(SCOPE)).toBe(true);
    expect(r.dispose(SCOPE)).toBe(false);
    expect(a.state().canUndo).toBe(false);
    expect(r.get(SCOPE)).toBeNull();

    expect(r.disposeProject('proj-1')).toBe(1);
    expect(r.size).toBe(1);
    r.clear();
    expect(r.size).toBe(0);
  });

  it('a disposed scope starts with a fresh session', () => {
    const store = new FakeStore();
    const r = new MapEditSessionRegistry();
    r.getOrCreate(SCOPE).commit(addCommand(store, 1));
    r.dispose(SCOPE);
    expect(r.getOrCreate(SCOPE).state().undoDepth).toBe(0);
  });

  it('passes options to created sessions', () => {
    const r = new MapEditSessionRegistry({ maxUndoDepth: 1 });
    const store = new FakeStore();
    const s = r.getOrCreate(SCOPE);
    s.commit(addCommand(store, 1));
    s.commit(addCommand(store, 1));
    expect(s.state().undoDepth).toBe(1);
  });
});
