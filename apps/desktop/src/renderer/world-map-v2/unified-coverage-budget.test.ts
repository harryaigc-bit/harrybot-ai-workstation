import { expect, it } from 'vitest';
import { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import { OrthographicCamera } from 'three';
import {
  blank,
  identity,
  value,
} from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { createAsyncPageTestStore } from '../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import { unifiedWorldCoverage } from './unified-workbench-coverage';
import { viewportVisibleTileIds } from './unified-viewport-coverage';
import type { Terrain2DView, Terrain3DView } from './terrain-views';

it('covers all nine visible tiles using verified elevation envelope, and reports a wider budget overflow honestly', async () => {
  const doc = value(
    await AsyncPagedTerrain.create(
      blank({ bounds: { minX: 0, minY: 0, maxX: 1536, maxY: 1024 }, baseElevation: 12 }),
      { ...identity, sessionEpoch: crypto.randomUUID() },
      createAsyncPageTestStore(),
    ),
  );
  expect(doc.elevationRange()).toEqual({ min: 12, max: 12 });
  const camera = new OrthographicCamera(-384, 384, 384, -384, 0.1, 100000);
  camera.position.set(-384, 100, 128);
  camera.up.set(0, 0, -1);
  camera.lookAt(-384, 0, 128);
  camera.updateProjectionMatrix();
  const three = { camera } as unknown as Terrain3DView;
  let bounds = { minX: 0, minY: 0, maxX: 768, maxY: 768 };
  const two = { bounds: () => bounds } as Terrain2DView;
  const first = unifiedWorldCoverage(doc, two, three);
  expect(first.ids).toHaveLength(9);
  expect(first.displayBudgetLimited).toBe(false);
  bounds = { minX: 0, minY: 0, maxX: 1536, maxY: 1024 };
  const wide = unifiedWorldCoverage(doc, two, three);
  expect(wide.ids).toHaveLength(16);
  expect(wide.requestedCoverageCount).toBe(24);
  expect(wide.displayBudgetLimited).toBe(true);
  const twoOnly = unifiedWorldCoverage(doc, two, null);
  expect(twoOnly.ids).toEqual(viewportVisibleTileIds(doc, bounds).slice(0, 16));
  expect(twoOnly.requestedCoverageCount).toBe(24);
  expect(twoOnly.displayBudgetLimited).toBe(true);
  camera.position.x += 512;
  camera.updateMatrixWorld(true);
  unifiedWorldCoverage(doc, two, three);
  expect(doc.describe().draftRevision).toBe(0);
  expect(doc.stats().loads).toBe(0);
});
