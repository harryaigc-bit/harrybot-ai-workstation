import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  PromptWorkspaceDraft,
  PortfolioLoadView,
  ScriptDocumentDto,
  ScriptDocumentFullResponse,
} from '@hairuibo/ipc-contracts';
import { promptScriptScenes } from '@hairuibo/prompt-domain';
import { describeIpcError } from '../shell/ipc-error';
import {
  readPromptSegmentationPrefs,
  resolveEffectiveMaxSegmentSeconds,
  subscribePromptSegmentationPrefs,
  type PromptSegmentationPrefs,
} from '../settings/settings-preferences';
import { usePrompt } from './PromptProvider';
import { defaultMaxSegmentSecondsForModel, modelDisplayLabel } from './prompt-model';
import { matchScriptSceneToPortfolioUnit } from './script-scene-match';
import {
  roundScriptSeconds,
  summarizeScenePortfolioStatus,
  type ExistingScriptSegmentSummary,
} from './script-task-queue';

export { roundScriptSeconds, type ExistingScriptSegmentSummary };

export interface UseScriptScenePickerOptions {
  projectId: string;
  storyId: string;
  refreshTick?: number;
  enabled?: boolean;
  /** Lazily warm script & portfolio data in Focus Mode before switching to 剧本转提示词. */
  prefetch?: boolean;
}

interface ScriptStoryCacheEntry {
  documents: readonly ScriptDocumentDto[] | null;
  fullByDocId: Map<string, ScriptDocumentFullResponse>;
  lastSelectedId: string;
  lastHeadingByDocId: Map<string, string>;
  portfolio: PortfolioLoadView | null;
  portfolioFetchedAt: number;
  lastPortfolioRevision: number | undefined;
  docsRefreshTick: number;
  docRefreshTickByDocId: Map<string, number>;
  portfolioRefreshTick: number;
}

const PORTFOLIO_REVALIDATE_TTL_MS = 15_000;

function createEmptyCacheEntry(): ScriptStoryCacheEntry {
  return {
    documents: null,
    fullByDocId: new Map(),
    lastSelectedId: '',
    lastHeadingByDocId: new Map(),
    portfolio: null,
    portfolioFetchedAt: 0,
    lastPortfolioRevision: undefined,
    docsRefreshTick: -1,
    docRefreshTickByDocId: new Map(),
    portfolioRefreshTick: -1,
  };
}

