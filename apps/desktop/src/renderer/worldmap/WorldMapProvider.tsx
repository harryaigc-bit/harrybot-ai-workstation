/**
 * Shared state of the world-map module (U2 and U3 both read it): which work's maps are shown, the
 * catalog of maps, the open editor and the dialog on screen. The project is owned by the main
 * process; this provider never sees a path and never saves anything by itself.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import type {
  WorldMapV2CatalogMapView,
  WorldMapV2Origin,
  WorldMapV2StatusView,
  WorldMapV2TemplateView,
} from '@hairuibo/ipc-contracts';
import type { BlankTerrainInput } from '@hairuibo/shared-types';
import { useFeedback } from '../shell/FeedbackProvider';
import { useShellProject } from '../shell/ProjectProvider';
import { createUnsavedSource } from '../shell/exit-coordinator';
import { registerLeaveGuard } from '../shell/leave-guards';
import './worldmap.css';
import { WorldEditor } from './editor/WorldEditor';
import { createWorldMapHost, getWorldMapV2Api } from './editor/host';
import type { WorldMapHost } from './editor/host';
import { openSavedWorld } from './editor/open';
import type { OpenedWorld } from './editor/open';
import { blankTerrainInput, createWorld } from './editor/ops-create';
import { WorldMapRoot } from './WorldMapRoot';
import { explain, messageOf } from './editor/explain';
import type { DisplayUnit } from './editor/types';
import { createMapCreativeApi } from './creative-api';

export type DialogState =
  | {
      readonly kind: 'leave';
      readonly proceed: () => void | Promise<void>;
      readonly cancel?: () => void;
    }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'create'; readonly tab: 'blank' | 'gen' | 'import' }
  | { readonly kind: 'units' }
  | { readonly kind: 'export' }
  | { readonly kind: 'generate' }
  | { readonly kind: 'history' }
  | { readonly kind: 'replace'; readonly id: string }
  | { readonly kind: 'ai-location' }
  | { readonly kind: 'template-save'; readonly worldMapId: string | null }
  | { readonly kind: 'template-add'; readonly template: WorldMapV2TemplateView };

export interface CreateRequest {
  readonly name: string;
  readonly workId?: string;
  readonly origin: WorldMapV2Origin;
  readonly note?: string;
  readonly input: (identity: {
    projectId: string;
    worldMapId: string;
    documentId: string;
  }) => BlankTerrainInput;
  readonly unit: DisplayUnit;
  /** The shell opens this map by itself (first visit to a work without maps), not the user. */
  readonly auto?: boolean;
  /** Starting terrain (generated / converted); absent for a blank map. */
  readonly proposal?: (identity: {
    projectId: string;
    worldMapId: string;
    documentId: string;
  }) => Promise<NonNullable<Parameters<typeof createWorld>[2]['proposal']>>;
}

export interface WorldMapContextValue {
  readonly projectId: string | null;
  readonly readOnly: boolean;
  readonly workId: string | null;
  /** 'editor' shows (and opens) the map editor; 'list' shows the work's map library. */
  readonly view: 'editor' | 'list';
  readonly setView: (view: 'editor' | 'list') => void;
  /** Called by the visible embedding surface (作品集 → 地图, 数据库 → 作品地图): mounts the one editor into it. */
  readonly bindSurface: (element: HTMLElement, workId: string) => () => void;
  readonly status: WorldMapV2StatusView | null;
  readonly statusError: string | null;
  readonly tab: 'project' | 'library';
  readonly setTab: (tab: 'project' | 'library') => void;
  readonly query: string;
  readonly setQuery: (query: string) => void;
  readonly maps: readonly WorldMapV2CatalogMapView[] | null;
  readonly mapsError: string | null;
  readonly templates: readonly WorldMapV2TemplateView[] | null;
  readonly reload: () => Promise<void>;
  readonly editor: WorldEditor | null;
  readonly opening: string | null;
  readonly openError: { text: string; canArchive: boolean } | null;
  readonly retryOpening: () => void;
  readonly host: WorldMapHost;
  readonly dialog: DialogState | null;
  readonly showDialog: (dialog: DialogState | null) => void;
  readonly openMap: (worldMapId: string) => void;
  readonly openMapForWork: (worldMapId: string, workId?: string) => Promise<boolean>;
  readonly createMap: (request: CreateRequest) => Promise<boolean>;
  readonly openImported: (worldMapId: string) => void;
  /** Runs `action` now, or after the user decided about unsaved changes. */
  readonly guard: (action: () => void | Promise<void>) => void;
  readonly closeEditor: () => void;
}

