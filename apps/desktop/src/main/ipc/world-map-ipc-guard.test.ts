/**
 * World Map IPC guard tests (M08-B16)
 *
 * Pure: request shape validation, the project boundary and error serialization.
 */

import { describe, it, expect } from 'vitest';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import { WORLD_MAP_CHANNELS } from '@hairuibo/ipc-contracts';
import {
  requireActiveProjectRequest,
  requireRequestObject,
  serializeWorldMapError,
  toWorldMapIpcError,
  validateWorldMapRequestShape,
} from './world-map-ipc-guard';

const ACTIVE = { projectId: 'proj-1', sessionId: 's-1' };

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError');
}

describe('requireRequestObject', () => {
  it('accepts plain objects only', () => {
    expect(requireRequestObject({ a: 1 }, 'c')).toEqual({ a: 1 });
    for (const bad of [null, undefined, 5, 'x', [], true]) {
      expect(codeOf(() => requireRequestObject(bad, 'c'))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID,
      );
    }
  });
});

describe('requireActiveProjectRequest (the project boundary)', () => {
  const channel = WORLD_MAP_CHANNELS.WORLD_MAP_LIST;

  it('passes a request for the active project', () => {
    expect(requireActiveProjectRequest({ projectId: 'proj-1' }, channel, ACTIVE)).toEqual({
      projectId: 'proj-1',
    });
  });

  it('rejects when no project is open', () => {
    expect(codeOf(() => requireActiveProjectRequest({ projectId: 'proj-1' }, channel, null))).toBe(
      WORLD_MAP_ERROR_CODES.WORLD_MAP_NO_ACTIVE_PROJECT,
    );
  });

  it('rejects a request for another project (cross-project)', () => {
    expect(
      codeOf(() => requireActiveProjectRequest({ projectId: 'proj-2' }, channel, ACTIVE)),
    ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE);
  });

  it('rejects missing / empty / non-string project ids and non-objects', () => {
    for (const bad of [
      {},
      { projectId: '' },
      { projectId: '  ' },
      { projectId: 5 },
      { projectId: null },
    ]) {
      expect(codeOf(() => requireActiveProjectRequest(bad, channel, ACTIVE))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID,
      );
    }
    expect(codeOf(() => requireActiveProjectRequest('proj-1', channel, ACTIVE))).toBe(
      WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID,
    );
  });

  it('checks the request shape before the project (a malformed request never reveals the active project)', () => {
    const err = (() => {
      try {
        requireActiveProjectRequest({ projectId: 'someone-else' }, channel, ACTIVE);
      } catch (e) {
        return e as HairuiboError;
      }
      return null;
    })();
    expect(err?.code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE);
  });
});

