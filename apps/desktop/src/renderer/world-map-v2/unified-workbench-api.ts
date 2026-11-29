import type {
  AsyncPagedTerrain,
  SceneCommand,
  SelectiveRestoreSelection,
  SlopeConstraintOptions,
  ControlPointConstraintOptions,
} from '@hairuibo/world-map-core';
import { sampleHeight } from '@hairuibo/world-map-core';
import type {
  TerrainEditReceipt,
  TerrainIndexBounds,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import type { UnifiedWorldSession } from './unified-world-session';
import type { PagingHost } from './paging-adapter';
import {
  brushWorld,
  sceneWorldCommand,
  precisionWorld,
  restoreHistoricalWorld,
  expandWorld,
} from './unified-operations';
import type { BrushSettings, MapPoint } from './terrain-brush';
import type { TerrainReader } from '@hairuibo/shared-types';
import { Vector3, type Camera } from 'three';
import { displayOrigin } from './contour-settings';
import type { SceneEditor } from './scene-editor';
import type { UnifiedPlanningPort } from './unified-planning-port';
import type { SceneObject } from '@hairuibo/shared-types';
import { pagingAdapter } from './paging-adapter';
import { cleanupPromotionRecovery } from './unified-promotion';

export function unifiedSceneActions(
  editor: SceneEditor,
  planning: UnifiedPlanningPort,
  run: <T>(operation: () => Promise<T>) => Promise<T>,
) {
  return {
    sceneInitialize: () =>
      run(async () => {
        await planning.prepare();
        const result = editor.initialize();
        await planning.wait();
        return result;
      }),
    sceneCreate: (kind: SceneObject['kind'], east: number, north: number) =>
      run(async () => {
        await planning.prepare();
        const result = editor.create(kind, { east, north }, 'NONE', 2, 3);
        await planning.wait();
        return result;
      }),
  };
}

export function projectUnifiedPoint(
  reader: TerrainReader,
  camera: Camera,
  canvas: HTMLCanvasElement,
  east: number,
  north: number,
  height = 0,
): { x: number; y: number } {
  const coordinates = reader.describe().coordinates,
    origin = displayOrigin(reader);
  const point = new Vector3(
      east - coordinates.originEast - origin.east,
      height,
      -(north - coordinates.originNorth - origin.north),
    ).project(camera),
    rect = canvas.getBoundingClientRect();
  return {
    x: rect.left + ((point.x + 1) / 2) * rect.width,
    y: rect.top + ((1 - point.y) / 2) * rect.height,
  };
}

export function createUnifiedWorkbenchOperations(
  session: UnifiedWorldSession,
  document: AsyncPagedTerrain,
  changed: (receipt: TerrainEditReceipt) => void,
  run: <T>(operation: () => Promise<T>) => Promise<T>,
  host?: PagingHost,
) {
  const committed = <T extends TerrainEditReceipt | null>(
    result: TerrainV2Result<T>,
  ): TerrainV2Result<T> => {
    if (result.ok && result.value) changed(result.value);
    return result;
  };
  const numeric = async (point: MapPoint, height: number, signal?: AbortSignal) => {
    const coordinates = document.describe().coordinates,
      token = session.token();
    return committed(
      await session.apply(
        token,
        {
          schemaVersion: token.schemaVersion,
          identity: document.describe().identity,
          kind: 'SET_ELEVATION',
          elevation: height,
          samples: [
            {
              x: Math.round((point.east - coordinates.originEast) / coordinates.spacingEast),
              y: Math.round((point.north - coordinates.originNorth) / coordinates.spacingNorth),
            },
          ],
        },
        signal,
      ),
    );
  };
  const brush = async (
    token: ReturnType<UnifiedWorldSession['token']>,
    path: readonly MapPoint[],
    settings: BrushSettings,
    signal?: AbortSignal,
  ) => committed(await brushWorld(session, token, path, settings, signal));
  const raw = { numeric, brush };
  const api = {
    numeric: (point: MapPoint, height: number) => run(() => numeric(point, height)),
    brush: (path: readonly MapPoint[], settings: BrushSettings) =>
      run(() => brush(session.token(), path, settings)),
    sceneCommand: (command: SceneCommand) =>
      run(async () => committed(await sceneWorldCommand(session, session.token(), command))),
    precision: (
      kind: 'SLOPE' | 'CONTROLS',
      options: SlopeConstraintOptions | ControlPointConstraintOptions,
    ) => run(async () => committed(await precisionWorld(session, session.token(), kind, options))),
    expand: (bounds: TerrainIndexBounds) =>
      run(async () => committed(await expandWorld(session, session.token(), bounds))),
    history: (undo: boolean) => run(async () => committed(await session.history(undo))),
    snapshot: () => run(() => session.snapshot()),
    restore: (snapshot: TerrainSnapshot) =>
      run(async () => committed(await session.restore(session.token(), snapshot))),
    save: () => run(() => session.save()),
    loadSaved: (revision?: number) => run(() => session.loadSaved(revision)),
    restoreHistory: (revision: number, selection?: SelectiveRestoreSelection) =>
      run(async () => committed(await restoreHistoricalWorld(session, revision, selection))),
    sample: (east: number, north: number) =>
      run(async () => {
        const coordinates = document.describe().coordinates;
        const x = Math.floor((east - coordinates.originEast) / coordinates.spacingEast);
        const y = Math.floor((north - coordinates.originNorth) / coordinates.spacingNorth);
        const bounds = document.describe().bounds;
        const samples = [
          { x, y },
          { x: x + 1, y },
          { x, y: y + 1 },
          { x: x + 1, y: y + 1 },
        ].filter(
          (point) =>
            point.x >= bounds.minX &&
            point.x <= bounds.maxX &&
            point.y >= bounds.minY &&
            point.y <= bounds.maxY,
        );
        if (samples.length) await document.ensureSamples(samples);
        return sampleHeight(document, east, north);
      }),
    flush: () => run(() => session.flush()),
    release: () =>
      run(async () => {
        await session.flush();
        document.releasePages(document.describe().ownerTileIds);
      }),
    scope: () => document.scope(),
    cleanupTemporary: () =>
      run(async () => {
        if (!host) throw new Error('MAINTENANCE_HOST_UNAVAILABLE');
        await session.flush();
        return cleanupPromotionRecovery(document.scope(), pagingAdapter(host, document.scope()));
      }),
  };
  return { raw, api };
}

export type UnifiedWorkbenchOperations = ReturnType<typeof createUnifiedWorkbenchOperations>['api'];
