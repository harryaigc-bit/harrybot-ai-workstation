import { getGeneralLibrary } from './general-library';
import {
  SERIES_BIBLE_CHANNELS as C,
  SERIES_BIBLE_WRITE_CHANNELS,
  type SeriesBibleGetRequest,
  type SeriesBibleListRequest,
  type SeriesBibleMaterializePartsRequest,
  type SeriesBibleSaveRequest,
} from '@hairuibo/ipc-contracts';
import { int, listOf, nullable, obj, oneOf, str, text } from './request-schema';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectScopedDeps,
} from './project-scoped-ipc';
import { SeriesBibleService } from './series-bible-service';

export function registerSeriesBibleHandlers(
  deps: ProjectScopedDeps = defaultProjectScopedDeps(),
): () => void {
  const registrar = createProjectScopedRegistrar(deps);
  const write = (channel: string): boolean => SERIES_BIBLE_WRITE_CHANNELS.includes(channel);

  registrar.handle(
    C.LIST,
    { optional: { platform: oneOf(['MOVIE', 'SHORT_DRAMA']) } },
    { write: write(C.LIST) },
    ({ request, db }) => {
      const r = request as unknown as SeriesBibleListRequest;
      return new SeriesBibleService(db).list(r.projectId, r.platform);
    },
  );

  registrar.handle(
    C.GET,
    {
      required: {
        platform: oneOf(['MOVIE', 'SHORT_DRAMA']),
        seriesName: str(160),
      },
    },
    { write: write(C.GET) },
    ({ request, db }) => {
      const r = request as unknown as SeriesBibleGetRequest;
      return new SeriesBibleService(db).get(r.projectId, r.platform, r.seriesName);
    },
  );

  registrar.handle(
    C.SAVE,
    {
      required: {
        platform: oneOf(['MOVIE', 'SHORT_DRAMA']),
        seriesName: str(160),
        targetPartsCount: int(1, 200),
      },
      optional: {
        previousSeriesName: str(160),
        totalTargetMinutes: nullable(int(1, 1_000_000)),
        genre: text(500),
        tone: text(500),
        seriesPremise: text(20_000),
        arcs: listOf(obj, 500),
        partsPlan: listOf(obj, 500),
        sharedWorld: obj,
        sharedAssetIds: listOf(str(128), 5000),
        castMatrix: listOf(obj, 1000),
        expectedRevision: int(0, 1_000_000),
      },
    },
    { write: write(C.SAVE) },
    ({ request, db }) => {
      const r = request as unknown as SeriesBibleSaveRequest;
      return new SeriesBibleService(db).save(r);
    },
  );

  registrar.handle(
    C.MATERIALIZE_PARTS,
    {
      required: {
        platform: oneOf(['MOVIE', 'SHORT_DRAMA']),
        seriesName: str(160),
      },
      optional: {
        ordinals: listOf(int(1, 200), 200),
      },
    },
    { write: write(C.MATERIALIZE_PARTS) },
    ({ request, db, project }) => {
      const r = request as unknown as SeriesBibleMaterializePartsRequest;
      return new SeriesBibleService(db).materializeParts(r, {
        work: { ...project, db },
        general: () => {
          const library = getGeneralLibrary();
          return { ...library.context, db: library.db };
        },
        check: () => {
          if (deps.getActiveProject()?.sessionId !== project.sessionId) {
            throw new Error('项目已切换，系列角色同步已停止。');
          }
        },
      });
    },
  );

  return () => registrar.dispose();
}
