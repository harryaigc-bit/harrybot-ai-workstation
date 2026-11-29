import type { HairuiboAPI } from '../../preload/index';
import { createTerrainBindingApi } from '../world-map-3d/binding-api';
import type { TerrainBindingApi } from '../world-map-3d/terrain-binding';

/**
 * The only four Main-owned reads the 3D preview host may use. This is deliberately the
 * sealed production binding's own API type: the host adds no channel, no path access and
 * no mutable entity.
 */
export type WorldMap3DHostApi = TerrainBindingApi;

type HostApiSource = Pick<
  HairuiboAPI,
  | 'getCurrentProjectContext'
  | 'loadWorldMapRendererView'
  | 'getWorldMapTerrain'
  | 'readAssetVersionBytes'
>;

/** Thrown (and never shown raw) when the Preload bridge is absent or incomplete. */
export class HostApiUnavailableError extends Error {
  readonly code = 'HOST_API_UNAVAILABLE';
  constructor() {
    super('HOST_API_UNAVAILABLE');
  }
}

const REQUIRED = [
  'getCurrentProjectContext',
  'loadWorldMapRendererView',
  'getWorldMapTerrain',
  'readAssetVersionBytes',
] as const;

/**
 * The single place in the host that reads `window.hairuiboAPI`. The narrow ambient
 * `Window.hairuiboAPI` declaration does not include these methods, so the bridge is read
 * through an explicit cast and every method is checked before use.
 */
export function getWorldMap3DHostApi(): WorldMap3DHostApi {
  const bridge = (window as unknown as { hairuiboAPI?: Partial<HostApiSource> }).hairuiboAPI;
  if (!bridge || !REQUIRED.every((name) => typeof bridge[name] === 'function'))
    throw new HostApiUnavailableError();
  return createTerrainBindingApi(bridge as HostApiSource);
}
