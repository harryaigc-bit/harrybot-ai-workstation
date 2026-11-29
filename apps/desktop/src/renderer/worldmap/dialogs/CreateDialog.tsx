/** New map / import: blank terrain, generated terrain, or an imported height map, model or .wmv2 package. */
import { useEffect, useRef, useState } from 'react';
import type { TerrainSnapshot } from '@hairuibo/shared-types';
import { Dialog } from '../../shell/Dialog';
import { useFeedback } from '../../shell/FeedbackProvider';
import { getWorldMapV2Api } from '../editor/host';
import { explain } from '../editor/explain';
import {
  MAX_SIZE_METERS,
  MIN_SIZE_METERS,
  RESOLUTIONS,
  SCALE_PRESETS,
  blankTerrainInput,
  generatedProposal,
  heightmapProposal,
  inspectHeightmap,
  modelToTerrain,
  validateBlankSpec,
  type HeightmapInfo,
  type ModelConversion,
} from '../editor/ops-create';
import { paintRevisionPreview } from '../editor/ops-history';
import type { DisplayUnit } from '../editor/types';
import { Note } from '../wm-ui';
import { useWorldMap } from '../WorldMapProvider';

type Tab = 'blank' | 'gen' | 'import';
type FileKind = 'height' | 'model' | 'package' | 'unsupported';

const UNSUPPORTED =
  '暂不支持这种格式。目前可导入：PNG 灰度高度图、GLB / glTF / OBJ 三维模型、.wmv2 整图包。JPG、TIFF、FBX 暂不支持。';

function kindOf(name: string): FileKind {
  const ext = name.split('.').at(-1)?.toLowerCase() ?? '';
  if (ext === 'png') return 'height';
  if (ext === 'glb' || ext === 'gltf' || ext === 'obj') return 'model';
  if (ext === 'wmv2') return 'package';
  return 'unsupported';
}

function randomIdentity(): { projectId: string; worldMapId: string; documentId: string } {
  return {
    projectId: crypto.randomUUID(),
    worldMapId: crypto.randomUUID(),
    documentId: crypto.randomUUID(),
  };
}

function Preview({ snapshot }: { snapshot: TerrainSnapshot | null }): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const g = canvas.getContext('2d');
    if (g) {
      g.fillStyle = '#e8eaee';
      g.fillRect(0, 0, canvas.width, canvas.height);
    }
    if (snapshot) paintRevisionPreview(snapshot, canvas);
  }, [snapshot]);
  return <canvas ref={ref} className="wm-prev" width={480} height={270} aria-label="预览" />;
}

