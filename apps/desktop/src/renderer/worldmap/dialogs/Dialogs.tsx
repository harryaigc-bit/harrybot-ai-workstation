/** Dispatcher for every modal dialog of the world-map module (all in the approved Chinese wording). */
import { useRef, useState } from 'react';
import { Dialog } from '../../shell/Dialog';
import { ConfirmDialog } from '../../shell/DialogKit';
import { useFeedback } from '../../shell/FeedbackProvider';
import { getWorldMapV2Api } from '../editor/host';
import { explain } from '../editor/explain';
import { discardToSaved } from '../editor/ops-history';
import { replaceModelFromFile } from '../editor/ops-scene';
import { scaleWorld, setDisplayUnit } from '../editor/ops-terrain';
import { saveAsTemplate } from '../editor/ops-export';
import { saveCardAsTemplate } from '../editor/ops-templates';
import type { WorldEditor } from '../editor/WorldEditor';
import { Note, Seg, useEditorState, fmtLen } from '../wm-ui';
import { useWorldMap } from '../WorldMapProvider';
import type { DialogState } from '../WorldMapProvider';
import { AiLocationDialog } from './AiLocationDialog';
import { CreateDialog } from './CreateDialog';
import { ExportDialog } from './ExportDialog';
import { GenerateDialog } from './GenerateDialog';
import { HistoryDialog } from './HistoryDialog';