describe('validateWorldMapRequestShape', () => {
  const ok = (channel: string, record: Record<string, unknown>) =>
    expect(() => validateWorldMapRequestShape(channel, record)).not.toThrow();
  const bad = (channel: string, record: Record<string, unknown>) =>
    expect(codeOf(() => validateWorldMapRequestShape(channel, record))).toBe(
      WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID,
    );

  it('map-scoped channels need a worldMapId', () => {
    for (const channel of [
      WORLD_MAP_CHANNELS.WORLD_MAP_GET,
      WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_LIST,
      WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_LIST,
      WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_REGIONS,
      WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_STATE,
      WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_UNDO,
      WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_REDO,
      WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_RESET,
      WORLD_MAP_CHANNELS.WORLD_MAP_EXPORT,
    ]) {
      ok(channel, { projectId: 'p', worldMapId: 'm' });
      bad(channel, { projectId: 'p' });
      bad(channel, { projectId: 'p', worldMapId: '' });
      bad(channel, { projectId: 'p', worldMapId: 7 });
    }
  });

  it('list / table / search need nothing beyond the project', () => {
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'p' });
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_TABLE, { projectId: 'p' });
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_SEARCH, { projectId: 'p', query: 'x' });
  });

  it('route-get needs a routeId; create needs a name', () => {
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_GET, { projectId: 'p', routeId: 'r' });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_GET, { projectId: 'p' });
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_CREATE, { projectId: 'p', name: 'Realm' });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_CREATE, { projectId: 'p', name: ' ' });
  });

  it('transport channels validate mode and speed type', () => {
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_SET, {
      projectId: 'p',
      transportMode: 'WALK',
      speedMetersPerSecond: 2,
    });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_SET, {
      projectId: 'p',
      transportMode: 'WALK',
      speedMetersPerSecond: '2',
    });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_SET, { projectId: 'p', speedMetersPerSecond: 2 });
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_RESET, { projectId: 'p', transportMode: 'CAR' });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_RESET, {
      projectId: 'p',
      transportMode: 'TELEPORT',
    });
  });

  it('edit-apply needs a known edit kind', () => {
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_APPLY, {
      projectId: 'p',
      worldMapId: 'm',
      edit: { kind: 'PLACE_DELETE', placeId: 'x' },
    });
    for (const edit of [
      undefined,
      null,
      'PLACE_DELETE',
      {},
      { kind: 'DROP_TABLE' },
      { kind: 5 },
      [],
    ]) {
      bad(WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_APPLY, { projectId: 'p', worldMapId: 'm', edit });
    }
  });

  it('import channels validate package text, staging ids and decisions', () => {
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_STAGE, { projectId: 'p', packageJson: '{}' });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_STAGE, { projectId: 'p', packageJson: { a: 1 } });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_STAGE, { projectId: 'p' });
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_CANCEL, { projectId: 'p', stagingId: 's' });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_CANCEL, { projectId: 'p' });
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_CONFIRM_OVERWRITE, { projectId: 'p', stagingId: 's' });
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_COMMIT, {
      projectId: 'p',
      stagingId: 's',
      decision: { action: 'CANCEL' },
    });
    for (const decision of [undefined, {}, { action: 'MERGE' }, { action: 1 }, 'CANCEL']) {
      bad(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_COMMIT, { projectId: 'p', stagingId: 's', decision });
    }
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_COMMIT, {
      projectId: 'p',
      decision: { action: 'CANCEL' },
    });
  });

  it('CR-08 L3: backup-save needs the package as non-empty text', () => {
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_BACKUP_SAVE, { projectId: 'p', packageJson: '{}' });
    for (const packageJson of [undefined, '', 5, null, { a: 1 }, ['{}']]) {
      bad(WORLD_MAP_CHANNELS.WORLD_MAP_BACKUP_SAVE, { projectId: 'p', packageJson });
    }
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_BACKUP_SAVE, { projectId: 'p' });
  });

  it('copy channels validate their ids and target', () => {
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_TO_GLOBAL, { projectId: 'p', placeId: 'pl' });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_TO_GLOBAL, { projectId: 'p' });
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_FROM_GLOBAL, {
      projectId: 'p',
      worldMapId: 'm',
      templateId: 't',
      target: { kind: 'NEW_PLACE' },
    });
    ok(WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_FROM_GLOBAL, {
      projectId: 'p',
      worldMapId: 'm',
      templateId: 't',
      target: { kind: 'EXISTING_PLACE', placeId: 'x' },
    });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_FROM_GLOBAL, {
      projectId: 'p',
      worldMapId: 'm',
      templateId: 't',
      target: { kind: 'EXISTING_PLACE' },
    });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_FROM_GLOBAL, {
      projectId: 'p',
      worldMapId: 'm',
      templateId: 't',
      target: { kind: 'SOMEWHERE' },
    });
    bad(WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_FROM_GLOBAL, {
      projectId: 'p',
      worldMapId: 'm',
      target: { kind: 'NEW_PLACE' },
    });
  });
});

describe('serializeWorldMapError', () => {
  it('keeps code, message and context of domain errors', () => {
    const e = new HairuiboError(WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND, 'nope', { id: 'x' });
    expect(serializeWorldMapError(e)).toEqual({
      code: WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND,
      message: '地点不存在',
      context: { id: 'x' },
    });
  });

  it('maps other errors to UNKNOWN_ERROR with a generic Chinese message (no raw text, no stack)', () => {
    const generic = { code: 'UNKNOWN_ERROR', message: '操作失败，请稍后重试' };
    expect(serializeWorldMapError(new Error('boom'))).toEqual(generic);
    expect(serializeWorldMapError('text')).toEqual(generic);
    expect(serializeWorldMapError(null)).toEqual(generic);
    expect(JSON.stringify(serializeWorldMapError(new Error('boom')))).not.toMatch(/boom|at /);
  });
});

describe('WorldMapIpcError', () => {
  it('carries the typed error as JSON in its message and as own properties', () => {
    const e = toWorldMapIpcError(
      new HairuiboError(WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND, 'nope', { id: 'x' }),
    );
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBe(WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND);
    expect(e.context).toEqual({ id: 'x' });
    expect(JSON.parse(e.message)).toEqual({
      code: WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND,
      message: '地点不存在',
      context: { id: 'x' },
    });
    // what the Renderer receives after Electron stringifies it
    expect(String(e)).toContain(e.message);
  });

  it('survives a circular context by keeping the code and message', () => {
    const context: Record<string, unknown> = {};
    context['self'] = context;
    const e = toWorldMapIpcError(
      new HairuiboError(WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND, 'nope', context),
    );
    expect(JSON.parse(e.message)).toEqual({
      code: WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND,
      message: '地点不存在',
    });
  });

  it('wraps non-Error throwables too', () => {
    expect(JSON.parse(toWorldMapIpcError('text').message)).toEqual({
      code: 'UNKNOWN_ERROR',
      message: '操作失败，请稍后重试',
    });
  });
});
