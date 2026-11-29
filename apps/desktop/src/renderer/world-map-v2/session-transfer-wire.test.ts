import { describe, expect, it } from 'vitest';
import { createFixture } from './fixtures';
import { validateWorldSessionTransfer } from './session-transfer';

function transfer() {
  const session = createFixture('flat');
  const result = session.exportTransfer(session.state().token);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
function patch() {
  return {
    schemaVersion: '2.0.0',
    identity: transfer().current.terrain.identity,
    changes: [
      { x: 0, y: 0, before: { valid: true, elevation: 0 }, after: { valid: true, elevation: 1 } },
    ],
  };
}

describe('checkpoint transfer wire validation', () => {
  it.each([null, 1, {}, { undo: null }, { ...transfer(), redo: {} }])(
    'returns a contract failure for malformed transfer %#',
    (input) => {
      expect(() => validateWorldSessionTransfer(input as never)).not.toThrow();
      expect(validateWorldSessionTransfer(input as never).ok).toBe(false);
    },
  );
  it.each([
    { ...patch(), schemaVersion: '9' },
    { ...patch(), identity: null },
    { ...patch(), changes: null },
    { ...patch(), changes: [null] },
    { ...patch(), changes: [{ ...patch().changes[0], x: 0.5 }] },
    { ...patch(), changes: [{ ...patch().changes[0], x: 1_000_001 }] },
    { ...patch(), changes: [{ ...patch().changes[0], before: { valid: 1, elevation: 0 } }] },
    { ...patch(), changes: [{ ...patch().changes[0], after: { valid: true, elevation: NaN } }] },
    { ...patch(), changes: [{ ...patch().changes[0], after: { valid: true, elevation: 0.1 } }] },
    { ...patch(), changes: [{ ...patch().changes[0], after: { valid: false, elevation: 1 } }] },
    { ...patch(), changes: [...patch().changes, ...patch().changes] },
    { before: transfer().current, after: null },
  ])('rejects malformed history entries without throwing', (entry) => {
    const input = { ...transfer(), undo: [entry] };
    expect(() => validateWorldSessionTransfer(input as never)).not.toThrow();
    expect(validateWorldSessionTransfer(input as never).ok).toBe(false);
  });
  it.each([
    null,
    {},
    { sampleBounds: null, cellBounds: null, ownerTileIds: null, renderTileIds: [] },
    { sampleBounds: null, cellBounds: null, ownerTileIds: ['../secret'], renderTileIds: [] },
    { sampleBounds: null, cellBounds: null, ownerTileIds: ['0,0', '0,0'], renderTileIds: [] },
    {
      sampleBounds: { minX: 1, minY: 0, maxX: 0, maxY: 1 },
      cellBounds: null,
      ownerTileIds: [],
      renderTileIds: [],
    },
  ])('rejects malformed invalidation metadata', (invalidation) => {
    expect(validateWorldSessionTransfer({ ...transfer(), invalidation }).ok).toBe(false);
  });
  it('rejects an unresolved Save instead of silently omitting its journal', () => {
    expect(validateWorldSessionTransfer({ ...transfer(), pendingSave: {} }).ok).toBe(false);
  });
  it('keeps detached shared sample buffers and exact negative zero samples', () => {
    const input = transfer();
    const shared = input.current;
    new DataView(shared.samples.buffer).setFloat32(0, -0, true);
    const result = validateWorldSessionTransfer({
      ...input,
      undo: [{ before: shared, after: shared }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const entry = result.value.undo[0];
    if (!entry || 'changes' in entry) throw new Error('Expected structural history');
    expect(entry.before.samples).toBe(entry.after.samples);
    expect(entry.before.samples).toBe(result.value.current.samples);
    expect(entry.before.samples).not.toBe(shared.samples);
    expect(Object.is(new DataView(entry.before.samples.buffer).getFloat32(0, true), -0)).toBe(true);
  });
});
