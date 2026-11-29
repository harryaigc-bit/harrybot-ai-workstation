import {
  previewBuildingFloorCount,
  previewRoadTemplate,
  ROAD_TEMPLATES,
} from '@hairuibo/world-map-core';
import type { TerrainV2Result } from '@hairuibo/shared-types';
import type { SceneEditor } from './scene-editor';
export function bindBuildingPanel(
  parent: HTMLElement,
  editor: SceneEditor,
  report: (value: TerrainV2Result<unknown>) => void,
  signal: AbortSignal,
): void {
  const row = document.createElement('div');
  row.innerHTML =
    '<label>New floor count<input data-id="floor-count" value="3" type="number" min="1" max="64"></label><label>Floor spacing m<input data-id="floor-height" value="3" type="number" min="0.4"></label><label><input data-id="remove-upper" type="checkbox">Confirm removal of upper-floor subtrees</label><button data-id="apply-floors">Apply floor count to selected procedural building</button>';
  parent.append(row);
  const roads = document.createElement('div');
  roads.innerHTML =
    '<label>Physical road preset<select data-id="road-template"><option>FOOTPATH</option><option>STREET</option><option>AVENUE</option></select></label><button data-id="apply-road-template">Apply to selected road</button>';
  parent.append(roads);
  roads
    .querySelector('button')
    ?.addEventListener(
      'click',
      () =>
        report(
          editor.apply(
            previewRoadTemplate(
              editor.session.snapshot(),
              editor.selected ?? '',
              (roads.querySelector('select') as HTMLSelectElement)
                .value as keyof typeof ROAD_TEMPLATES,
            ),
          ),
        ),
      { signal },
    );
  row.querySelector('[data-id="apply-floors"]')?.addEventListener(
    'click',
    () => {
      const value = (id: string): HTMLInputElement =>
          row.querySelector(`[data-id="${id}"]`) as HTMLInputElement,
        count = Number(value('floor-count').value);
      if (!Number.isSafeInteger(count) || count < 1 || count > 64) {
        report({
          ok: false,
          error: { code: 'INVALID_COMMAND', message: 'Floor count must be1..64' },
        });
        return;
      }
      report(
        editor.apply(
          previewBuildingFloorCount(
            editor.session.snapshot(),
            editor.selected ?? '',
            count,
            Number(value('floor-height').value),
            Array.from({ length: count * 2 }, () => crypto.randomUUID()),
            value('remove-upper').checked,
          ),
        ),
      );
    },
    { signal },
  );
}
