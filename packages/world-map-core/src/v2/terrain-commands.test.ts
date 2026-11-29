import { describe, expect, it } from 'vitest';
import { applyTerrainCommand, planTerrainCommand } from './terrain-commands';
import { createBlankTerrain } from './terrain-document';
import { blank, command, value } from './fixtures.test-support';

describe('V2 atomic numeric commands and exact patches', () => {
  it('rejects coercible non-string command kinds on valid and NoData samples', () => {
    for (const holes of [[], [{ x: 0, y: 0 }]]) {
      const doc = value(createBlankTerrain(blank({ baseElevation: 10, noData: holes })));
      const before = doc.readSample(0, 0);
      for (const kind of [
        ['SET_ELEVATION'],
        ['OFFSET_ELEVATION'],
        { toString: () => 'SET_ELEVATION' },
      ]) {
        expect(applyTerrainCommand(doc, { ...command(0, 0, 5), kind }, 0).ok).toBe(false);
        expect(doc.readSample(0, 0)).toEqual(before);
        expect(doc.describe().draftRevision).toBe(0);
      }
    }
  });
  it('rejects noncanonical NoData negative zero but reverses canonical NoData patches', () => {
    const doc = value(createBlankTerrain(blank({ baseElevation: 10 })));
    const patch = {
      schemaVersion: '2.0.0',
      identity: blank().identity,
      changes: [
        {
          x: 0,
          y: 0,
          before: { valid: true, elevation: 10 },
          after: { valid: false, elevation: -0 },
        },
      ],
    };
    expect(doc.applyPatch(patch, 0).ok).toBe(false);
    const change = patch.changes[0];
    if (!change) throw new Error('Missing fixture change');
    change.after.elevation = 0;
    const receipt = value(doc.applyPatch(patch, 0));
    expect(doc.readSample(0, 0).status).toBe('NO_DATA');
    value(doc.applyPatch(receipt.patch, 1, 'BACKWARD'));
    expect(doc.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 10 });
  });
  it('sets and applies positive/negative offsets to actual samples', () => {
    const doc = value(createBlankTerrain(blank()));
    value(applyTerrainCommand(doc, command(1, 1, 10), 0));
    value(applyTerrainCommand(doc, command(1, 1, 3, 'OFFSET_ELEVATION'), 1));
    value(applyTerrainCommand(doc, command(1, 1, -7, 'OFFSET_ELEVATION'), 2));
    expect(doc.readSample(1, 1)).toEqual({ status: 'VALID', elevation: 6 });
  });
  it('restores Float32 bits and validity exactly, including signed zero', () => {
    const doc = value(createBlankTerrain(blank({ baseElevation: -0 })));
    const receipt = value(applyTerrainCommand(doc, command(1, 1, 0.1), 0));
    expect(receipt.patch.changes[0]?.after.elevation).toBe(Math.fround(0.1));
    value(doc.applyPatch(receipt.patch, 1, 'BACKWARD'));
    expect(doc.readSample(1, 1)).toEqual({ status: 'VALID', elevation: -0 });
    value(doc.applyPatch(receipt.patch, 2));
    expect(doc.readSample(1, 1)).toEqual({ status: 'VALID', elevation: Math.fround(0.1) });
  });
  it('can explicitly fill NoData and undo it without converting it into zero', () => {
    const doc = value(createBlankTerrain(blank({ noData: [{ x: 1, y: 1 }] })));
    const r = value(applyTerrainCommand(doc, command(1, 1, 0), 0));
    expect(doc.readSample(1, 1)).toEqual({ status: 'VALID', elevation: 0 });
    value(doc.applyPatch(r.patch, 1, 'BACKWARD'));
    expect(doc.readSample(1, 1).status).toBe('NO_DATA');
  });
  it('rejects an offset over NoData after a valid prefix without any mutation', () => {
    const doc = value(createBlankTerrain(blank({ noData: [{ x: 1, y: 1 }] })));
    const before = doc.describe();
    const r = applyTerrainCommand(
      doc,
      {
        ...command(0, 0, 5, 'OFFSET_ELEVATION'),
        samples: [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
      },
      0,
    );
    expect(r).toMatchObject({ ok: false, error: { code: 'NO_DATA' } });
    expect(doc.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 0 });
    expect(doc.describe()).toEqual(before);
  });
  it('reports all owner blocks and render tiles touched by a cross-tile batch', () => {
    const doc = value(
      createBlankTerrain(blank({ bounds: { minX: 0, minY: 0, maxX: 257, maxY: 2 } })),
    );
    const r = value(
      applyTerrainCommand(
        doc,
        {
          ...command(0, 0, 7),
          samples: [
            { x: 255, y: 1 },
            { x: 256, y: 1 },
          ],
        },
        0,
      ),
    );
    expect(r.dirty.ownerTileIds).toEqual(['0,0', '1,0']);
    expect(r.dirty.renderTileIds).toEqual(['0,0', '1,0']);
    expect(r.patch.changes).toHaveLength(2);
  });
  it.each([
    null,
    {},
    { ...command(0, 0, 1), schemaVersion: '9' },
    { ...command(0, 0, 1), kind: 'BRUSH' },
    command(0, 0, NaN),
    command(0, 0, 1e39),
    { ...command(0, 0, 1), samples: [] },
    {
      ...command(0, 0, 1),
      samples: [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ],
    },
    {
      ...command(0, 0, 1),
      samples: [
        { x: 0, y: 0 },
        { x: 9, y: 9 },
      ],
    },
    command(0.5, 0, 1),
    {
      ...command(0, 0, 1),
      identity: { ...blank().identity, projectId: '00000000-0000-4000-8000-000000000009' },
    },
    { ...command(0, 0, 1), samples: Array.from({ length: 16385 }, () => ({ x: 0, y: 0 })) },
  ])('rejects malformed/outside/oversized commands atomically (%#)', (input) => {
    const doc = value(createBlankTerrain(blank()));
    expect(applyTerrainCommand(doc, input, 0).ok).toBe(false);
    expect(doc.describe().draftRevision).toBe(0);
    expect(doc.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 0 });
  });
  it('rejects Float32 overflow, stale revisions and inconsistent before-values', () => {
    const doc = value(createBlankTerrain(blank({ baseElevation: 3e38 })));
    expect(applyTerrainCommand(doc, command(0, 0, 3e38, 'OFFSET_ELEVATION'), 0).ok).toBe(false);
    const patch = value(planTerrainCommand(doc, command(1, 1, 2)));
    expect(doc.applyPatch(patch, 1).ok).toBe(false);
    value(doc.applyPatch(patch, 0));
    expect(doc.applyPatch(patch, 1)).toMatchObject({
      ok: false,
      error: { code: 'REVISION_CONFLICT' },
    });
  });
  it('rejects forged patches after a valid prefix and deep-freezes issued patches', () => {
    const doc = value(createBlankTerrain(blank()));
    const patch = value(planTerrainCommand(doc, command(0, 0, 8)));
    const first = patch.changes[0];
    expect(Object.isFrozen(first?.after)).toBe(true);
    expect(
      doc.applyPatch(
        {
          ...patch,
          changes: [
            first,
            {
              x: 1,
              y: 1,
              before: { valid: true, elevation: 0 },
              after: { valid: true, elevation: NaN },
            },
          ],
        },
        0,
      ).ok,
    ).toBe(false);
    expect(doc.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 0 });
    expect(doc.applyPatch({ ...patch, changes: [first, first] }, 0).ok).toBe(false);
  });
  it('does not change revision or dirty bounds for a no-op', () => {
    const doc = value(createBlankTerrain(blank()));
    const r = value(applyTerrainCommand(doc, command(0, 0, 0), 0));
    expect(r.draftRevision).toBe(0);
    expect(r.patch.changes).toEqual([]);
    expect(r.dirty.sampleBounds).toBeNull();
  });
});
