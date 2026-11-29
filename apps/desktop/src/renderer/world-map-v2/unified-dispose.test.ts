import { expect, it } from 'vitest';
import { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import {
  blank,
  command,
  identity,
  value,
} from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { createAsyncPageTestStore } from '../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import { UnifiedWorldSession } from './unified-world-session';

it('disposal revokes a command waiting for an unloaded owner without changing saved draft pages', async () => {
  const store = createAsyncPageTestStore(),
    load = store.load.bind(store);
  const scope = { ...identity, sessionEpoch: crypto.randomUUID() };
  const document = value(await AsyncPagedTerrain.create(blank(), scope, store));
  let began = (): void => {},
    release = (): void => {};
  const waiting = new Promise<void>((resolve) => {
    began = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  store.load = async (...args) => {
    began();
    await gate;
    return load(...args);
  };
  const session = new UnifiedWorldSession(document, {
    connect: async () => true,
    request: async () => null,
  });
  const operation = session.apply(session.token(), command(0, 0, 17));
  await waiting;
  session.dispose();
  release();
  await expect(operation).rejects.toThrow('CLOSED');
  expect(session.state().closed).toBe(true);
  expect(session.state().residentPages).toBe(0);
  store.load = load;
  const reopened = value(await AsyncPagedTerrain.open(scope, store));
  await reopened.ensureSamples([{ x: 0, y: 0 }]);
  expect(reopened.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 0 });
  expect(reopened.describe().draftRevision).toBe(0);
});
