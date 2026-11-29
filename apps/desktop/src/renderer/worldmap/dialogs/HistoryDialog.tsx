/** Saved history: list, preview and restore a whole map, an object, a layer or a terrain region into the draft. */
import { useEffect, useRef, useState } from 'react';
import { Dialog } from '../../shell/Dialog';
import { useFeedback } from '../../shell/FeedbackProvider';
import { explain } from '../editor/explain';
import {
  listRevisions,
  loadRevision,
  paintRevisionPreview,
  planRestore,
  restoreRevision,
  type RestorePlan,
  type RestoreScope,
  type RevisionRow,
} from '../editor/ops-history';
import type { WorldEditor } from '../editor/WorldEditor';
import { Note, useEditorState } from '../wm-ui';
import { useWorldMap } from '../WorldMapProvider';

export function HistoryDialog(): React.ReactElement | null {
  const w = useWorldMap();
  return w.editor ? <HistoryInner ed={w.editor} /> : null;
}

function HistoryInner({ ed }: { ed: WorldEditor }): React.ReactElement {
  const w = useWorldMap();
  const { toast } = useFeedback();
  const s = useEditorState(ed);
  const [rows, setRows] = useState<RevisionRow[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [scope, setScope] = useState<RestoreScope>('whole');
  const [plan, setPlan] = useState<RestorePlan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const close = (): void => w.showDialog(null);

  useEffect(() => {
    let alive = true;
    void listRevisions(ed)
      .then((list) => {
        if (!alive) return;
        setRows(list);
        setSelected(list[0]?.revision ?? null);
      })
      .catch((e: unknown) => {
        if (alive) {
          setRows([]);
          setError(explain(e, '读取历史版本失败'));
        }
      });
    return () => {
      alive = false;
    };
  }, [ed]);

  useEffect(() => {
    if (selected === null) return;
    const live = { ok: true };
    setPlan(null);
    void (async () => {
      try {
        const snapshot = await loadRevision(ed, selected);
        if (live.ok && canvas.current) paintRevisionPreview(snapshot, canvas.current);
      } catch (e) {
        if (live.ok) setError(explain(e, '读取这个版本失败'));
      }
      const p = await planRestore(ed, selected, scope);
      if (live.ok) setPlan(p);
    })();
    return () => {
      live.ok = false;
    };
  }, [ed, selected, scope]);

  const sel = s.selection.kind === 'object';
  const scopes: [RestoreScope, string, boolean][] = [
    ['whole', '整图', false],
    ['object', '选中对象', !sel],
    ['layer', '选中图层', false],
    ['region', '选中地形区域', s.region === null],
  ];
  return (
    <Dialog
      title="历史版本"
      lead={`《${s.info.name}》· 这里是已保存的版本。顶栏的“撤销 / 重做”只管本次编辑会话，两者不同。`}
      busy={busy}
      onClose={close}
      dataOdId="worldmap-history"
      boxClass="wm-d xl"
      footer={
        <>
          <button
            className="btn btn-secondary"
            data-wm-ctl="HIST-CLOSE"
            disabled={busy}
            onClick={close}
          >
            关闭
          </button>
          <button
            className="btn btn-primary"
            data-wm-ctl="HIST-RESTORE"
            disabled={busy || s.readOnly || selected === null || !plan?.ok}
            onClick={() => {
              if (selected === null || !plan) return;
              setBusy(true);
              void restoreRevision(ed, selected, plan.selection).then((ok) => {
                setBusy(false);
                if (ok) {
                  toast('已把历史版本恢复为当前草稿（未保存，可撤销）');
                  close();
                } else setError(ed.getState().status.text);
              });
            }}
          >
            {s.readOnly ? '只读地图不能恢复' : '恢复为当前草稿'}
          </button>
        </>
      }
    >
      <div className="wm-two-col">
        <div>
          <div className="wm-lab">已保存版本</div>
          <div className="wm-revs">
            {rows === null ? (
              <div className="wm-hint">正在读取…</div>
            ) : rows.length === 0 ? (
              <div className="wm-hint">这张地图还没有已保存的版本。</div>
            ) : (
              rows.map((r) => (
                <button
                  key={r.revision}
                  aria-pressed={selected === r.revision}
                  data-wm-ctl="HIST-REV"
                  onClick={() => setSelected(r.revision)}
                >
                  {r.label}
                  <small>{new Date(r.createdAt).toLocaleString('zh-CN', { hour12: false })}</small>
                </button>
              ))
            )}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {selected !== null && (
            <>
              <canvas
                ref={canvas}
                className="wm-prev"
                width={480}
                height={270}
                aria-label="版本预览"
              />
              <div className="wm-lab">恢复范围</div>
              <div className="seg" role="group">
                {scopes.map(([v, label, needs]) => (
                  <button
                    key={v}
                    aria-pressed={scope === v}
                    data-wm-ctl="HIST-SCOPE"
                    title={needs ? `需要先选择：${label}` : undefined}
                    onClick={() => setScope(v)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Note warn={plan ? !plan.ok : false}>
                <b>影响摘要：</b>
                {plan ? plan.text : '正在计算…'}
              </Note>
              <Note>
                恢复会把所选范围变成一份<b>当前可编辑草稿</b>
                （保存前不会写入历史）；已保存的历史版本保持不变，也可以撤销。
              </Note>
            </>
          )}
        </div>
      </div>
      <div className="wm-hint err" role="alert">
        {error}
      </div>
    </Dialog>
  );
}