export function CreateDialog({ tab: initialTab }: { tab: Tab }): React.ReactElement {
  const w = useWorldMap();
  const { toast } = useFeedback();
  const inEditor = w.editor !== null;
  const [tab, setTab] = useState<Tab>(initialTab);
  const [name, setName] = useState(inEditor && initialTab === 'import' ? '导入的地图' : '新地图');
  const [size, setSize] = useState(320);
  const [unit, setUnit] = useState<'m' | 'km' | 'custom'>('m');
  const [per, setPer] = useState(50);
  const [res, setRes] = useState(160);
  const [base, setBase] = useState(10);
  const [relief, setRelief] = useState(55);
  const [mount, setMount] = useState(45);
  const [seed, setSeed] = useState(7);
  const [file, setFile] = useState<File | null>(null);
  const [impMode, setImpMode] = useState<'terrain' | 'model'>('terrain');
  const [axis, setAxis] = useState<'Y_UP' | 'Z_UP'>('Y_UP');
  const [srcUnit, setSrcUnit] = useState<'METER' | 'CENTIMETER' | 'FOOT'>('METER');
  const [minElev, setMinElev] = useState(0);
  const [maxElev, setMaxElev] = useState(600);
  const [info, setInfo] = useState<HeightmapInfo | null>(null);
  const [conv, setConv] = useState<ModelConversion | null>(null);
  const [preview, setPreview] = useState<TerrainSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileKind = file ? kindOf(file.name) : null;

  const displayUnit = (): DisplayUnit =>
    unit === 'km'
      ? { unit: 'KILOMETER', abstractUnitsPerMeter: 1 }
      : unit === 'custom'
        ? { unit: 'ABSTRACT', abstractUnitsPerMeter: 1 / Math.max(0.001, per) }
        : { unit: 'METER', abstractUnitsPerMeter: 1 };
  const spec = { sizeMeters: size, resolution: res, baseElevation: base };

  // Generated terrain preview (deterministic from the seed; the real map is regenerated with its identity).
  useEffect(() => {
    if (tab !== 'gen') return;
    if (validateBlankSpec(spec)) {
      setPreview(null);
      return;
    }
    const timer = setTimeout(() => {
      const result = generatedProposal(
        { ...randomIdentity() },
        { ...spec, resolution: Math.min(res, 128), relief, mountainDensity: mount, seed },
      );
      setPreview(result.ok ? result.value : null);
    }, 120);
    return () => clearTimeout(timer);
  }, [tab, size, res, base, relief, mount, seed]);

  const pick = async (next: File | null): Promise<void> => {
    setFile(next);
    setInfo(null);
    setConv(null);
    setPreview(null);
    setError('');
    if (!next) return;
    const kind = kindOf(next.name);
    if (kind === 'unsupported') {
      setError(UNSUPPORTED);
      return;
    }
    if (kind === 'package') {
      if (next.size > 64 * 1024 * 1024) setError('整图包超过 64 MB 上限');
      return;
    }
    if (kind === 'height') {
      try {
        setInfo(await inspectHeightmap(next));
      } catch (e) {
        setError(explain(e, '无法读取这个 PNG：需要无符号的 8 位或 16 位灰度图'));
      }
    }
  };

  const makePreview = async (): Promise<void> => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      if (fileKind === 'height' && info) {
        const r = await heightmapProposal(randomIdentity(), file, {
          sizeMeters: size,
          minElevation: minElev,
          maxElevation: maxElev,
          info,
        });
        if (!r.ok) throw new Error(r.error.message);
        setPreview(r.value);
      } else if (fileKind === 'model') {
        const c = await modelToTerrain(randomIdentity(), file, {
          ...spec,
          axis,
          sourceUnit: srcUnit,
          intersection: 'HIGHEST',
        });
        setConv(c);
        setPreview(c.snapshot);
      }
    } catch (e) {
      setPreview(null);
      setConv(null);
      setError(explain(e, '生成预览失败'));
    } finally {
      setBusy(false);
    }
  };

  const close = (): void => w.showDialog(null);

  const create = async (): Promise<void> => {
    const clean = name.trim();
    if (!clean || clean.length > 80) return setError('地图名称需要是 1 到 80 个字符');
    const bad = validateBlankSpec(spec);
    if (bad && !(tab === 'import' && fileKind !== 'height' && fileKind !== 'model')) {
      return setError(bad);
    }
    setBusy(true);
    setError('');
    try {
      if (tab === 'blank') {
        const ok = await w.createMap({
          name: clean,
          origin: 'BLANK',
          input: (id) => blankTerrainInput(id, spec),
          unit: displayUnit(),
        });
        if (ok) close();
      } else if (tab === 'gen') {
        const ok = await w.createMap({
          name: clean,
          origin: 'GENERATED',
          input: (id) => blankTerrainInput(id, spec),
          unit: displayUnit(),
          proposal: async (id) => {
            const r = generatedProposal(id, { ...spec, relief, mountainDensity: mount, seed });
            if (!r.ok) throw new Error(r.error.message);
            return r.value;
          },
        });
        if (ok) close();
      } else if (!file) {
        setError('请先选择文件');
      } else if (fileKind === 'unsupported') {
        setError(UNSUPPORTED);
      } else if (fileKind === 'package') {
        if (!w.projectId || !w.workId) throw new Error('没有选择作品');
        const bytes = new Uint8Array(await file.arrayBuffer());
        const r = await getWorldMapV2Api().packageImport({
          projectId: w.projectId,
          workId: w.workId,
          name: clean,
          bytes,
        });
        toast('已导入整图包');
        close();
        w.setTab('project');
        w.openImported(r.worldMapId);
      } else if (fileKind === 'model' && impMode === 'model') {
        const ed = w.editor;
        if (!ed)
          throw new Error('作为独立三维模型导入需要先打开一张地图：请进入地图后用“更多 → 导入”');
        ed.pendingModel = { file, kind: 'OBSTACLE' };
        ed.patch('object', { assetId: 'model' });
        ed.setPanel('object');
        ed.setObjectMode('place');
        ed.setTool('place');
        ed.setStatus('editing', `已选择模型「${file.name}」：点击地图放置`);
        close();
      } else if (fileKind === 'height' && info) {
        const ok = await w.createMap({
          name: clean,
          origin: 'IMPORTED_HEIGHTMAP',
          input: (id) => {
            const t = blankTerrainInput(id, {
              sizeMeters: size,
              resolution: Math.max(info.width, info.height),
              baseElevation: 0,
            });
            const spacing = size / Math.max(info.width - 1, info.height - 1);
            return {
              ...t,
              coordinates: { ...t.coordinates, spacingEast: spacing, spacingNorth: spacing },
              bounds: { minX: 0, minY: 0, maxX: info.width - 1, maxY: info.height - 1 },
            };
          },
          unit: displayUnit(),
          proposal: async (id) => {
            const r = await heightmapProposal(id, file, {
              sizeMeters: size,
              minElevation: minElev,
              maxElevation: maxElev,
              info,
            });
            if (!r.ok) throw new Error(r.error.message);
            return r.value;
          },
        });
        if (ok) close();
      } else if (fileKind === 'model') {
        if (!conv) return setError('请先“生成转换预览”，确认诊断后再创建');
        const ok = await w.createMap({
          name: clean,
          origin: 'IMPORTED_MODEL',
          input: (id) => blankTerrainInput(id, spec),
          unit: displayUnit(),
          proposal: async (id) => {
            const c = await modelToTerrain(id, file, {
              ...spec,
              axis,
              sourceUnit: srcUnit,
              intersection: 'HIGHEST',
            });
            return c.snapshot;
          },
        });
        if (ok) close();
      } else {
        setError('请先“生成转换预览”');
      }
    } catch (e) {
      setError(explain(e, '创建失败'));
    } finally {
      setBusy(false);
    }
  };

  const commonFields = (
    <>
      <div className="field">
        <label htmlFor="cr-n">地图名称</label>
        <input
          className="input"
          id="cr-n"
          value={name}
          maxLength={80}
          data-wm-ctl="CRE-NAME"
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="field">
        <label>快速选择场景尺度</label>
        <div className="wm-scale-grid">
          {SCALE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="wm-scale-card"
              aria-pressed={size === p.sizeMeters && res === p.resolution}
              onClick={() => {
                setSize(p.sizeMeters);
                setRes(p.resolution);
              }}
            >
              <b>{p.label}</b>
              <span>{p.desc}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="wm-two">
        <div className="field">
          <label htmlFor="cr-s">地图尺寸（边长，米）</label>
          <input
            className="input"
            id="cr-s"
            type="number"
            min={MIN_SIZE_METERS}
            max={MAX_SIZE_METERS}
            step={20}
            value={size}
            data-wm-ctl="CRE-SIZE"
            onChange={(e) => setSize(Number(e.target.value))}
          />
        </div>
        <div className="field">
          <label htmlFor="cr-u">显示单位</label>
          <span className="select-wrap">
            <select
              className="select"
              id="cr-u"
              data-wm-ctl="CRE-UNIT"
              value={unit}
              onChange={(e) => setUnit(e.target.value as typeof unit)}
            >
              <option value="m">米</option>
              <option value="km">千米</option>
              <option value="custom">自定义抽象单位</option>
            </select>
          </span>
        </div>
      </div>
      {unit === 'custom' && (
        <div className="field">
          <label htmlFor="cr-per">1 个单位 = 多少米</label>
          <input
            className="input"
            id="cr-per"
            type="number"
            min={0.001}
            value={per}
            onChange={(e) => setPer(Number(e.target.value))}
          />
        </div>
      )}
    </>
  );
  const resField = (
    <div className="field">
      <label htmlFor="cr-r">分辨率（格点数）</label>
      <span className="select-wrap">
        <select
          className="select"
          id="cr-r"
          data-wm-ctl="CRE-RES"
          value={res}
          onChange={(e) => setRes(Number(e.target.value))}
        >
          {RESOLUTIONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </span>
    </div>
  );

  const tabs: [Tab, string, string][] = [
    ['blank', '空白地形', 'CRE-TAB-BLANK'],
    ['gen', '生成地形', 'CRE-TAB-GEN'],
    ['import', '导入', 'CRE-TAB-IMPORT'],
  ];
  const confirmLabel =
    tab === 'import' && fileKind === 'model' && impMode === 'model'
      ? '导入模型'
      : tab === 'import' && fileKind === 'package'
        ? '导入整图包'
        : '创建地图';

  return (
    <Dialog
      title={inEditor && tab === 'import' ? '导入' : '新建地图'}
      lead="创建后在编辑器里打开；保存前不会进入作品。"
      busy={busy}
      onClose={close}
      dataOdId="worldmap-create"
      boxClass="wm-d xl"
      footer={
        <>
          <button
            className="btn btn-secondary"
            data-wm-ctl="CRE-CANCEL"
            disabled={busy}
            onClick={close}
          >
            取消
          </button>
          <button
            className="btn btn-primary"
            data-wm-ctl="CRE-CONFIRM"
            disabled={busy}
            onClick={() => void create()}
          >
            {busy ? '处理中…' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="wm-tabs" role="tablist">
        {tabs.map(([k, label, ctl]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            data-wm-ctl={ctl}
            onClick={() => {
              setTab(k);
              setError('');
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'blank' && (
        <>
          {commonFields}
          <div className="wm-two">
            {resField}
            <div className="field">
              <label htmlFor="cr-b">基准高程（米）</label>
              <input
                className="input"
                id="cr-b"
                type="number"
                value={base}
                data-wm-ctl="CRE-BASE"
                onChange={(e) => setBase(Number(e.target.value))}
              />
            </div>
          </div>
          <Note>创建一块平坦、可编辑的空白地形。每格大小 = 边长 ÷（格点数 − 1）。</Note>
        </>
      )}
      {tab === 'gen' && (
        <>
          {commonFields}
          <div className="wm-two">
            {resField}
            <div className="field">
              <label htmlFor="cr-b2">基准高程（米）</label>
              <input
                className="input"
                id="cr-b2"
                type="number"
                value={base}
                onChange={(e) => setBase(Number(e.target.value))}
              />
            </div>
          </div>
          <div className="wm-two">
            <div className="field">
              <label>
                地形起伏 <b>{relief}</b>
              </label>
              <input
                type="range"
                min={5}
                max={100}
                value={relief}
                data-wm-ctl="CRE-GEN-RELIEF"
                onChange={(e) => setRelief(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>
                山脉密度 <b>{mount}</b>
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={mount}
                data-wm-ctl="CRE-GEN-MOUNTAIN"
                onChange={(e) => setMount(Number(e.target.value))}
              />
            </div>
          </div>
          <div className="wm-two">
            <div className="field">
              <label htmlFor="cr-ri">河流数量</label>
              <input
                className="input"
                id="cr-ri"
                type="number"
                value={0}
                disabled
                data-wm-ctl="CRE-GEN-RIVERS"
                title="河流数量：暂不能随地形一起生成。创建后可用“水系 → 绘制河流”自己画。"
                onChange={() => undefined}
              />
              <span className="wm-hint">暂不可用：创建后用“水系 → 绘制河流”自己画。</span>
            </div>
            <div className="field">
              <label htmlFor="cr-sd">随机种子</label>
              <span className="row-flex" style={{ gap: 6 }}>
                <input
                  className="input"
                  id="cr-sd"
                  type="number"
                  value={seed}
                  data-wm-ctl="CRE-GEN-SEED"
                  onChange={(e) => setSeed(Math.round(Number(e.target.value)))}
                />
                <button
                  className="btn btn-secondary sm"
                  onClick={() => setSeed(Math.floor(Math.random() * 900) + 2)}
                >
                  重新随机
                </button>
              </span>
            </div>
          </div>
          <div className="field">
            <label htmlFor="cr-nl">用文字描述地形</label>
            <textarea
              className="textarea"
              id="cr-nl"
              rows={2}
              disabled
              data-wm-ctl="CRE-GEN-NL"
              placeholder="自然语言地形生成尚未配置"
            />
            <span className="wm-hint">
              没有配置任何在线生成服务，所以这里不可用。顶栏“生成场景”提供离线的确定性生成。
            </span>
          </div>
          <Preview snapshot={preview} />
        </>
      )}
      {tab === 'import' && (
        <>
          <div className="field">
            <label htmlFor="cr-f">选择高度图、三维模型或整图包</label>
            <input
              className="input"
              id="cr-f"
              type="file"
              accept=".png,.glb,.gltf,.obj,.wmv2,.jpg,.jpeg,.tif,.tiff,.fbx"
              data-wm-ctl="CRE-IMP-FILE"
              onChange={(e) => void pick(e.target.files?.[0] ?? null)}
            />
            <span className="wm-hint">
              支持：PNG 灰度高度图（8 / 16 位）、GLB / glTF / OBJ 模型、.wmv2 整图包。JPG、TIFF、FBX
              暂不支持。
            </span>
          </div>
          {file && (
            <Note>
              已选择：<b>{file.name}</b>（{(file.size / 1024).toFixed(0)} KB ·{' '}
              {
                {
                  height: '高度图',
                  model: '三维模型',
                  package: '整图包',
                  unsupported: '不支持的格式',
                }[kindOf(file.name)]
              }
              ）
            </Note>
          )}
          {fileKind === 'package' && (
            <>
              <div className="field">
                <label htmlFor="cr-pn">导入后的地图名称</label>
                <input
                  className="input"
                  id="cr-pn"
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <Note>整图包会被完整校验后，作为一张新地图导入当前作品（带着它的保存历史）。</Note>
            </>
          )}
          {fileKind === 'model' && (
            <div className="wm-choice">
              <label>
                <input
                  type="radio"
                  name="im"
                  checked={impMode === 'terrain'}
                  data-wm-ctl="CRE-IMP-MODE-TERRAIN"
                  onChange={() => {
                    setImpMode('terrain');
                    setConv(null);
                    setPreview(null);
                  }}
                />
                <span>
                  转换为可编辑地形
                  <small>会基于文件创建一张新地图（不会覆盖当前地图的地形）。</small>
                </span>
              </label>
              <label className={inEditor ? '' : 'dis'}>
                <input
                  type="radio"
                  name="im"
                  disabled={!inEditor}
                  checked={impMode === 'model'}
                  data-wm-ctl="CRE-IMP-MODE-MODEL"
                  onChange={() => setImpMode('model')}
                />
                <span>
                  作为独立三维模型导入
                  <small>
                    {inEditor
                      ? '作为独立模型对象放进当前地图，不转换为地形。'
                      : '需要先打开一张地图才能放置：进入地图后用“更多 → 导入”。'}
                  </small>
                </span>
              </label>
            </div>
          )}
          {(fileKind === 'height' || (fileKind === 'model' && impMode === 'terrain')) && (
            <>
              {commonFields}
              {fileKind === 'height' ? (
                <>
                  <div className="wm-two">
                    <div className="field">
                      <label htmlFor="cr-mn">最低高程（米）</label>
                      <input
                        className="input"
                        id="cr-mn"
                        type="number"
                        value={minElev}
                        onChange={(e) => setMinElev(Number(e.target.value))}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="cr-mx">最高高程（米）</label>
                      <input
                        className="input"
                        id="cr-mx"
                        type="number"
                        value={maxElev}
                        onChange={(e) => setMaxElev(Number(e.target.value))}
                      />
                    </div>
                  </div>
                  {info && (
                    <Note>
                      图像 {info.width} × {info.height}，{info.bitDepth}{' '}
                      位灰度：最暗对应最低高程，最亮对应最高高程；格点数与图像一致，不会重采样。
                    </Note>
                  )}
                </>
              ) : (
                <>
                  <div className="wm-two">
                    <div className="field">
                      <label htmlFor="cr-ax">坐标轴朝向</label>
                      <span className="select-wrap">
                        <select
                          className="select"
                          id="cr-ax"
                          data-wm-ctl="CRE-IMP-AXIS"
                          value={axis}
                          onChange={(e) => {
                            setAxis(e.target.value as typeof axis);
                            setConv(null);
                          }}
                        >
                          <option value="Y_UP">Y 向上</option>
                          <option value="Z_UP">Z 向上</option>
                        </select>
                      </span>
                    </div>
                    <div className="field">
                      <label htmlFor="cr-iu">模型单位</label>
                      <span className="select-wrap">
                        <select
                          className="select"
                          id="cr-iu"
                          data-wm-ctl="CRE-IMP-UNIT"
                          value={srcUnit}
                          onChange={(e) => {
                            setSrcUnit(e.target.value as typeof srcUnit);
                            setConv(null);
                          }}
                        >
                          <option value="METER">米</option>
                          <option value="CENTIMETER">厘米</option>
                          <option value="FOOT">英尺</option>
                        </select>
                      </span>
                    </div>
                  </div>
                  {resField}
                </>
              )}
              <div className="row-flex">
                <button
                  className="btn btn-secondary sm"
                  data-wm-ctl="CRE-IMP-PREVIEW"
                  disabled={!file || busy || (fileKind === 'height' && !info)}
                  onClick={() => void makePreview()}
                >
                  生成转换预览
                </button>
                <span className="wm-hint">
                  {preview ? '已生成预览' : '创建前需要先看转换预览与诊断'}
                </span>
              </div>
              {preview && <Preview snapshot={preview} />}
              {conv && (
                <div className="wm-diag" role="list">
                  {conv.facts.map((t) => (
                    <div key={t} role="listitem">
                      ·&emsp;{t}
                    </div>
                  ))}
                  {conv.warnings.map((t) => (
                    <div key={t} className="w" role="listitem">
                      !&emsp;{t}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
      <div className="wm-hint err" role="alert">
        {error}
      </div>
    </Dialog>
  );
}
