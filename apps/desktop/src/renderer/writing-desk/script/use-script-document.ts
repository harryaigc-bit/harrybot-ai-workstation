/**
 * The Work's screenplay document: finds (or lazily creates) the MAIN document, loads its blocks into
 * the editor, and owns the writer that persists every change. A script that was never edited is
 * never created: the document appears in the project with the author's first edit.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ScriptBlockDto, WorkDto } from '@hairuibo/ipc-contracts';
import { registerLeaveGuard } from '../../shell/leave-guards';
import { createUnsavedSource } from '../../shell/exit-coordinator';
import { describeIpcError } from '../../shell/ipc-error';
import { useWritingDesk } from '../WritingDeskProvider';
import type { ScriptEditorHandle } from './ScriptEditor';
import { SheetSync } from './sheet-sync';
import { blankSheet, sheetFromBlocks } from './sheet-model';
import type { SheetBlock } from './sheet-model';
import { publishScriptDocument, registerWritingFlush } from '../../codex/page-context';

export interface ScriptDocumentApi {
  readonly phase: 'loading' | 'ready' | 'failed';
  readonly message: string | null;
  readonly documentId: string | null;
  readonly sync: SheetSync;
  /** The latest block list of the editor; it outlives the editor so a last write can still happen. */
  readonly latestBlocks: React.MutableRefObject<SheetBlock[]>;
  /** Puts the engine's blocks into the editor (restored version) and takes them as saved. */
  readonly adoptFromEngine: (blocks: readonly ScriptBlockDto[]) => void;
}

export function useScriptDocument(
  work: WorkDto,
  editor: React.RefObject<ScriptEditorHandle>,
  knownScenes: () => ReadonlySet<string> | null,
  onSaveError: (message: string) => void,
): ScriptDocumentApi {
  const { projectId, trackSave } = useWritingDesk();
  const [phase, setPhase] = useState<ScriptDocumentApi['phase']>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [externalRevision, setExternalRevision] = useState(0);
  const known = useRef(documentId);
  const ready = useRef(false);
  const creating = useRef<Promise<string> | null>(null);
  const latestBlocks = useRef<SheetBlock[]>([]);
  const latestKnownScenes = useRef(knownScenes);
  latestKnownScenes.current = knownScenes;
  const latestError = useRef(onSaveError);
  latestError.current = onSaveError;
  const title = useRef(work.title);
  title.current = work.title;

  const ensureDocument = useCallback((): Promise<string> => {
    if (!ready.current) return Promise.reject(new Error('请等剧本读取完成后再保存。'));
    if (known.current) return Promise.resolve(known.current);
    creating.current ??= trackSave(
      window.hairuiboAPI.createScriptDocument({
        projectId,
        storyId: work.storyId,
        title: title.current,
        documentType: 'MAIN',
      }),
    )
      .then((created) => {
        known.current = created.id;
        setDocumentId(created.id);
        return created.id;
      })
      .finally(() => {
        creating.current = null;
      });
    return creating.current;
  }, [projectId, work.storyId, trackSave]);

  const unsaved = useMemo(() => createUnsavedSource(), [projectId, work.storyId]);
  const sync = useMemo(
    () =>
      new SheetSync({
        projectId,
        api: window.hairuiboAPI,
        getBlocks: () => latestBlocks.current,
        ensureDocument,
        knownScenes: () => latestKnownScenes.current(),
        track: trackSave,
        onState: (state, error) => {
          unsaved.setDirty(state !== 'idle');
          if (state === 'failed') latestError.current(describeIpcError(error));
        },
      }),
    [projectId, ensureDocument, trackSave, unsaved],
  );
  useEffect(() => registerWritingFlush(() => sync.flush()), [sync]);
  const docRef = useRef<string | null>(null);
  docRef.current = documentId;
  useEffect(() => {
    publishScriptDocument(projectId, work.storyId, documentId);
  }, [projectId, work.storyId, documentId]);
  useEffect(
    () =>
      window.hairuiboAgent?.onWritingChanged?.((change) => {
        const matchesWork =
          change.storyId === work.storyId ||
          (!change.storyId && Boolean(change.documentId) && change.documentId === docRef.current);
        if (change.projectId !== projectId || !matchesWork || !change.documentId)
          return;
        if (sync.hasPending()) {
          latestError.current(
            '智能体已保存了新版；当前手工编辑保留在页面中，请先复制手工内容后重新打开剧本，避免覆盖新版。',
          );
          sync.pauseForExternalChange();
          return;
        }
        setExternalRevision((value) => value + 1);
      }),
    [projectId, work.storyId, sync],
  );

  useEffect(() => {
    const life = { alive: true };
    ready.current = false;
    setPhase('loading');
    setMessage(null);
    setDocumentId(null);
    known.current = null;
    (async (): Promise<void> => {
      const api = window.hairuiboAPI;
      const list = await api.listScriptDocuments({ projectId, storyId: work.storyId });
      const active = list.records.filter((item) => item.status === 'ACTIVE');
      const main = active.find((item) => item.documentType === 'MAIN') ?? active[0];
      let blocks: SheetBlock[] = blankSheet();
      if (main) {
        const full = await api.getScriptDocument({ projectId, documentId: main.id });
        if (!life.alive) return;
        sync.adopt(full.blocks);
        blocks = full.blocks.length > 0 ? sheetFromBlocks(full.blocks) : blankSheet();
        if (life.alive) {
          known.current = main.id;
          setDocumentId(main.id);
        }
      } else {
        if (!life.alive) return;
        sync.adopt([]);
      }
      if (!life.alive) return;
      editor.current?.load(blocks);
      latestBlocks.current = editor.current?.getBlocks() ?? blocks;
      ready.current = true;
      setPhase('ready');
    })().catch((reason: unknown) => {
      if (!life.alive) return;
      setMessage(describeIpcError(reason));
      setPhase('failed');
    });
    return () => {
      life.alive = false;
    };
  }, [projectId, work.storyId, sync, editor, externalRevision]);

  // Leaving the tab (or the Work) writes whatever is still pending.
  useEffect(
    () => {
      const off = registerLeaveGuard(() => sync.flush().then(() => true, () => false));
      return () => {
      sync
        .flush()
        .catch((reason: unknown) => latestError.current(describeIpcError(reason)))
        .finally(() => { off(); unsaved.release(); sync.dispose(); });
      };
    },
    [sync, unsaved],
  );

  const adoptFromEngine = useCallback(
    (blocks: readonly ScriptBlockDto[]): void => {
      sync.adopt(blocks);
      editor.current?.load(blocks.length > 0 ? sheetFromBlocks(blocks) : blankSheet());
      latestBlocks.current = editor.current?.getBlocks() ?? latestBlocks.current;
    },
    [sync, editor],
  );

  return { phase, message, documentId, sync, latestBlocks, adoptFromEngine };
}
