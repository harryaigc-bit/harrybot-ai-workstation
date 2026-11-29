/**
 * 大纲 tab: in-tab navigation + the card board. Owns the interaction state (opened scene, collapsed
 * units, open Beat lists, drag), the context menus and the dialogs; all data operations go through
 * `useOutline` to the Story Engine.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorkDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog } from '../../shell/DialogKit';
import { useFeedback } from '../../shell/FeedbackProvider';
import type { ContextMenuEntry } from '../../shell/FeedbackProvider';
import { describeIpcError } from '../../shell/ipc-error';
import { loadLibraryCharacters } from '../tabs/library-characters';
import { requestAssistantCompose } from '../../codex/assistant-compose';
import { useWritingDesk } from '../WritingDeskProvider';
import { OutlineBoard, readsAsEpisode } from './OutlineBoard';
import { OutlineNav } from './OutlineNav';
import { RemoveUnitDialog } from './RemoveUnitDialog';
import type { DropMark } from './SceneCard';
import {
  AddSceneDialog,
  AddUnitDialog,
  CastPickerDialog,
  NeedCategoryDialog,
  RenameDialog,
  SummaryDialog,
} from './outline-dialogs';
import { metadataObject, unitLabel } from './outline-model';
import type { OutlineScene, OutlineUnit } from './outline-model';
import { useOutline } from './use-outline';

type OutlineDialog =
  | { readonly kind: 'needCategory' }
  | { readonly kind: 'addUnit' }
  | { readonly kind: 'addScene'; readonly unitId?: string; readonly afterSceneId?: string }
  | { readonly kind: 'rename'; readonly target: 'unit' | 'scene'; readonly id: string }
  | { readonly kind: 'summary'; readonly actId: string }
  | { readonly kind: 'cast'; readonly sceneId: string }
  | { readonly kind: 'removeScene'; readonly sceneId: string }
  | { readonly kind: 'removeUnit'; readonly actId: string }
  | { readonly kind: 'readAsEpisode'; readonly actId: string };

function sceneOf(
  units: readonly OutlineUnit[],
  sceneId: string,
): { unit: OutlineUnit; item: OutlineScene } | null {
  for (const unit of units) {
    const item = unit.scenes.find((candidate) => candidate.scene.id === sceneId);
    if (item) return { unit, item };
  }
  return null;
}

export function OutlineTab({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId, readOnly, workspace, patchWorkspace } = useWritingDesk();
  const outline = useOutline(work.storyId);
  const { toast, showMenu } = useFeedback();
  const bodyRef = useRef<HTMLDivElement>(null);
  const [node, setNode] = useState('root');
  const [open, setOpen] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [beatsOpen, setBeatsOpen] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState<OutlineDialog | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    readonly id: string;
    readonly mark: DropMark;
  } | null>(null);
  const [candidates, setCandidates] = useState<
    readonly { readonly id: string; readonly name: string }[]
  >([]);
  const units = outline.outline.units;
  const unit = unitLabel(work.category);

  const fail = useCallback(
    (error: unknown): void =>
      toast(error instanceof Error ? error.message : describeIpcError(error)),
    [toast],
  );

  const scrollTo = useCallback((id: string | null): void => {
    window.requestAnimationFrame(() => {
      const body = bodyRef.current;
      if (!body || typeof body.scrollTo !== 'function') return;
      if (id === null) {
        body.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const card = body.querySelector<HTMLElement>(`[data-oc="${id}"]`);
      if (!card) return;
      const top =
        card.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 16;
      body.scrollTo({ top, behavior: 'smooth' });
    });
  }, []);

  const expandUnit = (actId: string): void =>
    setCollapsed((current) => {
      const next = new Set(current);
      next.delete(actId);
      return next;
    });

  const toggleIn = (
    setter: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>,
    id: string,
  ): void =>
    setter((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const openScene = (sceneId: string): void => {
    setOpen(sceneId);
    setNode(sceneId);
    const found = sceneOf(units, sceneId);
    if (found) expandUnit(found.unit.act.id);
    scrollTo(sceneId);
  };

  const toggleScene = (sceneId: string): void => {
    if (open === sceneId) {
      setOpen(null);
      setNode('root');
    } else {
      openScene(sceneId);
    }
  };

  const select = (id: string): void => {
    if (id === 'root') {
      setNode('root');
      setOpen(null);
      scrollTo(null);
    } else if (sceneOf(units, id)) {
      openScene(id);
    } else {
      setNode(id);
      setOpen(null);
      expandUnit(id);
      scrollTo(id);
    }
  };

  // The selected node is a device-local preference of the Work: reopen on it (also when another tab,
  // such as 人物, asked to show a scene), and keep it up to date afterwards.
  const restored = useRef(false);
  useEffect(() => {
    if (outline.phase !== 'ready' || restored.current) return;
    restored.current = true;
    const saved = workspace.nodeId;
    if (saved && (units.some((entry) => entry.act.id === saved) || sceneOf(units, saved))) {
      select(saved);
    }
  }, [outline.phase, units, workspace.nodeId, select]);
  useEffect(() => {
    if (restored.current) patchWorkspace({ nodeId: node === 'root' ? null : node });
  }, [node, patchWorkspace]);

  // The selection must not point at a node that no longer exists (deleted elsewhere).
  useEffect(() => {
    if (open && !sceneOf(units, open)) setOpen(null);
    if (node !== 'root' && !units.some((entry) => entry.act.id === node) && !sceneOf(units, node)) {
      setNode('root');
    }
  }, [units, open, node]);

  const addUnit = (): void => {
    if (readOnly) return void toast('只读项目不能执行此操作。');
    setDialog(work.category === null ? { kind: 'needCategory' } : { kind: 'addUnit' });
  };

  const addScene = (unitId?: string, afterSceneId?: string): void => {
    if (readOnly) return void toast('只读项目不能执行此操作。');
    if (units.length === 0) {
      if (work.category === null) return setDialog({ kind: 'needCategory' });
      toast(`场需要放在${unit}里，请先新增${unit}。`);
      return setDialog({ kind: 'addUnit' });
    }
    setDialog({
      kind: 'addScene',
      ...(unitId ? { unitId } : {}),
      ...(afterSceneId ? { afterSceneId } : {}),
    });
  };

  const aiFillOutline = (): void => {
    if (readOnly) return void toast('只读项目不能执行此操作。');
    const prompt = [
      `请为作品《${work.title}》（storyId=${work.storyId}）补全故事大纲中缺失的「场景目的」和「剧情节拍」。`,
      '1) 先用 read_writing 读取本作品大纲（含每场的 purpose 与 beats）以及已保存的剧本正文，不要修改已有的剧本正文与场次标题；',
      '2) 为缺少场景目的的分场调用 setScenePurpose（或 updateScene 的 purpose）补充本场核心戏剧目的；',
      '3) 为缺少节拍的分场按起承转合拆出 3–5 个紧凑剧情节拍，调用 createBeat 并用 setBeatTitle 设置节拍标题（不要放空或漏写）；',
      '4) 全部完成后用通俗中文简要汇报共补全了几场的场景目的和多少条节拍。',
    ].join('\n');
    requestAssistantCompose({
      projectId,
      text: prompt,
      autoSend: true,
    });
    toast('已向 AI 助手发起大纲场景目的与节拍补全任务');
  };

  const moveScene = (sceneId: string, direction: -1 | 1): void => {
    outline
      .moveScene(sceneId, direction)
      .then((moved) =>
        toast(
          moved
            ? '已调整顺序'
            : `${direction < 0 ? '已经是所属序列里的第一场了。' : '已经是所属序列里的最后一场了。'}跨序列、跨${unit}移动暂不支持，没有做任何改动。`,
        ),
      )
      .catch(fail);
  };

  const sceneMenu = (sceneId: string): readonly ContextMenuEntry[] => [
    {
      label: '重命名场景',
      disabled: readOnly,
      run: () => setDialog({ kind: 'rename', target: 'scene', id: sceneId }),
    },
    { separator: true },
    { label: '上移', disabled: readOnly, run: () => moveScene(sceneId, -1) },
    { label: '下移', disabled: readOnly, run: () => moveScene(sceneId, 1) },
    { separator: true },
    {
      label: '移除场景',
      danger: true,
      disabled: readOnly,
      run: () => setDialog({ kind: 'removeScene', sceneId }),
    },
  ];

  const moveUnitBy = async (actId: string, direction: -1 | 1): Promise<void> => {
    const moved = await outline.moveUnit(actId, direction).catch(fail);
    if (moved === false)
      toast(direction < 0 ? `已经是第一个${unit}了。` : `已经是最后一个${unit}了。`);
  };

  const unitMenu = (entry: OutlineUnit): readonly ContextMenuEntry[] => [
    {
      label: `重命名${unit}`,
      disabled: readOnly,
      run: () => setDialog({ kind: 'rename', target: 'unit', id: entry.act.id }),
    },
    { label: '上移', disabled: readOnly, run: () => void moveUnitBy(entry.act.id, -1) },
    { label: '下移', disabled: readOnly, run: () => void moveUnitBy(entry.act.id, 1) },
    {
      label: '编辑概述',
      disabled: readOnly,
      run: () => setDialog({ kind: 'summary', actId: entry.act.id }),
    },
    { label: '新增场', disabled: readOnly, run: () => addScene(entry.act.id) },
    { separator: true },
    { label: '展开 / 折叠', run: () => toggleIn(setCollapsed, entry.act.id) },
    { separator: true },
    {
      label: `移除${unit}`,
      danger: true,
      disabled: readOnly,
      run: () => setDialog({ kind: 'removeUnit', actId: entry.act.id }),
    },
  ];

  const menuAt = (anchor: HTMLElement, entries: readonly ContextMenuEntry[]): void => {
    const rect = anchor.getBoundingClientRect();
    showMenu(Math.round(rect.left), Math.round(rect.bottom + 4), entries);
  };

  const idContext = (id: string, x: number, y: number): void => {
    const entry = units.find((candidate) => candidate.act.id === id);
    if (entry) return showMenu(x, y, unitMenu(entry));
    if (sceneOf(units, id)) showMenu(x, y, sceneMenu(id));
  };

  const markFor = (
    draggedId: string,
    targetId: string,
    x: number,
    y: number,
    element: HTMLElement,
  ): DropMark => {
    const dragged = sceneOf(units, draggedId);
    const target = sceneOf(units, targetId);
    if (!dragged || !target) return null;
    if (dragged.item.sequence.id !== target.item.sequence.id) return 'no';
    const rect = element.getBoundingClientRect();
    const wide = rect.width > (element.parentElement?.clientWidth ?? 0) * 0.8;
    const after = wide ? y - rect.top > rect.height / 2 : x - rect.left > rect.width / 2;
    return after ? 'after' : 'before';
  };

  const dragOver = (targetId: string, x: number, y: number, element: HTMLElement): void => {
    if (!dragId || dragId === targetId) return;
    setDropTarget({ id: targetId, mark: markFor(dragId, targetId, x, y, element) });
  };

  const drop = (targetId: string, x: number, y: number, element: HTMLElement): void => {
    const draggedId = dragId;
    const mark = draggedId ? markFor(draggedId, targetId, x, y, element) : null;
    setDragId(null);
    setDropTarget(null);
    if (!draggedId || draggedId === targetId || !mark) return;
    if (readOnly) return void toast('只读项目不能执行此操作。');
    if (mark === 'no') {
      return void toast(
        `这两场属于不同的序列（或不同的${unit}），拖拽暂不能跨序列移动，没有做任何改动。`,
      );
    }
    outline
      .reorderScene(draggedId, targetId, mark === 'after')
      .then(() => toast('已调整顺序'))
      .catch(fail);
  };

  const openCastPicker = (sceneId: string): void => {
    loadLibraryCharacters(projectId, work.category)
      .then((library) => {
        const present = new Set(
          sceneOf(units, sceneId)?.item.cast.map((entry) => entry.characterId),
        );
        setCandidates(library.filter((character) => !present.has(character.id)));
        setDialog({ kind: 'cast', sceneId });
      })
      .catch(fail);
  };

  const close = (): void => setDialog(null);
  const dialogScene = dialog && 'sceneId' in dialog ? sceneOf(units, dialog.sceneId) : null;
  const dialogUnit =
    dialog && 'actId' in dialog ? units.find((entry) => entry.act.id === dialog.actId) : undefined;
  const renameTarget = dialog?.kind === 'rename' ? dialog : null;
  const renameUnit =
    renameTarget?.target === 'unit' ? units.find((e) => e.act.id === renameTarget.id) : undefined;
  const renameScene = renameTarget?.target === 'scene' ? sceneOf(units, renameTarget.id) : null;

  return (
    <>
      <OutlineNav
        work={work}
        outline={outline.outline}
        node={node}
        open={open}
        collapsed={collapsed}
        readOnly={readOnly}
        onAddUnit={addUnit}
        onSelect={select}
        onToggleUnit={(actId) => toggleIn(setCollapsed, actId)}
        onExpandAll={() => setCollapsed(new Set())}
        onCollapseAll={() => setCollapsed(new Set(units.map((entry) => entry.act.id)))}
        onContext={idContext}
      />
      <div className="u3-body" id="body" ref={bodyRef}>
        {outline.phase === 'loading' && (
          <div className="col">
            <p className="lead">正在读取大纲…</p>
          </div>
        )}
        {outline.phase === 'failed' && (
          <div className="col">
            <div className="pstate bad" role="alert">
              <b>无法读取大纲</b>
              {outline.message}
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() => void outline.reload()}
              >
                重试
              </button>
            </div>
          </div>
        )}
        {outline.phase === 'ready' && (
          <OutlineBoard
            work={work}
            outline={outline}
            readOnly={readOnly}
            open={open}
            collapsed={collapsed}
            beatsOpen={beatsOpen}
            dragId={dragId}
            dropTarget={dropTarget}
            onAddUnit={addUnit}
            onAddScene={(unitId) => addScene(unitId)}
            onAiFillOutline={aiFillOutline}
            onToggleUnit={(actId) => toggleIn(setCollapsed, actId)}
            onToggleScene={toggleScene}
            onToggleBeats={(sceneId) => toggleIn(setBeatsOpen, sceneId)}
            onUnitMore={(entry, anchor) => menuAt(anchor, unitMenu(entry))}
            onUnitContext={(entry, x, y) => showMenu(x, y, unitMenu(entry))}
            onSceneMore={(sceneId, anchor) => menuAt(anchor, sceneMenu(sceneId))}
            onSceneContext={(sceneId, x, y) => showMenu(x, y, sceneMenu(sceneId))}
            onAddCast={openCastPicker}
            onReadAsEpisode={(entry) => setDialog({ kind: 'readAsEpisode', actId: entry.act.id })}
            onDragStart={(sceneId) => {
              if (readOnly || open === sceneId) return;
              setDragId(sceneId);
            }}
            onDragOver={dragOver}
            onDrop={drop}
            onDragEnd={() => {
              setDragId(null);
              setDropTarget(null);
            }}
          />
        )}
      </div>

      {dialog?.kind === 'needCategory' && <NeedCategoryDialog onClose={close} />}
      {dialog?.kind === 'addUnit' && (
        <AddUnitDialog
          work={work}
          outline={outline.outline}
          onCreate={async (title, summary) => {
            const id = await outline.createUnit(title, summary);
            setNode(id);
            toast(`已新增${unit}「${title}」`);
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === 'addScene' && (
        <AddSceneDialog
          work={work}
          outline={outline.outline}
          {...(dialog.unitId ? { unitId: dialog.unitId } : {})}
          {...(dialog.afterSceneId ? { afterSceneId: dialog.afterSceneId } : {})}
          onCreate={async (input) => {
            const id = await outline.createScene(input);
            expandUnit(input.unitId);
            setOpen(id);
            setNode(id);
            scrollTo(id);
            toast('已新增场景，可以直接在卡片里填写');
          }}
          onClose={close}
        />
      )}
      {renameUnit && (
        <RenameDialog
          kind="unit"
          title={renameUnit.act.title ?? ''}
          category={work.category}
          outline={outline.outline}
          exceptActId={renameUnit.act.id}
          onRename={async (title) => {
            await outline.updateUnit(renameUnit.act.id, { title });
            toast(`已重命名为「${title}」`);
          }}
          onClose={close}
        />
      )}
      {renameScene && (
        <RenameDialog
          kind="scene"
          title={renameScene.item.scene.title ?? ''}
          category={work.category}
          outline={outline.outline}
          onRename={async (title) => {
            await outline.updateScene(renameScene.item.scene.id, { title });
            toast(`已重命名为「${title}」`);
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === 'summary' && dialogUnit && (
        <SummaryDialog
          label={unit}
          value={dialogUnit.act.summary ?? ''}
          onSave={(summary) =>
            outline.updateUnit(dialogUnit.act.id, { summary: summary === '' ? null : summary })
          }
          onClose={close}
        />
      )}
      {dialog?.kind === 'cast' && dialogScene && (
        <CastPickerDialog
          candidates={candidates}
          onPick={(characterId) => outline.addCast(dialogScene.item.scene.id, characterId)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'removeScene' && dialogScene && (
        <ConfirmDialog
          title="移除这个场景？"
          body={
            <>
              <b>移除大纲场景不会删除剧本里的标题和正文</b>，已有的场景关联会解除。
              <br />
              它的 Beat 会一并从大纲中移除。
            </>
          }
          okLabel="移除场景"
          danger
          onConfirm={async () => {
            await outline.deleteScene(dialogScene.item.scene.id);
            toast('已从大纲移除，剧本文字原样保留');
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === 'removeUnit' && dialogUnit && (
        <RemoveUnitDialog
          unit={unit}
          actId={dialogUnit.act.id}
          title={dialogUnit.act.title ?? ''}
          scenes={{ total: dialogUnit.scenes.length }}
          projectId={projectId}
          onRemove={async () => {
            await outline.deleteUnit(dialogUnit.act.id);
            toast(`已从大纲移除${unit}，剧本文字原样保留`);
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === 'readAsEpisode' && dialogUnit && (
        <ConfirmDialog
          title="把这个“幕”按“集”来理解？"
          body={
            <>
              「{dialogUnit.act.title}」是旧版大纲里的“幕”。确认后只会在界面上把它当作一集来对待，
              <b>标题、内容和 id 都不会被改动</b>。不确认则保持旧版“幕”的显示，照常阅读和编辑。
            </>
          }
          okLabel="按“集”理解"
          onConfirm={async () => {
            if (readsAsEpisode(dialogUnit)) return;
            await outline.updateUnit(dialogUnit.act.id, {
              metadata: JSON.stringify({ ...metadataObject(dialogUnit.act.metadata), ep: true }),
            });
          }}
          onClose={close}
        />
      )}
    </>
  );
}
