import { describe, expect, it } from 'vitest';
import {
  TERRAIN_V2_LIMITS,
  type BlankTerrainInput,
  type TerrainCommand,
  type TerrainV2Result,
} from '@hairuibo/shared-types';
import { sampleHeight } from '@hairuibo/world-map-core';
import { WorldMapDocumentSession } from './document-session';

const identity = {
  projectId: '00000000-0000-4000-8000-000000000001',
  worldMapId: '00000000-0000-4000-8000-000000000002',
  documentId: '00000000-0000-4000-8000-000000000003',
};
const sessionId = '00000000-0000-4000-8000-000000000005';
const input: BlankTerrainInput = {
  schemaVersion: '2.0.0',
  identity,
  regionId: '00000000-0000-4000-8000-000000000004',
  coordinates: {
    frame: 'EAST_NORTH_UP',
    unit: 'METER',
    originEast: 0,
    originNorth: 0,
    spacingEast: 1,
    spacingNorth: 1,
  },
  bounds: { minX: 0, minY: 0, maxX: 256, maxY: 256 },
  baseElevation: 0,
};
const command = (elevation: number): TerrainCommand => ({
  schemaVersion: '2.0.0',
  identity,
  kind: 'SET_ELEVATION',
  samples: [{ x: 256, y: 256 }],
  elevation,
});
function value<T>(result: TerrainV2Result<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
function session(): WorldMapDocumentSession {
  return value(WorldMapDocumentSession.create(input, sessionId));
}

describe('V2 memory-only single-document session', () => {
  it('uses one reader for all future projections and exposes no mutation API', () => {
    const s = session(),
      two = s.terrain,
      three = s.terrain;
    expect(two).toBe(three);
    expect(Object.keys(two)).toEqual(['describe', 'readSample']);
    value(s.apply(s.state().token, command(8)));
    expect(sampleHeight(two, 256, 256)).toEqual(sampleHeight(three, 256, 256));
    expect(sampleHeight(two, 256, 256)).toEqual({ status: 'VALID', elevation: 8 });
  });
  it('undo/redo restores exact rounded samples with monotonically increasing revisions', () => {
    const s = session();
    value(s.apply(s.state().token, command(0.1)));
    const first = s.terrain.readSample(256, 256);
    value(s.undo(s.state().token));
    expect(s.terrain.readSample(256, 256)).toEqual({ status: 'VALID', elevation: 0 });
    expect(s.state()).toMatchObject({
      dirty: false,
      undoDepth: 0,
      redoDepth: 1,
      token: { expectedRevision: 2 },
    });
    value(s.redo(s.state().token));
    expect(s.terrain.readSample(256, 256)).toEqual(first);
    expect(s.state()).toMatchObject({
      dirty: true,
      undoDepth: 1,
      redoDepth: 0,
      token: { expectedRevision: 3 },
    });
  });
  it('invalidates redo after divergent content-changing editing', () => {
    const s = session();
    value(s.apply(s.state().token, command(5)));
    value(s.undo(s.state().token));
    value(s.apply(s.state().token, command(7)));
    expect(s.state().redoDepth).toBe(0);
    expect(value(s.redo(s.state().token))).toBeNull();
    expect(s.terrain.readSample(256, 256)).toEqual({ status: 'VALID', elevation: 7 });
  });
  it('keeps revision/stacks for a no-op and clears dirty on a numeric return to baseline', () => {
    const s = session();
    value(s.apply(s.state().token, command(0)));
    expect(s.state().token.expectedRevision).toBe(0);
    value(s.apply(s.state().token, command(5)));
    value(s.apply(s.state().token, command(0)));
    expect(s.state()).toMatchObject({ dirty: false, undoDepth: 2 });
  });
  it('rejects stale/session/project/map/document tokens without any changes', () => {
    const s = session(),
      token = s.state().token;
    value(s.apply(token, command(4)));
    const before = s.state();
    for (const changed of [
      token,
      { ...before.token, sessionId: 'other' },
      { ...before.token, projectId: 'other' },
      { ...before.token, worldMapId: 'other' },
      { ...before.token, documentId: 'other' },
      { ...before.token, schemaVersion: 'wrong' as '2.0.0' },
    ]) {
      expect(s.apply(changed, command(8)).ok).toBe(false);
      expect(s.undo(changed).ok).toBe(false);
      expect(s.redo(changed).ok).toBe(false);
      expect(s.state()).toEqual(before);
    }
  });
  it('keeps independent project drafts and rejects foreign command scope', () => {
    const s = session();
    const otherInput = {
      ...input,
      identity: { ...identity, projectId: '00000000-0000-4000-8000-000000000099' },
    };
    const other = value(
      WorldMapDocumentSession.create(otherInput, '00000000-0000-4000-8000-000000000088'),
    );
    value(s.apply(s.state().token, command(9)));
    expect(other.terrain.readSample(256, 256)).toEqual({ status: 'VALID', elevation: 0 });
    expect(other.apply(other.state().token, command(4)).ok).toBe(false);
    expect(other.state().dirty).toBe(false);
  });
  it('tracks accumulated invalidation independently of content dirty and detaches returned state', () => {
    const s = session();
    value(s.apply(s.state().token, command(2)));
    value(s.undo(s.state().token));
    expect(s.state().dirty).toBe(false);
    expect(s.state().invalidation.ownerTileIds).toEqual(['1,1']);
    expect(s.state().invalidation.renderTileIds).toEqual(['0,0']);
    Object.assign(s.state().invalidation.sampleBounds ?? {}, { minX: -999 });
    expect(s.state().invalidation.sampleBounds?.minX).toBe(256);
  });
  it('undo restores NoData validity exactly', () => {
    const s = value(
      WorldMapDocumentSession.create({ ...input, noData: [{ x: 256, y: 256 }] }, sessionId),
    );
    value(s.apply(s.state().token, command(0)));
    value(s.undo(s.state().token));
    expect(s.terrain.readSample(256, 256).status).toBe('NO_DATA');
    expect(s.state().dirty).toBe(false);
    value(s.redo(s.state().token));
    expect(s.terrain.readSample(256, 256)).toEqual({ status: 'VALID', elevation: 0 });
  });
  it('keeps history and samples unchanged on invalid commands', () => {
    const s = session();
    value(s.apply(s.state().token, command(5)));
    value(s.undo(s.state().token));
    const before = s.state();
    expect(
      s.apply(s.state().token, {
        ...command(5),
        samples: [
          { x: 0, y: 0 },
          { x: 9999, y: 0 },
        ],
      }).ok,
    ).toBe(false);
    expect(s.state()).toEqual(before);
    expect(s.terrain.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 0 });
  });
  it('enforces history allocation bounds before editing', () => {
    const s = session();
    const samples = Array.from({ length: TERRAIN_V2_LIMITS.maxCommandSamples }, (_, i) => ({
      x: i % 128,
      y: Math.floor(i / 128),
    }));
    for (let i = 1; i <= 4; i++) value(s.apply(s.state().token, { ...command(i), samples }));
    const before = s.state();
    expect(s.apply(s.state().token, { ...command(5), samples })).toMatchObject({
      ok: false,
      error: { code: 'HISTORY_LIMIT' },
    });
    expect(s.state()).toEqual(before);
    expect(s.terrain.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 4 });
  });
  it('closes without persistence, rejects subsequent writes, and new sessions start blank', () => {
    const s = session(),
      token = s.state().token;
    value(s.apply(token, command(8)));
    s.dispose();
    expect(s.apply(token, command(4))).toMatchObject({
      ok: false,
      error: { code: 'SESSION_CLOSED' },
    });
    expect(session().terrain.readSample(256, 256)).toEqual({ status: 'VALID', elevation: 0 });
    const reopened = session();
    expect(reopened.apply(token, command(4))).toMatchObject({
      ok: false,
      error: { code: 'SCOPE_MISMATCH' },
    });
    expect(WorldMapDocumentSession.create(input, '').ok).toBe(false);
  });
});
