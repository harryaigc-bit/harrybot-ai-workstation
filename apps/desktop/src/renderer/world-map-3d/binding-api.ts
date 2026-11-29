import type { HairuiboAPI } from '../../preload/index';
import type { TerrainBindingApi } from './terrain-binding';
/** Existing approved reads only; no path access, channel invention or mutable entities. */
export function createTerrainBindingApi(
  api: Pick<
    HairuiboAPI,
    | 'getCurrentProjectContext'
    | 'loadWorldMapRendererView'
    | 'getWorldMapTerrain'
    | 'readAssetVersionBytes'
  >,
): TerrainBindingApi {
  return {
    getCurrentProjectContext: async () => {
      const c = await api.getCurrentProjectContext();
      return c ? { projectId: c.projectId, sessionId: c.sessionId } : null;
    },
    loadWorldMapRendererView: (r) => api.loadWorldMapRendererView(r),
    getWorldMapTerrain: (r) => api.getWorldMapTerrain(r),
    readAssetVersionBytes: (r) => api.readAssetVersionBytes(r),
  };
}