function LeaveDialog({
  state,
}: {
  state: Extract<DialogState, { kind: 'leave' }>;
}): React.ReactElement {
  const w = useWorldMap();
  const ed = w.editor;
  const [busy, setBusy] = useState(false);
  const cancel = (): void => {
    state.cancel?.();
    w.showDialog(null);
  };
  const discard = (): void => {
    w.showDialog(null);
    void state.proceed();
  };
  const save = async (): Promise<void> => {
    if (!ed) return discard();
    setBusy(true);
    const ok = await ed.save();
    setBusy(false);
    if (ok) {
      w.showDialog(null);
      void state.proceed();
    }
  };
  return (
    <Dialog
      title="要保存对地图所做的更改吗？"
      lead={`《${ed?.info.name ?? '地图'}》有未保存的更改。地图不会自动保存——离开前请选择：`}
      busy={busy}
      onClose={cancel}
      dataOdId="worldmap-leave"
      boxClass="wm-d"
      footer={
        <>
          <button
            className="btn btn-secondary"
            data-wm-ctl="SAVE-DLG-CANCEL"
            disabled={busy}
            onClick={cancel}
          >
            取消
          </button>
          <button
            className="btn btn-secondary"
            style={{ color: 'var(--danger)' }}
            data-wm-ctl="SAVE-DLG-DISCARD"
            disabled={busy}
            onClick={discard}
          >
            不保存
          </button>
          <button
            className="btn btn-primary"
            data-wm-ctl="SAVE-DLG-SAVE"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <Note>
        保存：把更改写入这张地图并继续离开。
        <br />
        不保存：放弃这些更改并继续离开。
        <br />
        取消：留在这里继续编辑。
      </Note>
      {ed && <LeaveError ed={ed} />}
    </Dialog>
  );
}

function LeaveError({ ed }: { ed: WorldEditor }): React.ReactElement | null {
  const s = useEditorState(ed);
  if (!s.saveError && !s.saveConflict) return null;
  return (
    <div className="wm-hint err" role="alert" style={{ marginTop: 8 }}>
      {s.saveConflict ? '保存冲突：这张地图已被保存了新的版本，请先处理冲突。' : s.saveError}
    </div>
  );
}

function ConflictDialog(): React.ReactElement {
  const w = useWorldMap();
  const ed = w.editor;
  const [confirmReload, setConfirmReload] = useState(false);
  const close = (): void => w.showDialog(null);
  return (
    <Dialog
      title="保存冲突"
      lead="在你编辑期间，这张地图已被保存了新的版本，直接保存会覆盖对方的修改。你的更改目前仍未保存。"
      onClose={close}
      dataOdId="worldmap-conflict"
      boxClass="wm-d"
      footer={
        <>
          <button className="btn btn-secondary" data-wm-ctl="SAVE-CONFLICT-CANCEL" onClick={close}>
            稍后处理
          </button>
          <button
            className="btn btn-secondary"
            data-wm-ctl="SAVE-CONFLICT-RELOAD"
            onClick={() => setConfirmReload(true)}
          >
            载入最新版本
          </button>
          <button
            className="btn btn-primary"
            data-wm-ctl="SAVE-CONFLICT-COPY"
            disabled
            title="另存为副本：当前版本暂不支持把草稿另存为新地图。可先用“导出”保存当前内容，再载入最新版本。"
          >
            另存为副本
          </button>
        </>
      }
    >
      <Note warn>
        可以放弃草稿载入最新版本，或稍后再处理。“另存为副本”暂不可用：当前版本还不能把草稿另存为新地图，请先用“导出”保存需要的内容。
      </Note>
      {confirmReload && ed && (
        <ConfirmDialog
          title="放弃当前草稿并载入最新版本？"
          body="当前草稿中的所有更改都会丢失。"
          okLabel="载入最新版本"
          danger
          onConfirm={async () => {
            ed.ui.saveConflict = false;
            await discardToSaved(ed);
            close();
          }}
          onClose={() => setConfirmReload(false)}
        />
      )}
    </Dialog>
  );
}

function TemplateSaveDialog({ worldMapId }: { worldMapId: string | null }): React.ReactElement {
  const w = useWorldMap();
  const { toast } = useFeedback();
  const ed = w.editor;
  const card = w.maps?.find((m) => m.worldMapId === worldMapId) ?? null;
  const baseName = ed && ed.info.worldMapId === worldMapId ? ed.info.name : (card?.name ?? '地图');
  const [name, setName] = useState(`${baseName}（模板）`);
  const [currentOnly, setCurrentOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = (): void => w.showDialog(null);
  const run = async (): Promise<void> => {
    const clean = name.trim();
    if (!clean || clean.length > 128) {
      setError('模板名称需要是 1 到 128 个字符');
      return;
    }
    setBusy(true);
    const result =
      ed && ed.info.worldMapId === worldMapId
        ? await saveAsTemplate(ed, clean, currentOnly)
        : card && w.projectId
          ? await saveCardAsTemplate(
              w.host,
              { projectId: w.projectId, worldMapId: card.worldMapId, documentId: card.documentId },
              clean,
              currentOnly,
            )
          : ({ ok: false, message: '找不到这张地图' } as const);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    toast('已存为全局模板');
    close();
    await w.reload();
  };
  return (
    <Dialog
      title="存为全局模板？"
      lead={`会把《${baseName}》已保存的内容保存为一份全局模板。模板是独立副本：之后继续修改这张地图，不会改变模板。`}
      busy={busy}
      onClose={close}
      dataOdId="worldmap-template-save"
      boxClass="wm-d"
      footer={
        <>
          <button className="btn btn-secondary" disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="btn btn-primary"
            data-wm-ctl="ENTRY-LIB-SAVE"
            disabled={busy}
            onClick={() => void run()}
          >
            {busy ? '保存中…' : '存为模板'}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="wm-tpl-name">模板名称</label>
        <input
          id="wm-tpl-name"
          className="input"
          value={name}
          maxLength={128}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <label className="row-flex" style={{ gap: 8, fontSize: 13 }}>
        <input
          type="checkbox"
          checked={currentOnly}
          onChange={(e) => setCurrentOnly(e.target.checked)}
        />
        只保存最新版本（不带历史版本）
      </label>
      <div className="wm-hint err" role="alert">
        {error}
      </div>
    </Dialog>
  );
}

function TemplateAddDialog({
  template,
}: {
  template: Extract<DialogState, { kind: 'template-add' }>['template'];
}): React.ReactElement {
  const w = useWorldMap();
  const { toast } = useFeedback();
  const [name, setName] = useState(template.name.replace('（模板）', '') + '（副本）');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = (): void => w.showDialog(null);
  const run = async (): Promise<void> => {
    if (!w.projectId || !w.workId) return;
    const clean = name.trim();
    if (!clean || clean.length > 80) {
      setError('地图名称需要是 1 到 80 个字符');
      return;
    }
    setBusy(true);
    try {
      const result = await getWorldMapV2Api().templateInstantiate({
        projectId: w.projectId,
        workId: w.workId,
        templateId: template.id,
        name: clean,
      });
      toast('已创建独立副本，模板保持不变');
      close();
      w.setTab('project');
      w.openImported(result.worldMapId);
    } catch (e) {
      setBusy(false);
      setError(explain(e, '创建副本失败'));
    }
  };
  return (
    <Dialog
      title="把模板添加到作品？"
      lead={`模板「${template.name}」会作为独立副本添加到这部作品。`}
      busy={busy}
      onClose={close}
      dataOdId="worldmap-template-add"
      boxClass="wm-d"
      footer={
        <>
          <button className="btn btn-secondary" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="btn btn-primary" disabled={busy} onClick={() => void run()}>
            {busy ? '复制中…' : '创建独立副本'}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="wm-tpl-copy">新地图名称</label>
        <input
          id="wm-tpl-copy"
          className="input"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <Note>
        • 副本与模板脱钩：改副本不会改模板。
        <br />
        • 副本与其他作品里的副本互不影响。
        <br />• 这是复制，不是共享编辑。
      </Note>
      <div className="wm-hint err" role="alert">
        {error}
      </div>
    </Dialog>
  );
}

function ReplaceDialog({ id }: { id: string }): React.ReactElement | null {
  const w = useWorldMap();
  const ed = w.editor;
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useFeedback();
  if (!ed) return null;
  const object = ed.scene()?.objects.find((o) => o.id === id);
  const close = (): void => w.showDialog(null);
  return (
    <Dialog
      title="替换为详细模型"
      lead={`把「${object?.name ?? '对象'}」的简易外观换成详细模型。`}
      busy={busy}
      onClose={close}
      dataOdId="worldmap-replace"
      boxClass="wm-d"
      footer={
        <>
          <button className="btn btn-secondary" disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="btn btn-primary"
            disabled={!file || busy}
            onClick={() => {
              if (!file) return;
              setBusy(true);
              void replaceModelFromFile(ed, id, file).then((ok) => {
                setBusy(false);
                if (ok) {
                  toast('已替换外观，位置与层级保持不变');
                  close();
                }
              });
            }}
          >
            {busy ? '读取模型中…' : '替换'}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="wm-rep-file">选择模型文件（GLB / glTF / OBJ，8 MB 以内）</label>
        <input
          id="wm-rep-file"
          ref={input}
          className="input"
          type="file"
          accept=".glb,.gltf,.obj"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>
      <Note>替换后位置、朝向、层级（楼层 / 房间 / 家具）和对象标识都保持不变；可以撤销。</Note>
      <div className="wm-hint err" role="alert">
        {ed.getState().status.kind === 'rejected' ? ed.getState().status.text : ''}
      </div>
    </Dialog>
  );
}

function UnitsDialog(): React.ReactElement | null {
  const w = useWorldMap();
  const ed = w.editor;
  const s = ed ? ed.getState() : null;
  const { toast } = useFeedback();
  const [mode, setMode] = useState<'display' | 'scale'>('display');
  const initial = s?.world.unit;
  const [unit, setUnit] = useState<'METER' | 'KILOMETER' | 'ABSTRACT'>(initial?.unit ?? 'METER');
  const [per, setPer] = useState(
    initial?.unit === 'ABSTRACT' ? Math.round(1 / (initial.abstractUnitsPerMeter || 1)) : 50,
  );
  const [factor, setFactor] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!ed || !s) return null;
  const close = (): void => w.showDialog(null);
  const badFactor = !(factor >= 0.01 && factor <= 100);
  const warns: string[] = [];
  if (mode === 'scale' && !badFactor) {
    if (factor < 0.25 || factor > 4)
      warns.push('缩放幅度很大：很小的对象（树、围栏）可能变得难以选中或超出合理尺度');
    const buildings = s.objects.filter((o) => o.kind === 'BUILDING').length;
    if (buildings)
      warns.push(`${buildings} 栋建筑会一起缩放；楼层高度也会随之变化，可能与楼层数不再匹配`);
    if (s.objects.some((o) => o.kind === 'MODEL'))
      warns.push('包含导入模型：模型会被整体缩放，请核对其原始尺寸');
    const cell = s.world.spacing * factor;
    if (cell < 2 || cell > 400)
      warns.push(`每格将变为 ${cell.toFixed(1)} 米，可能超出舒适的编辑精度`);
  }
  const W = s.world.widthMeters;
  const apply = async (): Promise<void> => {
    if (mode === 'display') {
      if (unit === 'ABSTRACT' && !(per > 0)) {
        setError('1 个该单位对应的米数需要大于 0');
        return;
      }
      setBusy(true);
      const ok = await setDisplayUnit(ed, {
        unit,
        abstractUnitsPerMeter: unit === 'ABSTRACT' ? 1 / per : 1,
      });
      setBusy(false);
      if (ok) {
        toast('显示单位已更改（几何没有改变）');
        close();
      } else setError(ed.getState().status.text);
      return;
    }
    if (badFactor) return;
    setBusy(true);
    const ok = await scaleWorld(ed, factor);
    setBusy(false);
    if (ok) {
      toast(`已整体缩放 ${factor}×（可撤销，未保存）`);
      close();
    } else setError(ed.getState().status.text);
  };
  return (
    <Dialog
      title="单位与缩放"
      lead={`《${s.info.name}》· 这里有两件不同的事：只改显示单位，或者真的缩放地图内容。`}
      busy={busy}
      onClose={close}
      dataOdId="worldmap-units"
      boxClass="wm-d xl"
      footer={
        <>
          <button
            className="btn btn-secondary"
            data-wm-ctl="UNIT-CANCEL"
            disabled={busy}
            onClick={close}
          >
            取消
          </button>
          <button
            className="btn btn-primary"
            data-wm-ctl="UNIT-CONFIRM"
            disabled={busy || (mode === 'scale' && badFactor)}
            onClick={() => void apply()}
          >
            {mode === 'scale' ? '确认缩放' : '确认'}
          </button>
        </>
      }
    >
      <div className="seg" role="group">
        <button
          aria-pressed={mode === 'display'}
          data-wm-ctl="UNIT-MODE-DISPLAY"
          onClick={() => setMode('display')}
        >
          仅修改显示单位
        </button>
        <button
          aria-pressed={mode === 'scale'}
          data-wm-ctl="UNIT-MODE-SCALE"
          onClick={() => setMode('scale')}
        >
          整体缩放地图内容
        </button>
      </div>
      {mode === 'display' ? (
        <>
          <div className="field">
            <label htmlFor="u-u">显示单位</label>
            <span className="select-wrap">
              <select
                className="select"
                id="u-u"
                data-wm-ctl="UNIT-DISPLAY"
                value={unit}
                onChange={(e) => setUnit(e.target.value as typeof unit)}
              >
                <option value="METER">米</option>
                <option value="KILOMETER">千米</option>
                <option value="ABSTRACT">自定义抽象单位</option>
              </select>
            </span>
          </div>
          {unit === 'ABSTRACT' && (
            <div className="field">
              <label htmlFor="u-cp">1 个该单位 = 多少米</label>
              <input
                className="input"
                id="u-cp"
                type="number"
                min={0.001}
                step={1}
                value={per}
                data-wm-ctl="UNIT-CUSTOM"
                onChange={(e) => setPer(Number(e.target.value))}
              />
            </div>
          )}
          <Note>
            只会改变界面里数值的显示方式（比如“3820 m”显示成“3.82 km”）。
            <b>不会移动或缩放任何几何</b>。当前地图边长
            {fmtLen(W)}。
          </Note>
        </>
      ) : (
        <>
          <div className="wm-two">
            <div className="field">
              <label htmlFor="u-f">缩放系数</label>
              <input
                className="input"
                id="u-f"
                type="number"
                step={0.1}
                value={factor}
                aria-invalid={badFactor ? 'true' : undefined}
                data-wm-ctl="UNIT-FACTOR"
                onChange={(e) => setFactor(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="u-a">缩放锚点</label>
              <span className="select-wrap">
                <select
                  className="select"
                  id="u-a"
                  data-wm-ctl="UNIT-ANCHOR"
                  value="origin"
                  disabled
                  title="当前引擎只支持以世界原点为中心缩放，其他锚点暂不可用"
                  onChange={() => undefined}
                >
                  <option value="origin">世界原点（目前唯一支持）</option>
                </select>
              </span>
            </div>
          </div>
          {badFactor && (
            <div className="wm-diag">
              <div className="e">缩放系数需要在 0.01 到 100 之间</div>
            </div>
          )}
          {warns.length > 0 && (
            <div className="wm-diag">
              {warns.map((t) => (
                <div key={t} className="w">
                  ! {t}
                </div>
              ))}
            </div>
          )}
          <Note>
            会按所选系数缩放整张地图的地形、高度和全部对象，是一次可撤销的操作；以世界原点为中心。其他缩放锚点暂不支持。
          </Note>
        </>
      )}
      <div className="wm-hint err" role="alert">
        {error}
      </div>
    </Dialog>
  );
}

void Seg;

export function Dialogs(): React.ReactElement | null {
  const w = useWorldMap();
  const d = w.dialog;
  if (!d) return null;
  switch (d.kind) {
    case 'leave':
      return <LeaveDialog state={d} />;
    case 'conflict':
      return <ConflictDialog />;
    case 'create':
      return <CreateDialog tab={d.tab} />;
    case 'units':
      return <UnitsDialog />;
    case 'export':
      return <ExportDialog />;
    case 'generate':
      return <GenerateDialog />;
    case 'history':
      return <HistoryDialog />;
    case 'replace':
      return <ReplaceDialog id={d.id} />;
    case 'ai-location':
      return <AiLocationDialog />;
    case 'template-save':
      return <TemplateSaveDialog worldMapId={d.worldMapId} />;
    case 'template-add':
      return <TemplateAddDialog template={d.template} />;
  }
}
