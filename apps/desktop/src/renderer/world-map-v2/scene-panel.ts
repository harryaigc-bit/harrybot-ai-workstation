import { bindPrecisionPanel } from './precision-panel';
import type { SceneObject, TerrainV2Result } from '@hairuibo/shared-types';
import { emptyScene } from '@hairuibo/world-map-core';
import type { SceneEditor } from './scene-editor';
import type { SceneProjection } from './scene-projection';
import { parseModelImport } from './model-import';
import { bindBuildingPanel } from './building-panel';

export function focusSceneObject(
  object: SceneObject,
  projection: SceneProjection,
  redraw: () => void,
): void {
  const three = projection.three;
  if (three && !three.lost) {
    three.focus(object.transform);
    return;
  }
  const coordinates = projection.session.terrain.describe().coordinates,
    bounds = projection.two.bounds(),
    cx = (object.transform.east - coordinates.originEast) / coordinates.spacingEast,
    cy = (object.transform.north - coordinates.originNorth) / coordinates.spacingNorth,
    halfWidth = (bounds.maxX - bounds.minX) / 2,
    halfHeight = (bounds.maxY - bounds.minY) / 2;
  projection.two.setBounds({
    minX: cx - halfWidth,
    maxX: cx + halfWidth,
    minY: cy - halfHeight,
    maxY: cy + halfHeight,
  });
  redraw();
}

