import {
  generateTerrain,
  proposeMeshConversion,
  type ImportSourceUnit,
} from '@hairuibo/world-map-core';
import type {
  TerrainSnapshot,
  TerrainSessionToken,
  TerrainEditReceipt,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import type { WorldMapDocumentSession } from './document-session';
import type { TerrainSourcingController } from './terrain-sourcing';
import type { ProjectionCoordinator } from './projection-coordinator';
import type { Terrain3DView } from './terrain-views';
import { importPngHeightmap, parseModelImport, type IndependentModelPreview } from './model-import';

/** Functional engineering controls; final layout/gestures await Open Design. */
export function mountTerrainPanel(
  parent: HTMLElement,
  session: WorldMapDocumentSession,
  sources: TerrainSourcingController,
  coordinator: ProjectionCoordinator,
  three: Terrain3DView,
): () => void {
  const events = new AbortController(),
    panel = document.createElement('details');
  panel.innerHTML = `<summary>Terrain sources / expansion / contours · engineering controls</summary>
  <div>New/import target lattice bounds: <input data-id="minX" type="number"><input data-id="minY" type="number"><input data-id="maxX" type="number"><input data-id="maxY" type="number">
  <label>Seed <input data-id="seed" value="hairuibo-v1"></label><label>Amplitude m <input data-id="amplitude" value="32" type="number"></label><label>Wavelength m <input data-id="wavelength" value="70" type="number"></label><button data-id="generate">Generate preview</button><button data-id="flat">Flat preview</button></div>
  <div><select data-id="direction"><option>NORTH</option><option>SOUTH</option><option>EAST</option><option>WEST</option></select><label>Extent cells <input data-id="extent" value="16" type="number"></label><select data-id="continuation"><option>NATURAL</option><option>FLAT</option></select><button data-id="expand">Expand once (undoable)</button><label><input data-id="auto" type="checkbox">Authorize brush-footprint expansion</label><button data-id="reset">Reset camera</button></div>
  <div><label>Contour interval m <input data-id="interval" type="number" value="8"></label><label>Min m <input data-id="contourMin" type="number" value="-128"></label><label>Max m <input data-id="contourMax" type="number" value="128"></label><button data-id="contours">Apply contour range</button><button data-id="autoContours">Auto range</button></div>
  <div>Heightmap: unsigned gray8/gray16 PNG only (decoded resolution must match target bounds). <input data-id="png" type="file" accept=".png"><label>Elevation offset <input data-id="offset" type="number" value="0"></label><label>Raw scale <input data-id="scale" type="number" value="1" step="0.01"></label><select data-id="unit"><option>METER</option><option>CENTIMETER</option><option>FOOT</option></select><select data-id="axis"><option>EAST_SOUTH</option><option>EAST_NORTH</option></select><label>NoData raw (blank=none) <input data-id="noData" type="number"></label></div>
  <div>Self-contained GLB/glTF / triangulated OBJ: <input data-id="model" type="file" accept=".glb,.gltf,.obj"><select data-id="modelAxis"><option>Y_UP</option><option>Z_UP</option></select><select data-id="intersection"><option>REJECT_MULTIPLE</option><option>HIGHEST</option><option>LOWEST</option></select><button data-id="convert">Preview heightfield conversion</button></div>
  <div><button data-id="accept">Accept terrain proposal (one undo)</button><button data-id="reject">Reject / cancel import</button><output data-id="message">No proposal. Camera never expands terrain.</output></div>`;
  parent.append(panel);
  const el = <T extends HTMLElement>(id: string): T => {
    const e = panel.querySelector(`[data-id="${id}"]`);
    if (!e) throw new Error(id);
    return e as T;
  };
  const val = (id: string): string => el<HTMLInputElement>(id).value,
    num = (id: string): number => Number(val(id));
  const message = (text: string): void => {
    el('message').textContent = text;
  };
  const d = session.terrain.describe();
  for (const id of ['minX', 'minY', 'maxX', 'maxY'] as const)
    el<HTMLInputElement>(id).value = String(d.bounds[id]);
  const input = (): TerrainSnapshot['terrain'] => ({
    ...session.snapshot().terrain,
    bounds: { minX: num('minX'), minY: num('minY'), maxX: num('maxX'), maxY: num('maxY') },
  });
  let proposal: { snapshot: TerrainSnapshot; token: TerrainSessionToken } | null = null,
    preview: IndependentModelPreview | null = null,
    importEpoch = 0;
  const current = (token: TerrainSessionToken): boolean =>
    !session.state().closed &&
    session.state().token.expectedRevision === token.expectedRevision &&
    session.state().token.sessionEpoch === token.sessionEpoch;
  const report = (result: TerrainV2Result<TerrainEditReceipt>): void => {
    message(result.ok ? `Applied draft ${result.value.draftRevision}` : result.error.message);
  };
  const listen = (id: string, event: string, fn: EventListener): void =>
    el(id).addEventListener(event, fn, { signal: events.signal });
  const cancel = (): void => {
    proposal = null;
    importEpoch++;
  };
  const previewTerrain = (
    snapshot: TerrainSnapshot,
    token: TerrainSessionToken,
    detail: string,
  ): void => {
    proposal = { snapshot, token };
    message(
      `${detail}; ${snapshot.samples.byteLength} sample bytes. Accept explicitly to replace terrain.`,
    );
  };
  listen('generate', 'click', () => {
    cancel();
    const token = session.state().token,
      p = generateTerrain(input(), {
        seed: val('seed'),
        amplitude: num('amplitude'),
        wavelength: num('wavelength'),
      });
    if (p.ok) previewTerrain(p.value, token, 'Seeded terrain proposal ready');
    else message(p.error.message);
  });
  listen('flat', 'click', () => {
    cancel();
    const token = session.state().token,
      p = generateTerrain(input(), {
        seed: val('seed'),
        amplitude: 0,
        wavelength: 1,
        baseElevation: num('offset'),
      });
    if (p.ok) previewTerrain(p.value, token, 'Flat terrain proposal ready');
    else message(p.error.message);
  });
  listen('expand', 'click', () => {
    cancel();
    report(
      sources.expand(
        val('direction') as 'NORTH' | 'SOUTH' | 'EAST' | 'WEST',
        num('extent'),
        val('continuation') as 'NATURAL' | 'FLAT',
      ),
    );
  });
  listen('reset', 'click', () => three.resetCamera());
  listen('contours', 'click', () => {
    try {
      coordinator.setContours({
        interval: num('interval'),
        minimum: num('contourMin'),
        maximum: num('contourMax'),
      });
      message('Display-only contour configuration applied');
    } catch (e) {
      message(String(e));
    }
  });
  listen('autoContours', 'click', () => coordinator.setContours(null));
  listen('png', 'change', () => {
    cancel();
    const epoch = importEpoch,
      token = session.state().token,
      file = el<HTMLInputElement>('png').files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      message('PNG file exceeds 4 MiB before read');
      return;
    }
    void file
      .arrayBuffer()
      .then((buffer) =>
        importPngHeightmap(
          new Uint8Array(buffer),
          {
            terrain: input(),
            sourceUnit: val('unit'),
            axis: val('axis'),
            elevationOffset: num('offset'),
            elevationScale: num('scale'),
            noData: val('noData') === '' ? null : num('noData'),
          },
          { isCurrent: () => epoch === importEpoch && current(token) },
        ),
      )
      .then((p) => {
        if (p.ok) previewTerrain(p.value, token, 'Calibrated PNG proposal ready');
        else message(p.error.message);
      })
      .catch((e) => message(String(e)));
  });
  listen('model', 'change', () => {
    cancel();
    const epoch = importEpoch,
      token = session.state().token,
      file = el<HTMLInputElement>('model').files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      message('Model file exceeds 8 MiB before read');
      return;
    }
    const format = file.name.split('.').at(-1)?.toUpperCase();
    if (format !== 'GLB' && format !== 'GLTF' && format !== 'OBJ') {
      message('Unsupported model format');
      return;
    }
    void file
      .arrayBuffer()
      .then((buffer) =>
        parseModelImport(
          { format, bytes: new Uint8Array(buffer), assetVersionId: crypto.randomUUID() },
          { isCurrent: () => epoch === importEpoch && current(token) },
        ),
      )
      .then((p) => {
        preview?.root.removeFromParent();
        preview?.dispose();
        preview = p;
        three.scene.add(p.root);
        three.render();
        message(
          `Independent import preview retained: ${p.assetVersionId}. ${p.limitations.join(' ')} Conversion is explicit.`,
        );
      })
      .catch((e) => message(String(e)));
  });
  listen('convert', 'click', () => {
    if (!preview) {
      message('Import a model first');
      return;
    }
    try {
      const token = session.state().token,
        p = proposeMeshConversion(preview.triangles(), {
          terrain: input(),
          sourceUnit: val('unit') as ImportSourceUnit,
          axis: val('modelAxis'),
          intersection: val('intersection'),
          transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        });
      if (p.ok) previewTerrain(p.value.snapshot, token, JSON.stringify(p.value.diagnostics));
      else message(p.error.message);
    } catch (e) {
      message(String(e));
    }
  });
  listen('accept', 'click', () => {
    if (!proposal) {
      message('No proposal');
      return;
    }
    const p = proposal;
    proposal = null;
    report(sources.accept(p.token, p.snapshot));
  });
  listen('reject', 'click', () => {
    cancel();
    message('Proposal rejected / pending import invalidated; terrain unchanged');
  });
  // Expose only the explicit authorisation switch to the stroke executor.
  panel.dataset['autoExpansion'] = 'false';
  listen('auto', 'change', () => {
    panel.dataset['autoExpansion'] = String(el<HTMLInputElement>('auto').checked);
  });
  return () => {
    cancel();
    events.abort();
    preview?.root.removeFromParent();
    preview?.dispose();
    panel.remove();
  };
}
