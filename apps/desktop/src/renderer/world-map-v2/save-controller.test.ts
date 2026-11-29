import { describe, it, expect, vi } from 'vitest';
import type { WorldMapSaveAck, WorldMapSaveRequest } from '@hairuibo/shared-types';
import { createFixture } from './fixtures';
import { TerrainEditController } from './edit-controller';
import { WorldMapDocumentSession } from './document-session';
import { WorldMapSaveController, type WorldMapPersistenceTransport } from './save-controller';
import {
  WorldMapExitGuard,
  bindGuardedClose,
  type ExitReason,
  type ExitDecision,
} from './exit-guard';
const point = { east: 0, north: 0 };
const ack = (r: WorldMapSaveRequest, revision = 1): WorldMapSaveAck => ({
  operationId: r.operationId,
  revision,
  contentHash: 'a'.repeat(64),
});
function setup() {
  const session = createFixture('flat');
  const edit = new TerrainEditController(session, () => {});
  const transport: WorldMapPersistenceTransport = {
    save: async (r) => ack(r),
    load: async () => session.snapshot(),
    list: async () => [],
  };
  const save = new WorldMapSaveController(session, transport);
  return { session, edit, transport, save };
}
describe('manual Save, content baseline and immutable snapshot restoration', () => {
  it.each([-1, 0, NaN, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid reopened revision %s',
    (revision) => {
      expect(
        WorldMapDocumentSession.reopen(setup().session.snapshot(), crypto.randomUUID(), revision)
          .ok,
      ).toBe(false);
    },
  );
  it('does not auto-save and clears dirty after ack, undo to saved content clears dirty', async () => {
    const { session, edit, transport, save } = setup(),
      spy = vi.spyOn(transport, 'save');
    expect(save.state().needsSave).toBe(true);
    edit.numeric(point, 2);
    expect(spy).not.toHaveBeenCalled();
    expect(session.state().dirty).toBe(true);
    expect(await save.save()).toBe(true);
    expect(session.state().dirty).toBe(false);
    edit.numeric(point, 5);
    edit.history(true);
    expect(session.state().dirty).toBe(false);
    edit.history(true);
    expect(session.state().dirty).toBe(true);
    edit.history(false);
    expect(session.state().dirty).toBe(false);
  });
  it('save revision N acknowledgement never clears N+1 edits', async () => {
    const { session, edit, transport, save } = setup();
    let finish: ((ack: WorldMapSaveAck) => void) | undefined,
      request: WorldMapSaveRequest | undefined;
    transport.save = (r) => {
      request = r;
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    edit.numeric(point, 2);
    const first = save.save();
    expect(save.save()).toBe(first);
    edit.numeric(point, 3);
    if (request) finish?.(ack(request));
    expect(await first).toBe(true);
    expect(session.state().dirty).toBe(true);
    expect(session.terrain.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 3 });
    edit.history(true);
    expect(session.state().dirty).toBe(false);
  });
  it('lost acknowledgment retries same operation ID/payload and retains later draft', async () => {
    const { edit, transport, save, session } = setup(),
      requests: WorldMapSaveRequest[] = [];
    let lost = true;
    transport.save = async (r) => {
      requests.push(r);
      if (lost) {
        lost = false;
        throw new Error('ack lost');
      }
      return ack(r);
    };
    edit.numeric(point, 6);
    expect(await save.save()).toBe(false);
    edit.numeric(point, 7);
    expect(await save.save()).toBe(true);
    expect(requests[0]).toEqual(requests[1]);
    expect(session.state().dirty).toBe(true);
    expect(session.terrain.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 7 });
  });
  it('rejects malformed acknowledgments and late closed-session responses', async () => {
    const { save, transport, session } = setup();
    transport.save = async (r) => ({ ...ack(r), operationId: 'other' });
    expect(await save.save()).toBe(false);
    expect(save.state().needsSave).toBe(true);
    transport.save = async (r) => {
      session.dispose();
      return ack(r);
    };
    expect(await save.save()).toBe(false);
  });
  it('reopens exact content as clean with a fresh epoch, restores old content as one undoable draft', async () => {
    const { session, edit, transport, save } = setup();
    edit.numeric(point, 0.1);
    await save.save();
    const old = session.snapshot();
    edit.numeric(point, 8);
    const reopened = WorldMapDocumentSession.reopen(old, crypto.randomUUID(), 1);
    expect(reopened.ok).toBe(true);
    if (reopened.ok) {
      expect(reopened.value.state().dirty).toBe(false);
      expect(reopened.value.state().token.sessionEpoch).not.toBe(
        session.state().token.sessionEpoch,
      );
      expect(reopened.value.snapshot()).toEqual(old);
    }
    transport.load = async () => structuredClone(old);
    const depth = session.state().undoDepth;
    expect(await save.restore(1)).toBe(true);
    expect(session.state().undoDepth).toBe(depth + 1);
    expect(session.state().dirty).toBe(false);
    edit.history(true);
    expect(session.terrain.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 8 });
    edit.history(false);
    expect(session.snapshot()).toEqual(old);
  });
  it('rejects stale history loading, foreign scope and corrupted restore without partial edits', async () => {
    const { session, edit, transport, save } = setup();
    let resolve: ((s: ReturnType<typeof session.snapshot>) => void) | undefined;
    transport.load = () =>
      new Promise((done) => {
        resolve = done;
      });
    const pending = save.restore(1);
    edit.numeric(point, 4);
    resolve?.(session.snapshot());
    expect(await pending).toBe(false);
    const before = session.snapshot(),
      foreign = structuredClone(before);
    Object.assign(foreign.terrain.identity, { projectId: '00000000-0000-4000-8000-000000000099' });
    expect(session.restore(session.state().token, foreign).ok).toBe(false);
    const corrupt = structuredClone(before);
    corrupt.samples[4] = 255;
    expect(session.restore(session.state().token, corrupt).ok).toBe(false);
    expect(session.snapshot()).toEqual(before);
  });
});
describe('unsaved lifecycle and host close adapter', () => {
  it('consumes one close permit when another host listener prevents destruction', async () => {
    const { save, edit } = setup();
    let handler: ((event: { preventDefault: () => void }) => void) | undefined;
    const decide = vi.fn(async () => 'DISCARD' as const);
    const host = {
      onClose: (fn: typeof handler) => {
        handler = fn;
        return () => {};
      },
      close: () => {
        handler?.({
          preventDefault: () => {
            throw new Error('permit missing');
          },
        }); /* another host listener keeps window open */
      },
    };
    bindGuardedClose(host, new WorldMapExitGuard(save, decide));
    handler?.({ preventDefault: () => {} });
    for (let i = 0; i < 8; i++) await Promise.resolve();
    edit.numeric(point, 9);
    handler?.({ preventDefault: () => {} });
    for (let i = 0; i < 8; i++) await Promise.resolve();
    expect(decide).toHaveBeenCalledTimes(2);
  });
  it('does not bypass exit protection after undo-to-baseline during a pending Save', async () => {
    const { save, edit, transport, session } = setup();
    edit.numeric(point, 1);
    await save.save();
    let finish: ((ack: WorldMapSaveAck) => void) | undefined,
      request: WorldMapSaveRequest | undefined;
    transport.save = (r) => {
      request = r;
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    edit.numeric(point, 2);
    const saving = save.save();
    edit.history(true);
    expect(session.state().dirty).toBe(false);
    const decide = vi.fn(async () => 'CANCEL' as const),
      guard = new WorldMapExitGuard(save, decide);
    expect(await guard.request('WINDOW_CLOSE')).toBe(false);
    expect(decide).toHaveBeenCalledOnce();
    if (request) finish?.(ack(request, 2));
    await saving;
    expect(session.state().dirty).toBe(true);
  });
  it('requires a decision for lost-ack pending retry even after undo-to-saved content', async () => {
    const { save, edit, transport, session } = setup();
    edit.numeric(point, 1);
    await save.save();
    transport.save = async () => {
      throw new Error('ack lost');
    };
    edit.numeric(point, 2);
    await save.save();
    edit.history(true);
    expect(session.state().dirty).toBe(false);
    const guard = new WorldMapExitGuard(save, async () => 'SAVE');
    expect(await guard.request('APP_QUIT')).toBe(false);
  });
  it.each([
    'MAP_SWITCH',
    'PROJECT_SWITCH',
    'ROUTE_CHANGE',
    'PROJECT_CLOSE',
    'WINDOW_CLOSE',
    'APP_QUIT',
  ] as ExitReason[])(
    'supports Save/Discard/Cancel for %s without prematurely destroying session',
    async (reason) => {
      const { session, save, edit } = setup();
      edit.numeric(point, 3);
      let decision: ExitDecision = 'CANCEL';
      const guard = new WorldMapExitGuard(save, async () => decision);
      expect(await guard.request(reason)).toBe(false);
      expect(session.state().closed).toBe(false);
      decision = 'DISCARD';
      expect(await guard.request(reason)).toBe(true);
      expect(session.state().dirty).toBe(true);
      decision = 'SAVE';
      expect(await guard.request(reason)).toBe(true);
      expect(session.state().dirty).toBe(false);
    },
  );
  it('failed save prevents exit and coalesces duplicate requests', async () => {
    const { save, transport, session } = setup();
    transport.save = async () => {
      throw new Error('disk failed');
    };
    const decide = vi.fn(async () => 'SAVE' as const);
    const g = new WorldMapExitGuard(save, decide);
    const a = g.request('APP_QUIT'),
      b = g.request('WINDOW_CLOSE');
    expect(a).toBe(b);
    expect(await a).toBe(false);
    expect(decide).toHaveBeenCalledTimes(1);
    expect(session.state().closed).toBe(false);
  });
  it('does not close when editing continues during Save', async () => {
    const { edit, transport, save } = setup();
    transport.save = async (r) => {
      edit.numeric(point, 5);
      return ack(r);
    };
    const guard = new WorldMapExitGuard(save, async () => 'SAVE');
    expect(await guard.request('PROJECT_CLOSE')).toBe(false);
  });
  it('binds once, allows one reentrant host close and detaches without recursive dialogs', async () => {
    const { save } = setup();
    let handler: ((event: { preventDefault: () => void }) => void) | undefined,
      closes = 0;
    const detach = vi.fn(),
      decide = vi.fn(async () => 'DISCARD' as const),
      host = {
        onClose: (fn: typeof handler) => {
          handler = fn;
          return detach;
        },
        close: () => {
          closes++;
          handler?.({
            preventDefault: () => {
              throw new Error('recursive close');
            },
          });
        },
      };
    const remove = bindGuardedClose(host, new WorldMapExitGuard(save, decide));
    const preventDefault = vi.fn();
    handler?.({ preventDefault });
    handler?.({ preventDefault });
    for (let i = 0; i < 8; i++) await Promise.resolve();
    expect(closes).toBe(1);
    expect(decide).toHaveBeenCalledTimes(1);
    remove();
    expect(detach).toHaveBeenCalledOnce();
  });
});