/** Shared script document / scene / Portfolio-segment state for both inline panels and the legacy dialog. */
export function useScriptScenePicker({
  projectId,
  storyId,
  refreshTick = 0,
  enabled = true,
  prefetch = false,
}: UseScriptScenePickerOptions) {
  const { store, state } = usePrompt();
  const initial = useRef({
    scriptId: state.draft?.selection.scriptId,
    headingId:
      state.draft?.input.kind === 'SCRIPT' ? state.draft.input.sceneHeadingBlockId : undefined,
    segmentId:
      state.draft?.input.kind === 'SCRIPT'
        ? (state.draft.input.portfolioSegmentIds?.[0] ?? state.draft.input.portfolioSegmentId)
        : undefined,
    segmentEndId:
      state.draft?.input.kind === 'SCRIPT'
        ? (state.draft.input.portfolioSegmentIds?.at(-1) ?? state.draft.input.portfolioSegmentId)
        : undefined,
  });

  const activeDraft = store.getState().draft ?? state.draft;
  const targetModel = activeDraft?.configuration.targetModel ?? 'minimax_h3';
  const modelDefaultCap = defaultMaxSegmentSecondsForModel(targetModel, state.models);
  const modelLabel = modelDisplayLabel(targetModel);

  const [segPrefs, setSegPrefs] = useState<PromptSegmentationPrefs>(readPromptSegmentationPrefs);
  useEffect(() => subscribePromptSegmentationPrefs(setSegPrefs), []);
  const effectiveMaxCap = resolveEffectiveMaxSegmentSeconds(segPrefs, modelDefaultCap);

  const [documents, setDocuments] = useState<readonly ScriptDocumentDto[] | null>(null);
  const [selectedId, setSelectedIdState] = useState('');
  const [full, setFull] = useState<ScriptDocumentFullResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [headingId, setHeadingIdState] = useState('');
  const [portfolio, setPortfolio] = useState<PortfolioLoadView | null>(null);
  const [segmentRangeStart, setSegmentRangeStart] = useState(initial.current.segmentId ?? '');
  const [segmentRangeEnd, setSegmentRangeEnd] = useState(initial.current.segmentEndId ?? '');
  const [userPickedChoice, setUserPickedChoice] = useState(false);
  const [existingChoice, setExistingChoice] = useState<'resume' | 'reuse' | 'overwrite'>(() =>
    segPrefs.existingSegmentPolicy === 'overwrite' ? 'overwrite' : 'reuse',
  );

  const cacheRef = useRef<Map<string, ScriptStoryCacheEntry>>(new Map());
  const activeScopeKeyRef = useRef('');
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const shouldLoad = Boolean((enabled || prefetch) && projectId && storyId);
  const cacheKey = projectId && storyId ? `${projectId}:${storyId}` : '';

  const setSelectedId = useCallback(
    (next: string | ((prev: string) => string)): void => {
      setSelectedIdState((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        const entry = activeScopeKeyRef.current
          ? cacheRef.current.get(activeScopeKeyRef.current)
          : undefined;
        if (entry && resolved) {
          entry.lastSelectedId = resolved;
        }
        return resolved;
      });
    },
    [],
  );

  const setHeadingId = useCallback(
    (next: string | ((prev: string) => string)): void => {
      setHeadingIdState((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        const entry = activeScopeKeyRef.current
          ? cacheRef.current.get(activeScopeKeyRef.current)
          : undefined;
        if (entry && entry.lastSelectedId && resolved) {
          entry.lastHeadingByDocId.set(entry.lastSelectedId, resolved);
        }
        return resolved;
      });
    },
    [],
  );

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Old renderer test/host surfaces may lack these modules.
  const hasPortfolio = typeof window.hairuiboAPI.portfolio?.LOAD === 'function';

  const loadPortfolio = useCallback(async (): Promise<void> => {
    if (!projectId || !storyId || !hasPortfolio || !state.project) return;
    if (!enabledRef.current && !prefetch) return;
    const targetKey = `${projectId}:${storyId}`;
    try {
      const value = await window.hairuiboAPI.portfolio.LOAD({
        projectId,
        sessionId: state.project.sessionId,
        revision: 0,
        requestId: crypto.randomUUID(),
      });
      let entry = cacheRef.current.get(targetKey);
      if (!entry) {
        entry = createEmptyCacheEntry();
        cacheRef.current.set(targetKey, entry);
      }
      entry.portfolio = value;
      entry.portfolioFetchedAt = Date.now();
      entry.lastPortfolioRevision = state.view?.revision;
      entry.portfolioRefreshTick = refreshTick;
      if (activeScopeKeyRef.current === targetKey) {
        setPortfolio(value);
      }
    } catch {
      /* Portfolio inspection is best-effort for reuse/overwrite choices. */
    }
  }, [hasPortfolio, prefetch, projectId, refreshTick, state.project, state.view?.revision, storyId]);

  useEffect(() => {
    if (!projectId || !storyId) {
      setPortfolio(null);
      return;
    }
    if (!shouldLoad) return;
    const entry = cacheRef.current.get(cacheKey);
    const portfolioStale =
      !entry ||
      entry.portfolio === null ||
      entry.portfolioRefreshTick !== refreshTick ||
      entry.lastPortfolioRevision !== state.view?.revision ||
      (enabled && Date.now() - entry.portfolioFetchedAt > PORTFOLIO_REVALIDATE_TTL_MS);
    if (!portfolioStale) return;
    void loadPortfolio();
  }, [cacheKey, enabled, loadPortfolio, projectId, refreshTick, shouldLoad, state.view?.revision, storyId]);

  useEffect(() => {
    if (!projectId || !storyId) {
      activeScopeKeyRef.current = '';
      setDocuments(null);
      setSelectedIdState('');
      setFull(null);
      setHeadingIdState('');
      setSegmentRangeStart('');
      setSegmentRangeEnd('');
      setError(null);
      return;
    }

    const scopeChanged = activeScopeKeyRef.current !== cacheKey;
    activeScopeKeyRef.current = cacheKey;

    if (!shouldLoad) return;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Some non-script fixtures omit script APIs.
    if (typeof window.hairuiboAPI.listScriptDocuments !== 'function') return;

    let entry = cacheRef.current.get(cacheKey);
    if (!entry) {
      entry = createEmptyCacheEntry();
      cacheRef.current.set(cacheKey, entry);
    }

    const currentDraft = store.getState().draft;
    const targetScriptId = currentDraft?.selection.scriptId ?? initial.current.scriptId;
    const targetSegStart =
      currentDraft?.input.kind === 'SCRIPT'
        ? (currentDraft.input.portfolioSegmentIds?.[0] ??
          currentDraft.input.portfolioSegmentId ??
          '')
        : (initial.current.segmentId ?? '');
    const targetSegEnd =
      currentDraft?.input.kind === 'SCRIPT'
        ? (currentDraft.input.portfolioSegmentIds?.at(-1) ??
          currentDraft.input.portfolioSegmentId ??
          '')
        : (initial.current.segmentEndId ?? '');

    if (scopeChanged) {
      setError(null);
      setSegmentRangeStart(targetSegStart);
      setSegmentRangeEnd(targetSegEnd);
      if (entry.documents !== null) {
        const pickedDocId =
          (
            entry.documents.find((item) => item.id === targetScriptId) ??
            entry.documents.find((item) => item.id === entry.lastSelectedId) ??
            entry.documents.find((item) => item.documentType === 'MAIN') ??
            entry.documents[0]
          )?.id ?? '';
        const cachedFull = pickedDocId ? (entry.fullByDocId.get(pickedDocId) ?? null) : null;
        entry.lastSelectedId = pickedDocId;
        setDocuments(entry.documents);
        setSelectedIdState(pickedDocId);
        setFull(cachedFull);
        setPortfolio(entry.portfolio);
        if (cachedFull) {
          const loadedScenes = promptScriptScenes(cachedFull.blocks);
          const rememberedHeading = entry.lastHeadingByDocId.get(pickedDocId);
          const resolvedHeading =
            (loadedScenes.find((item) => item.headingBlockId === rememberedHeading) ??
              loadedScenes[0])?.headingBlockId ?? '';
          setHeadingIdState(resolvedHeading);
        } else {
          setHeadingIdState('');
        }
      } else {
        setDocuments(null);
        setSelectedIdState('');
        setFull(null);
        setHeadingIdState('');
        setPortfolio(null);
      }
    }

    const needFetchDocs = entry.documents === null || entry.docsRefreshTick !== refreshTick;
    if (!needFetchDocs) return;

    let alive = true;
    const scopedEntry = entry;
    void window.hairuiboAPI
      .listScriptDocuments({ projectId, storyId })
      .then((result) => {
        if (!alive) return;
        const records = result.records.filter(
          (item) =>
            item.projectId === projectId && item.storyId === storyId && item.status === 'ACTIVE',
        );
        scopedEntry.documents = records;
        scopedEntry.docsRefreshTick = refreshTick;
        setDocuments(records);
        setSelectedIdState((prevSelected) => {
          const stillValid = prevSelected && records.some((item) => item.id === prevSelected);
          if (stillValid) {
            scopedEntry.lastSelectedId = prevSelected;
            return prevSelected;
          }
          const picked =
            (
              records.find((item) => item.id === targetScriptId) ??
              records.find((item) => item.id === scopedEntry.lastSelectedId) ??
              records.find((item) => item.documentType === 'MAIN') ??
              records[0]
            )?.id ?? '';
          scopedEntry.lastSelectedId = picked;
          return picked;
        });
      })
      .catch((reason: unknown) => {
        if (alive && enabledRef.current) setError(describeIpcError(reason));
      });
    return () => {
      alive = false;
    };
  }, [cacheKey, projectId, refreshTick, shouldLoad, store, storyId]);

  useEffect(() => {
    if (!shouldLoad || !projectId || !storyId || !selectedId) return;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Some non-script fixtures omit script APIs.
    if (typeof window.hairuiboAPI.getScriptDocument !== 'function') return;

    const entry = cacheRef.current.get(cacheKey);
    const cachedFull = entry?.fullByDocId.get(selectedId) ?? null;

    if (cachedFull) {
      setError(null);
      setFull((prev) => (prev === cachedFull ? prev : cachedFull));
      const loadedScenes = promptScriptScenes(cachedFull.blocks);
      const currentDraft = store.getState().draft;
      const currentHeading =
        currentDraft?.input.kind === 'SCRIPT'
          ? currentDraft.input.sceneHeadingBlockId
          : initial.current.headingId;
      const remembered =
        entry?.lastHeadingByDocId.get(selectedId) ??
        (initial.current.scriptId === selectedId || currentDraft?.selection.scriptId === selectedId
          ? currentHeading
          : undefined);
      setHeadingIdState((prevHeading) => {
        if (prevHeading && loadedScenes.some((item) => item.headingBlockId === prevHeading)) {
          return prevHeading;
        }
        return (
          (loadedScenes.find((item) => item.headingBlockId === remembered) ?? loadedScenes[0])
            ?.headingBlockId ?? ''
        );
      });
      if (entry && entry.docRefreshTickByDocId.get(selectedId) === refreshTick) {
        return;
      }
    }

    let alive = true;
    setError(null);
    void window.hairuiboAPI
      .getScriptDocument({ projectId, documentId: selectedId })
      .then((result) => {
        if (!alive) return;
        if (
          result.document.id !== selectedId ||
          result.document.projectId !== projectId ||
          result.document.storyId !== storyId ||
          result.document.status !== 'ACTIVE'
        ) {
          if (enabledRef.current) setError('所选剧本不属于当前作品。');
          return;
        }
        let scopedEntry = cacheRef.current.get(cacheKey);
        if (!scopedEntry) {
          scopedEntry = createEmptyCacheEntry();
          cacheRef.current.set(cacheKey, scopedEntry);
        }
        scopedEntry.fullByDocId.set(selectedId, result);
        scopedEntry.docRefreshTickByDocId.set(selectedId, refreshTick);
        scopedEntry.lastSelectedId = selectedId;

        setFull(result);
        const loadedScenes = promptScriptScenes(result.blocks);
        const currentDraft = store.getState().draft;
        const currentHeading =
          currentDraft?.input.kind === 'SCRIPT'
            ? currentDraft.input.sceneHeadingBlockId
            : initial.current.headingId;
        const remembered =
          scopedEntry.lastHeadingByDocId.get(selectedId) ??
          (initial.current.scriptId === selectedId || currentDraft?.selection.scriptId === selectedId
            ? currentHeading
            : undefined);
        setHeadingIdState((prevHeading) => {
          if (
            prevHeading &&
            !remembered &&
            loadedScenes.some((item) => item.headingBlockId === prevHeading)
          ) {
            scopedEntry.lastHeadingByDocId.set(selectedId, prevHeading);
            return prevHeading;
          }
          const resolved =
            (loadedScenes.find((item) => item.headingBlockId === remembered) ?? loadedScenes[0])
              ?.headingBlockId ?? '';
          if (resolved) scopedEntry.lastHeadingByDocId.set(selectedId, resolved);
          return resolved;
        });
      })
      .catch((reason: unknown) => {
        if (alive && enabledRef.current) setError(describeIpcError(reason));
      });
    return () => {
      alive = false;
    };
  }, [cacheKey, projectId, refreshTick, selectedId, shouldLoad, store, storyId]);

  const current = full?.document.id === selectedId ? full : null;
  const scenes = useMemo(() => (current ? promptScriptScenes(current.blocks) : []), [current]);
  const selectedScene = scenes.find((item) => item.headingBlockId === headingId);

  const matchedUnit = useMemo(
    () => matchScriptSceneToPortfolioUnit(selectedScene, storyId, portfolio),
    [portfolio, selectedScene, storyId],
  );

  const actTitle = useMemo(() => {
    const parentActId = matchedUnit?.parentActId;
    if (!parentActId) return undefined;
    return portfolio?.sources.divisions.find((div) => div.id === parentActId)?.title;
  }, [matchedUnit?.parentActId, portfolio?.sources.divisions]);

  const statusSummary = useMemo(
    () => summarizeScenePortfolioStatus(matchedUnit?.id, portfolio),
    [matchedUnit?.id, portfolio],
  );
  const existingUnitSegments = statusSummary.segments;
  const hasAnyRealContent = statusSummary.hasAnyRealContent;
  const filledPromptCount = statusSummary.filledPrompts;
  const missingPromptCount = statusSummary.missingPrompts;
  const canResumeBreakpoint = statusSummary.canResumeBreakpoint;

  useEffect(() => {
    setUserPickedChoice(false);
  }, [matchedUnit?.id, segPrefs.existingSegmentPolicy]);

  useEffect(() => {
    if (userPickedChoice) return;
    if (segPrefs.existingSegmentPolicy === 'overwrite') {
      setExistingChoice('overwrite');
      return;
    }
    if (canResumeBreakpoint) {
      setExistingChoice('resume');
      return;
    }
    if (segPrefs.existingSegmentPolicy === 'reuse') {
      setExistingChoice('reuse');
      return;
    }
    setExistingChoice(existingUnitSegments.length > 0 && !hasAnyRealContent ? 'overwrite' : 'reuse');
  }, [
    userPickedChoice,
    segPrefs.existingSegmentPolicy,
    existingUnitSegments.length,
    hasAnyRealContent,
    canResumeBreakpoint,
  ]);

  const existingTotalSeconds = statusSummary.existingTotalSeconds;

  const setSegmentRange = useCallback((nextStart: string, nextEnd: string): void => {
    setSegmentRangeStart(nextStart);
    setSegmentRangeEnd(nextStart ? nextEnd || nextStart : '');
  }, []);

  const setSegmentScope = useCallback((raw: string): void => {
    if (!raw) {
      setSegmentRangeStart('');
      setSegmentRangeEnd('');
      return;
    }
    if (raw.includes('..')) {
      const [s, e] = raw.split('..');
      setSegmentRangeStart(s ?? '');
      setSegmentRangeEnd(e ?? s ?? '');
      return;
    }
    setSegmentRangeStart(raw);
    setSegmentRangeEnd(raw);
  }, []);

  useEffect(() => {
    const validStart = existingUnitSegments.some((seg) => seg.id === segmentRangeStart);
    const validEnd = !segmentRangeEnd || existingUnitSegments.some((seg) => seg.id === segmentRangeEnd);
    if ((segmentRangeStart && !validStart) || (segmentRangeEnd && !validEnd)) {
      setSegmentRangeStart('');
      setSegmentRangeEnd('');
    }
  }, [existingUnitSegments, segmentRangeStart, segmentRangeEnd]);

  const selectedSegments = useMemo<readonly ExistingScriptSegmentSummary[]>(() => {
    if (!segmentRangeStart) return [];
    const idxA = existingUnitSegments.findIndex((seg) => seg.id === segmentRangeStart);
    if (idxA < 0) return [];
    const idxB = segmentRangeEnd
      ? existingUnitSegments.findIndex((seg) => seg.id === segmentRangeEnd)
      : idxA;
    if (idxB < 0) return [existingUnitSegments[idxA]!];
    const lo = Math.min(idxA, idxB);
    const hi = Math.max(idxA, idxB);
    return existingUnitSegments.slice(lo, hi + 1);
  }, [existingUnitSegments, segmentRangeStart, segmentRangeEnd]);

  const selectedSegment = selectedSegments.length === 1 ? selectedSegments[0] : undefined;
  const isRangeSelected = selectedSegments.length > 1;
  const segmentScope =
    selectedSegments.length === 0
      ? ''
      : selectedSegments.length === 1
        ? selectedSegments[0]!.id
        : `${selectedSegments[0]!.id}..${selectedSegments.at(-1)!.id}`;

  const parsedEstimatedSeconds = useMemo(() => {
    if (selectedScene?.estimatedDurationSeconds != null)
      return selectedScene.estimatedDurationSeconds;
    if (!matchedUnit) return null;
    return (
      portfolio?.sources.divisions.find((div) => div.id === matchedUnit.id)?.scene
        ?.estimatedDurationSeconds ?? null
    );
  }, [selectedScene?.estimatedDurationSeconds, portfolio?.sources.divisions, matchedUnit]);

  const buildSceneDraft = useCallback(
    (directionOverride?: string): PromptWorkspaceDraft | null => {
      const draft = store.getState().draft ?? state.draft;
      if (!draft || !selectedScene) return null;
      const selection = { ...draft.selection, storyId, scriptId: selectedId };
      delete selection.sceneId;
      delete selection.locationId;
      delete selection.anchorIds;
      delete selection.blockingPresetIds;
      if (
        selectedScene.sceneId &&
        state.sources?.scenes.some((item) => item.id === selectedScene.sceneId)
      ) {
        selection.sceneId = selectedScene.sceneId;
      } else if (matchedUnit?.kind === 'SCENE') {
        selection.sceneId = matchedUnit.id;
      }

      const controls = { ...draft.controls };
      delete controls.segmentPlan;
      delete controls.overwriteExistingSegments;
      delete controls.resumeFromBreakpoint;
      delete controls.targetDuration;
      if (selectedSegments.length > 0 || draft.controls.smartSegmentation !== true) {
        delete controls.smartSegmentation;
      } else {
        controls.smartSegmentation = true;
      }

      controls.maxSegmentSeconds = effectiveMaxCap;
      controls.segmentationMode = segPrefs.segmentationMode;

      if (selectedSegments.length > 1) {
        const sumSeconds = roundScriptSeconds(
          selectedSegments.reduce((sum, seg) => sum + seg.seconds, 0),
        );
        controls.targetDuration = Math.max(5, sumSeconds);
      } else if (selectedSegment) {
        controls.targetDuration = Math.max(5, selectedSegment.seconds);
      } else {
        if (parsedEstimatedSeconds !== null && parsedEstimatedSeconds >= 5) {
          controls.targetDuration = roundScriptSeconds(parsedEstimatedSeconds);
        }
        if (existingUnitSegments.length > 0) {
          if (existingChoice === 'resume' && canResumeBreakpoint) {
            controls.resumeFromBreakpoint = true;
          } else if (existingChoice === 'overwrite') {
            controls.overwriteExistingSegments = true;
          }
        }
      }

      const resolvedDirection =
        directionOverride !== undefined
          ? directionOverride
          : draft.input.kind === 'SCRIPT'
            ? (draft.input.direction ?? '')
            : draft.input.text;

      return {
        ...draft,
        controls,
        selection,
        input: {
          kind: 'SCRIPT',
          sceneHeadingBlockId: selectedScene.headingBlockId,
          ...(matchedUnit && (matchedUnit.kind === 'SCENE' || matchedUnit.kind === 'EPISODE')
            ? { portfolioUnit: { id: matchedUnit.id, kind: matchedUnit.kind } }
            : {}),
          ...(selectedSegments.length > 1
            ? { portfolioSegmentIds: selectedSegments.map((seg) => seg.id) }
            : selectedSegment
              ? { portfolioSegmentId: selectedSegment.id }
              : {}),
          direction: resolvedDirection,
        },
      };
    },
    [
      canResumeBreakpoint,
      effectiveMaxCap,
      existingChoice,
      existingUnitSegments.length,
      matchedUnit,
      parsedEstimatedSeconds,
      segPrefs.segmentationMode,
      selectedId,
      selectedScene,
      selectedSegment,
      selectedSegments,
      state.draft,
      state.sources?.scenes,
      store,
      storyId,
    ],
  );

  const selectExistingChoice = useCallback((choice: 'resume' | 'reuse' | 'overwrite') => {
    setUserPickedChoice(true);
    setExistingChoice(choice);
  }, []);

  return {
    segPrefs,
    effectiveMaxCap,
    modelLabel,
    documents,
    selectedId,
    setSelectedId,
    full,
    current,
    error,
    scenes,
    headingId,
    setHeadingId,
    selectedScene,
    matchedUnit,
    actTitle,
    portfolio,
    loadPortfolio,
    existingUnitSegments,
    hasAnyRealContent,
    filledPromptCount,
    missingPromptCount,
    canResumeBreakpoint,
    existingTotalSeconds,
    segmentScope,
    setSegmentScope,
    segmentRangeStart,
    segmentRangeEnd,
    setSegmentRange,
    selectedSegment,
    selectedSegments,
    isRangeSelected,
    existingChoice,
    selectExistingChoice,
    parsedEstimatedSeconds,
    buildSceneDraft,
  };
}
