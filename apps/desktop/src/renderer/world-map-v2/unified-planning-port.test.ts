import { expect, it, vi } from 'vitest';
import { AsyncPagedTerrain, emptyScene } from '@hairuibo/world-map-core';
import {
  blank,
  identity,
  value,
} from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { createAsyncPageTestStore } from '../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import { UnifiedWorldSession } from './unified-world-session';
import { UnifiedPlanningPort } from './unified-planning-port';

async function fixture() {
  const store = createAsyncPageTestStore();
  const doc = value(
    await AsyncPagedTerrain.create(
      blank(),
      { ...identity, sessionEpoch: crypto.randomUUID() },
      store,
    ),
  );
  const session = new UnifiedWorldSession(doc, {
    connect: async () => true,
    request: async () => null,
  });
  return { store, session };
}
it('reports an asynchronous publication failure immediately and retains the authoritative document', async () => {
  const { store, session } = await fixture(),
    changed = vi.fn(),
    failed = vi.fn();
  const port = new UnifiedPlanningPort(session, changed, failed);
  await port.prepare();
  const before = await session.snapshot();
  store.commit = async () => {
    throw new Error('DISK_QUOTA');
  };
  const queued = port.restore(session.token(), { ...port.snapshot(), scene: emptyScene() });
  expect(queued.ok).toBe(true);
  await expect(port.wait()).rejects.toThrow('DISK_QUOTA');
  expect(failed).toHaveBeenCalledWith(expect.stringContaining('DISK_QUOTA'));
  expect(changed).not.toHaveBeenCalled();
  expect(await session.snapshot()).toEqual(before);
  expect(session.token().expectedRevision).toBe(0);
});
it('cancels pending authoritative preparation without accepting a stale preview', async () => {
  const { store, session } = await fixture(),
    load = store.load.bind(store);
  let release = () => {},
    began = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    began = resolve;
  });
  store.load = async (...args) => {
    began();
    await gate;
    return load(...args);
  };
  const port = new UnifiedPlanningPort(session, () => {}),
    pending = port.prepare();
  await started;
  port.cancel();
  release();
  await expect(pending).rejects.toThrow('STALE');
  expect(() => port.snapshot()).toThrow('PENDING');
  expect(session.token().expectedRevision).toBe(0);
  store.load = load;
  await port.prepare();
  expect(port.snapshot().terrain.identity).toEqual(identity);
});
