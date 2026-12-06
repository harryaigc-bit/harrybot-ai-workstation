/**
 * 剧本 tab: the scene navigator, the toolbar and the continuous screenplay. Scenes come from the
 * outline; a scene heading carries the scene's stable id, so the outline, the navigator and the
 * editor always agree on which text belongs to which scene. Every change is written to the
 * Screenplay Engine as it is made.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WorkDto } from '@hairuibo/ipc-contracts';
import { useFeedback } from '../../shell/FeedbackProvider';
import { describeIpcError } from '../../shell/ipc-error';
import { useWritingDesk } from '../WritingDeskProvider';
import { useOutline } from '../outline/use-outline';
import { CommentsPanel } from './CommentsPanel';
import { ScriptEditor } from './ScriptEditor';
import type { ScriptEditorHandle } from './ScriptEditor';
import { FindBar, ScriptStatus, ScriptToolbar } from './ScriptChrome';
import { ShortcutsDialog, VersionsDialog } from './ScriptDialogs';
import { ScriptNav } from './ScriptNav';
import { useScriptDocument } from './use-script-document';
import type { OutlineScene } from './sheet-layout';
import { characterCount } from './sheet-model';
import { navigationTargets } from './navigation-targets';
import type { SheetBlock } from './sheet-model';
import type { ConfirmSpec } from './sheet-controller';
import type { BlockKind } from './script-kinds';
import { ConfirmDialog } from '../../shell/DialogKit';
import { CreativePackDialog } from '../creative-pack/CreativePackDialog';

type ScriptDialog =
  | { readonly kind: 'keys' }
  | { readonly kind: 'versions' }
  | { readonly kind: 'pack-import' }
  | { readonly kind: 'pack-export' }
  | {
      readonly kind: 'confirm';
      readonly spec: ConfirmSpec;
      readonly answer: (ok: boolean) => void;
    };

const PUBLISH_DELAY_MILLISECONDS = 150;

export function ScriptTab({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId, readOnly } = useWritingDesk();
  const { toast } = useFeedback();
  const outline = useOutline(work.storyId);
  const editor = useRef<ScriptEditorHandle>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const [blocks, setBlocks] = useState<readonly SheetBlock[]>([]);
  const [kind, setKind] = useState<BlockKind | null>(null);
  const [activeScene, setActiveScene] = useState<string | null>(null);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [allScripts, setAllScripts] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [replacement, setReplacement] = useState('');
  const [commentsOpen, setCommentsOpen] = useState(() => window.innerWidth >= 1500);
  const [exporting, setExporting] = useState(false);
  const [dialog, setDialog] = useState<ScriptDialog | null>(null);
  const publishTimer = useRef<number | null>(null);

  const scenes = useMemo<readonly OutlineScene[]>(
    () =>
      outline.outline.units.flatMap((unit) =>
        unit.scenes.map((item) => ({
          id: item.scene.id,
          title: item.scene.title ?? '',
          location: item.scene.location,
          timeOfDay: item.scene.timeOfDay,
          unitId: unit.act.id,
          unitTitle: unit.act.title ?? '',
        })),
      ),
    [outline.outline],
  );
  const scenesRef = useRef(scenes);
  scenesRef.current = scenes;
  const ready = outline.phase === 'ready';
  const readyRef = useRef(ready);
  readyRef.current = ready;

  const doc = useScriptDocument(
    work,
    editor,
    () => (readyRef.current ? new Set(scenesRef.current.map((scene) => scene.id)) : null),
    (message) => toast(`剧本保存失败：${message}`),
  );

  const publish = useCallback((): void => {
    if (publishTimer.current !== null) return;
    publishTimer.current = window.setTimeout(() => {
      publishTimer.current = null;
      setBlocks([...doc.latestBlocks.current]);
    }, PUBLISH_DELAY_MILLISECONDS);
  }, [doc.latestBlocks]);
  useEffect(
    () => () => {
      if (publishTimer.current !== null) window.clearTimeout(publishTimer.current);
    },
    [],
  );
  useEffect(() => {
    if (doc.phase === 'ready') setBlocks([...doc.latestBlocks.current]);
  }, [doc.phase, doc.latestBlocks]);

  const confirm = useCallback(
    (spec: ConfirmSpec): Promise<boolean> =>
      new Promise((resolve) => setDialog({ kind: 'confirm', spec, answer: resolve })),
    [],
  );

  const findCount = useMemo(() => {
    if (query === '') return 0;
    return blocks.reduce((total, block) => total + block.text.split(query).length - 1, 0);
  }, [blocks, query]);

  const replaceAll = async (): Promise<void> => {
    if (allScripts) {
      if (!doc.documentId || replacing || readOnly || !query.trim()) return;
      if (!(await confirm({
        title: '替换项目中的剧本',
        body: '将替换当前项目所有未归档剧本中的匹配文字。',
        ok: '全部替换',
      }))) return;
      setDialog(null);
      setReplacing(true);
      try {
        await doc.sync.flush();
        const api = window.hairuiboAPI;
        const request = { projectId, documentId: doc.documentId };
        const result = await api.replaceInScript({
          ...request, replacementText: replacement,
          target: { kind: 'ALL', text: query, scope: 'ALL_SCRIPTS', caseSensitive: true },
        });
        if (result.count > 0) {
          doc.adoptFromEngine((await api.getScriptDocument(request)).blocks);
          publish();
        }
        toast(result.count ? `已替换 ${result.count} 处` : '未找到匹配文字');
      } catch (error) {
        toast(describeIpcError(error));
      } finally {
        setReplacing(false);
      }
      return;
    }
    const count = editor.current?.replaceText(query, replacement) ?? 0;
    if (count > 0) toast(`已替换 ${count} 处`);
  };

  const exportSubmission = async (): Promise<void> => {
    if (!doc.documentId || exporting) return;
    setExporting(true);
    try {
      await doc.sync.flush();
      const result = await window.hairuiboAPI.exportScript({
        projectId,
        documentId: doc.documentId,
        format: 'douyin_submission',
      });
      const url = URL.createObjectURL(new Blob([result.content], { type: 'text/plain;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = result.fileNameHint;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setExporting(false);
    }
  };

  const targets = useMemo(() => navigationTargets(scenes, blocks), [scenes, blocks]);
  const sceneByHeading = useMemo(
    () => new Map([...targets].map(([scene, uid]) => [uid, scene])),
    [targets],
  );

  return (
    <>
      <ScriptNav
        work={work}
        outline={outline.outline}
        blocks={blocks}
        activeScene={activeScene}
        targets={targets}
        canStartScene={!readOnly && doc.phase === 'ready'}
        onPickScene={(sceneId) => {
          const uid = targets.get(sceneId);
          if (uid) {
            editor.current?.scrollToBlock(uid);
            setActiveScene(sceneId);
          } else toast('本场暂无正文');
        }}
        onStartScene={(sceneId, title) => {
          if (doc.phase === 'ready' && !readOnly && editor.current?.startScene(sceneId, title)) {
            setActiveScene(sceneId);
            publish();
          }
        }}
        onPickBlock={(uid) => editor.current?.scrollToBlock(uid)}
      />
      <div className="u3-body flush" id="body" data-od-id="script-tab">
        {doc.phase === 'failed' && (
          <div className="pstate bad" role="alert" style={{ margin: 20 }}>
            <b>无法读取剧本</b>
            {doc.message}
          </div>
        )}
        <ScriptToolbar
          kind={kind}
          readOnly={readOnly}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          findOpen={findOpen}
          commentsOpen={commentsOpen}
          onKind={(next) => editor.current?.changeKind(next)}
          onShortcuts={() => setDialog({ kind: 'keys' })}
          onUndo={() => editor.current?.undo()}
          onRedo={() => editor.current?.redo()}
          onFind={() => setFindOpen((open) => !open)}
          onComments={() => setCommentsOpen((open) => !open)}
          onVersions={() => setDialog({ kind: 'versions' })}
          onImportScript={() => setDialog({ kind: 'pack-import' })}
          onCreativePack={() => setDialog({ kind: 'pack-export' })}
          {...(work.category === 'SHORT_DRAMA' ? {
            onExportSubmission: () => void exportSubmission(),
            exportDisabled: exporting || doc.phase !== 'ready' || !doc.documentId ||
              !blocks.some((block) => block.text.trim()),
          } : {})}
        />
        {findOpen && (
          <FindBar
            query={query}
            replacement={replacement}
            count={findCount}
            readOnly={readOnly || replacing || doc.phase !== 'ready'}
            allScripts={allScripts}
            allScriptsAvailable={Boolean(doc.documentId)}
            onScopeChange={setAllScripts}
            inputRef={findInput}
            onQuery={setQuery}
            onReplacement={setReplacement}
            onReplaceAll={() => void replaceAll()}
            onClose={() => setFindOpen(false)}
          />
        )}
        <div className="ed-wrap">
          <ScriptEditor
            ref={editor}
            navigationScene={(uid) => sceneByHeading.get(uid) ?? null}
            sceneOrder={scenes.map((scene) => scene.id)}
            readOnly={readOnly || replacing || doc.phase !== 'ready'}
            onChange={(next) => {
              doc.latestBlocks.current = next;
              if (!readOnly && doc.phase === 'ready') doc.sync.markDirty();
              publish();
            }}
            onCurrentKind={setKind}
            onActiveScene={setActiveScene}
            onHistory={(canUndo, canRedo) => setHistory({ canUndo, canRedo })}
            onFind={() => {
              setFindOpen(true);
              window.setTimeout(() => findInput.current?.focus(), 0);
            }}
            onBlur={() => {
              doc.sync.flush().catch(() => undefined);
            }}
            confirm={confirm}
            toast={toast}
          />
          {commentsOpen && (
            <CommentsPanel
              work={work}
              activeScene={activeScene}
              scenes={scenes}
              readOnly={readOnly}
            />
          )}
        </div>
        <ScriptStatus characters={characterCount(blocks)} />
      </div>
      {dialog?.kind === 'keys' && <ShortcutsDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'versions' && (
        <VersionsDialog
          projectId={projectId}
          documentId={doc.documentId}
          readOnly={readOnly}
          flush={() => doc.sync.flush()}
          onRestored={(restored) => {
            doc.adoptFromEngine(restored);
            publish();
          }}
          toast={toast}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'confirm' && (
        <ConfirmDialog
          title={dialog.spec.title}
          body={dialog.spec.body}
          okLabel={dialog.spec.ok}
          danger
          onConfirm={() => dialog.answer(true)}
          onClose={() => {
            dialog.answer(false);
            setDialog(null);
          }}
        />
      )}
      {(dialog?.kind === 'pack-import' || dialog?.kind === 'pack-export') && (
        <CreativePackDialog
          projectId={projectId}
          work={work}
          readOnly={readOnly}
          initialTab={dialog.kind === 'pack-import' ? 'import' : 'export'}
          onBeforeImport={() => doc.sync.flush()}
          onNotice={toast}
          onImported={(summary) => {
            if (summary.updatedScriptBlocks) {
              doc.adoptFromEngine(summary.updatedScriptBlocks);
              publish();
            }
            void outline.reload();
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
