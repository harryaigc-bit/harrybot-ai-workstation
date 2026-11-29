import { describe, it, expect, vi } from 'vitest';
import { WorldMapStorageRouter, type WorldMapRevisionBackend } from './storage-router';
import { createFixture } from '../../renderer/world-map-v2/fixtures';
describe('V2 Main sender capability routing', () => {
  function setup() {
    const s = createFixture('flat'),
      router = new WorldMapStorageRouter(),
      t = s.state().token;
    const backend: WorldMapRevisionBackend = {
      save: vi.fn(() => {
        throw new Error('unused');
      }),
      load: vi.fn(() => s.snapshot()),
      list: vi.fn(() => []),
    };
    const authority = { ...t, writable: true, active: () => true };
    const revoke = router.grant(7, authority, backend);
    const sender = { id: 7, mainFrame: true, trustedOrigin: true };
    return { s, router, t, backend, authority, revoke, sender };
  }
  it('routes only authorized Main grants and never accepts caller filesystem paths', () => {
    const { router, t, backend, sender } = setup();
    expect(router.dispatch(sender, { kind: 'LIST', sessionEpoch: t.sessionEpoch })).toEqual([]);
    expect(backend.list).toHaveBeenCalledOnce();
    for (const path of ['../../project.db', 'C:/real/project.db', '\\\\server\\share'])
      expect(() =>
        router.dispatch(sender, { kind: 'LOAD', sessionEpoch: t.sessionEpoch, path }),
      ).toThrow('INVALID_REQUEST_FIELDS');
    expect(backend.load).not.toHaveBeenCalled();
  });
  it('rejects wrong sender/subframe/origin/epoch, revoked and replaced grants', () => {
    const { router, t, backend, authority, revoke, sender } = setup(),
      input = { kind: 'LIST', sessionEpoch: t.sessionEpoch };
    for (const wrong of [
      { ...sender, id: 8 },
      { ...sender, mainFrame: false },
      { ...sender, trustedOrigin: false },
    ])
      expect(() => router.dispatch(wrong, input)).toThrow('SENDER_REVOKED');
    expect(() => router.dispatch(sender, { ...input, sessionEpoch: 'stale' })).toThrow(
      'STALE_EPOCH',
    );
    router.grant(7, { ...authority, sessionEpoch: crypto.randomUUID() }, backend);
    revoke();
    expect(() => router.dispatch(sender, input)).toThrow('STALE_EPOCH');
    router.revoke(7);
    expect(() => router.dispatch(sender, input)).toThrow('SENDER_REVOKED');
  });
  it('rejects forged capability payload and invalid operations before backend calls', () => {
    const { router, t, sender, backend } = setup();
    for (const input of [
      null,
      { kind: 'EXEC', sessionEpoch: t.sessionEpoch },
      { kind: 'LOAD', sessionEpoch: t.sessionEpoch, revision: -1 },
      { kind: 'LIST', sessionEpoch: t.sessionEpoch, authority: { writable: true } },
    ])
      expect(() => router.dispatch(sender, input)).toThrow();
    expect(backend.list).not.toHaveBeenCalled();
  });
});
