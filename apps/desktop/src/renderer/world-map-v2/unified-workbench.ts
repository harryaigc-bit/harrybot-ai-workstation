import { emptyScene } from '@hairuibo/world-map-core';
import type { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import type {
  TerrainEditReceipt,
  TerrainReader,
  TerrainIndexBounds,
  TerrainSnapshot,
} from '@hairuibo/shared-types';
import type { UnifiedWorldSession } from './unified-world-session';
import type { PagingHost } from './paging-adapter';
import { Terrain2DView, Terrain3DView } from './terrain-views';
import { UnifiedViewport } from './unified-viewport';
import { unifiedWorldCoverage } from './unified-workbench-coverage';
import { workerExecutor } from './projection-coordinator';
import { UnifiedPlanningPort } from './unified-planning-port';
import { SceneEditor } from './scene-editor';
import { SceneProjection } from './scene-projection';
import { mountScenePanel } from './scene-panel';
import { mountDirectPanel } from './direct-panel';
import { prepareSceneReader } from './async-scene-reader';
import { mountUnifiedNavigation, prepareUnifiedPanel } from './unified-navigation';
import { bindUnifiedPointers, unifiedPointerHit } from './unified-pointers';
import {
  createUnifiedWorkbenchOperations,
  projectUnifiedPoint,
  unifiedSceneActions,
} from './unified-workbench-api';
import { mountUnifiedControls } from './unified-workbench-controls';
import { mountPortabilityPanel } from './portability-panel';

/** Development integration over the same document, canvases, semantic renderers and direct controllers. */
export async function mountUnifiedWorkbench(
  session: UnifiedWorldSession,
  document: AsyncPagedTerrain,
  host: PagingHost,
  openWorld: (snapshot: TerrainSnapshot, revision: number) => Promise<void>,
) {
  const element = <T extends HTMLElement>(id: string): T => window.document.getElementById(id) as T;
  const events = new AbortController();
  let disposed = false,
    message = '',
    scenePending = Promise.resolve(),
    queue = Promise.resolve(),
    activity = 0,
    sceneLoading = 0;
  let sceneReader: TerrainReader = session.terrain;
  const isDisposed = (): boolean => disposed;
  const two = new Terrain2DView(element('two'), session.terrain);
  two.mode = element<HTMLSelectElement>('mode').value as 'contour' | 'hillshade';
  const transport = workerExecutor(
    new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' }),
  );
  const planning = new UnifiedPlanningPort(
    session,
    (receipt) => changed(receipt),
    (error) => {
      message = error;
    },
  );
  const editor = new SceneEditor(planning, () => {});
  const three = new Terrain3DView(
    element('three'),
    session.terrain,
    () => {
      cancelPointers();
      planning.cancel();
      viewport.contextLost();
    },
    () => {
      viewport.invalidate();
      three.orbit.controls.enabled = element<HTMLSelectElement>('interaction').value === 'Navigate';
    },
  );
  const port = {
    terrain: {
      describe: () => session.terrain.describe(),
      readSample: (x: number, y: number) => sceneReader.readSample(x, y),
    },
    state: () => session.state(),
    scene: () => session.scene(),
    snapshot: () => planning.snapshot(),
    restore: planning.restore.bind(planning),
  };
  const projection = new SceneProjection(port, two, three);
  const scenePanel = mountScenePanel(element('semantic-controls'), editor, projection, () => {
    two.draw(viewport.tiles);
    projection.draw2D(session.scene() ?? emptyScene());
    three.render();
  });
  const idle = async (): Promise<void> => {
    await viewport.waitForIdle();
    await scenePending;
  };
  const run = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = queue.then(async () => {
      if (disposed) throw new Error('UNIFIED_WORKBENCH_DISPOSED');
      activity++;
      try {
        await idle();
        await planning.wait();
        return await operation();
      } finally {
        activity--;
      }
    });
    queue = result.then(
      () => {
        message = '';
      },
      (error) => {
        message = String(error);
      },
    );
    return result;
  };
  const prepare = async (): Promise<void> => {
    await idle();
    await planning.prepare();
  };
  const direct = mountDirectPanel(
    element('direct-controls'),
    planning,
    two,
    three,
    editor,
    projection,
    () => {},
    () => run(prepare),
  );
  const viewport = new UnifiedViewport(
    document,
    transport.execute,
    (tiles, tag) => {
      two.draw(tiles);
      const updated = three.update(tiles);
      sceneLoading++;
      scenePending = scenePending
        .then(async () => {
          if (disposed) return;
          sceneReader = await prepareSceneReader(
            document,
            session.scene() ?? emptyScene(),
            session.token(),
            events.signal,
          );
          if (isDisposed() || tag.draftRevision !== session.token().expectedRevision) return;
          await projection.draw();
          scenePanel.refresh();
          direct.refresh();
          viewport.markApplied('two', tag);
          if (updated) viewport.markApplied('three', tag);
        })
        .catch((error) => {
          message = String(error);
          viewport.contextLost();
        })
        .finally(() => {
          sceneLoading--;
        });
    },
    () => session.token(),
  );
  let previousBounds = JSON.stringify(document.describe().bounds);
  function changed(receipt: TerrainEditReceipt): void {
    planning.release();
    const bounds = document.describe().bounds,
      displayed = two.bounds();
    if (
      displayed.minX >= bounds.maxX ||
      displayed.maxX <= bounds.minX ||
      displayed.minY >= bounds.maxY ||
      displayed.maxY <= bounds.minY
    )
      two.setBounds({ ...bounds });
    if (JSON.stringify(bounds) !== previousBounds) {
      previousBounds = JSON.stringify(bounds);
      three.synchronizeOrigin();
      navigation.viewport(two.bounds());
    }
    viewport.invalidate(receipt.dirty);
    updateCoverage();
  }
  const operations = createUnifiedWorkbenchOperations(session, document, changed, run, host);
  let frame = 0;
  let coverageStatus = { requestedCoverageCount: 0, displayBudgetLimited: false };
  const updateCoverage = (): void => {
    const { ids, ...status } = unifiedWorldCoverage(document, two, three);
    coverageStatus = status;
    viewport.setCoverage(ids);
  };
  const requestCoverage = (): void => {
    if (frame || disposed) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      void run(async () => {
        updateCoverage();
      }).catch((error) => {
        message = String(error);
      });
    });
    two.draw(viewport.tiles);
    projection.draw2D(session.scene() ?? emptyScene());
  };
  const navigation = mountUnifiedNavigation(
    session.terrain,
    two,
    three,
    requestCoverage,
    events.signal,
  );
  three.orbit.controls.addEventListener('change', requestCoverage);
  const controls = mountUnifiedControls(session, operations.api, host, events.signal, (value) => {
    message = value;
  });
  const detachPortability = mountPortabilityPanel(
    element('portability-controls'),
    {
      state: () => session.state(),
      snapshot: () => operations.api.snapshot(),
    },
    controls.leave,
    openWorld,
  );
  prepareUnifiedPanel(
    element('semantic-controls'),
    () => run(prepare),
    events.signal,
    (error) => {
      message = String(error);
    },
  );
  const cancelPointers = bindUnifiedPointers({
    two,
    three,
    direct,
    scenePoint: scenePanel.point,
    token: () => session.token(),
    prepare,
    wait: () => planning.wait(),
    run,
    hit: (view, event, signal) => unifiedPointerHit(document, two, three, view, event, signal),
    numeric: operations.raw.numeric,
    brush: operations.raw.brush,
    signal: events.signal,
    cancel: () => planning.cancel(),
    message: (value) => {
      message = value;
    },
  });
  element('undo').addEventListener(
    'click',
    () => {
      void operations.api.history(true).catch((error) => {
        message = String(error);
      });
    },
    { signal: events.signal },
  );
  element('redo').addEventListener(
    'click',
    () => {
      void operations.api.history(false).catch((error) => {
        message = String(error);
      });
    },
    { signal: events.signal },
  );
  element('mode').addEventListener(
    'change',
    () => {
      two.mode = element<HTMLSelectElement>('mode').value as 'contour' | 'hillshade';
      two.draw(viewport.tiles);
      projection.draw2D(session.scene() ?? emptyScene());
    },
    { signal: events.signal },
  );
  const state = () => ({
    ...viewport.state(),
    ...coverageStatus,
    current:
      viewport.state().current &&
      !activity &&
      !sceneLoading &&
      !session.state().busy &&
      !coverageStatus.displayBudgetLimited,
    loading: viewport.state().loading || activity > 0 || sceneLoading > 0 || session.state().busy,
    mode: 'UNIFIED_WORLD',
    session: session.state(),
    terrain: session.terrain.describe(),
    scene: session.scene(),
    bounds: two.bounds(),
    frameTimes: [...three.frameTimes],
    gpu: three.renderer.info.memory,
    projectionMetrics: { two: two.metrics, three: three.metrics },
    sessionMetrics: session.metrics.snapshot(),
    message,
  });
  const timer = setInterval(() => {
    const current = state();
    element('status').textContent =
      `Unified world · Draft ${current.target.draftRevision} · 2D ${current.two?.draftRevision ?? '—'} / 3D ${current.three?.draftRevision ?? '—'} · ${current.displayBudgetLimited ? 'DISPLAY BUDGET: zoom in for complete coverage' : current.current ? 'CURRENT' : 'LOADING / PREVIOUS COVERAGE'} · ${current.displayedCoverage.length}/${current.requestedCoverageCount} visible tiles (max 16) · ${current.error ?? message}`;
  }, 50);
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    cancelPointers();
    planning.cancel();
    events.abort();
    cancelAnimationFrame(frame);
    clearInterval(timer);
    three.orbit.controls.removeEventListener('change', requestCoverage);
    controls.dispose();
    detachPortability();
    navigation.dispose();
    direct.dispose();
    scenePanel.dispose();
    projection.dispose();
    viewport.dispose();
    transport.dispose();
    three.dispose();
    session.dispose();
  };
  const api = {
    ...operations.api,
    ...unifiedSceneActions(editor, planning, run),
    state,
    session: {
      state: () => session.state(),
      token: () => session.token(),
      scene: () => session.scene(),
      history: operations.api.history,
    },
    viewport: (bounds: TerrainIndexBounds) =>
      run(async () => {
        navigation.viewport(bounds);
        updateCoverage();
        await idle();
      }),
    project: (east: number, north: number, height = 0) =>
      projectUnifiedPoint(document, three.camera, three.canvas, east, north, height),
    waitForIdle: () =>
      run(async () => {
        await idle();
      }),
    lose: () => three.renderer.forceContextLoss(),
    restoreContext: () => three.renderer.forceContextRestore(),
    dispose,
  };
  Object.assign(window, { worldMapV2Unified: api, worldMapV2: api });
  updateCoverage();
  await idle();
  return { api, dispose, leave: controls.leave };
}
