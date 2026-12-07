import { FILM_PRODUCTION_CHANNELS, FILM_PRODUCTION_EVENTS } from '@hairuibo/ipc-contracts';
import type {
  FilmProductionApi,
  FilmProductionIpcRequestMap,
  FilmProductionIpcResponseMap,
  FilmRenderProgressEvent,
  IpcChannel,
  IpcResponseMap,
} from '@hairuibo/ipc-contracts';

type Channel = keyof FilmProductionIpcRequestMap;
type Subscribe = (channel: string, listener: (payload: unknown) => void) => () => void;

export function createFilmProductionApi(
  invokeChannel: <TChannel extends IpcChannel>(
    channel: TChannel,
    ...args: unknown[]
  ) => Promise<TChannel extends keyof IpcResponseMap ? IpcResponseMap[TChannel] : unknown>,
  subscribe: Subscribe,
): FilmProductionApi {
  const invoke = <TChannel extends Channel>(
    channel: TChannel,
    request: FilmProductionIpcRequestMap[TChannel],
  ): Promise<FilmProductionIpcResponseMap[TChannel]> =>
    invokeChannel(channel, request) as Promise<FilmProductionIpcResponseMap[TChannel]>;

  return {
    getDpLock: (request) => invoke(FILM_PRODUCTION_CHANNELS.DP_LOCK_GET, request),
    upsertDpLock: (request) => invoke(FILM_PRODUCTION_CHANNELS.DP_LOCK_UPSERT, request),
    copyDpLock: (request) => invoke(FILM_PRODUCTION_CHANNELS.DP_LOCK_COPY, request),
    syncDpLockFromScene: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.DP_LOCK_SYNC_FROM_SCENE, request),
    listDailies: (request) => invoke(FILM_PRODUCTION_CHANNELS.DAILIES_LIST, request),
    createDailiesTake: (request) => invoke(FILM_PRODUCTION_CHANNELS.DAILIES_CREATE, request),
    setCircleTake: (request) => invoke(FILM_PRODUCTION_CHANNELS.DAILIES_SET_CIRCLE, request),
    updateDailiesReview: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.DAILIES_UPDATE_REVIEW, request),
    archiveDailiesTake: (request) => invoke(FILM_PRODUCTION_CHANNELS.DAILIES_ARCHIVE, request),
    migrateLegacyDailies: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.DAILIES_MIGRATE_LEGACY, request),
    previewNleExport: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.NLE_EXPORT_PREVIEW, request),
    runNleExport: (request) => invoke(FILM_PRODUCTION_CHANNELS.NLE_EXPORT_RUN, request),
    listAssemblyCuts: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_LIST, request),
    getAssemblyCut: (request) => invoke(FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_GET, request),
    createAssemblyCut: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_CREATE, request),
    initAssemblyCutFromDailies: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_INIT_FROM_DAILIES, request),
    updateAssemblyCut: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_UPDATE, request),
    replaceAssemblyClips: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_REPLACE_CLIPS, request),
    archiveAssemblyCut: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_ARCHIVE, request),
    listLuts: (request) => invoke(FILM_PRODUCTION_CHANNELS.LUT_LIST, request),
    importCustomLut: (request) => invoke(FILM_PRODUCTION_CHANNELS.LUT_IMPORT_CUSTOM, request),
    getFfmpegStatus: (request) => invoke(FILM_PRODUCTION_CHANNELS.FFMPEG_STATUS, request),
    renderAssemblyCut: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_RENDER, request),
    cancelAssemblyRender: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_CANCEL_RENDER, request),
    synthesizeAudioFirst: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.AUDIO_FIRST_SYNTHESIZE, request),
    inspectSceneDialogue: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.AUDIO_SCENE_INSPECT, request),
    resynthesizeDialogueLine: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.AUDIO_RESYNTHESIZE_LINE, request),
    replaceDialogueLineAsset: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.AUDIO_REPLACE_LINE_ASSET, request),
    installFfmpeg: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.FFMPEG_INSTALL, request),
    composeSceneVideo: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.SCENE_COMPOSE_VIDEO, request),
    previewConcatScenes: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.CONCAT_SCENES_PREVIEW, request),
    exportConcatScenes: (request) =>
      invoke(FILM_PRODUCTION_CHANNELS.CONCAT_SCENES_EXPORT, request),
    onRenderProgress: (listener) =>
      subscribe(FILM_PRODUCTION_EVENTS.RENDER_PROGRESS, (payload) =>
        listener(payload as FilmRenderProgressEvent),
      ),
  };
}
