import type { TerrainEditReceipt, ScenePoint } from '@hairuibo/shared-types';
import type { SceneSessionPort as WorldMapDocumentSession } from './scene-session-port';
import type { Terrain2DView, Terrain3DView } from './terrain-views';
import type { SceneEditor } from './scene-editor';
import type { SceneProjection } from './scene-projection';
import { DirectSceneController } from './direct-scene-controller';
import { DirectSelectionController } from './direct-selection-controller';
import { DirectOverlay } from './direct-overlay';

export function mountDirectPanel(
  parent: HTMLElement,
  session: WorldMapDocumentSession,
  two: Terrain2DView,
  three: Terrain3DView,
  editor: SceneEditor,
  projection: SceneProjection,
  changed: (r: TerrainEditReceipt) => void,
  prepare?: () => Promise<void>,
): {
  scene: DirectSceneController;
  selection: DirectSelectionController;
  pointer(
    view: 'two' | 'three',
    type: 'DOWN' | 'MOVE' | 'UP' | 'CANCEL',
    event: PointerEvent,
    point: ScenePoint | null,
  ): boolean;
  refresh(): void;
  cancel(): void;
  dispose(): void;
} {
  const scene = new DirectSceneController(session, changed),
    selection = new DirectSelectionController(session),
    overlay = new DirectOverlay(session, two, three);
  const panel = document.createElement('details'),
    events = new AbortController();
  panel.id = 'direct-tools';
  panel.innerHTML = `<summary>Direct map editing · DEVELOPMENT ONLY · provisional controls</summary>
  <select data-id="tool"><option>ROAD</option><option>RIVER</option><option>LAKE</option><option>BUILDING</option><option>ROOM</option><option>FURNITURE</option><option>EXPORT_RECT</option><option>EXPORT_POLYGON</option></select>
  <select data-id="construction"><option>NONE</option><option>GRADE</option><option>CARVE</option></select><label>Depth m<input data-id="depth" value="2" type="number"></label><label>Floors<input data-id="floors" value="2" type="number"></label>
  <button data-id="start">Start drawing</button><button data-id="finish">Finish / Enter</button><button data-id="cancel">Cancel / Escape</button><button data-id="select">Select / drag handles</button>
  <div><label>Grid m<input data-id="grid" value="0" min="0" type="number"></label><label><input data-id="readonly" type="checkbox">Read-only</label><select data-id="object"></select><button data-id="choose">Select object/floor/room</button><button data-id="cutaway">Cutaway selected building/floor</button><button data-id="full">Full building view</button></div>
  <div><label>Vertex<input data-id="vertex" value="0" min="0" type="number"></label><button data-id="insert">Insert after vertex</button><button data-id="remove">Remove vertex</button><label>Width m<input data-id="width" value="3" type="number"></label><label>Height m<input data-id="height" value="6" type="number"></label><label>Rotation°<input data-id="rotation" value="0" type="number"></label><label>Scale<input data-id="scale" value="1" type="number"></label><button data-id="properties">Apply selected properties</button></div>
  <p>Click points; Enter confirms. Drag selected handles or objects. Escape, blur and context loss cancel previews. Interior points use parent-local coordinates. Explicit Save is required. Export rectangles confirm on release; polygons use Finish. Included geometry is outlined cyan; intersecting buildings remain whole.</p><output data-id="status"></output>`;
  parent.append(panel);
  const el = <T extends HTMLElement>(id: string): T =>
    panel.querySelector(`[data-id="${id}"]`) as T;
  const value = (id: string): string => el<HTMLInputElement>(id).value;
  const num = (id: string): number => Number(value(id));
  let exporting = false,
    selectedVertex: number | undefined;
  const active = (): boolean =>
    (document.getElementById('interaction') as HTMLSelectElement).value === 'Direct';
  const interaction = (): void => {
    const select = document.getElementById('interaction') as HTMLSelectElement;
    if (select.value === 'Direct') return;
    select.value = 'Direct';
    select.dispatchEvent(new Event('change'));
  };
  const refresh = (): void => {
    const current = value('object'),
      objects = session.scene()?.objects ?? [];
    el('object').replaceChildren(
      ...objects.map((o) => {
        const option = document.createElement('option');
        option.value = o.id;
        option.textContent = `${o.kind} ${o.id.slice(0, 8)}`;
        return option;
      }),
    );
    el<HTMLSelectElement>('object').value = scene.selected ?? current;
    const s = scene.state(),
      e = selection.state();
    overlay.draw(
      exporting ? e.handles : s.handles,
      exporting ? e.cursor : s.cursor,
      exporting || s.previewObject?.geometry.type === 'POLYGON',
      exporting ? e.footprints.map((f) => f.points) : [],
    );
    el('status').textContent =
      `${exporting ? e.mode : s.mode} · length ${s.pathLength.toFixed(2)} m · ${e.includedObjectIds.length} included objects · ${e.retainedBuildingIds.length} whole buildings · ${s.error ?? e.error ?? ''}`;
  };
  const cancel = (): void => {
    scene.cancel();
    selection.cancel();
    refresh();
  };
  const finish = (): void => {
    const result = exporting ? selection.finish() : scene.finish();
    if (result.ok && exporting) {
      const input = document.querySelector<HTMLInputElement>(
        '#portability-controls [data-id="selection"]',
      );
      if (input) input.value = JSON.stringify(selection.selection());
    }
    editor.selected = scene.selected;
    projection.selected = scene.selected;
    refresh();
  };
  const on = (id: string, fn: () => void): void =>
    el(id).addEventListener(
      'click',
      () => {
        if (id === 'cancel') {
          fn();
          return;
        }
        if (prepare) {
          if (['start', 'select', 'choose'].includes(id)) interaction();
          const controls = [
            ...panel.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>(
              'input,button,select',
            ),
          ]
            .filter((control) => control.dataset['id'] !== 'cancel')
            .map((control) => ({ control, disabled: control.disabled }));
          controls.forEach(({ control }) => {
            control.disabled = true;
          });
          panel.dataset['pending'] = 'true';
          void prepare()
            .then(fn)
            .catch((error) => {
              el('status').textContent = String(error);
            })
            .finally(() => {
              controls.forEach(({ control, disabled }) => {
                control.disabled = disabled;
              });
              panel.dataset['pending'] = 'false';
            });
        } else
          try {
            fn();
          } catch (error) {
            el('status').textContent = String(error);
          }
      },
      { signal: events.signal },
    );
  on('start', () => {
    interaction();
    scene.gridSize = selection.gridSize = num('grid');
    scene.readOnly = el<HTMLInputElement>('readonly').checked;
    const tool = value('tool');
    exporting = tool.startsWith('EXPORT_');
    if (exporting) selection.start(tool === 'EXPORT_RECT' ? 'RECT' : 'POLYGON');
    else
      scene.start(tool as Parameters<typeof scene.start>[0], {
        construction: value('construction') as 'NONE' | 'GRADE' | 'CARVE',
        depth: num('depth'),
        floors: num('floors'),
        ...(scene.selected ? { parentId: scene.selected } : {}),
      });
    refresh();
  });
  const construction = document.createElement('button');
  construction.dataset['id'] = 'construct';
  construction.textContent = 'Apply construction to selected road/water (NONE follows terrain)';
  panel.append(construction);
  on('construct', () => {
    scene.construct(value('construction') as 'NONE' | 'GRADE' | 'CARVE', num('depth'));
    refresh();
  });
  on('finish', finish);
  on('cancel', cancel);
  on('select', () => {
    interaction();
    cancel();
    exporting = false;
    refresh();
  });
  const choose = (id: string | null): void => {
    scene.select(id);
    editor.selected = scene.selected;
    projection.selected = scene.selected;
    const o = session.scene()?.objects.find((o) => o.id === scene.selected);
    if (o)
      for (const [key, n] of Object.entries({
        width: o.geometry.width,
        height: o.geometry.height,
        rotation: o.transform.rotation,
        scale: o.transform.scale,
      }))
        el<HTMLInputElement>(key).value = String(n);
    refresh();
  };
  on('choose', () => {
    const id = value('object');
    interaction();
    exporting = false;
    choose(id);
  });
  on('properties', () => {
    scene.updateProperties({
      width: num('width'),
      height: num('height'),
      rotation: num('rotation'),
      scale: num('scale'),
    });
    refresh();
  });
  on('cutaway', () => {
    const o = session.scene()?.objects.find((o) => o.id === scene.selected);
    if (o?.kind === 'BUILDING') {
      projection.cutaway = o.id;
      projection.floor = null;
    } else if (o?.kind === 'FLOOR') {
      projection.cutaway = o.parentId;
      projection.floor = o.id;
    }
    void projection.draw();
    refresh();
  });
  on('full', () => {
    projection.cutaway = null;
    projection.floor = null;
    void projection.draw();
    refresh();
  });
  on('remove', () => {
    if (exporting) selection.removeVertex(num('vertex'));
    else scene.removeVertex(num('vertex'));
    refresh();
  });
  on('insert', () => {
    const points = exporting ? selection.state().handles : scene.state().handles,
      i = num('vertex'),
      a = points[i],
      b = points[(i + 1) % points.length];
    if (a && b) {
      const p = { east: (a.east + b.east) / 2, north: (a.north + b.north) / 2 };
      if (exporting) selection.insertVertex(i + 1, p);
      else scene.insertVertex(i + 1, p);
    }
    refresh();
  });
  el('readonly').addEventListener(
    'change',
    () => {
      scene.readOnly = el<HTMLInputElement>('readonly').checked;
      cancel();
    },
    { signal: events.signal },
  );
  window.addEventListener('blur', cancel, { signal: events.signal });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') cancel();
      if (active() && e.key === 'Enter' && !(e.target instanceof HTMLInputElement)) {
        if (prepare)
          void prepare()
            .then(finish)
            .catch((error) => {
              el('status').textContent = String(error);
            });
        else finish();
      }
    },
    { signal: events.signal },
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) cancel();
    },
    { signal: events.signal },
  );
  const pointer = (
    view: 'two' | 'three',
    type: 'DOWN' | 'MOVE' | 'UP' | 'CANCEL',
    e: PointerEvent,
    p: ScenePoint | null,
  ): boolean => {
    if (!active()) return false;
    if (!p || type === 'CANCEL') {
      if (type !== 'MOVE') cancel();
      return true;
    }
    if (type === 'DOWN') {
      const state = exporting ? selection.state() : scene.state();
      selectedVertex = overlay.vertex(view, e.clientX, e.clientY, state.handles);
      if (selectedVertex !== undefined) {
        el<HTMLInputElement>('vertex').value = String(selectedVertex);
      }
      if (!exporting && scene.state().mode === 'IDLE' && selectedVertex === undefined) {
        const hit = projection.pick(p);
        choose(hit);
        if (hit) scene.beginMove(e.pointerId, p);
      }
    }
    const input = {
      type,
      pointerId: e.pointerId,
      point: p,
      ...(selectedVertex !== undefined ? { vertexIndex: selectedVertex } : {}),
    };
    if (exporting) selection.handlePointer(input);
    else scene.handlePointer(input);
    if (type === 'UP') {
      selectedVertex = undefined;
      if (exporting && selection.selection()) {
        const input = document.querySelector<HTMLInputElement>(
          '#portability-controls [data-id="selection"]',
        );
        if (input) input.value = JSON.stringify(selection.selection());
      }
      editor.selected = scene.selected;
      projection.selected = scene.selected;
    }
    refresh();
    return true;
  };
  refresh();
  return {
    scene,
    selection,
    pointer,
    refresh,
    cancel,
    dispose: (): void => {
      events.abort();
      scene.cancel();
      selection.clear();
      overlay.dispose();
      panel.remove();
    },
  };
}
