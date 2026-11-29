import { expect, it } from 'vitest';
import { AsyncPagedTerrain, defaultLayers, makeSceneObject } from '@hairuibo/world-map-core';
import {
  blank,
  identity,
  value,
} from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { createAsyncPageTestStore } from '../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import { UnifiedWorldSession } from './unified-world-session';
import { expandWorld } from './unified-operations';
import { encodeUnifiedRecovery } from './unified-metadata';

it('unified expansion retains semantic identities through publication, shrink undo and recovery', async () => {
  const scope = { ...identity, sessionEpoch: crypto.randomUUID() },
    store = createAsyncPageTestStore();
  const layers = defaultLayers(Array.from({ length: 7 }, () => crypto.randomUUID()));
  const scene = {
    ...layers,
    objects: [
      makeSceneObject(
        crypto.randomUUID(),
        layers.layers.find((l) => l.category === 'BUILDINGS')!.id,
        'BUILDING',
        { east: 1, north: 1 },
      ),
    ],
  };
  const doc = value(
    await AsyncPagedTerrain.create(blank(), scope, store, {
      initialExtension: await encodeUnifiedRecovery({
        version: 1,
        sessionId: crypto.randomUUID(),
        savedRevision: 0,
        scene,
      }),
    }),
  );
  const host = { connect: async () => true, request: async () => null };
  const session = new UnifiedWorldSession(doc, host, { scene });
  value(
    await expandWorld(session, session.token(), { minX: -256, minY: -256, maxX: 512, maxY: 256 }),
  );
  expect(session.scene()).toEqual(scene);
  value(await session.history(true));
  expect(session.scene()).toEqual(scene);
  value(await session.history(false));
  expect(session.scene()).toEqual(scene);
  await session.flush();
  doc.close(true);
  const reopened = await UnifiedWorldSession.recover(
    value(await AsyncPagedTerrain.open(scope, store)),
    host,
  );
  expect(reopened.scene()).toEqual(scene);
});
