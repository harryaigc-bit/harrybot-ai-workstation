import { element, select, number } from './elements';
import { bindMapPointers } from './map-pointers';
import { WorldMapDocumentSession } from '../document-session';
import type { TerrainSnapshot } from '@hairuibo/shared-types';
import { mountPortabilityPanel } from '../portability-panel';
import { mountSceneGenerationPanel } from '../scene-generation-panel';
import { createFixture, independentBlankInput, fixtureNames, type FixtureName } from '../fixtures';
import { TerrainEditController } from '../edit-controller';
import { ProjectionCoordinator, workerExecutor } from '../projection-coordinator';
import { Terrain2DView, Terrain3DView } from '../terrain-views';
import type { BrushSettings, MapPoint } from '../terrain-brush';
import { TerrainSourcingController } from '../terrain-sourcing';
import { mountTerrainPanel } from '../terrain-panel';
import { displayOrigin } from '../contour-settings';
import { SceneEditor } from '../scene-editor';
import { SceneProjection } from '../scene-projection';
import { mountScenePanel } from '../scene-panel';
import { mountPersistencePanel } from '../persistence-panel';
import { mountDirectPanel } from '../direct-panel';
import { mountPagedWorkbench } from '../paged-workbench';
import { mountUnifiedWorkbench } from '../unified-workbench';
import {
  openUnifiedWorld,
  promoteUnifiedWorld,
  inspectPromotionRecovery,
  type InstallUnifiedWorld,
} from './unified-entry';

