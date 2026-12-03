import { expect, it, vi } from 'vitest';
import { SceneProjection } from './scene-projection';
import type { SceneSessionPort } from './scene-session-port';
import type { Terrain2DView, Terrain3DView } from './terrain-views';

it('does not render through a detached 3D view after falling back to 2D', async () => {
  const render = vi.fn();
  const three = { lost: false, render } as unknown as Terrain3DView;
  const getContext = vi.fn(() => ({} as CanvasRenderingContext2D));
  const two = {
    canvas: { width: 100, height: 100, getContext } as unknown as HTMLCanvasElement,
    bounds: () => ({ minX: 0, maxX: 1, minY: 0, maxY: 1 }),
  } as unknown as Terrain2DView;
  const session = {
    state: () => ({ token: { sessionEpoch: 1, expectedRevision: 0 }, closed: false }),
    scene: () => null,
    terrain: {
      describe: () => ({
        coordinates: { originEast: 0, originNorth: 0, spacingEast: 1, spacingNorth: 1 },
      }),
    },
  } as unknown as SceneSessionPort;
  const projection = new SceneProjection(session, two, three);

  projection.setThreeView(null);
  await projection.draw();

  expect(projection.three).toBeNull();
  expect(getContext).toHaveBeenCalledWith('2d');
  expect(render).not.toHaveBeenCalled();
});
