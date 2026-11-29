/** Export: GLB / glTF / OBJ geometry of the current draft, or the native .wmv2 package of the saved map. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Dialog } from '../../shell/Dialog';
import { useFeedback } from '../../shell/FeedbackProvider';
import { getWorldMapV2Api } from '../editor/host';
import { explain } from '../editor/explain';
import { ExportJob, exportPackage, regionPolygon, type ExportSpec } from '../editor/ops-export';
import { startRegion } from '../editor/ops-draw';
import type { WorldEditor } from '../editor/WorldEditor';
import { KIND_NAME } from '../editor/types';
import { Note, useEditorState, fmtLen } from '../wm-ui';
import { useWorldMap } from '../WorldMapProvider';

type Format = 'native' | 'GLB' | 'GLTF' | 'OBJ';

const FMT: Record<Format, [string, string]> = {
  native: [
    '原生可编辑 WorldMap 包',
    '保存的地图连同全部保存历史，可再次导入编辑。只包含已保存的版本。',
  ],
  GLB: ['GLB', '单文件二进制 glTF；支持颜色与内嵌纹理。'],
  GLTF: ['glTF', '多文件：.gltf + .bin + 纹理图片。'],
  OBJ: ['OBJ', '不支持场景层级与 PBR 材质；图层以对象组表示，层级记录在 mapping.json。'],
};

type PackageState =
  | { phase: 'idle' }
  | { phase: 'running' }
  | { phase: 'ready'; id: string }
  | { phase: 'failed'; message: string }
  | { phase: 'delivered'; folder: string; files: readonly string[] };

export function ExportDialog(): React.ReactElement | null {
  const w = useWorldMap();
  return w.editor ? <ExportInner ed={w.editor} /> : null;
}

function ExportInner({ ed }: { ed: WorldEditor }): React.ReactElement {
  const w = useWorldMap();
  const { toast } = useFeedback();
  const s = useEditorState(ed);
  const job = useMemo(() => new ExportJob(ed), [ed]);
  const view = useSyncExternalStore(job.subscribe, job.view);
  const [format, setFormat] = useState<Format>('GLB');
  const [range, setRange] = useState<'world' | 'region'>('world');
  const [coords, setCoords] = useState<'GLOBAL' | 'LOCAL'>('LOCAL');
  const [org, setOrg] = useState<'merged' | 'separate'>('separate');
  const [mat, setMat] = useState<'geom' | 'color'>('color');
  const [currentOnly, setCurrentOnly] = useState(false);
  const [pkg, setPkg] = useState<PackageState>({ phase: 'idle' });
  const [delivering, setDelivering] = useState(false);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
      job.cancel();
    },
    [job],
  );
  const close = (): void => w.showDialog(null);
  const running =
    view.phase === 'building' || view.phase === 'publishing' || pkg.phase === 'running';
  const region = regionPolygon(ed);
  const native = format === 'native';
  const regionOk = range === 'world' || region !== null;
  const counts = new Map<string, number>();
  for (const o of s.objects)
    counts.set(KIND_NAME[o.kind], (counts.get(KIND_NAME[o.kind]) ?? 0) + 1);
  const spec: ExportSpec = {
    format: native ? 'GLB' : format,
    coordinates: coords,
    merged: org === 'merged',
    geometryOnly: mat === 'geom',
    range,
  };

  const start = async (): Promise<void> => {
    if (native) {
      setPkg({ phase: 'running' });
      const r = await exportPackage(ed, currentOnly);
      if (!alive.current) return;
      setPkg('error' in r ? { phase: 'failed', message: r.error } : { phase: 'ready', id: r.id });
      return;
    }
    await job.start(spec);
  };

  const deliver = async (): Promise<void> => {
    setDelivering(true);
    try {
      if (native && pkg.phase === 'ready') {
        const r = await getWorldMapV2Api().deliver({
          projectId: ed.projectId,
          artifactId: pkg.id,
          label: ed.info.name,
        });
        if (r.status === 'DELIVERED')
          setPkg({ phase: 'delivered', folder: r.folderName, files: r.files });
      } else {
        await job.deliver();
      }
    } catch (e) {
      toast(explain(e, '保存到文件夹失败'));
    } finally {
      setDelivering(false);
    }
  };

  const group = <T extends string>(
    name: string,
    ctl: string,
    value: T,
    items: readonly { v: T; label: string; sub?: string; disabled?: string }[],
    set: (v: T) => void,
  ): React.ReactElement => (
    <div className="wm-choice">
      {items.map((i) => (
        <label key={i.v} className={i.disabled ? 'dis' : ''} title={i.disabled}>
          <input
            type="radio"
            name={name}
            checked={value === i.v}
            disabled={Boolean(i.disabled) || running}
            data-wm-ctl={ctl}
            onChange={() => set(i.v)}
          />
          <span>
            {i.label}
            {(i.disabled ?? i.sub) && <small>{i.disabled ?? i.sub}</small>}
          </span>
        </label>
      ))}
    </div>
  );

  // ---- run / result views ----
  if (running) {
    return (
      <Dialog
        title="正在导出"
        lead={`${FMT[format][0]} · ${range === 'world' ? '整张地图' : '框选区域'}`}
        busy
        onClose={close}
        dataOdId="worldmap-export-run"
        boxClass="wm-d xl"
        footer={
          <button
            className="btn btn-secondary"
            data-wm-ctl="OUT-CANCEL-RUN"
            disabled={native}
            onClick={() => job.cancel()}
          >
            取消导出
          </button>
        }
      >
        <div className="wm-prog">
          <i style={{ width: `${native ? 60 : Math.round(view.progress * 100)}%` }} />
        </div>
        <div className="wm-hint">
          {native
            ? '正在打包已保存的地图…'
            : view.phase === 'publishing'
              ? '正在校验并写入文件…'
              : `正在生成几何（${Math.round(view.progress * 100)}%）`}
        </div>
      </Dialog>
    );
  }
  if (view.phase === 'cancelled' || view.phase === 'failed' || pkg.phase === 'failed') {
    const message =
      view.phase === 'cancelled'
        ? '已取消，没有产生任何文件，地图也没有改变。'
        : (view.message ?? (pkg.phase === 'failed' ? pkg.message : ''));
    return (
      <Dialog
        title={view.phase === 'cancelled' ? '已取消导出' : '导出失败'}
        onClose={close}
        dataOdId="worldmap-export-fail"
        boxClass="wm-d"
        footer={
          <>
            <button className="btn btn-secondary" data-wm-ctl="OUT-CLOSE" onClick={close}>
              关闭
            </button>
            <button
              className="btn btn-primary"
              data-wm-ctl="OUT-RETRY"
              onClick={() => {
                job.reset();
                setPkg({ phase: 'idle' });
              }}
            >
              返回设置并重试
            </button>
          </>
        }
      >
        <Note warn={view.phase !== 'cancelled'}>{message}</Note>
        <div className="wm-hint">你的选项都保留着，没有产生任何文件。</div>
      </Dialog>
    );
  }
  if (
    view.phase === 'done' ||
    view.phase === 'delivering' ||
    pkg.phase === 'ready' ||
    pkg.phase === 'delivered'
  ) {
    const delivered = pkg.phase === 'delivered' ? pkg.folder : view.folderName;
    const files = pkg.phase === 'delivered' ? pkg.files : view.files;
    return (
      <Dialog
        title="导出完成"
        busy={delivering}
        onClose={close}
        dataOdId="worldmap-export-done"
        boxClass="wm-d"
        footer={
          <>
            {!delivered && (
              <button
                className="btn btn-secondary"
                data-wm-ctl="OUT-DELIVER"
                disabled={delivering}
                onClick={() => void deliver()}
              >
                {delivering ? '保存中…' : '保存到文件夹…'}
              </button>
            )}
            <button className="btn btn-primary" data-wm-ctl="OUT-DONE" onClick={close}>
              完成
            </button>
          </>
        }
      >
        <Note>
          文件已生成并通过校验（{FMT[format][0]}）。
          {delivered
            ? `已保存到你选择的位置下的文件夹「${delivered}」。`
            : '点“保存到文件夹…”选择保存位置；不保存则这次导出会在应用关闭时清除。'}
        </Note>
        <dl className="wm-kv">
          <dt>文件</dt>
          <dd>{files.length ? files.join('、') : '—'}</dd>
        </dl>
        {view.warnings.length > 0 && (
          <div className="wm-diag">
            {view.warnings.map((t) => (
              <div key={t} className="w">
                ! {t}
              </div>
            ))}
          </div>
        )}
        {view.message && <div className="wm-hint err">{view.message}</div>}
      </Dialog>
    );
  }

  return (
    <Dialog
      title="导出"
      lead={`《${s.info.name}》· 选择格式与范围；导出的是当前草稿（原生包为最近一次保存）。`}
      onClose={close}
      dataOdId="worldmap-export"
      boxClass="wm-d xl"
      footer={
        <>
          <button className="btn btn-secondary" data-wm-ctl="OUT-CLOSE" onClick={close}>
            关闭
          </button>
          <button
            className="btn btn-primary"
            data-wm-ctl="OUT-START"
            disabled={!regionOk || (native && s.savedRevision < 1)}
            title={
              !regionOk
                ? '开始导出：还没有有效的框选区域'
                : native && s.savedRevision < 1
                  ? '开始导出：这张地图还没有保存过'
                  : undefined
            }
            onClick={() => void start()}
          >
            开始导出
          </button>
        </>
      }
    >
      <div className="wm-two-col">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <div className="wm-lab">格式</div>
            {group<Format>(
              'ox',
              'OUT-FORMAT',
              format,
              [
                { v: 'native', label: '原生可编辑包', sub: FMT.native[1] },
                { v: 'GLB', label: 'GLB', sub: FMT.GLB[1] },
                { v: 'GLTF', label: 'glTF', sub: FMT.GLTF[1] },
                { v: 'OBJ', label: 'OBJ', sub: FMT.OBJ[1] },
              ],
              (v) => {
                setFormat(v);
                if (v === 'native') setRange('world');
              },
            )}
          </div>
          <div>
            <div className="wm-lab">范围</div>
            {group<'world' | 'region'>(
              'or',
              'OUT-RANGE',
              range,
              [
                { v: 'world', label: '整张地图' },
                {
                  v: 'region',
                  label: '框选区域',
                  ...(native ? { disabled: '原生包总是整张地图' } : {}),
                },
              ],
              setRange,
            )}
            {range === 'region' && (
              <div className="row-flex" style={{ marginTop: 6 }}>
                <button
                  className="btn btn-secondary sm"
                  data-wm-ctl="OUT-REGION-DRAW"
                  onClick={() => {
                    close();
                    if (s.view !== '2d') ed.setView('2d');
                    startRegion(ed, 'rect');
                    ed.onRegionDone = () => {
                      ed.onRegionDone = null;
                      w.showDialog({ kind: 'export' });
                    };
                  }}
                >
                  在地图上框选
                </button>
                <span className="wm-hint">
                  {s.region
                    ? `已有选区 ${fmtLen(s.region.widthMeters)} × ${fmtLen(s.region.heightMeters)}，可重新框选`
                    : '还没有选区（至少 2500 平方米）'}
                </span>
              </div>
            )}
          </div>
          <div>
            <div className="wm-lab">坐标</div>
            {group<'GLOBAL' | 'LOCAL'>(
              'oc',
              'OUT-COORD',
              coords,
              [
                {
                  v: 'GLOBAL',
                  label: '原始世界坐标',
                  ...(native ? { disabled: '原生包不适用' } : {}),
                },
                {
                  v: 'LOCAL',
                  label: '局部场景坐标',
                  sub: '以选区 / 地图左下角为原点（远离原点时精度更好）',
                  ...(native ? { disabled: '原生包不适用' } : {}),
                },
              ],
              setCoords,
            )}
          </div>
          <div>
            <div className="wm-lab">对象组织</div>
            {group<'merged' | 'separate'>(
              'oo',
              'OUT-ORG',
              org,
              [
                { v: 'merged', label: '合并几何', ...(native ? { disabled: '原生包不适用' } : {}) },
                {
                  v: 'separate',
                  label: '按对象与图层分离',
                  ...(native ? { disabled: '原生包不适用' } : {}),
                },
              ],
              setOrg,
            )}
          </div>
          <div>
            <div className="wm-lab">材质</div>
            {group<'geom' | 'color'>(
              'om',
              'OUT-MATERIAL',
              mat,
              [
                { v: 'geom', label: '仅几何', ...(native ? { disabled: '原生包不适用' } : {}) },
                {
                  v: 'color',
                  label: '含颜色与材质',
                  sub: '导入模型自带的贴图会随 GLB / glTF 一起写出',
                  ...(native ? { disabled: '原生包不适用' } : {}),
                },
              ],
              setMat,
            )}
          </div>
          {native && (
            <label className="row-flex" style={{ gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={currentOnly}
                onChange={(e) => setCurrentOnly(e.target.checked)}
              />
              只包含最新版本（不带历史版本）
            </label>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <dl className="wm-kv">
            <dt>地图尺寸</dt>
            <dd>
              {fmtLen(s.world.widthMeters)} × {fmtLen(s.world.heightMeters)}
            </dd>
            <dt>格点</dt>
            <dd>
              {s.world.cells.x + 1} × {s.world.cells.y + 1}
            </dd>
            {[...counts].map(([k, v]) => (
              <span key={k} style={{ display: 'contents' }}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </span>
            ))}
            {range === 'region' && s.region && (
              <>
                <dt>选区</dt>
                <dd>
                  {fmtLen(s.region.widthMeters)} × {fmtLen(s.region.heightMeters)}
                </dd>
              </>
            )}
          </dl>
          {range === 'region' && !region && (
            <Note warn>选区无效或还没有选区：请点“在地图上框选”画一个至少 2500 平方米的区域。</Note>
          )}
          {range === 'region' && region && (
            <Note warn>与选区相交的建筑会被整体保留，所以导出范围可能略大于你画的区域。</Note>
          )}
          {native && s.dirty && <Note warn>未保存的更改不会包含在原生包里；请先保存。</Note>}
          <Note>
            <b>{FMT[format][0]}：</b>
            {FMT[format][1]}
          </Note>
          <Note>
            文件先在内存里生成并校验，只有完整成功后才会写出；取消或失败不会留下半成品，也不会改动地图。
          </Note>
        </div>
      </div>
    </Dialog>
  );
}