let cleanup = (): void => {};
let generation = 0;
let guardLeave: (reason: import('../exit-guard').ExitReason) => Promise<boolean> = async () => true;
let promoteUnified = (): Promise<void> => Promise.reject(new Error('No active source world'));
function mount(name: FixtureName, opened?: { snapshot: TerrainSnapshot; revision: number }): void {
  cleanup();
  generation++;
  // Fresh canvases avoid detached WebGL/OrbitControls ownership on remount.
  for (const id of ['two', 'three']) {
    const old = element<HTMLCanvasElement>(id);
    old.replaceWith(old.cloneNode());
  }
  const reopened = opened?.revision
    ? WorldMapDocumentSession.reopen(opened.snapshot, crypto.randomUUID(), opened.revision)
    : null;
  if (reopened && !reopened.ok) throw new Error(reopened.error.message);
  const blank =
    opened && !opened.revision
      ? WorldMapDocumentSession.create(opened.snapshot.terrain, crypto.randomUUID())
      : null;
  if (blank && !blank.ok) throw new Error(blank.error.message);
  const session = reopened?.ok ? reopened.value : blank?.ok ? blank.value : createFixture(name);
  const two = new Terrain2DView(element('two'), session.terrain);
  two.mode = select('mode') as 'contour' | 'hillshade';
  const transport = workerExecutor(
    new Worker(new URL('../terrain.worker.ts', import.meta.url), { type: 'module' }),
  );
  let changedAt = performance.now(),
    message = '',
    disposed = false;
  const convergence: number[] = [];
  const events = new AbortController();
  const coordinator = new ProjectionCoordinator(session, transport.execute, (tiles, tag) => {
    two.draw(tiles);
    const updated = three.update(tiles);
    scenePanel.refresh();
    direct.refresh();
    void sceneProjection
      .draw()
      .then(() => {
        coordinator.markApplied('two', tag);
        if (updated) coordinator.markApplied('three', tag);
        convergence.push(performance.now() - changedAt);
        if (convergence.length > 256) convergence.shift();
      })
      .catch((error) => {
        message = String(error);
        coordinator.contextLost();
      });
  });
  const changed = (receipt: import('@hairuibo/shared-types').TerrainEditReceipt): void => {
    changedAt = performance.now();
    coordinator.invalidate(receipt.dirty);
  };
  const sources = new TerrainSourcingController(session, changed);
  const generated = mountSceneGenerationPanel(element('generation-controls'), session, changed);
  const edit = new TerrainEditController(session, changed, (token, path, settings) =>
    sources.brush(
      token,
      path,
      settings,
      document.querySelector('#terrain-sources details')?.getAttribute('data-auto-expansion') ===
        'true',
    ),
  );
  const three = new Terrain3DView(
    element('three'),
    session.terrain,
    () => {
      edit.cancel();
      direct.cancel();
      coordinator.contextLost();
    },
    () => {
      coordinator.recover();
      updateInteraction();
    },
  );
  const sceneProjection = new SceneProjection(session, two, three);
  const sceneEditor = new SceneEditor(session, changed);
  const redraw = (): void => {
    coordinator.invalidate();
  };
  const scenePanel = mountScenePanel(
    element('semantic-controls'),
    sceneEditor,
    sceneProjection,
    redraw,
  );
  const persistence = mountPersistencePanel(element('persistence-controls'), session, redraw);
  promoteUnified = () => promoteUnifiedWorld(session, persistence.saved().state(), installUnified);
  element('promote-unified').addEventListener(
    'click',
    () => {
      void promoteUnified().catch((error) => {
        element('status').textContent = String(error);
      });
    },
    { signal: events.signal },
  );
  const direct = mountDirectPanel(
    element('direct-controls'),
    session,
    two,
    three,
    sceneEditor,
    sceneProjection,
    changed,
  );
  guardLeave = persistence.leave;
  const removePortability = mountPortabilityPanel(
    element('portability-controls'),
    session,
    () => persistence.leave('MAP_SWITCH'),
    (snapshot, revision) => mount(name, { snapshot, revision }),
  );
  const settings = (): BrushSettings => ({
    kind: select('brush') as BrushSettings['kind'],
    radius: number('radius'),
    strength: number('strength'),
    height: number('height'),
  });
  const updateInteraction = (): void => {
    edit.cancel();
    direct.cancel();
    three.orbit.controls.enabled = select('interaction') === 'Navigate' && !three.lost;
  };
  updateInteraction();
  const removeTerrainPanel = mountTerrainPanel(
    element('terrain-sources'),
    session,
    sources,
    coordinator,
    three,
  );
  const listen = (target: EventTarget, type: string, fn: EventListener): void =>
    target.addEventListener(type, fn, { signal: events.signal });
  bindMapPointers(two, three, edit, direct, scenePanel, settings, events, (text) => {
    message = text;
  });
  listen(window, 'blur', () => edit.cancel());
  listen(window, 'keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Escape') edit.cancel();
  });
  listen(document, 'visibilitychange', () => {
    if (document.hidden) edit.cancel();
  });
  listen(element('interaction'), 'change', updateInteraction);
  listen(element('mode'), 'change', () => {
    edit.cancel();
    two.mode = select('mode') as 'contour' | 'hillshade';
    two.draw(coordinator.tiles);
    void sceneProjection.draw().catch((error) => {
      message = String(error);
    });
  });
  listen(element('undo'), 'click', () => edit.history(true));
  listen(element('redo'), 'click', () => edit.history(false));
  const timer = setInterval(() => {
    const s = coordinator.state();
    element('status').textContent =
      `Draft ${s.target.draftRevision} | 2D ${s.two?.draftRevision ?? '—'} | 3D ${s.three?.draftRevision ?? '—'} | ${s.current ? 'CURRENT' : 'UPDATING'} | ${s.error ?? message}`;
  }, 50);
  // Development-only inspection surface for reproducible renderer integration tests.
  const api = {
    state: () => ({
      ...coordinator.state(),
      generation,
      session: session.state(),
      terrain: session.terrain.describe(),
      scene: session.scene(),
      convergence: [...convergence],
      frameTimes: [...three.frameTimes],
      gpu: three.renderer.info.memory,
      projectionMetrics: { two: two.metrics, three: three.metrics },
      sessionMetrics: session.metrics.snapshot(),
    }),
    direct: { scene: direct.scene, selection: direct.selection },
    sample: (east: number, north: number) => edit.read({ east, north }),
    project: (east: number, north: number) => {
      const c = session.terrain.describe().coordinates,
        origin = displayOrigin(session.terrain);
      const p = three.camera.position
        .clone()
        .set(east - c.originEast - origin.east, 0, -(north - c.originNorth - origin.north));
      const h = edit.read({ east, north });
      if (h.status === 'VALID') p.y = h.elevation;
      p.project(three.camera);
      const r = three.canvas.getBoundingClientRect();
      return { x: r.left + ((p.x + 1) * r.width) / 2, y: r.top + ((1 - p.y) * r.height) / 2 };
    },
    numeric: (p: MapPoint, h: number) => edit.numeric(p, h),
    expand: (
      direction: 'NORTH' | 'SOUTH' | 'EAST' | 'WEST',
      extent: number,
      mode: 'FLAT' | 'NATURAL',
    ) => sources.expand(direction, extent, mode),
    generate: (cells: number, seed: string) =>
      sources.generate({ minX: 0, minY: 0, maxX: cells, maxY: cells }, seed, 32, 70),
    visible: (ids: readonly string[] | null) => coordinator.setVisibleTiles(ids),
    sceneInitialize: () => sceneEditor.initialize(),
    sceneCreate: (
      kind: import('@hairuibo/shared-types').SceneObject['kind'],
      east: number,
      north: number,
    ) => sceneEditor.create(kind, { east, north }, 'NONE', 2, 3),
    save: () => persistence.saved().save(),
    generation: generated.controller,
    openSavedSnapshot: (snapshot: TerrainSnapshot, revision: number) =>
      mount(name, { snapshot, revision }),
    lose: () => three.renderer.forceContextLoss(),
    restore: () => three.renderer.forceContextRestore(),
    dispose: () => cleanup(),
  };
  Object.assign(window, { worldMapV2: api });
  coordinator.invalidate();
  cleanup = () => {
    if (disposed) return;
    disposed = true;
    events.abort();
    clearInterval(timer);
    edit.cancel();
    direct.dispose();
    removeTerrainPanel();
    scenePanel.dispose();
    persistence.dispose();
    removePortability();
    generated.dispose();
    sceneProjection.dispose();
    coordinator.dispose();
    transport.dispose();
    three.dispose();
    session.dispose();
  };
}
element('remount').addEventListener('click', () => {
  const name = select('fixture');
  if (fixtureNames.includes(name as FixtureName))
    void guardLeave('MAP_SWITCH').then((allow) => {
      if (allow) mount(name as FixtureName);
    });
});
window.addEventListener('pagehide', () => cleanup());
element('new-project').addEventListener('click', () => {
  void guardLeave('PROJECT_SWITCH').then((allow) => {
    if (!allow) return;
    const terrain = independentBlankInput();
    mount('flat', {
      snapshot: { snapshotVersion: '2.1.0', terrain, samples: new Uint8Array() },
      revision: 0,
    });
  });
});
async function openPaged(
  input = {
    ...independentBlankInput(),
    bounds: { minX: -256, minY: -256, maxX: 1280, maxY: 768 },
    baseElevation: 12,
  },
  epoch?: string,
  reopen = false,
): Promise<void> {
  if (!(await guardLeave('MAP_SWITCH'))) return;
  cleanup();
  for (const id of ['two', 'three']) {
    const old = element<HTMLCanvasElement>(id);
    old.replaceWith(old.cloneNode());
  }
  const paged = await mountPagedWorkbench(input, epoch, reopen);
  cleanup = paged.dispose;
  guardLeave = paged.leave;
}
element('paged-project').addEventListener('click', () => {
  void openPaged().catch((e) => {
    element('status').textContent = String(e);
  });
});
element('resume-paged').addEventListener('click', () => {
  const raw = localStorage.getItem('wmv2-last-temporary-draft');
  if (raw) {
    const saved = JSON.parse(raw) as { input: Parameters<typeof openPaged>[0]; epoch: string };
    void openPaged(saved.input, saved.epoch, true).catch((e) => {
      element('status').textContent = String(e);
    });
  }
});
Object.assign(window, { worldMapV2OpenPaged: openPaged });
const installUnified: InstallUnifiedWorld = async (session, document, host) => {
  cleanup();
  generation++;
  for (const id of ['two', 'three']) {
    const old = element<HTMLCanvasElement>(id);
    old.replaceWith(old.cloneNode());
  }
  const unified = await mountUnifiedWorkbench(
    session,
    document,
    host,
    async (snapshot, revision) => {
      const source = WorldMapDocumentSession.reopen(snapshot, crypto.randomUUID(), revision);
      if (!source.ok) throw new Error(source.error.message);
      await promoteUnifiedWorld(
        source.value,
        { saving: false, retryPending: false },
        installUnified,
      );
    },
  );
  cleanup = unified.dispose;
  guardLeave = unified.leave;
  promoteUnified = () => Promise.reject(new Error('World already uses unified paging'));
};
const openUnified = async (
  input?: import('@hairuibo/shared-types').BlankTerrainInput,
  recovery?: { epoch: string },
): Promise<void> => {
  if (await guardLeave('MAP_SWITCH')) await openUnifiedWorld(installUnified, input, recovery);
};
element('unified-project').addEventListener('click', () => {
  void openUnified().catch((error) => {
    element('status').textContent = String(error);
  });
});
const resumeUnified = async (): Promise<void> => {
  const raw = localStorage.getItem('wmv2-last-unified-draft');
  if (!raw) return;
  const saved = JSON.parse(raw) as {
    input: import('@hairuibo/shared-types').BlankTerrainInput;
    epoch: string;
  };
  await openUnified(saved.input, { epoch: saved.epoch });
};
element('resume-unified').addEventListener('click', () => {
  void resumeUnified().catch((error) => {
    element('status').textContent = String(error);
  });
});
Object.assign(window, {
  worldMapV2OpenUnified: openUnified,
  worldMapV2PromoteUnified: () => promoteUnified(),
  worldMapV2ResumeUnified: resumeUnified,
  worldMapV2InspectPromotionRecovery: async () => {
    const raw = localStorage.getItem('wmv2-last-unified-draft');
    if (!raw) throw new Error('No promotion recovery locator');
    const saved = JSON.parse(raw) as {
      input: import('@hairuibo/shared-types').BlankTerrainInput;
      epoch: string;
    };
    return inspectPromotionRecovery(saved.input, saved.epoch);
  },
});
mount('ridge');
