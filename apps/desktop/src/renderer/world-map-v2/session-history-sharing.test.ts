import { describe, it, expect } from 'vitest';
import { createFixture } from './fixtures';
import { TerrainSourcingController } from './terrain-sourcing';
import { SceneEditor } from './scene-editor';
import { historyCost, shareHistorySnapshot } from './session-history';
describe('bounded exact immutable snapshot history sharing', () => {
  it('counts identical sample bytes once and distinguishes changed terrain', () => {
    const a = createFixture('flat').snapshot(),
      b = shareHistorySnapshot(structuredClone(a), a),
      c = { ...b, samples: new Uint8Array(b.samples) };
    c.samples[0] = 1;
    expect(b.samples).toBe(a.samples);
    expect(shareHistorySnapshot(c, b).samples).not.toBe(b.samples);
    expect(historyCost([{ before: a, after: b }]).bytes).toBeLessThan(
      historyCost([{ before: a, after: c }]).bytes,
    );
  });
  it('allows independent semantic edits on three full terrain tiles without duplicating mutable truth or losing undo', () => {
    const s = createFixture('flat'),
      source = new TerrainSourcingController(s, () => {});
    expect(
      source.generate({ minX: 0, minY: 0, maxX: 768, maxY: 768 }, 'history-test', 2, 70).ok,
    ).toBe(true);
    const editor = new SceneEditor(s, () => {});
    expect(editor.initialize().ok).toBe(true);
    const before = s.snapshot();
    for (let i = 0; i < 8; i++)
      expect(editor.create('TREE', { east: 200 + i * 5, north: 250 }, 'NONE', 0, 1).ok).toBe(true);
    const after = s.snapshot();
    after.samples.fill(0); // External snapshots cannot corrupt internally shared history.
    for (let i = 0; i < 8; i++) expect(s.undo(s.state().token).ok).toBe(true);
    expect(s.snapshot()).toEqual(before);
    for (let i = 0; i < 8; i++) expect(s.redo(s.state().token).ok).toBe(true);
    expect(s.snapshot().scene?.objects).toHaveLength(8);
    expect(s.snapshot().samples).toEqual(before.samples);
  }, 60000);
});
