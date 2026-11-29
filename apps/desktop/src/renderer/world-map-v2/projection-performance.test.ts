import { expect, it } from 'vitest';
import { createFixture } from './fixtures';
import { TerrainEditController } from './edit-controller';
import { ProjectionCoordinator } from './projection-coordinator';
import { buildTile } from './tile-projection';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

it('reuses unchanged tiles but rebuilds every tile when the global contour interval changes', async () => {
  const session = createFixture('flat');
  const coordinator = new ProjectionCoordinator(
    session,
    (snapshot) => Promise.resolve(buildTile(snapshot)),
    (_, tag) => {
      coordinator.markApplied('two', tag);
      coordinator.markApplied('three', tag);
    },
  );
  coordinator.invalidate();
  await flush();
  const untouched = coordinator.tiles.get('-1,-1');
  const editor = new TerrainEditController(session, (receipt) =>
    coordinator.invalidate(receipt.dirty),
  );
  editor.numeric({ east: 20, north: 20 }, 7);
  await flush();
  expect(coordinator.tiles.get('-1,-1')).toBe(untouched);
  expect(coordinator.state().metrics.completedTiles).toBe(5);
  editor.numeric({ east: 20, north: 20 }, 2048);
  await flush();
  expect(coordinator.tiles.get('-1,-1')).not.toBe(untouched);
  expect(coordinator.state().current).toBe(true);
  const metrics = coordinator.state().metrics;
  expect(metrics.completedTiles).toBe(9);
  expect(metrics.snapshots).toBe(9);
  expect(metrics.recentJobs).toHaveLength(9);
  expect(metrics.workerBuildMs).toBeGreaterThan(0);
  expect(metrics.snapshotMs).toBeGreaterThan(0);
  expect(metrics.recentJobs.every((job) => Number.isFinite(job.executionMs))).toBe(true);
  metrics.recentJobs.splice(0);
  expect(coordinator.state().metrics.recentJobs).toHaveLength(9);
  coordinator.dispose();
});
