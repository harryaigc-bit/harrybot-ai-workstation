import type { SceneCommand } from '@hairuibo/world-map-core';
import type { TerrainIndexBounds, SceneObject } from '@hairuibo/shared-types';
import type { BrushSettings, MapPoint } from '../world-map-v2/terrain-brush';
import type { WorldEditor } from './editor/WorldEditor';
import type { WorldMapContextValue } from './WorldMapProvider';
import { blankTerrainInput, validateBlankSpec } from './editor/ops-create';
import { needsSave } from './WorldMapProvider';
import { unifiedSceneActions } from '../world-map-v2/unified-workbench-api';
import {
  applyLocationBlueprint,
  type LocationBlueprint,
  type LocationBuildSummary,
} from './editor/ops-location-builder';

type Scope = { projectId: string; worldMapId: string; expectedRevision: number };

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

/** Use the live editor's own operations, never raw storage packets or model-supplied code. */
export function createMapCreativeApi(get: () => WorldMapContextValue) {
  const context = (projectId: string): WorldMapContextValue => {
    const current = get();
    if (current.projectId !== projectId) throw new Error('地图项目已切换，请重新读取。');
    return current;
  };
  const editor = (request: Scope): WorldEditor => {
    const current = context(request.projectId);
    const ed = current.editor;
    if (!ed || ed.info.worldMapId !== request.worldMapId) throw new Error('请先打开指定地图。');
    if (current.readOnly) throw new Error('当前项目只读。');
    if (ed.getState().revision !== request.expectedRevision)
      throw new Error('地图已修改，请重新读取后操作。');
    return ed;
  };
  return {
    getContext: (request: { projectId: string }) => {
      const current = context(request.projectId);
      return {
        workId: current.workId,
        maps: current.maps,
        state: current.editor?.getState() ?? null,
        scene: current.editor?.scene() ?? null,
      };
    },
    open: async (request: { projectId: string; worldMapId: string; workId?: string }) => {
      const current = context(request.projectId);
      if (needsSave(current.editor) && current.editor?.info.worldMapId !== request.worldMapId)
        throw new Error('当前地图有未保存更改，请先保存。');
      const ok = await current.openMapForWork(request.worldMapId, request.workId);
      if (!ok) throw new Error('未能打开指定地图。');
      await tick();
      const ed = get().editor;
      const state = ed?.getState() ?? null;
      return {
        opened: true,
        worldMapId: ed?.info.worldMapId ?? request.worldMapId,
        revision: state?.revision ?? 0,
      };
    },
    create: async (request: {
      projectId: string;
      workId?: string;
      name: string;
      sizeMeters: number;
      resolution: number;
      baseElevation: number;
    }) => {
      const current = context(request.projectId);
      const targetWorkId = request.workId ?? current.workId;
      if (current.readOnly || !targetWorkId || needsSave(current.editor))
        throw new Error('请先选择作品并保存当前地图。');
      const invalid = validateBlankSpec(request);
      if (invalid) throw new Error(invalid);
      if (request.resolution > 384) throw new Error('此入口的分辨率上限为384。');
      if (
        !(await current.createMap({
          name: request.name,
          workId: targetWorkId,
          origin: 'BLANK',
          input: (id) => blankTerrainInput(id, request),
          unit: { unit: 'METER', abstractUnitsPerMeter: 1 },
        }))
      )
        throw new Error('地图未能创建。');
      await tick();
      const ed = get().editor;
      const state = ed?.getState() ?? null;
      return {
        created: true,
        worldMapId: ed?.info.worldMapId ?? '',
        revision: state?.revision ?? 0,
      };
    },
    buildLocation: async (
      request: Scope & { blueprint: LocationBlueprint },
    ): Promise<LocationBuildSummary> => {
      const ed = editor(request);
      return applyLocationBlueprint(ed, request.blueprint);
    },
    setElevation: (request: Scope & { point: MapPoint; height: number }) =>
      editor(request).ops.api.numeric(request.point, request.height),
    sample: (request: { projectId: string; worldMapId: string; east: number; north: number }) => {
      const ed = context(request.projectId).editor;
      if (!ed || ed.info.worldMapId !== request.worldMapId) throw new Error('请先打开指定地图。');
      return ed.ops.api.sample(request.east, request.north);
    },
    createObject: async (
      request: Scope & { kind: SceneObject['kind']; east: number; north: number },
    ) => {
      const ed = editor(request);
      const actions = unifiedSceneActions(ed.sceneEditor, ed.planning, (operation) =>
        ed.run(operation),
      );
      if (!ed.scene()) {
        const initialized = await actions.sceneInitialize();
        if (!initialized.ok) throw new Error(initialized.error.message);
      }
      const result = await actions.sceneCreate(request.kind, request.east, request.north);
      if (!result.ok) throw new Error(result.error.message);
      return { created: true, objectId: ed.sceneEditor.selected };
    },
    brush: (request: Scope & { path: readonly MapPoint[]; settings: BrushSettings }) =>
      editor(request).ops.api.brush(request.path, request.settings),
    sceneCommand: (request: Scope & { command: SceneCommand }) =>
      editor(request).ops.api.sceneCommand(request.command),
    expand: (request: Scope & { bounds: TerrainIndexBounds }) =>
      editor(request).ops.api.expand(request.bounds),
    history: (request: Scope & { undo: boolean }) => editor(request).ops.api.history(request.undo),
    save: async (request: Scope) => {
      const ed = editor(request);
      await ed.save();
      const state = ed.getState();
      if (state.saveError || state.saveConflict || state.dirty)
        throw new Error(state.saveError ?? '地图没有保存，请检查冲突。');
      return { saved: true, revision: state.savedRevision };
    },
  };
}

declare global {
  interface Window {
    hairuiboMapCreative?: ReturnType<typeof createMapCreativeApi>;
  }
}
