import { expect, it, vi } from 'vitest';
import type { SceneObject } from '@hairuibo/shared-types';
import { focusSceneObject } from './scene-panel';
import type { SceneProjection } from './scene-projection';

it('focuses the selected object through the 2D view after 3D is detached', () => {
  const setBounds = vi.fn();
  const projection = {
    three: null,
    session: {
      terrain: {
        describe: () => ({
          coordinates: {
            originEast: 100,
            originNorth: 200,
            spacingEast: 2,
            spacingNorth: 4,
          },
        }),
      },
    },
    two: {
      bounds: () => ({ minX: 0, maxX: 100, minY: -50, maxY: 50 }),
      setBounds,
    },
  } as unknown as SceneProjection;
  const object = { transform: { east: 120, north: 180 } } as unknown as SceneObject;
  const redraw = vi.fn();

  focusSceneObject(object, projection, redraw);

  expect(setBounds).toHaveBeenCalledWith({ minX: -40, maxX: 60, minY: -55, maxY: 45 });
  expect(redraw).toHaveBeenCalledOnce();
});