export const WorldMapContext = createContext<WorldMapContextValue | null>(null);

export function useWorldMap(): WorldMapContextValue {
  const value = useContext(WorldMapContext);
  if (!value) throw new Error('useWorldMap must be used inside WorldMapProvider');
  return value;
}

/**
 * A map the user has not saved yet, or one with unsaved changes. A blank map the shell opened by itself
 * and nothing has touched is not "unsaved work": opening 地图 alone never asks about saving.
 */
export function needsSave(editor: WorldEditor | null): boolean {
  if (!editor || editor.readOnly) return false;
  if (editor.isUntouchedAutoMap()) return false;
  const s = editor.getState();
  return s.dirty || s.savedRevision < 1 || s.retryPending;
}

export function WorldMapProvider({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  const { toast } = useFeedback();
  const { project } = useShellProject();
  const readOnly = project?.readOnly ?? false;
  const [workId, setWorkId] = useState<string | null>(null);
  const [view, setView] = useState<'editor' | 'list'>('editor');
  const projectId = project?.projectId ?? null;
  const host = useMemo(() => createWorldMapHost(), []);
  // The one DOM subtree of the editor. Surfaces move it into their U3; the editor never remounts.
  const hostEl = useMemo(() => {
    const element = document.createElement('div');
    element.className = 'wm-host-root';
    return element;
  }, []);

  const [status, setStatus] = useState<WorldMapV2StatusView | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [tab, setTab] = useState<'project' | 'library'>('project');
  const [query, setQuery] = useState('');
  const [mapsState, setMapsState] = useState<{
    readonly workId: string;
    readonly items: readonly WorldMapV2CatalogMapView[];
  } | null>(null);
  const maps = mapsState !== null && mapsState.workId === workId ? mapsState.items : null;
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<readonly WorldMapV2TemplateView[] | null>(null);
  const [editor, setEditor] = useState<WorldEditor | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<
    (NonNullable<WorldMapContextValue['openError']> & { retry: () => void }) | null
  >(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [pendingOpen, setPendingOpen] = useState<string | null>(null);
  const editorRef = useRef<WorldEditor | null>(null);
  const unsaved = useMemo(() => createUnsavedSource(), []);
  editorRef.current = editor;
  const workRef = useRef<string | null>(workId);
  workRef.current = workId;
  const [creating, setCreating] = useState(false);
  const autoTried = useRef<string | null>(null);
  const retryOpening = useCallback(() => {
    openError?.retry();
  }, [openError]);
  const openingFailed = useCallback(
    async (error: unknown, fallback: string, retry: () => void) => {
      const text = explain(error, fallback);
      const canArchive =
        /PAGING_PERSISTED_SESSION_QUOTA|PAGING_DIRECTORY_QUOTA/.test(messageOf(error)) ||
        text === '临时编辑空间已满（最多同时保留 8 份未保存的临时草稿）。';
      if (!editorRef.current) {
        await host.disconnect().catch(() => undefined);
        if (canArchive) setDialog(null);
        setOpenError({ text, canArchive: canArchive && !readOnly, retry });
        setView('editor');
      }
      toast(text);
    },
    [host, readOnly, toast],
  );

  // A read that was started for a former project / work must never overwrite the answer of the current one.
  const readTicket = useRef(0);
  const reload = useCallback(async (): Promise<void> => {
    if (!projectId) return;
    const mine = ++readTicket.current;
    const targetWork = workRef.current;
    const current = (): boolean => mine === readTicket.current;
    try {
      const api = getWorldMapV2Api();
      const next = await api.status({ projectId });
      if (!current()) return;
      setStatus(next);
      setStatusError(null);
      if (!next.available) {
        setMapsState(targetWork ? { workId: targetWork, items: [] } : null);
        setTemplates([]);
        return;
      }
      const list = targetWork
        ? await api.catalogList({ projectId, workId: targetWork })
        : { maps: [] };
      if (!current() || workRef.current !== targetWork) return;
      setMapsState(targetWork ? { workId: targetWork, items: list.maps } : null);
      setMapsError(null);
      const library = await api.templateList({ projectId });
      if (!current()) return;
      setTemplates(library.templates);
    } catch (error) {
      if (!current()) return;
      const text = explain(error, '读取世界地图失败');
      setStatusError(text);
      setMapsError(text);
    }
  }, [projectId]);

  useEffect(() => {
    setMapsState(null);
    setTemplates(null);
    if (workId) void reload();
  }, [reload, workId]);

  const disposeActiveEditor = useCallback((): void => {
    const current = editorRef.current;
    if (current) {
      editorRef.current = null;
      setEditor(null);
      current.dispose();
      void host.disconnect().catch(() => undefined);
    }
    unsaved.setDirty(false);
  }, [host, unsaved]);

  const closeEditor = useCallback((): void => {
    disposeActiveEditor();
    void reload();
  }, [disposeActiveEditor, reload]);

  // Switching to another work (or project) closes whatever map is open: the shell has already asked
  // the leave guard, so nothing unsaved is silently lost here.
  useEffect(() => {
    return () => {
      const current = editorRef.current;
      if (current) {
        current.dispose();
        void host.disconnect().catch(() => undefined);
      }
      unsaved.release();
    };
  }, [host, unsaved]);

  const startEditor = useCallback(
    (
      opened: OpenedWorld,
      info: { worldMapId: string; documentId: string; name: string; workId?: string },
      auto: boolean,
    ) => {
      const resolvedWorkId = info.workId ?? workRef.current;
      if (!projectId || !resolvedWorkId || workRef.current !== resolvedWorkId) {
        opened.session.dispose();
        return;
      }
      const next = WorldEditor.create({
        host,
        info: {
          worldMapId: info.worldMapId,
          documentId: info.documentId,
          workId: resolvedWorkId,
          name: info.name,
        },
        projectId,
        readOnly,
        session: opened.session,
        document: opened.document,
      });
      if (auto) next.markAutoOpened();
      next.onSaved = () => void reload();
      editorRef.current?.dispose();
      editorRef.current = next;
      setOpenError(null);
      setEditor(next);
      setView('editor');
    },
    [host, projectId, readOnly, reload],
  );

  const createInFlight = useRef(false);
  const openMap = useCallback(
    function openMap(worldMapId: string): void {
      if (!projectId || createInFlight.current || opening || editorRef.current) return;
      const targetWork = workRef.current;
      const card = maps?.find((m) => m.worldMapId === worldMapId);
      if (!card || !targetWork) return;
      createInFlight.current = true;
      setOpenError(null);
      setOpening(worldMapId);
      void openSavedWorld(host, { projectId, worldMapId, documentId: card.documentId })
        .then((opened) => startEditor(opened, { ...card, workId: targetWork }, false))
        .catch((error: unknown) => {
          if (workRef.current !== targetWork) return;
          return openingFailed(error, '打开地图失败', () => openMap(worldMapId));
        })
        .finally(() => { createInFlight.current = false; setOpening(null); });
    },
    [host, maps, opening, projectId, startEditor, openingFailed],
  );

  const openMapForWork = useCallback(
    async function openMapForWork(worldMapId: string, requestedWorkId?: string): Promise<boolean> {
      if (!projectId || createInFlight.current || opening) return false;
      const current = editorRef.current;
      if (current?.info.worldMapId === worldMapId) return true;
      if (needsSave(current)) return false;
      const targetWorkId = requestedWorkId ?? workRef.current;
      if (!targetWorkId) return false;
      createInFlight.current = true;
      if (current) disposeActiveEditor();
      if (targetWorkId !== workRef.current) {
        workRef.current = targetWorkId;
        setWorkId(targetWorkId);
      }
      autoTried.current = `${targetWorkId}:explicit`;
      setOpenError(null);
      setCreating(true);
      setOpening(worldMapId);
      try {
        const api = getWorldMapV2Api();
        const cardList =
          maps && targetWorkId === workId && maps.some((m) => m.worldMapId === worldMapId)
            ? maps
            : (await api.catalogList({ projectId, workId: targetWorkId })).maps;
        const card = cardList.find((m) => m.worldMapId === worldMapId);
        if (!card) return false;
        const opened = await openSavedWorld(host, {
          projectId,
          worldMapId,
          documentId: card.documentId,
        });
        startEditor(opened, { ...card, workId: targetWorkId }, false);
        return true;
      } catch (error: unknown) {
        await openingFailed(
          error,
          '打开地图失败',
          () => void openMapForWork(worldMapId, targetWorkId),
        );
        return false;
      } finally {
        createInFlight.current = false;
        setOpening(null);
        setCreating(false);
      }
    },
    [disposeActiveEditor, host, maps, opening, openingFailed, projectId, startEditor, workId],
  );

  const createMap = useCallback(
    async function createMap(request: CreateRequest): Promise<boolean> {
      const wid = request.workId ?? workRef.current;
      if (!projectId || !wid || createInFlight.current || (editorRef.current && needsSave(editorRef.current))) return false;
      if (request.workId && request.workId !== workRef.current) {
        workRef.current = wid;
        setWorkId(wid);
      }
      if (!request.auto) autoTried.current = `${wid}:explicit`;
      if (editorRef.current && !needsSave(editorRef.current)) {
        disposeActiveEditor();
      }
      setOpenError(null);
      createInFlight.current = true;
      setCreating(true);
      try {
        const created = await getWorldMapV2Api().catalogCreate({
          projectId,
          workId: wid,
          name: request.name,
          origin: request.origin,
          ...(request.note ? { note: request.note } : {}),
        });
        const input = request.input({
          projectId,
          worldMapId: created.worldMapId,
          documentId: created.documentId,
        });
        const proposal = request.proposal
          ? await request.proposal({
              projectId,
              worldMapId: created.worldMapId,
              documentId: created.documentId,
            })
          : undefined;
        const opened = await createWorld(host, input, {
          unit: request.unit,
          ...(proposal ? { proposal } : {}),
        });
        if (workRef.current !== wid) {
          opened.session.dispose();
          return false;
        }
        startEditor(opened, { ...created, name: request.name, workId: wid }, request.auto === true);
        return true;
      } catch (error) {
        if (workRef.current !== wid) return false;
        await openingFailed(error, '创建地图失败', () => {
          void createMap(request);
        });
        return false;
      } finally {
        createInFlight.current = false;
        setCreating(false);
      }
    },
    [disposeActiveEditor, host, openingFailed, projectId, startEditor],
  );

  const openImported = useCallback(
    (worldMapId: string): void => {
      void reload().then(() => setPendingOpen(worldMapId));
    },
    [reload],
  );
  useEffect(() => {
    if (pendingOpen && maps?.some((m) => m.worldMapId === pendingOpen)) {
      const id = pendingOpen;
      setPendingOpen(null);
      openMap(id);
    }
  }, [pendingOpen, maps, openMap]);

  const guard = useCallback((action: () => void | Promise<void>): void => {
    if (needsSave(editorRef.current)) setDialog({ kind: 'leave', proceed: action });
    else void action();
  }, []);

  // The shell asks before it replaces or closes the project; main asks before the window closes.
  useEffect(() => {
    return registerLeaveGuard(
      () =>
        new Promise<boolean>((resolve) => {
          if (!needsSave(editorRef.current)) {
            resolve(true);
            return;
          }
          setDialog({
            kind: 'leave',
            proceed: () => resolve(true),
            cancel: () => resolve(false),
          });
        }),
    );
  }, []);

  // Mirror the unsaved state to main (through the shell's exit coordinator) so a window close / quit
  // cannot lose a map silently; the coordinator asks the leave guard above when main holds a close.
  useEffect(() => {
    if (!editor) return;
    const publish = (): void => {
      unsaved.setDirty(needsSave(editor));
    };
    publish();
    return editor.subscribe(publish);
  }, [editor, unsaved]);

  // Another work's map was asked for while a map is open: decide about unsaved changes first. Cancel keeps
  // the open map; the surface that asked simply shows it (one document per project session).
  const bindSurface = useCallback(
    (element: HTMLElement, wanted: string): (() => void) => {
      const current = editorRef.current;
      const apply = (): void => {
        const workChanged = workRef.current !== wanted;
        workRef.current = wanted;
        if (workChanged) {
          setMapsState(null);
          setOpenError(null);
        }
        setWorkId(wanted);
        setView('editor');
        autoTried.current = null;
        if (hostEl.parentElement !== element) element.appendChild(hostEl);
        requestAnimationFrame(() => {
          editorRef.current?.resize();
        });
      };
      if (current && current.info.workId !== wanted) {
        const switchWork = (): void => {
          disposeActiveEditor();
          apply();
        };
        if (needsSave(current)) {
          setDialog({
            kind: 'leave',
            proceed: switchWork,
            cancel: () => {
              element.appendChild(hostEl);
              requestAnimationFrame(() => {
                editorRef.current?.resize();
              });
            },
          });
        } else switchWork();
      } else apply();
      return () => {
        if (hostEl.parentElement === element) element.removeChild(hostEl);
      };
    },
    [disposeActiveEditor, hostEl],
  );

  // Opening a work's map shows an editor straight away: its newest saved map, or a fresh blank one.
  useEffect(() => {
    if (!workId || maps === null || editor || opening || openError || creating || view !== 'editor')
      return;
    if (!status?.available) return;
    const key = `${workId}:${maps.length}`;
    if (autoTried.current === key) return;
    autoTried.current = key;
    if (maps.length > 0) {
      const latest = [...maps].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt))[0];
      if (latest) openMap(latest.worldMapId);
    } else if (!readOnly) {
      setCreating(true);
      void createMap({
        name: '新地图',
        origin: 'BLANK',
        input: (id) =>
          blankTerrainInput(id, { sizeMeters: 320, resolution: 160, baseElevation: 10 }),
        unit: { unit: 'METER', abstractUnitsPerMeter: 1 },
        auto: true,
      }).finally(() => setCreating(false));
    } else setView('list');
  }, [
    workId,
    maps,
    editor,
    opening,
    openError,
    creating,
    view,
    status,
    readOnly,
    openMap,
    createMap,
  ]);

  const showDialog = useCallback((next: DialogState | null): void => setDialog(next), []);

  const value = useMemo<WorldMapContextValue>(
    () => ({
      projectId,
      readOnly,
      workId,
      view,
      setView,
      bindSurface,
      status,
      statusError,
      tab,
      setTab,
      query,
      setQuery,
      maps,
      mapsError,
      templates,
      reload,
      editor,
      opening,
      openError,
      retryOpening,
      host,
      dialog,
      showDialog,
      openMap,
      openMapForWork,
      createMap,
      openImported,
      guard,
      closeEditor,
    }),
    [
      projectId,
      readOnly,
      workId,
      view,
      setView,
      bindSurface,
      status,
      statusError,
      tab,
      query,
      maps,
      mapsError,
      templates,
      reload,
      editor,
      opening,
      openError,
      retryOpening,
      host,
      dialog,
      showDialog,
      openMap,
      openMapForWork,
      createMap,
      openImported,
      guard,
      closeEditor,
    ],
  );

  const creativeContext = useRef(value);
  creativeContext.current = value;
  useEffect(() => {
    const api = createMapCreativeApi(() => creativeContext.current);
    window.hairuiboMapCreative = api;
    const unsubscribe = window.hairuiboAgent?.onCreativeChanged?.((change) => {
      if (change.projectId === creativeContext.current.projectId && change.module === 'worldMapV2')
        void creativeContext.current.reload();
    });
    return () => {
      if (window.hairuiboMapCreative === api) delete window.hairuiboMapCreative;
      unsubscribe?.();
    };
  }, []);
  return (
    <WorldMapContext.Provider value={value}>
      {children}
      {createPortal(<WorldMapRoot />, hostEl)}
    </WorldMapContext.Provider>
  );
}
