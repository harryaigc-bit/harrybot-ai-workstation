/** Scene generation: the engine's deterministic offline generator, previewed before anything is applied. */
import { useEffect, useRef, useState } from 'react';
import type { TerrainIndexBounds } from '@hairuibo/shared-types';
import { Dialog } from '../../shell/Dialog';
import { useFeedback } from '../../shell/FeedbackProvider';
import {
  GENERATION_CATEGORIES,
  GENERATION_UNAVAILABLE,
  GenerationJob,
  MAX_GENERATION_CELLS,
  defaultRegion,
  type GenerationPreview,
} from '../editor/ops-generate';
import type { WorldEditor } from '../editor/WorldEditor';
import { Note, fmtLen } from '../wm-ui';
import { useWorldMap } from '../WorldMapProvider';

type Stage = 'setup' | 'running' | 'fail' | 'preview';

export function GenerateDialog(): React.ReactElement | null {
  const w = useWorldMap();
  return w.editor ? <GenerateInner ed={w.editor} /> : null;
}

function regionFromSelection(ed: WorldEditor): TerrainIndexBounds | null {
  const sel = ed.exportSelection.selection();
  if (!sel?.length) return null;
  const c = ed.document.describe().coordinates;
  const xs = sel.map((p) => (p.east - c.originEast) / c.spacingEast);
  const ys = sel.map((p) => (p.north - c.originNorth) / c.spacingNorth);
  return {
    minX: Math.floor(Math.min(...xs)),
    maxX: Math.ceil(Math.max(...xs)),
    minY: Math.floor(Math.min(...ys)),
    maxY: Math.ceil(Math.max(...ys)),
  };
}

