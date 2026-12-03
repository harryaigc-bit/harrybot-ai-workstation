/** The map editor: top bar, tool rail, the real 2D / 3D stage, camera controls, floor bar, status bar and dock. */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../shell/Icon';
import { ConfirmDialog as ConfirmLazy } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import type { WorldEditor } from './editor/WorldEditor';
import { KIND_NAME, type EditorState, type PanelId, type ToolId } from './editor/types';
import { PANEL_TITLE, closePanel, openPanel, panelBlock } from './editor/ops-panels';
import {
  FURNITURE_NAMES,
  addFurniture,
  deleteObject,
  duplicateObject,
  enterLevel,
  restoreFullBuilding,
  setCutaway,
  setObjectRotation,
  soloFloor,
} from './editor/ops-scene';
import { startRegion } from './editor/ops-draw';
import { discardToSaved } from './editor/ops-history';
import { ContextPanel } from './ContextPanels';
import { Dock } from './Dock';
import { WmIcon, useEditorState } from './wm-ui';
import { useWorldMap } from './WorldMapProvider';

void PANEL_TITLE;

function saveText(s: EditorState): { text: string; err: boolean } {
  if (s.readOnly) return { text: '只读地图', err: false };
  if (s.saving) return { text: '保存中…', err: false };
  if (s.saveConflict) return { text: '保存冲突', err: true };
  if (s.saveError) return { text: '保存失败', err: true };
  if (s.historicalDraft) return { text: '已恢复的历史草稿 · 未保存', err: false };
  if (s.savedRevision < 1) return { text: '新地图 · 尚未保存', err: false };
  if (s.dirty) return { text: '有未保存更改', err: false };
  return { text: '已保存', err: false };
}

