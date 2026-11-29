import { createPagingControls } from './paging-controls';
import type { AsyncTerrainScope } from '@hairuibo/world-map-core';
import { pagingAdapter, type PagingHost } from './paging-adapter';
import type {
  BlankTerrainInput,
  TerrainSessionToken,
  TerrainCommand,
} from '@hairuibo/shared-types';
import { AsyncPagedTerrain, sampleHeight } from '@hairuibo/world-map-core';
import { Terrain2DView, Terrain3DView } from './terrain-views';
import { snapshotPagedTile } from './async-paged-projection';
import { projectionTag, renderTileIds, sameTag, type ProjectionTag } from './tile-projection';
import { workerExecutor } from './projection-coordinator';
import { PagedDocumentSession } from './paged-session';
import { Raycaster, Vector2, Vector3 } from 'three';
import { displayOrigin } from './contour-settings';
import { pagedRayHit } from './paged-ray';
import type { PagedWorkbenchState, PagedWorkbenchHandle } from './paged-workbench-types';
import type { MapPoint } from './terrain-brush';

/** Explicit paging mode reuses the two engineering canvases; no competing production page. */
export async function mountPagedWorkbench(
  input: BlankTerrainInput,
  epoch: string = crypto.randomUUID(),
  reopen = false,
): Promise<PagedWorkbenchHandle> {
  const host = (window as unknown as { worldMapV2Storage?: PagingHost }).worldMapV2Storage;
  if (!host) throw new Error('Paging requires the isolated Electron Main host');
  const scope: AsyncTerrainScope = { ...input.identity, sessionEpoch: epoch };
  const token: TerrainSessionToken = {
    schemaVersion: input.schemaVersion,
    ...input.identity,
    sessionId: crypto.randomUUID(),
    sessionEpoch: epoch,
    expectedRevision: 0,
  };
  await host.connect(token);
  let closed = false;
  const result = reopen
    ? await AsyncPagedTerrain.open(scope, pagingAdapter(host, scope), { active: () => !closed })
    : await AsyncPagedTerrain.create(input, scope, pagingAdapter(host, scope), {
        active: () => !closed,
      });
  if (!result.ok) throw new Error(result.error.message);
  const document = result.value,
    session = new PagedDocumentSession(document, epoch, host, reopen);
  await session.attachSavedHead();
  localStorage.setItem('wmv2-last-temporary-draft', JSON.stringify({ input, epoch }));
  const canvas = (id: string): HTMLCanvasElement =>
    window.document.getElementById(id) as HTMLCanvasElement;
  const two = new Terrain2DView(canvas('two'), document),
    events = new AbortController();
  const transport = workerExecutor(
    new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' }),
  );
  let target = projectionTag(session.token()),
    twoTag: ProjectionTag | null = null,
    threeTag: ProjectionTag | null = null;
  let tile = renderTileIds(document)[0] ?? '0,0',
    pending = false,
    error: string | null = null,
    generation = 0;
  const three = new Terrain3DView(
    canvas('three'),
    document,
    () => {
      generation++;
      twoTag = threeTag = null;
    },
    () => {
      void draw();
    },
  );
  const panel = createPagingControls(renderTileIds(document));
  const el = <T extends HTMLElement>(id: string): T =>
    panel.querySelector(`[data-id="${id}"]`) as T;
  const state = (): PagedWorkbenchState => ({
    coverage: 'SELECTED_TILE_ONLY',
    target: { ...target },
    two: twoTag,
    three: threeTag,
    current:
      !pending &&
      !session.state().busy &&
      !error &&
      twoTag !== null &&
      threeTag !== null &&
      sameTag(twoTag, target) &&
      sameTag(threeTag, target),
    pending: pending || session.state().busy,
    error,
    session: session.state(),
    terrain: document.describe(),
    tile,
  });
  const status = (): void => {
    el('status').textContent = JSON.stringify(state());
  };
  async function draw(): Promise<void> {
    const own = ++generation;
    target = projectionTag(session.token());
    const tag = { ...target };
    pending = true;
    error = null;
    status();
    try {
      const snapshot = await snapshotPagedTile(document, tag, tile, {
        interval: 5,
        minimum: -100,
        maximum: 200,
      });
      const projection = await transport.execute(snapshot);
      if (closed || own !== generation || !sameTag(tag, projectionTag(session.token()))) return;
      const tiles = new Map([[tile, projection]]);
      two.draw(tiles);
      if (three.update(tiles)) threeTag = tag;
      twoTag = tag;
    } catch (e) {
      if (!closed && own === generation) error = String(e);
    } finally {
      if (!closed && own === generation) {
        pending = false;
        status();
      }
    }
  }
  const numeric = async (east: number, north: number, elevation: number): Promise<void> => {
    const c = document.describe().coordinates;
    const command: TerrainCommand = {
      schemaVersion: input.schemaVersion,
      identity: input.identity,
      kind: 'SET_ELEVATION',
      samples: [
        {
          x: Math.round((east - c.originEast) / c.spacingEast),
          y: Math.round((north - c.originNorth) / c.spacingNorth),
        },
      ],
      elevation,
    };
    const result = await session.apply(session.token(), command);
    if (!result.ok) throw new Error(result.error.message);
    await draw();
  };
  const on = (id: string, fn: () => Promise<void>): void =>
    el(id).addEventListener(
      'click',
      () => {
        void fn().catch((e) => {
          error = String(e);
          status();
        });
      },
      { signal: events.signal },
    );
  on('load', async () => {
    tile = el<HTMLSelectElement>('tile').value;
    await draw();
  });
  on('release', async () => {
    await document.flush();
    document.releasePages(document.describe().ownerTileIds);
    twoTag = threeTag = null;
    status();
  });
  on('numeric', async () =>
    numeric(
      Number(el<HTMLInputElement>('east').value),
      Number(el<HTMLInputElement>('north').value),
      Number(el<HTMLInputElement>('height').value),
    ),
  );
  for (const undo of [true, false])
    on(undo ? 'undo' : 'redo', async () => {
      const result = await session.history(undo);
      if (!result.ok) throw new Error(result.error.message);
      await draw();
    });
  on('save', async () => {
    await session.save();
    status();
  });
  let picking: AbortController | null = null;
  const cancelPick = (): void => {
    picking?.abort();
    picking = null;
  };
  const hit3D = async (x: number, y: number, signal: AbortSignal): Promise<MapPoint | null> => {
    const rect = three.canvas.getBoundingClientRect(),
      caster = new Raycaster(),
      origin = displayOrigin(document);
    caster.setFromCamera(
      new Vector2(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2),
      three.camera,
    );
    caster.ray.origin.x += origin.east;
    caster.ray.origin.z -= origin.north;
    return pagedRayHit(document, caster.ray, signal);
  };
  for (const view of ['two', 'three'] as const) {
    canvas(view).addEventListener('pointercancel', cancelPick, { signal: events.signal });
    canvas(view).addEventListener(
      'pointerdown',
      (e) => {
        if (e.button === 0 && !pending) {
          cancelPick();
          const pick = new AbortController();
          picking = pick;
          void (async () => {
            const p =
              view === 'two'
                ? two.point(e.clientX, e.clientY)
                : await hit3D(e.clientX, e.clientY, pick.signal);
            if (p && !events.signal.aborted && !pick.signal.aborted)
              await numeric(p.east, p.north, Number(el<HTMLInputElement>('height').value));
          })().catch((e) => {
            if (!pick.signal.aborted) {
              error = String(e);
              status();
            }
          });
        }
      },
      { signal: events.signal },
    );
  }
  window.addEventListener('blur', cancelPick, { signal: events.signal });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') cancelPick();
    },
    { signal: events.signal },
  );
  const detachExit = host.onExit?.(() => {
    cancelPick();
    void document
      .flush()
      .then(() => host.decideClose?.(true))
      .catch((e) => {
        error = String(e);
        status();
      });
  });
  three.orbit.controls.enabled = false;
  const project = (east: number, north: number, height: number): { x: number; y: number } => {
    const c = document.describe().coordinates,
      origin = displayOrigin(document),
      p = new Vector3(
        east - c.originEast - origin.east,
        height,
        -(north - c.originNorth - origin.north),
      ).project(three.camera),
      r = three.canvas.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  };
  const api = {
    state,
    session,
    numeric,
    project,
    loadTile: async (id: string) => {
      tile = id;
      await draw();
    },
    sample: (east: number, north: number) => sampleHeight(document, east, north),
    save: () => session.save(),
    loadSaved: () => session.loadSaved(),
    flush: () => document.flush(),
    release: async () => {
      await document.flush();
      document.releasePages(document.describe().ownerTileIds);
      twoTag = threeTag = null;
      status();
    },
    scope: () => ({ ...scope }),
    input: () => structuredClone(input),
  };
  Object.assign(window, { worldMapV2Paged: api });
  await draw();
  return {
    api,
    dispose: (): void => {
      closed = true;
      detachExit?.();
      cancelPick();
      generation++;
      events.abort();
      transport.dispose();
      three.dispose();
      document.close(true);
      panel.remove();
    },
    leave: async (): Promise<boolean> => {
      cancelPick();
      await document.flush();
      return true;
    },
  };
}
