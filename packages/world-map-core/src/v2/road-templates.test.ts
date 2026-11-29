import { describe, it, expect } from 'vitest';
import { snapshot, id } from './precision-test-fixtures';
import { makeSceneObject } from './scene-construction';
import { previewRoadTemplate, ROAD_TEMPLATES } from './road-templates';
describe('physical road templates', () => {
  it.each(Object.keys(ROAD_TEMPLATES) as (keyof typeof ROAD_TEMPLATES)[])(
    'sets %s geometry without changing IDs paths anchors or terrain',
    (template) => {
      const s = snapshot();
      if (!s.scene) throw new Error('scene');
      const road = makeSceneObject(id(100), id(10), 'ROAD', { east: 0, north: 0 });
      Object.assign(s, { scene: { ...s.scene, objects: [...s.scene.objects, road] } });
      const before = structuredClone(s),
        result = previewRoadTemplate(s, road.id, template);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const after = result.value.scene?.objects.find((o) => o.id === road.id);
      expect(after?.geometry.width).toBe(ROAD_TEMPLATES[template].width);
      expect(after?.geometry.points).toEqual(road.geometry.points);
      expect(after?.transform).toEqual(road.transform);
      expect(result.value.samples).toEqual(before.samples);
      expect(s).toEqual(before);
    },
  );
  it('rejects a non-road and locked layers', () => {
    const s = snapshot();
    expect(previewRoadTemplate(s, id(11), 'STREET').ok).toBe(false);
    if (!s.scene) throw new Error('scene');
    Object.assign(s, {
      scene: {
        ...s.scene,
        layers: s.scene.layers.map((l) => ({ ...l, locked: true })),
        objects: [makeSceneObject(id(100), id(10), 'ROAD', { east: 0, north: 0 })],
      },
    });
    expect(previewRoadTemplate(s, id(100), 'STREET').ok).toBe(false);
  });
});