export function mountScenePanel(
  parent: HTMLElement,
  editor: SceneEditor,
  projection: SceneProjection,
  redraw: () => void,
): {
  dispose: () => void;
  refresh: () => void;
  point: (p: { east: number; north: number }) => boolean;
} {
  const panel = document.createElement('details'),
    events = new AbortController();
  panel.innerHTML = `<summary>Semantic scene / precision / selective history · engineering</summary>
  <button data-id="init">Initialize layers</button><select data-id="layer"></select><button data-id="visible">Toggle layer visibility</button><button data-id="locked">Toggle lock</button><button data-id="order">Move layer up</button>
  <div><label>Pointer scene operation <select data-id="pointer"><option>Terrain</option><option>Select</option><option>Move selected</option><option>Place</option></select></label><select data-id="kind"><option>BUILDING</option><option>ROAD</option><option>RIVER</option><option>LAKE</option><option>TREE</option><option>FENCE</option><option>OBSTACLE</option><option>FURNITURE</option></select><select data-id="construction"><option>NONE</option><option>GRADE</option><option>CARVE</option></select><label>Depth <input data-id="depth" value="2" type="number"></label><label>Floors <input data-id="floors" value="3" type="number"></label><button data-id="create">Create at E/N</button></div>
  <div><select data-id="object"></select><label>E/localX<input data-id="east" type="number" value="0"></label><label>N/localY<input data-id="north" type="number" value="0"></label><label>Up<input data-id="up" type="number" value="0"></label><label>Rotation°<input data-id="rotation" type="number" value="0"></label><label>Scale<input data-id="scale" type="number" value="1"></label><select data-id="anchor"><option>FOLLOW_TERRAIN</option><option>FIXED_WORLD</option></select><button data-id="transform">Apply transform</button><button data-id="delete">Delete subtree</button><button data-id="focus">Focus selection</button></div>
  <div><label>Geometry height<input data-id="height" value="9" type="number"></label><label>Width<input data-id="width" value="3" type="number"></label><label><input data-id="curved" type="checkbox">Curved path</label><label>Local polygon/path control points JSON <input data-id="points" style="width:450px" value='[{"east":-5,"north":-4},{"east":5,"north":-4},{"east":5,"north":4},{"east":-5,"north":4}]'></label><button data-id="geometry">Apply geometry/room layout</button><button data-id="cutaway">Toggle cutaway building</button><button data-id="floor">Show selected floor</button></div>
  <div>Replace selected representation (stable ID/children):<input data-id="model" type="file" accept=".glb,.gltf,.obj"><label>Repeat spacing m<input data-id="spacing" value="8" type="number"></label><button data-id="repeat">Trees along selected path</button><button data-id="area">Trees inside selected area</button></div>
  <div><label>Precision region [minX,minY,maxX,maxY]<input data-id="region" value="[-4,-4,4,4]" style="width:180px"></label><label>Grade%<input data-id="grade" value="10" type="number"></label><button data-id="slope">Preview E/W slope</button><label>Elevation controls JSON<input data-id="controls" value='[{"east":0,"north":0,"elevation":12}]' style="width:320px"></label><button data-id="controlsPreview">Preview elevation controls</button><label>Uniform factor<input data-id="factor" value="2" type="number"></label><button data-id="rescale">Preview geometry rescale</button><button data-id="accept">Accept precision preview</button><button data-id="reject">Reject</button></div>
  <div><select data-id="unit"><option>METER</option><option>KILOMETER</option><option>ABSTRACT</option></select><label>Abstract units/m<input data-id="abstract" value="1" type="number"></label><button data-id="units">Display units only</button><button data-id="checkpoint">Capture history preview</button><select data-id="restoreKind"><option>OBJECT</option><option>SUBTREE</option><option>LAYER</option><option>TERRAIN_REGION</option></select><button data-id="restore">Preview selective restore</button></div><output data-id="message"></output>`;
  parent.append(panel);
  const el = <T extends HTMLElement>(id: string): T => {
    const e = panel.querySelector(`[data-id="${id}"]`);
    if (!e) throw new Error(id);
    return e as T;
  };
  const val = (id: string): string => el<HTMLInputElement>(id).value,
    num = (id: string): number => Number(val(id)),
    message = (s: string): void => {
      el('message').textContent = s;
    };
  const current = (): SceneObject | undefined =>
    editor.session.scene()?.objects.find((o) => o.id === editor.selected);
  const refresh = (): void => {
    const scene = editor.session.scene() ?? emptyScene();
    el('layer').replaceChildren(...scene.layers.slice().sort((a, b) => a.order - b.order).map(
      (layer) => new Option(`${layer.category} ${layer.visible ? 'shown' : 'hidden'} ${layer.locked ? 'locked' : ''}`, layer.id),
    ));
    if (editor.activeLayer) el<HTMLSelectElement>('layer').value = editor.activeLayer;
    el('object').replaceChildren(new Option('Select object', ''), ...scene.objects.map(
      (object) => new Option(`${object.kind} ${object.id.slice(0, 8)} ${object.parentId ? 'child' : ''}`, object.id),
    ));
    if (editor.selected) el<HTMLSelectElement>('object').value = editor.selected;
  };
  const report = (r: TerrainV2Result<unknown>): void => {
    message(r.ok ? 'Applied one undoable draft operation' : r.error.message);
    refresh();
  };
  bindBuildingPanel(panel, editor, report, events.signal);
  const listen = (id: string, event: string, fn: () => void): void =>
    el(id).addEventListener(
      event,
      () => {
        try {
          fn();
        } catch (e) {
          message(String(e));
        }
      },
      { signal: events.signal },
    );
  listen('init', 'click', () => report(editor.initialize()));
  listen('layer', 'change', () => {
    editor.activeLayer = val('layer');
  });
  for (const action of ['visible', 'locked', 'order'])
    listen(action, 'click', () => {
      const l = editor.session.scene()?.layers.find((l) => l.id === val('layer'));
      if (l)
        report(
          editor.command({
            kind: 'PUT_LAYER',
            layer: {
              ...l,
              ...(action === 'visible'
                ? { visible: !l.visible }
                : action === 'locked'
                  ? { locked: !l.locked }
                  : { order: l.order - 1 }),
            },
          }),
        );
    });
  const select = (): void => {
    editor.selected = val('object') || null;
    projection.selected = editor.selected;
    const o = current();
    if (o) {
      for (const k of ['east', 'north', 'up', 'rotation', 'scale'] as const)
        el<HTMLInputElement>(k).value = String(o.transform[k]);
      el<HTMLInputElement>('points').value = JSON.stringify(o.geometry.points);
      el<HTMLInputElement>('height').value = String(o.geometry.height);
      el<HTMLInputElement>('width').value = String(o.geometry.width);
      el<HTMLSelectElement>('anchor').value = o.anchor;
    }
    redraw();
  };
  listen('object', 'change', select);
  listen('create', 'click', () =>
    report(
      editor.create(
        val('kind') as SceneObject['kind'],
        { east: num('east'), north: num('north') },
        val('construction') as 'NONE' | 'GRADE' | 'CARVE',
        num('depth'),
        num('floors'),
      ),
    ),
  );
  listen('transform', 'click', () => {
    const o = current();
    if (o)
      report(
        editor.command({
          kind: 'PUT_OBJECT',
          object: {
            ...o,
            anchor: val('anchor') as SceneObject['anchor'],
            transform: {
              east: num('east'),
              north: num('north'),
              up: num('up'),
              rotation: num('rotation'),
              scale: num('scale'),
            },
          },
        }),
      );
  });
  listen('geometry', 'click', () => {
    const o = current();
    if (o)
      report(
        editor.command({
          kind: 'PUT_OBJECT',
          object: {
            ...o,
            geometry: {
              ...o.geometry,
              height: num('height'),
              width: num('width'),
              points: JSON.parse(val('points')) as SceneObject['geometry']['points'],
              curved: el<HTMLInputElement>('curved').checked,
            },
          },
        }),
      );
  });
  listen('delete', 'click', () => {
    if (editor.selected) report(editor.command({ kind: 'DELETE_SUBTREE', id: editor.selected }));
  });
  listen('focus', 'click', () => {
    const o = current();
    if (o) focusSceneObject(o, projection, redraw);
  });
  listen('cutaway', 'click', () => {
    const o = current();
    if (o?.kind === 'BUILDING') {
      projection.cutaway = projection.cutaway ? null : o.id;
      redraw();
    }
  });
  listen('floor', 'click', () => {
    const o = current();
    if (o?.kind === 'FLOOR') {
      projection.cutaway = o.parentId;
      projection.floor = o.id;
      redraw();
    }
  });
  const disposePrecision = bindPrecisionPanel({
    editor,
    val,
    num,
    message,
    listen,
    redraw,
    report,
  });
  listen('model', 'change', () => {
    const file = el<HTMLInputElement>('model').files?.[0],
      id = editor.selected,
      token = editor.session.state().token;
    if (!file || !id) return;
    if (file.size > 8 * 1024 * 1024) throw new Error('Model input budget');
    const format = file.name.split('.').at(-1)?.toUpperCase();
    if (format !== 'OBJ' && format !== 'GLB' && format !== 'GLTF') throw new Error('Model format');
    void file
      .arrayBuffer()
      .then((b) =>
        parseModelImport(
          { format, bytes: new Uint8Array(b), assetVersionId: crypto.randomUUID() },
          {
            isCurrent: () =>
              editor.session.state().token.expectedRevision === token.expectedRevision &&
              !editor.session.state().closed,
          },
        ),
      )
      .then((p) => {
        report(
          editor.replaceModel(id, {
            versionId: p.assetVersionId,
            format,
            bytes: p.originalBytes(),
          }),
        );
        p.dispose();
      })
      .catch((e) => message(String(e)));
  });
  // Repeated objects use the same validated atomic batch and retain independent IDs.
  for (const action of ['repeat', 'area'])
    listen(action, 'click', () => {
      const o = current();
      if (!o) return;
      const spacing = num('spacing');
      if (!Number.isFinite(spacing) || spacing <= 0) throw new Error('Invalid spacing');
      void import('./scene-arrangement').then(({ arrangeObjects }) =>
        report(arrangeObjects(editor, o, action === 'repeat' ? 'PATH' : 'AREA', spacing)),
      );
    });
  refresh();
  return {
    dispose: () => {
      events.abort();
      disposePrecision();

      panel.remove();
    },
    refresh,
    point: (p) => {
      const mode = val('pointer');
      if (mode === 'Terrain') return false;
      if (mode === 'Select') {
        editor.selected = projection.pick(p);
        refresh();
        el<HTMLSelectElement>('object').value = editor.selected ?? '';
        select();
      } else if (mode === 'Move selected') {
        const o = current();
        if (o) {
          if (o.parentId) message('Use local numeric transforms for nested content');
          else
            report(
              editor.command({
                kind: 'PUT_OBJECT',
                object: { ...o, transform: { ...o.transform, ...p } },
              }),
            );
        }
      } else
        report(
          editor.create(
            val('kind') as SceneObject['kind'],
            p,
            val('construction') as 'NONE' | 'GRADE' | 'CARVE',
            num('depth'),
            num('floors'),
          ),
        );
      return true;
    },
  };
}
