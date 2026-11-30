import { REFERENCE_LIBRARY_CHANNELS } from '@hairuibo/ipc-contracts';
import type {
  ReferenceLibraryApi,
  ReferenceLibraryIpcRequestMap,
  ReferenceLibraryIpcResponseMap,
  IpcChannel,
  IpcResponseMap,
} from '@hairuibo/ipc-contracts';

type Channel = keyof ReferenceLibraryIpcRequestMap;
export function createReferenceLibraryApi(
  invokeChannel: <TChannel extends IpcChannel>(
    channel: TChannel,
    ...args: unknown[]
  ) => Promise<TChannel extends keyof IpcResponseMap ? IpcResponseMap[TChannel] : unknown>,
): ReferenceLibraryApi {
  const invoke = <TChannel extends Channel>(
    channel: TChannel,
    request: ReferenceLibraryIpcRequestMap[TChannel],
  ): Promise<ReferenceLibraryIpcResponseMap[TChannel]> =>
    invokeChannel(channel, request) as Promise<ReferenceLibraryIpcResponseMap[TChannel]>;
  return {
    STATUS: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.STATUS, request),
    VERIFY: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.VERIFY, request),
    CHECK_UPDATE: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.CHECK_UPDATE, request),
    DOWNLOAD: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.DOWNLOAD, request),
    CATALOG: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.CATALOG, request),
    FACETS: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.FACETS, request),
    LIST: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.LIST, request),
    TREE: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.TREE, request),
    ENTRIES: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.ENTRIES, request),
    GET: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.GET, request),
    SEARCH: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.SEARCH, request),
    BRIEF_HITS: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.BRIEF_HITS, request),
    CHOOSE_DIRECTORY: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.CHOOSE_DIRECTORY, request),
    RESET_DIRECTORY: (request) => invoke(REFERENCE_LIBRARY_CHANNELS.RESET_DIRECTORY, request),
  };
}
