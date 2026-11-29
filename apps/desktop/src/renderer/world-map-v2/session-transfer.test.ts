import { describe, expect, it } from 'vitest';
import type { TerrainV2Result } from '@hairuibo/shared-types';
import { emptyScene, SparseTerrain } from '@hairuibo/world-map-core';
import { WorldMapDocumentSession } from './document-session';
import { createFixture, fixtureInput } from './fixtures';
import { validateWorldSessionTransfer } from './session-transfer';

function value<T>(result: TerrainV2Result<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('exact document promotion transfer', () => {
  it('reopens valid sparse terrain beyond the dense allocation limit with exact scene metadata', () => {
    const terrain = value(
      SparseTerrain.create({
        ...fixtureInput(),
        bounds: { minX: 0, minY: 0, maxX: 1024, maxY: 1024 },
      }),
    );
    const snapshot = { ...terrain.snapshot(), scene: emptyScene() };
    const reopened = value(WorldMapDocumentSession.reopen(snapshot, crypto.randomUUID(), 4));
    const actual = reopened.snapshot();
    expect({ ...actual, samples: undefined }).toEqual({ ...snapshot, samples: undefined });
    expect(actual.samples.length).toBe(snapshot.samples.length);
    expect(actual.samples.every((byte, i) => byte === snapshot.samples[i])).toBe(true);
    expect(reopened.savedRevision()).toBe(4);
    expect(reopened.state().dirty).toBe(false);
    expect(WorldMapDocumentSession.reopen(snapshot, 'invalid', 4).ok).toBe(false);
  });
  it('retains mixed history, redo, scene and acknowledged baseline without saving current edits', () => {
    const session = createFixture('flat');
    const saved = session.snapshot();
    expect(session.acknowledgeSave(saved, 3)).toBe(true);
    value(
      session.apply(session.state().token, {
        schemaVersion: '2.0.0',
        identity: saved.terrain.identity,
        kind: 'SET_ELEVATION',
        samples: [{ x: 0, y: 0 }],
        elevation: 7,
      }),
    );
    value(session.restore(session.state().token, { ...session.snapshot(), scene: emptyScene() }));
    value(
      session.apply(session.state().token, {
        schemaVersion: '2.0.0',
        identity: saved.terrain.identity,
        kind: 'SET_ELEVATION',
        samples: [{ x: 1, y: 0 }],
        elevation: 9,
      }),
    );
    value(session.undo(session.state().token));
    const before = session.state();
    const transfer = value(session.beginPromotion(before.token));
    expect(transfer).toMatchObject({
      current: session.snapshot(),
      saved,
      savedRevision: 3,
      sessionId: before.token.sessionId,
      sessionEpoch: before.token.sessionEpoch,
      currentDraftRevision: before.token.expectedRevision,
      invalidation: before.invalidation,
      dirty: true,
    });
    expect(transfer.undo).toHaveLength(2);
    expect(transfer.redo).toHaveLength(1);
    expect(transfer.undo[0]).toHaveProperty('changes');
    expect(transfer.undo[1]).toHaveProperty('before');
    expect(session.state()).toEqual(before);
    value(session.cancelPromotion(before.token));
    value(session.undo(before.token));
    value(session.undo(session.state().token));
    expect(session.state().dirty).toBe(false);
    expect(session.savedRevision()).toBe(3);
  });

  it('locks mutation and save acknowledgments until cancel, then allows editing', () => {
    const session = createFixture('flat');
    const token = session.state().token;
    const transfer = value(session.beginPromotion(token));
    expect(session.beginPromotion(token).ok).toBe(false);
    expect(session.restore(token, transfer.current).ok).toBe(false);
    expect(
      session.applyPatch(token, {
        schemaVersion: '2.0.0',
        identity: transfer.current.terrain.identity,
        changes: [],
      }).ok,
    ).toBe(false);
    expect(session.undo(token).ok).toBe(false);
    expect(session.redo(token).ok).toBe(false);
    expect(session.acknowledgeSave(transfer.current, 1)).toBe(false);
    expect(session.state().closed).toBe(false);
    value(session.cancelPromotion(token));
    expect(session.restore(token, transfer.current).ok).toBe(true);
    expect(session.cancelPromotion(session.state().token).ok).toBe(false);
  });

  it('rejects stale and foreign publication tokens and closes only on successful finish', () => {
    const session = createFixture('flat');
    const token = session.state().token;
    expect(session.finishPromotion(token).ok).toBe(false);
    value(session.beginPromotion(token));
    for (const invalid of [
      { ...token, expectedRevision: token.expectedRevision + 1 },
      { ...token, sessionEpoch: crypto.randomUUID() },
      { ...token, documentId: crypto.randomUUID() },
    ]) {
      expect(session.exportTransfer(invalid).ok).toBe(false);
      expect(session.cancelPromotion(invalid).ok).toBe(false);
      expect(session.finishPromotion(invalid).ok).toBe(false);
      expect(session.state().closed).toBe(false);
    }
    value(session.finishPromotion(token));
    expect(session.state().closed).toBe(true);
    expect(session.exportTransfer(token).ok).toBe(false);
  });

  it('detaches transfer data and preserves shared private snapshot buffers in one clone', () => {
    const session = createFixture('flat');
    value(session.restore(session.state().token, { ...session.snapshot(), scene: emptyScene() }));
    const original = session.snapshot();
    const token = session.state().token;
    const transfer = value(session.beginPromotion(token));
    const structural = transfer.undo[0];
    if (!structural || 'changes' in structural) throw new Error('Expected snapshot history');
    expect(structural.before.samples).toBe(structural.after.samples);
    transfer.current.samples.fill(255);
    transfer.saved.samples.fill(255);
    structural.after.samples.fill(255);
    Object.assign(transfer.invalidation.ownerTileIds, { length: 0 });
    expect(session.snapshot()).toEqual(original);
    const again = value(session.exportTransfer(token));
    expect(again.current).toEqual(original);
    expect(again.undo).toHaveLength(1);
    value(session.cancelPromotion(token));
    value(session.undo(token));
    expect(session.state().dirty).toBe(false);
  });

  it('validates scope, revisions and combined undo/redo budgets before adoption', () => {
    const session = createFixture('flat');
    const transfer = value(session.exportTransfer(session.state().token));
    expect(validateWorldSessionTransfer(transfer).ok).toBe(true);
    expect(validateWorldSessionTransfer({ ...transfer, savedRevision: -1 }).ok).toBe(false);
    expect(validateWorldSessionTransfer({ ...transfer, currentDraftRevision: 0.5 }).ok).toBe(false);
    const foreign = structuredClone(transfer);
    Object.assign(foreign.saved.terrain.identity, { documentId: crypto.randomUUID() });
    expect(validateWorldSessionTransfer(foreign).ok).toBe(false);
    const patch = {
      schemaVersion: '2.0.0' as const,
      identity: transfer.current.terrain.identity,
      changes: Array.from({ length: 65537 }, () => ({
        x: 0,
        y: 0,
        before: { valid: true, elevation: 0 },
        after: { valid: true, elevation: 1 },
      })),
    };
    expect(validateWorldSessionTransfer({ ...transfer, redo: [patch] })).toMatchObject({
      ok: false,
      error: { code: 'HISTORY_LIMIT' },
    });
  });
  it('blocks incompatible immutable asset history before locking or modifying the source', () => {
    const session = createFixture('flat'),
      token = session.state().token;
    const transfer = value(session.exportTransfer(token)),
      id = crypto.randomUUID();
    const scene = {
      ...emptyScene(),
      assets: [{ versionId: id, format: 'OBJ' as const, bytes: new Uint8Array([1]) }],
    };
    const current = { ...transfer.current, scene },
      saved = {
        ...transfer.saved,
        scene: { ...scene, assets: [{ ...scene.assets[0]!, bytes: new Uint8Array([2]) }] },
      };
    expect(validateWorldSessionTransfer({ ...transfer, current, saved })).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('AssetVersion') },
    });
    expect(session.state().closed).toBe(false);
    expect(session.snapshot()).toEqual(transfer.current);
  });
});
