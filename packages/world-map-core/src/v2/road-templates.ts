import type { TerrainSnapshot, TerrainV2Result } from '@hairuibo/shared-types';
import { planSceneCommand } from './scene-commands';
import { failure } from './terrain-validation';
export const ROAD_TEMPLATES = Object.freeze({
  FOOTPATH: Object.freeze({ width: 1.5, height: 0.08, color: '#a78c64' }),
  STREET: Object.freeze({ width: 6, height: 0.2, color: '#666666' }),
  AVENUE: Object.freeze({ width: 12, height: 0.3, color: '#555555' }),
});
/** Engineering presets set physical geometry; they are independent of V1 navigation routes. */
export function previewRoadTemplate(
  snapshot: TerrainSnapshot,
  id: string,
  template: keyof typeof ROAD_TEMPLATES,
): TerrainV2Result<TerrainSnapshot> {
  const road = snapshot.scene?.objects.find((o) => o.id === id && o.kind === 'ROAD'),
    preset = ROAD_TEMPLATES[template];
  if (!road || !Object.hasOwn(ROAD_TEMPLATES, template))
    return failure('INVALID_COMMAND', 'Select a physical road and supported template');
  return planSceneCommand(snapshot, {
    kind: 'PUT_OBJECT',
    object: {
      ...road,
      color: preset.color,
      geometry: { ...road.geometry, width: preset.width, height: preset.height },
    },
  });
}
