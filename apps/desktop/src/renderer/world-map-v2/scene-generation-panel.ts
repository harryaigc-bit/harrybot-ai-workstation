import type { GenerateSceneRequest } from '@hairuibo/shared-types';
import { GENERATION_ELEMENTS } from '@hairuibo/world-map-core';
import {
  SceneGenerationController,
  offlineSceneWorkerExecutor,
} from './scene-generation-controller';
import type { WorldMapDocumentSession } from './document-session';
export function mountSceneGenerationPanel(
  parent: HTMLElement,
  session: WorldMapDocumentSession,
  changed: ConstructorParameters<typeof SceneGenerationController>[2],
): { controller: SceneGenerationController; dispose: () => void } {
  const panel = document.createElement('details'),
    events = new AbortController();
  panel.innerHTML =
    '<summary>Fictional scene generation · OFFLINE MOCK · live NOT_CONFIGURED</summary><textarea data-id="prompt">A mountain village with a valley, river, lake, roads, two buildings with floors and rooms, furniture, trees and obstacles</textarea><label>Seed<input data-id="seed" value="fictional-village-1"></label><select data-id="mode"><option>ADD</option><option>NEW_MAP</option><option>REPLACE_REGION</option></select><label><input data-id="confirmed" type="checkbox">Confirm replacing intersecting selected content</label><label>Index region [minX,minY,maxX,maxY]<input data-id="region" value="[-32,-32,32,32]"></label><button data-id="generate">Generate offline preview</button><button data-id="live">Live provider (NOT_CONFIGURED)</button><button data-id="accept">Accept as one undoable draft operation</button><button data-id="reject">Reject preview</button><button data-id="cancel">Cancel</button><pre data-id="preview"></pre><output data-id="status"></output>';
  parent.append(panel);
  const el = <T extends HTMLElement>(id: string): T =>
    panel.querySelector(`[data-id="${id}"]`) as T;
  el<HTMLInputElement>('region').value = JSON.stringify(
    Object.values(session.terrain.describe().bounds),
  );
  const controller = new SceneGenerationController(
    session,
    offlineSceneWorkerExecutor(
      () =>
        new Worker(new URL('./scene-generation.worker.ts', import.meta.url), { type: 'module' }),
    ),
    changed,
  );
  const request = (): GenerateSceneRequest => {
    const r = JSON.parse(el<HTMLInputElement>('region').value) as number[];
    return {
      schemaVersion: '2.5.0',
      requestId: crypto.randomUUID(),
      prompt: el<HTMLTextAreaElement>('prompt').value,
      scope: session.state().token,
      targetRegion: { minX: r[0] ?? NaN, minY: r[1] ?? NaN, maxX: r[2] ?? NaN, maxY: r[3] ?? NaN },
      unit: 'METER',
      allowedElements: [...GENERATION_ELEMENTS],
      mode: el<HTMLSelectElement>('mode').value as GenerateSceneRequest['mode'],
      replaceConfirmed: el<HTMLInputElement>('confirmed').checked,
      seed: el<HTMLInputElement>('seed').value,
      budgets: {
        maxObjects: 128,
        maxLayers: 16,
        maxTerrainSamples: 16384,
        maxPlanBytes: 64 * 1024 * 1024,
      },
    };
  };
  const on = (id: string, fn: () => void): void =>
    el(id).addEventListener(
      'click',
      () => {
        try {
          fn();
        } catch (e) {
          el('status').textContent = String(e);
        }
      },
      { signal: events.signal },
    );
  on('generate', () => {
    void controller.generate(request());
  });
  on('live', () => {
    void controller.generate(request(), 'LIVE');
  });
  on('accept', () => {
    const r = controller.accept();
    if (!r.ok) el('status').textContent = r.error.message;
  });
  on('reject', () => controller.reject());
  on('cancel', () => controller.cancel());
  let last = '';
  const timer = setInterval(() => {
    const key =
      controller.status + String(controller.error) + session.state().token.expectedRevision;
    if (key === last) return;
    last = key;
    el('status').textContent =
      `${controller.status}: ${controller.error ?? 'Manual Save required after acceptance'}`;
    const plan = controller.preview();
    el('preview').textContent = plan
      ? JSON.stringify(
          {
            provider: plan.provenance,
            adds: plan.generatedObjectIds.length,
            replaces: plan.replacedObjectIds.length,
            layers: plan.snapshot.scene?.layers.length,
            kinds: plan.snapshot.scene?.objects.map((o) => o.kind),
          },
          null,
          2,
        )
      : 'Preview does not modify the current document.';
  }, 100);
  return {
    controller,
    dispose: () => {
      clearInterval(timer);
      events.abort();
      controller.dispose();
      panel.remove();
    },
  };
}
