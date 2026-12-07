import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CreateDailiesTakeRequest,
  DailiesTakeDto,
  FilmProductionApi,
  UpdateDailiesReviewRequest,
} from '@hairuibo/ipc-contracts';
import { loadSceneVideoClips, type PortfolioVideoClipEntry } from '../portfolio-video-clips';

export interface UseDailiesOptions {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly readOnly: boolean;
}

export interface UseDailiesResult {
  readonly takes: readonly DailiesTakeDto[];
  readonly loading: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly readOnlyFallback: boolean;
  readonly refresh: () => Promise<void>;
  readonly createTake: (
    input: Omit<CreateDailiesTakeRequest, 'projectId' | 'workId' | 'divisionId'>,
  ) => Promise<DailiesTakeDto | null>;
  readonly setCircleTake: (takeId: string) => Promise<DailiesTakeDto | null>;
  readonly updateReview: (
    takeId: string,
    patch: Omit<UpdateDailiesReviewRequest, 'projectId' | 'takeId'>,
  ) => Promise<DailiesTakeDto | null>;
  readonly archiveTake: (takeId: string) => Promise<boolean>;
}

function getOptionalFilmApi(): Partial<FilmProductionApi> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } })
    .hairuiboAPI?.film;
}

function mapLegacyClipToMemoryTake(
  projectId: string,
  workId: string,
  divisionId: string,
  clip: PortfolioVideoClipEntry,
  index: number,
): DailiesTakeDto {
  return {
    id: clip.id,
    projectId,
    workId,
    divisionId,
    segmentId: clip.segmentIds[0] ?? null,
    segmentIds: [...clip.segmentIds],
    shotId: null,
    scope: clip.scope,
    resultId: null,
    assetId: clip.assetId,
    assetVersionId: clip.assetVersionId ?? null,
    takeNumber: index + 1,
    label: clip.label,
    sourceKind: clip.source,
    modelId: null,
    mimeType: clip.mimeType || 'video/mp4',
    durationMs: null,
    fps: null,
    width: null,
    height: null,
    hasAudio: null,
    isCircleTake: false,
    rating: 0,
    slateNote: '',
    issueMarkers: [],
    createdAt: clip.createdAt,
    updatedAt: clip.createdAt,
    archivedAt: null,
  };
}

