import { WORLD_MAP_V2_CHANNELS, WORLD_MAP_V2_EVENTS } from '@hairuibo/ipc-contracts';
import type {
  IpcChannel,
  IpcResponseMap,
  WorldMapV2Api,
  WorldMapV2ExitRequestEvent,
} from '@hairuibo/ipc-contracts';

type Subscribe = (channel: string, listener: (payload: unknown) => void) => () => void;
type Invoke = <T extends IpcChannel>(
  channel: T,
  ...args: unknown[]
) => Promise<T extends keyof IpcResponseMap ? IpcResponseMap[T] : unknown>;

/**
 * WorldMap V2 renderer API: one method per channel plus the two guarded events. Engine-protocol methods
 * (`request`, `paging`, `portability`) pass their payload through untouched; Main validates every field.
 */
export function createWorldMapV2Api(invoke: Invoke, subscribe: Subscribe): WorldMapV2Api {
  const C = WORLD_MAP_V2_CHANNELS;
  return {
    status: (r) => invoke(C.STATUS, r),
    catalogList: (r) => invoke(C.CATALOG_LIST, r),
    catalogCreate: (r) => invoke(C.CATALOG_CREATE, r),
    catalogSaved: (r) => invoke(C.CATALOG_SAVED, r),
    templateList: (r) => invoke(C.TEMPLATE_LIST, r),
    templateInstantiate: (r) => invoke(C.TEMPLATE_INSTANTIATE, r),
    packageImport: (r) => invoke(C.PACKAGE_IMPORT, r),
    connect: (token) => invoke(C.CONNECT, { token }),
    disconnect: () => invoke(C.DISCONNECT, {}),
    request: (input) => invoke(C.STORAGE, input),
    paging: (input) => invoke(C.PAGING, input),
    archiveDrafts: (r) => invoke(C.ARCHIVE_DRAFTS, r),
    portability: (input) => invoke(C.PORTABILITY, input),
    deliver: (r) => invoke(C.DELIVER, r),
    onPortabilityProgress: (handler) =>
      subscribe(WORLD_MAP_V2_EVENTS.PORTABILITY_PROGRESS, handler),
    setDirty: (r) => invoke(C.DIRTY_SET, r),
    onExit: (handler) =>
      subscribe(WORLD_MAP_V2_EVENTS.EXIT_REQUEST, (payload) =>
        handler(payload as WorldMapV2ExitRequestEvent),
      ),
    decideClose: (r) => invoke(C.EXIT_DECISION, r),
  };
}