function Crumbs({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const h = s.hierarchy;
  const name = (id: string | null): string | null =>
    id ? (s.objects.find((o) => o.id === id)?.name ?? null) : null;
  const parts: { level: 'world' | 'building' | 'floor' | 'room' | 'furn'; label: string }[] = [
    { level: 'world', label: s.info.name },
  ];
  if (h.level !== 'world') {
    const b = name(h.buildingId);
    if (b) parts.push({ level: 'building', label: b });
    const f = name(h.floorId);
    if (f && h.level !== 'building') parts.push({ level: 'floor', label: f });
    const r = name(h.roomId);
    if (r && (h.level === 'room' || h.level === 'furn')) parts.push({ level: 'room', label: r });
    const m = name(h.furnitureId);
    if (m && h.level === 'furn') parts.push({ level: 'furn', label: m });
  }
  const levelName = {
    world: '世界地图',
    building: '建筑',
    floor: '楼层',
    room: '房间',
    furn: '家具',
  };
  return (
    <div className="wm-crumbs">
      {parts.map((p, i) =>
        i === parts.length - 1 ? (
          <b key={p.level}>{p.label}</b>
        ) : (
          <span key={p.level} style={{ display: 'contents' }}>
            <button data-wm-ctl="HIER-CRUMB" onClick={() => enterLevel(ed, p.level)}>
              {p.label}
            </button>
            <span>›</span>
          </span>
        ),
      )}
      <span className="tag" style={{ marginLeft: 6 }}>
        {levelName[h.level]}层
      </span>
    </div>
  );
}

function TopBar({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const w = useWorldMap();
  const { showMenu } = useFeedback();
  const unsaved = s.dirty || s.savedRevision < 1;
  const st = saveText(s);
  const saveDisabled =
    s.readOnly || s.saving || (!s.dirty && !s.retryPending && s.savedRevision > 0);
  return (
    <div className="wm-top">
      <button
        className="btn btn-ghost sm"
        data-wm-ctl="ENTRY-BACK"
        onClick={() =>
          w.guard(() => {
            w.closeEditor();
            w.setView('list');
          })
        }
      >
        <Icon name="chevL" size={15} />
        <span className="lbl">地图库</span>
      </button>
      <Crumbs ed={ed} s={s} />
      {unsaved && !s.readOnly && <span className="wm-dirty" title="有未保存的更改" />}
      <span className="sp" />
      <div className="seg wm-seg" role="group" aria-label="视图">
        <button
          aria-pressed={s.view === '2d'}
          data-wm-ctl="VIEW-2D"
          onClick={() => ed.setView('2d')}
        >
          二维
        </button>
        {s.threeAvailable && (
          <button
            aria-pressed={s.view === '3d'}
            data-wm-ctl="VIEW-3D"
            onClick={() => ed.setView('3d')}
          >
            三维
          </button>
        )}
      </div>
      {!s.threeAvailable && (
        <span role="status" data-wm-ctl="VIEW-3D-FALLBACK">
          WebGL 不可用，已切换二维视图
        </span>
      )}
      {s.view === '2d' && (
        <div className="seg wm-seg" role="group" aria-label="二维显示方式">
          <button
            aria-pressed={s.shade === 'contour'}
            data-wm-ctl="VIEW-CONTOUR"
            onClick={() => ed.setShade('contour')}
          >
            等高线图
          </button>
          <button
            aria-pressed={s.shade === 'shaded'}
            data-wm-ctl="VIEW-SHADED"
            onClick={() => ed.setShade('shaded')}
          >
            地形俯视图
          </button>
        </div>
      )}
      {s.view === '3d' && s.threeAvailable && (
        <div className="seg wm-seg wm-atmo" role="group" aria-label="光影氛围">
          {(
            [
              ['day', 'sun', '晴朗白昼'],
              ['dusk', 'sunset', '黄昏暖光'],
              ['night', 'moon', '夜景灯光'],
            ] as const
          ).map(([atmo, ic, tip]) => (
            <button
              key={atmo}
              aria-pressed={s.atmosphere === atmo}
              data-wm-ctl={`VIEW-ATMO-${atmo.toUpperCase()}`}
              title={tip}
              onClick={() => ed.setAtmosphere(atmo)}
            >
              <WmIcon name={ic} size={14} />
              <span className="lbl">{atmo === 'day' ? '昼' : atmo === 'dusk' ? '昏' : '夜'}</span>
            </button>
          ))}
        </div>
      )}
      <button
        className="btn btn-ghost sm"
        aria-pressed={s.showLabels}
        data-wm-ctl="VIEW-LABELS"
        title="显示 / 隐藏 3D 地点标注"
        onClick={() => ed.setShowLabels(!s.showLabels)}
      >
        <WmIcon name="tag" size={14} />
        <span className="lbl">标注</span>
      </button>
      <button
        className="btn btn-ghost sm"
        data-wm-ctl="VIEW-INTERIOR"
        aria-pressed={s.hierarchy.level !== 'world'}
        disabled={s.hierarchy.level === 'world' && !s.objects.some((o) => o.kind === 'BUILDING')}
        title={
          s.hierarchy.level !== 'world'
            ? '退出室内回到完整街区视图'
            : s.objects.some((o) => o.kind === 'BUILDING')
              ? '切换进入建筑楼层，查看室内房间布局与家具'
              : '当前地图暂无建筑'
        }
        onClick={(event) => {
          if (s.hierarchy.level !== 'world') {
            enterLevel(ed, 'world');
            return;
          }
          const objects = ed.scene()?.objects ?? [];
          const buildings = objects
            .filter((o) => o.kind === 'BUILDING')
            .map((b) => {
              const floors = objects
                .filter((f) => f.kind === 'FLOOR' && f.parentId === b.id)
                .sort((a, z) => a.transform.up - z.transform.up);
              const floorIds = new Set(floors.map((f) => f.id));
              const roomCount = objects.filter(
                (rm) => rm.kind === 'ROOM' && rm.parentId !== null && floorIds.has(rm.parentId),
              ).length;
              return { b, floors, roomCount };
            })
            .filter((item) => item.roomCount > 0 || item.floors.length > 0)
            .sort((a, z) => z.roomCount - a.roomCount || z.floors.length - a.floors.length);
          if (buildings.length === 0) return;
          const r = event.currentTarget.getBoundingClientRect();
          showMenu(
            r.left,
            r.bottom + 4,
            buildings.slice(0, 18).map(({ b, floors, roomCount }) => ({
              label: `${b.name}（${floors.length}层 · ${roomCount}间）`,
              run: () => {
                const firstFloor = floors[0];
                if (firstFloor && floors.length > 1) {
                  enterLevel(ed, 'floor', { buildingId: b.id, floorId: firstFloor.id });
                } else {
                  enterLevel(ed, 'building', { buildingId: b.id });
                }
              },
            })),
          );
        }}
      >
        <WmIcon name="build" size={14} />
        <span className="lbl">{s.hierarchy.level !== 'world' ? '退出室内' : '看室内'}</span>
      </button>
      <span className="sp" />
      <button
        className="btn btn-secondary sm wm-ai-btn"
        data-wm-ctl="AI-LOCATION-OPEN"
        disabled={s.readOnly}
        title={s.readOnly ? '只读地图不可编辑' : '用 AI 自动复刻剧本里的完整 3D 故事场景'}
        onClick={() => w.showDialog({ kind: 'ai-location' })}
      >
        <WmIcon name="sparkles" size={14} />
        <span className="lbl">AI 复刻场景</span>
      </button>
      <button
        className="wm-icon"
        data-wm-ctl="HIST-UNDO"
        aria-label="撤销"
        title="撤销 (Ctrl+Z)"
        disabled={s.readOnly || s.undoDepth === 0 || s.busy}
        onClick={() => void ed.undo()}
      >
        <Icon name="undo" size={17} />
      </button>
      <button
        className="wm-icon"
        data-wm-ctl="HIST-REDO"
        aria-label="重做"
        title="重做 (Ctrl+Y)"
        disabled={s.readOnly || s.redoDepth === 0 || s.busy}
        onClick={() => void ed.redo()}
      >
        <Icon name="redo" size={17} />
      </button>
      <button
        className="btn btn-ghost sm"
        data-wm-ctl="HIST-OPEN"
        onClick={() => w.showDialog({ kind: 'history' })}
      >
        <Icon name="history" size={15} />
        <span className="lbl">历史版本</span>
      </button>
      <button
        className="btn btn-ghost sm"
        data-wm-ctl="OUT-OPEN"
        onClick={() => w.showDialog({ kind: 'export' })}
      >
        <Icon name="download" size={15} />
        <span className="lbl">导出</span>
      </button>
      <button
        className="btn btn-ghost sm"
        data-wm-ctl="GEN-OPEN"
        disabled={s.readOnly}
        title={s.readOnly ? '生成场景：这张地图是只读的' : undefined}
        onClick={() => w.showDialog({ kind: 'generate' })}
      >
        <Icon name="prompt" size={15} />
        <span className="lbl">生成场景</span>
      </button>
      <button
        className="wm-icon"
        data-wm-ctl="MENU-MORE"
        aria-label="更多"
        onClick={(event) => {
          const r = event.currentTarget.getBoundingClientRect();
          showMenu(r.left - 150, r.bottom + 4, [
            {
              label: '导入…',
              disabled: s.readOnly,
              run: () => w.showDialog({ kind: 'create', tab: 'import' }),
            },
            {
              label: '单位与缩放…',
              disabled: s.readOnly,
              run: () => w.showDialog({ kind: 'units' }),
            },
            { separator: true },
            {
              label: unsaved ? '存为全局模板（需先保存）' : '存为全局模板',
              disabled: unsaved,
              run: () => w.showDialog({ kind: 'template-save', worldMapId: s.info.worldMapId }),
            },
          ]);
        }}
      >
        <Icon name="more" size={17} />
      </button>
      <button
        className="wm-icon"
        data-wm-ctl="TOOL-DOCK"
        aria-label="右侧面板"
        aria-pressed={s.dockOpen}
        onClick={() => ed.setDockOpen(!s.dockOpen)}
      >
        <WmIcon name="dock" size={18} />
      </button>
      <span className={`wm-save-state${st.err ? ' err' : ''}`}>{st.text}</span>
      <button
        className="btn btn-primary sm"
        data-wm-ctl="SAVE-BTN"
        disabled={saveDisabled}
        title={
          s.readOnly
            ? '保存：这张地图是只读的'
            : saveDisabled
              ? '保存：没有未保存的更改'
              : '保存：把当前草稿存为新的历史版本 (Ctrl+S)'
        }
        onClick={() => void ed.save()}
      >
        {s.saving ? '保存中…' : '保存'}
      </button>
    </div>
  );
}

function Banner({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement | null {
  const w = useWorldMap();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const renderFailed = s.sync === 'failed' || s.coverage.error !== null;
  let cls = 'wm-banner';
  let body: React.ReactNode = null;
  if (renderFailed) {
    cls += ' danger';
    body = (
      <>
        <span className="grow">
          <b>显示更新失败</b>&emsp;派生的二维 / 三维显示没能更新，地图数据没有受影响。
          {s.coverage.error ? `（${s.coverage.error}）` : ''}
        </span>
        <button
          className="btn btn-secondary sm"
          data-wm-ctl="STATUS-RENDER-RETRY"
          onClick={() => ed.retryRender()}
        >
          重试渲染
        </button>
      </>
    );
  } else if (s.readOnly) {
    body = (
      <span className="grow" data-wm-ctl="STATE-READONLY-NOTICE">
        <b>只读地图</b>
        &emsp;所有编辑、保存、图层锁定与导入都不可用；仍可浏览、选择、跳转和导出查看。
      </span>
    );
  } else if (s.saveConflict) {
    cls += ' warn';
    body = (
      <>
        <span className="grow">
          <b>保存冲突</b>&emsp;这张地图在你之前已被保存了新的版本。你的更改仍未保存。
        </span>
        <button
          className="btn btn-secondary sm"
          data-wm-ctl="SAVE-CONFLICT-OPEN"
          onClick={() => w.showDialog({ kind: 'conflict' })}
        >
          处理冲突
        </button>
      </>
    );
  } else if (s.saveError) {
    cls += ' danger';
    body = (
      <>
        <span className="grow">
          <b>保存失败</b>&emsp;{s.saveError}。更改仍未保存，请重试。
        </span>
        <button
          className="btn btn-secondary sm"
          data-wm-ctl="SAVE-RETRY"
          onClick={() => void ed.save()}
        >
          重试保存
        </button>
      </>
    );
  } else if (s.historicalDraft) {
    cls += ' warn';
    body = (
      <>
        <span className="grow">
          <b>已恢复的历史草稿</b>
          &emsp;这是从较早状态恢复出的草稿，保存前不会写入历史；已保存的历史版本保持不变。
        </span>
        <button
          className="btn btn-secondary sm"
          data-wm-ctl="DRAFT-KEEP"
          onClick={() => {
            ed.ui.historicalDraft = false;
            ed.notify();
          }}
        >
          继续编辑草稿
        </button>
        <button
          className="btn btn-ghost sm"
          data-wm-ctl="DRAFT-DISCARD"
          onClick={() => setConfirmDiscard(true)}
        >
          放弃草稿
        </button>
      </>
    );
  } else if (s.recoveryWarning) {
    cls += ' warn';
    body = (
      <span className="grow">
        <b>恢复提示</b>&emsp;{s.recoveryWarning}
      </span>
    );
  }
  if (!body) return null;
  return (
    <>
      <div className={cls} role="status">
        {body}
      </div>
      {confirmDiscard && <DiscardConfirm ed={ed} onClose={() => setConfirmDiscard(false)} />}
    </>
  );
}

function DiscardConfirm({
  ed,
  onClose,
}: {
  ed: WorldEditor;
  onClose: () => void;
}): React.ReactElement {
  return (
    <ConfirmLazy
      title="放弃这份草稿？"
      body="会回到最近一次已保存的版本，当前草稿中的更改会丢失。"
      okLabel="放弃草稿"
      onConfirm={() => discardToSaved(ed).then(() => undefined)}
      onClose={onClose}
    />
  );
}

function Rail({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const tools: [ToolId, WmIconName2, string, string, string][] = [
    ['select', 'select', '选择', 'TOOL-SELECT', '点击选中物体（右键拖拽旋转）'],
    ['move', 'move', '移动', 'TOOL-MOVE', '拖拽所选物体移动位置（快捷键 G）'],
    ['pan', 'pan', '平移', 'TOOL-PAN', '平移画布视角'],
  ];
  const panels: [PanelId, WmIconName2, string, string][] = [
    ['terrain', 'terrain', '地形', 'TOOL-TERRAIN'],
    ['prec', 'prec', '数值', 'TOOL-PREC'],
    ['water', 'water', '水系', 'TOOL-WATER'],
    ['road', 'road', '道路', 'TOOL-ROAD'],
    ['build', 'build', '建筑', 'TOOL-BUILD'],
    ['object', 'object', '布景', 'TOOL-OBJECT'],
    ['expand', 'expand', '扩展', 'TOOL-EXPAND'],
  ];
  const panelBtn = (p: [PanelId, WmIconName2, string, string]): React.ReactElement => {
    const chk = panelBlock(ed, p[0]);
    return (
      <button
        key={p[0]}
        className="wm-tool"
        aria-pressed={s.panel === p[0]}
        data-wm-ctl={p[3]}
        disabled={!chk.ok}
        title={chk.ok ? `${p[2]}：打开${PANEL_TITLE[p[0]]}` : `${p[2]}不可用：${chk.reason}`}
        onClick={() => openPanel(ed, p[0])}
      >
        <WmIcon name={p[1]} />
        {p[2]}
      </button>
    );
  };
  return (
    <nav className="wm-rail" aria-label="工具栏">
      {tools.map((t) => (
        <button
          key={t[0]}
          className="wm-tool"
          aria-pressed={s.tool === t[0] && (t[0] !== 'select' || !s.panel)}
          data-wm-ctl={t[3]}
          title={t[4]}
          onClick={() => {
            ed.setTool(t[0]);
          }}
        >
          <WmIcon name={t[1]} />
          {t[2]}
        </button>
      ))}
      <hr />
      {panelBtn(panels[0]!)}
      {panelBtn(panels[1]!)}
      <hr />
      {panels.slice(2, 6).map(panelBtn)}
      <hr />
      {panelBtn(panels[6]!)}
      <button
        className="wm-tool"
        aria-pressed={s.tool === 'region'}
        data-wm-ctl="TOOL-REGION"
        title="框选：在地图上画出导出或恢复范围（拖拽矩形）"
        onClick={() => {
          if (s.tool === 'region') {
            ed.setTool('select');
          } else {
            if (s.view !== '2d') ed.setView('2d');
            startRegion(ed, 'rect');
          }
        }}
      >
        <WmIcon name="region" />
        框选
      </button>
    </nav>
  );
}
type WmIconName2 = Parameters<typeof WmIcon>[0]['name'];

function ViewOptions({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  return (
    <div className="wm-viewopts wm-glass">
      {s.view === '2d' && s.shade === 'contour' && (
        <label>
          等高距
          <span className="select-wrap">
            <select
              className="select"
              data-wm-ctl="VIEW-INTERVAL"
              value={s.interval}
              onChange={(e) => ed.setInterval(Number(e.target.value))}
            >
              {[10, 20, 50, 100].map((v) => (
                <option key={v} value={v}>
                  {v} 米
                </option>
              ))}
            </select>
          </span>
        </label>
      )}
      <label>
        <input
          type="checkbox"
          checked={s.grid}
          data-wm-ctl="VIEW-GRID"
          onChange={(e) => ed.setGrid(e.target.checked)}
        />
        网格与比例尺
      </label>
      {s.view === '3d' && s.threeAvailable && (
        <label>
          高程夸张
          <input
            type="range"
            min={1}
            max={4}
            step={0.1}
            value={s.verticalExaggeration}
            data-wm-ctl="VIEW-VEREXAG"
            onChange={(e) => ed.setVerticalExaggeration(Number(e.target.value))}
          />
          <output>{s.verticalExaggeration.toFixed(1)}×</output>
        </label>
      )}
    </div>
  );
}

function CameraCluster({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const hasFocus = s.selection.kind === 'object' || s.region !== null;
  return (
    <div className="wm-cam wm-glass">
      <button
        data-wm-ctl="CAM-RESET"
        aria-label="重置相机"
        title="重置相机：回到完整地图视角"
        onClick={() => ed.resetCamera()}
      >
        <Icon name="refresh" size={16} />
      </button>
      <button
        data-wm-ctl="CAM-FOCUS"
        aria-label="聚焦所选"
        disabled={!hasFocus}
        title={
          hasFocus ? '聚焦所选：把相机移到所选对象 / 区域' : '聚焦所选：请先选中对象或框选区域'
        }
        onClick={() => ed.focusSelection()}
      >
        <Icon name="search" size={16} />
      </button>
      <button
        data-wm-ctl="CAM-ZOOM-IN"
        aria-label="放大"
        disabled={!ed.canZoom('in')}
        onClick={() => ed.zoomBy(1.25)}
      >
        +
      </button>
      <button
        data-wm-ctl="CAM-ZOOM-OUT"
        aria-label="缩小"
        disabled={!ed.canZoom('out')}
        onClick={() => ed.zoomBy(0.8)}
      >
        −
      </button>
      {s.view === '3d' && s.threeAvailable && (
        <>
          <span className="wm-cam-presets">
            <button
              type="button"
              data-wm-ctl="CAM-PRESET-AERIAL"
              title="常规航拍斜视角 (快捷键 1)"
              onClick={() => ed.setCameraPreset('aerial')}
            >
              航拍
            </button>
            <button
              type="button"
              data-wm-ctl="CAM-PRESET-STREET"
              title="低空街景人视角 (快捷键 2)"
              onClick={() => ed.setCameraPreset('street')}
            >
              街景
            </button>
            <button
              type="button"
              data-wm-ctl="CAM-PRESET-TOP"
              title="高空正俯视图 (快捷键 3)"
              onClick={() => ed.setCameraPreset('top')}
            >
              俯视
            </button>
          </span>
          <span className="tilt">
            俯角
            <input
              type="range"
              min={3}
              max={88}
              value={s.tilt}
              data-wm-ctl="CAM-TILT"
              onChange={(e) => ed.setTilt(Number(e.target.value))}
            />
          </span>
        </>
      )}
    </div>
  );
}

function Hud({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  return (
    <div className="wm-hud-r">
      <div className="wm-compass wm-glass">
        N
        <i
          style={{ transform: `rotate(${s.view === '3d' ? -ed.yawDegrees() : 0}deg)` }}
          aria-hidden="true"
        />
      </div>
      <div className="wm-legend wm-glass">
        <span>
          <i
            className="wm-ramp"
            style={{
              background: 'linear-gradient(90deg,#5f8f5a,#b3bd78,#dcc88a,#b79368,#ece7df)',
              width: 90,
              height: 8,
            }}
          />
          低 → 高
        </span>
        <span>
          <i style={{ background: '#4b86c8' }} />
          水系
        </span>
        <span>
          <i style={{ background: '#8a7f73' }} />
          道路
        </span>
        <span>
          <i style={{ background: '#d8d2c8', border: '1px solid #8a7f73' }} />
          建筑
        </span>
      </div>
    </div>
  );
}

function FloorBar({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement | null {
  const { showMenu, toast } = useFeedback();
  const h = s.hierarchy;
  if (h.level === 'world' || !h.buildingId) return null;
  const scene = ed.scene();
  const floors = (scene?.objects ?? [])
    .filter((o) => o.parentId === h.buildingId && o.kind === 'FLOOR')
    .sort((a, b) => a.transform.up - b.transform.up);
  const solo = ed.projection?.floor ?? null;
  const inRoom = h.level === 'room' || h.level === 'furn';
  return (
    <div className="wm-floorbar wm-glass">
      <button
        className="btn btn-secondary sm"
        data-wm-ctl="HIER-EXIT"
        onClick={() => enterLevel(ed, 'world')}
      >
        退出室内
      </button>
      {h.floorId !== null && (
        <button
          className="btn btn-ghost sm"
          data-wm-ctl="HIER-ALL-FLOORS"
          onClick={() => enterLevel(ed, 'building', { buildingId: h.buildingId })}
        >
          全部楼层
        </button>
      )}
      {floors.map((f) => (
        <span key={f.id} className={`fl${solo && solo !== f.id ? ' off' : ''}`}>
          <button
            aria-pressed={h.floorId === f.id}
            data-wm-ctl="FLOOR-SELECT"
            onClick={() =>
              enterLevel(ed, 'floor', {
                floorId: f.id,
                buildingId: h.buildingId,
              })
            }
          >
            {f.name}
          </button>
          <button
            className="eye"
            aria-pressed={solo === f.id}
            aria-label={`${solo === f.id ? '显示完整建筑' : '只显示'}${f.name}`}
            title={solo === f.id ? '显示完整建筑' : '只显示这一层（其他楼层暂时隐藏）'}
            data-wm-ctl="FLOOR-VIS"
            onClick={() => soloFloor(ed, f.id)}
          >
            <WmIcon name={solo === f.id ? 'eye' : 'eyeoff'} size={14} />
          </button>
        </span>
      ))}
      <label className="row-flex" style={{ gap: 6, fontSize: 12.5 }}>
        <input
          type="checkbox"
          checked={s.cutaway}
          data-wm-ctl="CUTAWAY"
          onChange={(e) => setCutaway(ed, e.target.checked)}
        />
        剖切（玩偶屋）
      </label>
      {(s.cutaway || solo) && (
        <button
          className="btn btn-ghost sm"
          data-wm-ctl="INTERIOR-RESTORE"
          onClick={() => restoreFullBuilding(ed)}
        >
          恢复完整建筑
        </button>
      )}
      {inRoom && (
        <button
          className="btn btn-secondary sm"
          data-wm-ctl="FURN-ADD"
          onClick={(event) => {
            const chk = ed.layerEditable('furn');
            if (!chk.ok) {
              ed.setStatus('rejected', `已拒绝：${chk.reason}`);
              toast(chk.reason);
              return;
            }
            const r = event.currentTarget.getBoundingClientRect();
            showMenu(
              r.left,
              r.bottom + 4,
              FURNITURE_NAMES.map((name) => ({
                label: name,
                run: () => void addFurniture(ed, name),
              })),
            );
          }}
        >
          添加家具
        </button>
      )}
    </div>
  );
}

function StatusBar({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const { showMenu } = useFeedback();
  const st = saveText(s);
  const sel = s.selection.kind === 'object' ? s.objects.find((o) => o.id === s.selection.id) : null;
  return (
    <div className="wm-status">
      <span className={`wm-state ${s.status.kind}`}>
        <i />
        {s.status.text}
      </span>
      <span className="mono">
        {s.cursor
          ? `光标 X ${s.cursor.east.toFixed(0)}  Y ${s.cursor.north.toFixed(0)}  高程 ${s.cursor.elevation === null ? '—' : s.cursor.elevation.toFixed(1)} m`
          : '光标 —'}
      </span>
      <span>
        {sel
          ? `已选择：${sel.name}（${KIND_NAME[sel.kind]}）`
          : s.selection.kind === 'terrain'
            ? '已选择：地形'
            : '未选择对象'}
      </span>
      <span className="sp" />
      <button
        className={`wm-sync ${s.sync}`}
        data-wm-ctl="STATUS-SYNC"
        onClick={(event) => {
          const r = event.currentTarget.getBoundingClientRect();
          showMenu(r.left - 120, r.top - 150, [
            { label: '同一份地图文档，两个派生视图', disabled: true },
            {
              label: `当前修订：r${s.revision}${s.dirty || s.savedRevision < 1 ? '（未保存）' : '（已保存）'}`,
              disabled: true,
            },
            { label: '切换 2D / 3D 不会保存，也不会改文档', disabled: true },
            ...(s.sync === 'failed'
              ? [{ label: '重试渲染', run: () => ed.retryRender() } as const]
              : []),
          ]);
        }}
      >
        <i />
        {s.sync === 'applying' || s.coverage.loading
          ? '同步中'
          : s.sync === 'failed'
            ? '显示失败'
            : s.coverage.displayBudgetLimited
              ? '显示受预算限制'
              : '二维 / 三维已同步'}
      </button>
      <span style={st.err ? { color: 'var(--danger)' } : undefined}>{st.text}</span>
    </div>
  );
}

function toolGuideText(s: EditorState): string {
  switch (s.tool) {
    case 'move':
      return '拖拽选中的物体即可移动位置（绿框预览，松手生效 · 方向键可微调 · G 键切换）';
    case 'place-building':
      return '点击地图直接放置建筑体量（右键拖转视角 · Esc 退出）';
    case 'place':
      return '点击地图直接放置当前景物（右键拖转视角 · Esc 退出）';
    case 'brush':
      return '按住左键涂抹地形起伏（[ / ] 调半径 · 右键旋转视角）';
    case 'draw-road':
      return '依次点击画出道路拐点，双击或按回车生成道路';
    case 'draw-river':
    case 'draw-lake':
      return '依次点击画出水系形状，双击或按回车生成';
    case 'draw-fp':
    case 'draw-rect':
      return '画出建筑占地轮廓，双击或按回车生成三维建筑';
    case 'draw-area':
    case 'draw-path':
      return '画出范围或路线后按回车批量放置景物';
    case 'prec-pick':
    case 'slope-a':
      return '点击地图拾取高程或坡度点，再在左上面板应用';
    case 'region':
      return '拖拽框选导出区域';
    case 'pan':
      return '左键拖拽平移地图 · 右键拖拽旋转 · 滚轮朝鼠标缩放';
    default:
      return '左键拖拽平移地图 · 右键拖拽旋转 · 滚轮朝鼠标缩放 · 双击建筑进室内 · WASD 自由漫游';
  }
}

function Stage({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const w = useWorldMap();
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);
  const two = useRef<HTMLCanvasElement>(null);
  const three = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const selObj = s.selection.kind === 'object' ? ed.getSelectedObject()?.object : undefined;
  const showWelcome =
    !welcomeDismissed &&
    s.objects.length === 0 &&
    !s.panel &&
    s.hierarchy.level === 'world' &&
    !s.readOnly;
  useEffect(() => {
    if (!two.current || !three.current || !overlay.current || !stage.current) return;
    ed.attach({
      two: two.current,
      three: three.current,
      overlay: overlay.current,
      stage: stage.current,
    });
  }, [ed]);
  const cursorClass =
    s.tool === 'pan' || s.tool === 'move'
      ? 't-pan'
      : s.tool === 'brush'
        ? 't-brush'
        : s.tool === 'select'
          ? 't-sel'
          : 't-draw';
  const hidden: React.CSSProperties = { visibility: 'hidden', pointerEvents: 'none' };
  return (
    <div
      className="wm-view"
      ref={stage}
      data-wm-stage
      data-wm-gestures="BRUSH-STROKE OBJ-PLACE-CLICK ROOM-ENTER FURN-SELECT"
    >
      <canvas
        ref={two}
        className={`wm-canvas ${cursorClass}`}
        style={s.view === '2d' ? undefined : hidden}
        data-wm-canvas="2d"
      />
      <canvas
        ref={three}
        className={`wm-canvas ${cursorClass}`}
        style={s.view === '3d' ? undefined : hidden}
        data-wm-canvas="3d"
      />
      <canvas
        ref={overlay}
        className="wm-canvas"
        style={{ pointerEvents: 'none' }}
        data-wm-canvas="overlay"
      />
      <div className="wm-guide-pill wm-glass" role="note">
        {toolGuideText(s)}
      </div>
      <ContextPanel ed={ed} s={s} onImportModel={() => importBuildingModel(ed)} />
      <FloorBar ed={ed} s={s} />
      <ViewOptions ed={ed} s={s} />
      {showWelcome && (
        <div className="wm-empty-card wm-glass" role="region" aria-label="快速开始">
          <div className="wm-empty-head">
            <div>
              <strong>场景画布还是空的 · 从这里开始搭建故事发生地</strong>
              <span>不用懂地理测绘：描述剧本地址让 AI 一次性搭好，或点击下方直接摆放建筑街道</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost sm"
              onClick={() => setWelcomeDismissed(true)}
            >
              收起
            </button>
          </div>
          <div className="wm-empty-acts">
            <button
              type="button"
              className="btn btn-primary sm wm-ai-btn"
              onClick={() => w.showDialog({ kind: 'ai-location' })}
            >
              <WmIcon name="sparkles" size={14} />
              AI 复刻完整故事场景
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              onClick={() => openPanel(ed, 'build')}
            >
              <WmIcon name="build" size={14} />
              一键摆一栋建筑
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              onClick={() => openPanel(ed, 'road')}
            >
              <WmIcon name="road" size={14} />
              画一条老街或河流
            </button>
          </div>
        </div>
      )}
      {selObj && (
        <div className="wm-sel-bar wm-glass" role="toolbar" aria-label="快捷编辑所选物体">
          <span className="wm-sel-name">{selObj.name}</span>
          <span className="tag">{KIND_NAME[selObj.kind]}</span>
          {!s.readOnly && (
            <>
              <button
                type="button"
                className="btn btn-secondary sm"
                aria-pressed={s.tool === 'move'}
                data-wm-ctl="SEL-QUICK-MOVE"
                onClick={() => ed.setTool(s.tool === 'move' ? 'select' : 'move')}
              >
                {s.tool === 'move' ? '退出移动' : '移动 (G)'}
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-wm-ctl="SEL-QUICK-ROTL"
                title="逆时针旋转 15° (Shift+R)"
                onClick={() =>
                  void setObjectRotation(ed, selObj.id, selObj.transform.rotation - 15)
                }
              >
                -15°
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-wm-ctl="SEL-QUICK-ROTR"
                title="顺时针旋转 15° (R)"
                onClick={() =>
                  void setObjectRotation(ed, selObj.id, selObj.transform.rotation + 15)
                }
              >
                +15°
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-secondary sm"
            data-wm-ctl="SEL-QUICK-FOCUS"
            title="聚焦此物体 (F)"
            onClick={() => ed.focusSelection()}
          >
            聚焦
          </button>
          {selObj.kind === 'BUILDING' && s.hierarchy.level === 'world' && (
            <button
              type="button"
              className="btn btn-secondary sm"
              data-wm-ctl="SEL-QUICK-ENTER"
              onClick={() => enterLevel(ed, 'building', { buildingId: selObj.id })}
            >
              进室内
            </button>
          )}
          {!s.readOnly && (
            <>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-wm-ctl="SEL-QUICK-DUP"
                onClick={() => void duplicateObject(ed, selObj.id)}
              >
                复制
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                style={{ color: 'var(--danger)' }}
                data-wm-ctl="SEL-QUICK-DEL"
                onClick={() => void deleteObject(ed, selObj.id)}
              >
                删除
              </button>
            </>
          )}
        </div>
      )}
      {s.edgePrompt && (
        <div className="wm-edge wm-glass" role="status">
          <span>画笔碰到了地图边缘。要把地图扩展一圈吗？</span>
          <button
            className="btn btn-secondary sm"
            data-wm-ctl="EXP-EDGE-PROMPT"
            onClick={() => {
              ed.ui.edgePrompt = false;
              openPanel(ed, 'expand');
            }}
          >
            打开“扩展世界”
          </button>
        </div>
      )}
      <CameraCluster ed={ed} s={s} />
      <Hud ed={ed} s={s} />
    </div>
  );
}

function importBuildingModel(ed: WorldEditor): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.glb,.gltf,.obj';
  input.onchange = () => {
    const file = input.files?.[0];
    if (!file) return;
    ed.pendingModel = { file, kind: 'BUILDING' };
    ed.patch('object', { assetId: 'model' });
    ed.setStatus('editing', `已选择建筑模型「${file.name}」：点击地图放置`);
    ed.setPanel('object');
    ed.setObjectMode('place');
    ed.setTool('place');
  };
  input.click();
}

export function EditorView({ ed }: { ed: WorldEditor }): React.ReactElement {
  const s = useEditorState(ed);
  void closePanel;
  return (
    <>
      <TopBar ed={ed} s={s} />
      <Banner ed={ed} s={s} />
      <div className={`wm-main${s.dockOpen ? ' dock-force' : ' dock-off'}`}>
        <Rail ed={ed} s={s} />
        <section className="wm-stage">
          <Stage ed={ed} s={s} />
          <StatusBar ed={ed} s={s} />
        </section>
        <Dock ed={ed} s={s} />
      </div>
    </>
  );
}
