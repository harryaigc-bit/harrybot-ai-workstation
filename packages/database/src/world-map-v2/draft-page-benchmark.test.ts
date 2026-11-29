import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AsyncPagedTerrain } from '../../../world-map-core/src/v2/async-paged-terrain';
import { blank, value } from '../../../world-map-core/src/v2/fixtures.test-support';
import { fixture, scope } from './draft-page-test-support';
describe('measured bounded disk paging fixture', () => {
  it('records exact sequential page traffic and residency on a larger world', async () => {
    const { store } = await fixture(),
      memoryBefore = process.memoryUsage(),
      started = performance.now();
    const doc = value(
      await AsyncPagedTerrain.create(
        blank({ bounds: { minX: -256, minY: -256, maxX: 1280, maxY: 768 }, baseElevation: 12 }),
        scope,
        store,
        { residentPages: 2 },
      ),
    );
    const createMs = performance.now() - started,
      ids = doc.describe().ownerTileIds,
      readStart = performance.now();
    for (const id of ids) await doc.ensurePages([id]);
    const readMs = performance.now() - readStart,
      stats = doc.stats();
    expect(stats.loads).toBe(35);
    expect(stats.residentPages).toBe(2);
    expect(stats.evictions).toBe(33);
    expect(stats.backingBytes).toBe(35 * 327680);
    const directory = resolve('../../.tmp/gap/paging-benchmark');
    await mkdir(directory, { recursive: true });
    await writeFile(
      resolve(directory, 'results.json'),
      JSON.stringify(
        {
          fixture: { cells: [1536, 1024], samples: 1537 * 1025 },
          node: process.version,
          abi: process.versions.modules,
          createMs,
          readMs,
          readBytes: stats.loads * 327680,
          verifiedReadMiBPerSecond: (stats.loads * 327680) / 1048576 / (readMs / 1000),
          stats,
          memoryBefore,
          memoryAfter: process.memoryUsage(),
          methodology:
            'Actual async fs reads + SHA256 + canonical sample validation + eviction; sequential35loads; OS disk cache not flushed; RSS is entire Vitest process, not peak or document-only memory',
        },
        null,
        2,
      ),
    );
    doc.close();
  });
});
