import { generateOfflineScene } from '@hairuibo/world-map-core';
import type { GenerateSceneRequest, TerrainSnapshot } from '@hairuibo/shared-types';
self.onmessage = (
  event: MessageEvent<{ snapshot: TerrainSnapshot; request: GenerateSceneRequest }>,
) => {
  try {
    const { snapshot, request } = event.data,
      result = generateOfflineScene(snapshot, request, request.scope);
    self.postMessage(result.ok ? result.value : { error: result.error.message });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