function GenerateInner({ ed }: { ed: WorldEditor }): React.ReactElement {
  const w = useWorldMap();
  const { toast } = useFeedback();
  const job = useRef(new GenerationJob(ed)).current;
  const [stage, setStage] = useState<Stage>('setup');
  const [prompt, setPrompt] = useState('一座有蜿蜒道路、湖泊、住宅和树木的山地虚构村庄');
  const [seed, setSeed] = useState('village-1');
  const [picks, setPicks] = useState<string[]>(['roads', 'water', 'buildings', 'veg']);
  const [mode, setMode] = useState<'ADD' | 'REPLACE_REGION'>('ADD');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [useSelection, setUseSelection] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<GenerationPreview | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => job.dispose(), [job]);
  const close = (): void => w.showDialog(null);
  const selection = regionFromSelection(ed);
  const region = useSelection && selection ? selection : defaultRegion(ed);
  const cells = { x: region.maxX - region.minX, y: region.maxY - region.minY };
  const tooBig = cells.x > MAX_GENERATION_CELLS || cells.y > MAX_GENERATION_CELLS;
  const spacing = ed.document.describe().coordinates.spacingEast;
  const readOnly = ed.readOnly;

  const start = async (): Promise<void> => {
    if (!prompt.trim()) {
      setError('请先写下想要的场景（描述只会记录在来源信息里）');
      return;
    }
    setStage('running');
    setError('');
    const result = await job.generate({
      categories: picks,
      seed,
      prompt,
      mode,
      replaceConfirmed: confirmReplace,
      region,
    });
    if (result.ok) {
      setPreview(job.current());
      setStage('preview');
    } else {
      setError(result.message);
      setStage(result.message === '已取消' ? 'setup' : 'fail');
    }
  };

  if (stage === 'running') {
    return (
      <Dialog
        title="正在生成场景"
        lead={prompt}
        busy
        onClose={close}
        dataOdId="worldmap-generate-run"
        boxClass="wm-d xl"
        footer={
          <button
            className="btn btn-secondary"
            data-wm-ctl="GEN-CANCEL-RUN"
            onClick={() => {
              job.cancel();
            }}
          >
            取消生成
          </button>
        }
      >
        <div className="wm-prog">
          <i style={{ width: '60%' }} />
        </div>
        <div className="wm-hint">离线生成器正在后台工作；生成过程中地图不会被改动。</div>
      </Dialog>
    );
  }
  if (stage === 'fail') {
    return (
      <Dialog
        title="生成失败"
        onClose={close}
        dataOdId="worldmap-generate-fail"
        boxClass="wm-d"
        footer={
          <>
            <button className="btn btn-secondary" onClick={close}>
              关闭
            </button>
            <button
              className="btn btn-primary"
              data-wm-ctl="GEN-RETRY"
              onClick={() => setStage('setup')}
            >
              返回修改
            </button>
          </>
        }
      >
        <Note warn>
          <b>没能完成生成。</b>
          <br />
          {error}
        </Note>
        <div className="wm-hint">地图没有被改动；设置已保留，可以修改后再试。</div>
      </Dialog>
    );
  }
  if (stage === 'preview' && preview) {
    return (
      <Dialog
        title="生成结果预览"
        lead="接受后是一次可撤销的草稿修改，仍然不会自动保存。"
        busy={busy}
        onClose={() => {
          job.discard();
          close();
        }}
        dataOdId="worldmap-generate-preview"
        boxClass="wm-d xl"
        footer={
          <>
            <button
              className="btn btn-secondary"
              data-wm-ctl="GEN-REJECT"
              disabled={busy}
              onClick={() => {
                job.discard();
                setPreview(null);
                setStage('setup');
              }}
            >
              拒绝
            </button>
            <button
              className="btn btn-primary"
              data-wm-ctl="GEN-ACCEPT"
              disabled={busy || preview.total === 0}
              onClick={() => {
                setBusy(true);
                void job.accept().then((ok) => {
                  setBusy(false);
                  if (ok) {
                    toast(`已加入 ${preview.total} 个对象（未保存）`);
                    close();
                  } else {
                    setError(ed.getState().status.text);
                  }
                });
              }}
            >
              接受生成内容
            </button>
          </>
        }
      >
        <dl className="wm-kv">
          <dt>新增对象</dt>
          <dd>{preview.total}</dd>
          {preview.counts.map((c) => (
            <span key={c.name} style={{ display: 'contents' }}>
              <dt>{c.name}</dt>
              <dd>{c.count}</dd>
            </span>
          ))}
          <dt>替换掉的对象</dt>
          <dd>{preview.replaced}</dd>
          <dt>来源</dt>
          <dd>离线确定性生成器（种子 {preview.request.seed}）</dd>
        </dl>
        <Note>
          初始模型是简单的可编辑几何；重要对象之后可以替换为详细模型。要调整类别，请拒绝后返回修改。
        </Note>
        <div className="wm-hint err" role="alert">
          {error}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      title="生成场景"
      lead="按类别生成可单独编辑的结构化场景（不是一张图片）。目前只有离线的确定性生成器。"
      onClose={close}
      dataOdId="worldmap-generate"
      boxClass="wm-d xl"
      footer={
        <>
          <button className="btn btn-secondary" onClick={close}>
            关闭
          </button>
          <button
            className="btn btn-primary"
            data-wm-ctl="GEN-START"
            disabled={readOnly || tooBig || (mode === 'REPLACE_REGION' && !confirmReplace)}
            title={readOnly ? '开始生成：这张地图是只读的' : undefined}
            onClick={() => void start()}
          >
            开始生成
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="gn-p">场景描述</label>
        <textarea
          className="textarea"
          id="gn-p"
          rows={3}
          data-wm-ctl="GEN-PROMPT"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
        <span className="wm-hint">{GENERATION_UNAVAILABLE.naturalLanguage}</span>
      </div>
      <div className="wm-lab">要生成的类别</div>
      <div className="wm-choice">
        {GENERATION_CATEGORIES.filter((c) => c.key !== 'terrain').map((c) => (
          <label key={c.key}>
            <input
              type="checkbox"
              checked={picks.includes(c.key)}
              data-wm-ctl="GEN-LAYER-CHECK"
              onChange={(e) =>
                setPicks(e.target.checked ? [...picks, c.key] : picks.filter((k) => k !== c.key))
              }
            />
            <span>{c.name}</span>
          </label>
        ))}
        <label className="dis" title={GENERATION_UNAVAILABLE.rivers}>
          <input type="checkbox" disabled />
          <span>
            河流<small>{GENERATION_UNAVAILABLE.rivers}</small>
          </span>
        </label>
      </div>
      <div className="wm-lab">生成范围</div>
      <div className="seg" role="group">
        <button
          aria-pressed={mode === 'ADD'}
          data-wm-ctl="GEN-SCOPE-ADD"
          onClick={() => setMode('ADD')}
        >
          添加到当前地图
        </button>
        <button
          aria-pressed={mode === 'REPLACE_REGION'}
          data-wm-ctl="GEN-SCOPE-REPLACE"
          onClick={() => setMode('REPLACE_REGION')}
        >
          替换范围内的内容
        </button>
        <button
          disabled
          data-wm-ctl="GEN-SCOPE-NEW"
          title="新建地图：请用“新建地图 → 生成地形”先创建，再在其中生成场景"
        >
          新建地图
        </button>
      </div>
      {mode === 'REPLACE_REGION' && (
        <label className="row-flex" style={{ gap: 8, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={confirmReplace}
            onChange={(e) => setConfirmReplace(e.target.checked)}
          />
          我确认：范围内已有的对象会被生成的内容替换（仍可撤销）
        </label>
      )}
      <div className="row-flex">
        <label className="row-flex" style={{ gap: 6, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={useSelection}
            disabled={!selection}
            onChange={(e) => setUseSelection(e.target.checked)}
          />
          使用已框选的区域
        </label>
        <span className="wm-hint">
          {tooBig
            ? `范围过大：最多 ${MAX_GENERATION_CELLS} × ${MAX_GENERATION_CELLS} 个网格`
            : `范围 ${fmtLen(cells.x * spacing)} × ${fmtLen(cells.y * spacing)}（${cells.x} × ${cells.y} 个网格）；${selection ? '' : '没有框选时使用地图中央的最大范围'}`}
        </span>
      </div>
      <div className="field">
        <label htmlFor="gn-sd">随机种子</label>
        <input
          className="input"
          id="gn-sd"
          value={seed}
          maxLength={64}
          onChange={(e) => setSeed(e.target.value)}
        />
      </div>
      <div className="seg" role="group">
        <button disabled data-wm-ctl="GEN-LIVE" title={GENERATION_UNAVAILABLE.live}>
          在线生成（未配置）
        </button>
      </div>
      <Note>
        生成过程中，地图不会被改动；你接受之前都只是预览。同样的设置和种子总是得到同样的结果。
      </Note>
      <div className="wm-hint err" id="gn-err" role="alert">
        {error}
      </div>
    </Dialog>
  );
}