export function useDailies({
  projectId,
  workId,
  divisionId,
  readOnly,
}: UseDailiesOptions): UseDailiesResult {
  const [takes, setTakes] = useState<DailiesTakeDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readOnlyFallback, setReadOnlyFallback] = useState(false);
  const migratedScopeRef = useRef(new Set<string>());

  const refresh = useCallback(async (): Promise<void> => {
    if (!projectId || !divisionId) {
      setTakes([]);
      setReadOnlyFallback(false);
      return;
    }
    const filmApi = getOptionalFilmApi();
    if (!filmApi?.listDailies) {
      const legacy = loadSceneVideoClips(projectId, divisionId);
      setTakes(legacy.map((c, idx) => mapLegacyClipToMemoryTake(projectId, workId, divisionId, c, idx)));
      setReadOnlyFallback(legacy.length > 0);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const listed = await filmApi.listDailies({ projectId, divisionId });
      if (listed.takes.length > 0) {
        setTakes([...listed.takes]);
        setReadOnlyFallback(false);
        return;
      }

      const legacy = loadSceneVideoClips(projectId, divisionId);
      if (legacy.length === 0) {
        setTakes([]);
        setReadOnlyFallback(false);
        return;
      }

      // [FIX-2] Read-only projects map legacy localStorage clips into memory without calling write IPC.
      if (readOnly || !workId || !filmApi.migrateLegacyDailies) {
        setTakes(
          legacy.map((clip, index) =>
            mapLegacyClipToMemoryTake(projectId, workId, divisionId, clip, index),
          ),
        );
        setReadOnlyFallback(true);
        return;
      }

      const scopeKey = `${projectId}:${workId}:${divisionId}`;
      if (migratedScopeRef.current.has(scopeKey)) {
        setTakes([]);
        setReadOnlyFallback(false);
        return;
      }
      migratedScopeRef.current.add(scopeKey);
      const migrated = await filmApi.migrateLegacyDailies({
        projectId,
        workId,
        divisionId,
        clips: legacy.map((clip) => ({
          id: clip.id,
          scope: clip.scope,
          segmentIds: [...clip.segmentIds],
          label: clip.label,
          assetId: clip.assetId,
          ...(clip.assetVersionId ? { assetVersionId: clip.assetVersionId } : {}),
          mimeType: clip.mimeType,
          source: clip.source,
          createdAt: clip.createdAt,
        })),
      });
      setTakes([...migrated.takes]);
      setReadOnlyFallback(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取场记选片列表失败');
    } finally {
      setLoading(false);
    }
  }, [projectId, workId, divisionId, readOnly]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setCircleTake = useCallback(
    async (takeId: string): Promise<DailiesTakeDto | null> => {
      const filmApi = getOptionalFilmApi();
      if (readOnly || !filmApi?.setCircleTake) return null;
      setBusy(true);
      setError(null);
      try {
        const res = await filmApi.setCircleTake({ projectId, takeId });
        setTakes((prev) =>
          prev.map((item) => {
            if (item.id === res.take.id) return res.take;
            const sameSlot =
              item.scope === res.take.scope &&
              item.divisionId === res.take.divisionId &&
              item.segmentId === res.take.segmentId &&
              item.shotId === res.take.shotId &&
              JSON.stringify(item.segmentIds) === JSON.stringify(res.take.segmentIds);
            return sameSlot ? { ...item, isCircleTake: false } : item;
          }),
        );
        return res.take;
      } catch (err) {
        setError(err instanceof Error ? err.message : '标记保底条失败');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [projectId, readOnly],
  );

  const updateReview = useCallback(
    async (
      takeId: string,
      patch: Omit<UpdateDailiesReviewRequest, 'projectId' | 'takeId'>,
    ): Promise<DailiesTakeDto | null> => {
      const filmApi = getOptionalFilmApi();
      if (readOnly || !filmApi?.updateDailiesReview) return null;
      setBusy(true);
      setError(null);
      try {
        const res = await filmApi.updateDailiesReview({ projectId, takeId, ...patch });
        setTakes((prev) => prev.map((item) => (item.id === res.take.id ? res.take : item)));
        return res.take;
      } catch (err) {
        setError(err instanceof Error ? err.message : '更新场记评分或穿帮标失败');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [projectId, readOnly],
  );

  const createTake = useCallback(
    async (
      input: Omit<CreateDailiesTakeRequest, 'projectId' | 'workId' | 'divisionId'>,
    ): Promise<DailiesTakeDto | null> => {
      const filmApi = getOptionalFilmApi();
      if (readOnly || !workId || !filmApi?.createDailiesTake) return null;
      setBusy(true);
      setError(null);
      try {
        const res = await filmApi.createDailiesTake({
          projectId,
          workId,
          divisionId,
          ...input,
        });
        setTakes((prev) => [...prev, res.take]);
        return res.take;
      } catch (err) {
        setError(err instanceof Error ? err.message : '记录新 Take 失败');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [projectId, workId, divisionId, readOnly],
  );

  const archiveTake = useCallback(
    async (takeId: string): Promise<boolean> => {
      const filmApi = getOptionalFilmApi();
      if (readOnly || !filmApi?.archiveDailiesTake) return false;
      setBusy(true);
      setError(null);
      try {
        await filmApi.archiveDailiesTake({ projectId, takeId });
        setTakes((prev) => prev.filter((item) => item.id !== takeId));
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : '归档 Take 失败');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [projectId, readOnly],
  );

  return {
    takes,
    loading,
    busy,
    error,
    readOnlyFallback,
    refresh,
    createTake,
    setCircleTake,
    updateReview,
    archiveTake,
  };
}
