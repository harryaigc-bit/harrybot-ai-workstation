/**
 * The renderer side of the production host: the engine's storage protocol carried over the typed
 * `hairuiboAPI.worldMapV2` bridge. Nothing here knows a path; Main issues and revokes every grant.
 */
import type { WorldMapV2Api } from '@hairuibo/ipc-contracts';
import type { PagingHost } from '../../world-map-v2/paging-adapter';

export interface WorldMapHost extends PagingHost {
  portability(input: unknown): Promise<unknown>;
  onPortabilityProgress(handler: (value: unknown) => void): () => void;
  disconnect(): Promise<unknown>;
}

export function getWorldMapV2Api(): WorldMapV2Api {
  const api = (window as unknown as { hairuiboAPI?: { worldMapV2?: WorldMapV2Api } }).hairuiboAPI
    ?.worldMapV2;
  if (!api) throw new Error('世界地图服务不可用：应用没有提供 worldMapV2 接口');
  return api;
}

export function createWorldMapHost(api?: WorldMapV2Api): WorldMapHost {
  const current = (): WorldMapV2Api => api ?? getWorldMapV2Api();
  return {
    connect: (token) => current().connect(token),
    request: (input) => current().request(input),
    paging: (input) => current().paging(input),
    portability: (input) => current().portability(input),
    onPortabilityProgress: (handler) => current().onPortabilityProgress(handler),
    disconnect: () => current().disconnect(),
  };
}
