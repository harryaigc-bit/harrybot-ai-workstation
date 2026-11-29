/** The floating tool panel at the top-left of the stage (terrain, numeric, water, road, building, object, expand). */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ConfirmDialog } from '../shell/DialogKit';
import { Icon } from '../shell/Icon';
import { useFeedback } from '../shell/FeedbackProvider';
import type { WorldEditor } from './editor/WorldEditor';
import type { EditorState, ToolId } from './editor/types';
import { KIND_LAYER, KIND_NAME } from './editor/types';
import { PANEL_TITLE, closePanel } from './editor/ops-panels';
import { applyPrecision, confirmExpansion, previewExpansion } from './editor/ops-terrain';
import { applyDraft, beginDraw, cancelDraftOp } from './editor/ops-draw';
import {
  ASSETS,
  BUILDING_PRESETS,
  setBuildingFloors,
  setObjectCurved,
  setObjectHeight,
  setObjectLevel,
  setObjectRotation,
  setObjectWidth,
} from './editor/ops-scene';
import { NumberField, Seg, Slider, fmtLen } from './wm-ui';

const STATE_TEXT: Record<EditorState['status']['kind'], string> = {
  ready: 'ready',
  editing: 'editing',
  applying: 'applying',
  completed: 'completed',
  rejected: 'rejected',
  invalid: 'invalid',
  overbudget: 'overbudget',
};

function StateRow({ s }: { s: EditorState }): React.ReactElement {
  return (
    <div className={`wm-state ${STATE_TEXT[s.status.kind]}`}>
      <i />
      {s.status.text}
    </div>
  );
}

function Chips({ s }: { s: EditorState }): React.ReactElement {
  return (
    <div className="wm-chipline">
      <StateRow s={s} />
      <span className="tag">可撤销 {s.undoDepth}</span>
      <span className="tag">可重做 {s.redoDepth}</span>
      <span className="tag">{s.dirty || s.savedRevision < 1 ? '有未保存更改' : '已保存'}</span>
    </div>
  );
}

function Hint({ err, children }: { err?: boolean; children: ReactNode }): React.ReactElement {
  return <div className={`wm-hint${err ? ' err' : ''}`}>{children}</div>;
}

function Actions({
  ed,
  s,
  applyLabel,
  applyEnabled,
  ctl,
  applyCtl,
}: {
  ed: WorldEditor;
  s: EditorState;
  applyLabel: string;
  applyEnabled: boolean;
  ctl: string;
  applyCtl?: string;
}): React.ReactElement {
  return (
    <div className="wm-actions">
      <button
        className="btn btn-secondary sm"
        data-wm-ctl={`${ctl}-CANCEL`}
        disabled={!s.draft}
        onClick={() => cancelDraftOp(ed)}
      >
        取消
      </button>
      <button
        className="btn btn-primary sm"
        data-wm-ctl={applyCtl ?? `${ctl}-APPLY`}
        disabled={!applyEnabled || s.busy}
        onClick={() => void applyDraft(ed)}
      >
        {applyLabel}
      </button>
    </div>
  );
}

function drawBtn(
  ed: WorldEditor,
  s: EditorState,
  tool: ToolId,
  label: string,
  ctl: string,
): React.ReactElement {
  return (
    <button
      className="btn btn-secondary sm"
      aria-pressed={s.tool === tool}
      data-wm-ctl={ctl}
      onClick={() => void beginDraw(ed, tool)}
    >
      {label}
    </button>
  );
}

// ---- terrain ---------------------------------------------------------------------------------

function TerrainPanel({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const kinds = [
    ['RAISE', '抬高', 'BRUSH-RAISE'],
    ['LOWER', '降低', 'BRUSH-LOWER'],
    ['FLATTEN', '压平', 'BRUSH-FLATTEN'],
    ['SMOOTH', '平滑', 'BRUSH-SMOOTH'],
  ] as const;
  const b = s.brush;
  return (
    <>
      <div className="wm-grid4">
        {kinds.map(([kind, label, ctl]) => (
          <button
            key={kind}
            className="wm-tool"
            aria-pressed={b.kind === kind}
            data-wm-ctl={ctl}
            onClick={() => {
              ed.setBrushPoint({ kind });
              ed.setTool('brush');
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div data-wm-ctl="BRUSH-RADIUS">
        <Slider
          id="wm-rad"
          label="半径"
          min={40}
          max={1200}
          step={20}
          value={b.radius}
          unit=" m"
          onChange={(radius) => ed.setBrushPoint({ radius })}
        />
      </div>
      <div data-wm-ctl="BRUSH-STRENGTH">
        <Slider
          id="wm-str"
          label="强度"
          min={5}
          max={100}
          step={5}
          value={b.strength}
          unit="%"
          onChange={(strength) => ed.setBrushPoint({ strength })}
        />
      </div>
      {b.kind === 'FLATTEN' && (
        <div className="wm-row">
          <label htmlFor="wm-tgt">目标高程</label>
          <span data-wm-ctl="BRUSH-TARGET">
            <NumberField
              id="wm-tgt"
              value={b.target}
              step={1}
              onCommit={(target) => ed.setBrushPoint({ target })}
            />
          </span>
          <button
            className="btn btn-secondary sm"
            data-wm-ctl="BRUSH-TARGET-PICK"
            disabled={!s.lastCursor || s.lastCursor.elevation === null}
            title={s.lastCursor ? undefined : '取光标处高程：把鼠标移到地图上后可用'}
            onClick={() => {
              const e = s.lastCursor?.elevation;
              if (e !== null && e !== undefined) ed.setBrushPoint({ target: Math.round(e) });
            }}
          >
            取光标处
          </button>
        </div>
      )}
      <Hint>
        在地图上按住拖拽编辑；一笔就是一条撤销记录。
        {s.view === '3d' ? '三维中：右键拖拽旋转，Shift+左键平移。' : ''}快捷键 [ ] 调整半径。
      </Hint>
      <Chips s={s} />
    </>
  );
}

// ---- numeric ---------------------------------------------------------------------------------

function PrecisionPanel({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const pr = s.precision;
  const sel = pr.points[pr.selected];
  const sl = pr.slope;
  const patchPoint = (patch: Partial<NonNullable<typeof sel>>): void => {
    if (!sel) return;
    ed.setPrecision({
      points: pr.points.map((p, i) => (i === pr.selected ? { ...p, ...patch } : p)),
    });
  };
  const apply = (): void => {
    void applyPrecision(ed);
  };
  return (
    <>
      <div className="wm-row">
        <button
          className="btn btn-secondary sm"
          aria-pressed={s.tool === 'prec-pick'}
          data-wm-ctl="PREC-PICK"
          onClick={() => ed.setTool('prec-pick')}
        >
          {s.tool === 'prec-pick' ? '选点中…点击地图' : '选取高程点'}
        </button>
        <button
          className="btn btn-secondary sm"
          data-wm-ctl="PREC-SLOPE-PICK"
          onClick={() => {
            ed.setPrecision({ slope: { a: null, b: null, percent: sl?.percent ?? 8 } });
            ed.setTool('slope-a');
          }}
        >
          设置坡度线
        </button>
      </div>
      <div className="wm-pointlist">
        {pr.points.length === 0 ? (
          <div className="wm-hint">还没有控制点。点“选取高程点”后在地图上点击。</div>
        ) : (
          pr.points.map((q, i) => (
            <button
              key={i}
              aria-pressed={pr.selected === i}
              data-wm-ctl="PREC-POINT-ROW"
              onClick={() => ed.setPrecision({ selected: i })}
            >
              <b>{i + 1}</b>
              <span className="grow">
                X {q.east.toFixed(0)} · Y {q.north.toFixed(0)}
              </span>
              <span>{q.elevation.toFixed(1)} m</span>
            </button>
          ))
        )}
      </div>
      {sel && (
        <>
          <div className="wm-row">
            <label htmlFor="wm-ph">高程值</label>
            <span data-wm-ctl="PREC-HEIGHT">
              <NumberField
                id="wm-ph"
                value={sel.elevation}
                step={0.1}
                onCommit={(elevation) => patchPoint({ elevation })}
              />
            </span>
            <button
              className="wm-icon"
              data-wm-ctl="PREC-REMOVE-POINT"
              aria-label="移除控制点"
              onClick={() => {
                const points = pr.points.filter((_, i) => i !== pr.selected);
                ed.setPrecision({ points, selected: points.length - 1 });
              }}
            >
              <Icon name="trash" size={15} />
            </button>
          </div>
          <div className="wm-row">
            <label htmlFor="wm-pr">影响半径</label>
            <span data-wm-ctl="PREC-RADIUS">
              <NumberField
                id="wm-pr"
                value={sel.radius}
                min={40}
                step={10}
                onCommit={(radius) => patchPoint({ radius: Math.max(40, radius) })}
              />
            </span>
            <span className="wm-hint">米</span>
          </div>
        </>
      )}
      {sl && (
        <>
          <div className="wm-lab" style={{ marginTop: 2 }}>
            坡度线 {sl.b ? 'A → B' : sl.a ? '（请点击 B 点）' : '（请点击 A 点）'}
          </div>
          <div className="wm-row">
            <label htmlFor="wm-sl">坡度</label>
            <span data-wm-ctl="PREC-SLOPE">
              <NumberField
                id="wm-sl"
                value={sl.percent}
                step={0.5}
                onCommit={(percent) => ed.setPrecision({ slope: { ...sl, percent } })}
              />
            </span>
            <span className="wm-hint">%</span>
          </div>
        </>
      )}
      <Hint>
        控制点与坡度线只是草稿，点“应用”后才会修改地形（一次撤销记录）。坐标会对齐到网格。
      </Hint>
      <div className="wm-actions">
        <button
          className="btn btn-secondary sm"
          data-wm-ctl="PREC-CANCEL"
          disabled={!pr.points.length && !sl}
          onClick={() => {
            ed.setPrecision({ points: [], selected: -1, slope: null });
            ed.setTool('prec-pick');
          }}
        >
          取消
        </button>
        <button
          className="btn btn-primary sm"
          data-wm-ctl="PREC-APPLY"
          disabled={(!pr.points.length && !(sl && sl.b)) || s.busy}
          onClick={apply}
        >
          应用
        </button>
      </div>
      <div className="wm-chipline">
        <StateRow s={s} />
      </div>
    </>
  );
}

// ---- water -----------------------------------------------------------------------------------

function WaterPanel({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const w = s.water;
  const so = ed.getSelectedObject();
  const editing = so && (so.object.kind === 'RIVER' || so.object.kind === 'LAKE') && !s.draft;
  const drafting =
    s.draft && (s.draft.kind === 'RIVER' || s.draft.kind === 'LAKE') ? s.draft : null;
  const min = drafting?.kind === 'LAKE' ? 3 : 2;
  return (
    <>
      <div className="wm-row">
        {drawBtn(ed, s, 'draw-river', '绘制河流', 'WATER-RIVER')}
        {drawBtn(ed, s, 'draw-lake', '创建湖泊', 'WATER-LAKE')}
      </div>
      <div className="wm-lab">应用方式</div>
      <div data-wm-ctl="WATER-MODE">
        <Seg
          items={[
            { value: 'layer', label: '仅创建水系图层' },
            { value: 'carve', label: '同时修改地形' },
          ]}
          value={w.mode}
          onChange={(mode) => ed.patch('water', { mode })}
        />
      </div>
      <div data-wm-ctl="WATER-WIDTH">
        <Slider
          id="wm-ww"
          label="河宽"
          min={20}
          max={300}
          step={5}
          value={editing && so.object.kind === 'RIVER' ? so.object.geometry.width : w.width}
          unit=" m"
          onChange={(width) => {
            ed.patch('water', { width });
            if (editing && so.object.kind === 'RIVER') void setObjectWidth(ed, so.object.id, width);
          }}
        />
      </div>
      <div className="wm-row">
        <label htmlFor="wm-we">水面高程</label>
        <span data-wm-ctl="WATER-ELEV">
          <NumberField
            id="wm-we"
            value={editing && so.object.kind === 'LAKE' ? so.world.up : w.elevation}
            step={1}
            onCommit={(elevation) => {
              ed.patch('water', { elevation, elevationUser: true });
              if (editing && so.object.kind === 'LAKE')
                void setObjectLevel(ed, so.object.id, elevation);
            }}
          />
        </span>
        <span className="wm-hint">米</span>
      </div>
      {w.mode === 'carve' ? (
        <>
          <div data-wm-ctl="WATER-DEPTH">
            <Slider
              id="wm-wd"
              label="开挖深度"
              min={2}
              max={40}
              step={1}
              value={w.depth}
              unit=" m"
              onChange={(depth) => ed.patch('water', { depth })}
            />
          </div>
          <Hint>“同时修改地形”：红色半透明范围是将被开挖的河床 / 湖盆，应用前请确认。</Hint>
        </>
      ) : (
        <Hint>“仅创建水系图层”：只新增水系对象，地形不变。</Hint>
      )}
      {editing ? (
        <Hint>已选中 {so.object.name}：调整宽度 / 水面高程会立即应用（可撤销）。</Hint>
      ) : (
        <Hint>
          {drafting
            ? `已有 ${drafting.points} 个点${drafting.done ? '，已完成绘制，可创建' : '：双击或回车完成，Esc 取消'}`
            : '先选择“绘制河流”或“创建湖泊”，然后在地图上点击。'}
        </Hint>
      )}
      <Actions
        ed={ed}
        s={s}
        ctl="WATER"
        applyLabel="创建水系"
        applyEnabled={Boolean(drafting && drafting.done && drafting.points >= min)}
      />
      <div className="wm-chipline">
        <StateRow s={s} />
      </div>
    </>
  );
}

// ---- road ------------------------------------------------------------------------------------

function RoadPanel({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const r = s.road;
  const so = ed.getSelectedObject();
  const editing = so && so.object.kind === 'ROAD' && !s.draft;
  const drafting = s.draft && s.draft.kind === 'ROAD' ? s.draft : null;
  const length = editing ? (so.lengthMeters ?? 0) : (drafting?.length ?? 0);
  return (
    <>
      <div className="wm-row">{drawBtn(ed, s, 'draw-road', '绘制道路', 'ROAD-DRAW')}</div>
      <div className="wm-lab">铺设方式</div>
      <div data-wm-ctl="ROAD-MODE">
        <Seg
          items={[
            { value: 'follow', label: '沿现有地形铺设' },
            { value: 'grade', label: '自动修整地形' },
          ]}
          value={r.mode}
          onChange={(mode) => ed.patch('road', { mode })}
        />
      </div>
      <div data-wm-ctl="ROAD-WIDTH">
        <Slider
          id="wm-rw"
          label="路宽"
          min={6}
          max={80}
          step={1}
          value={editing ? so.object.geometry.width : r.width}
          unit=" m"
          onChange={(width) => {
            ed.patch('road', { width });
            if (editing) void setObjectWidth(ed, so.object.id, width);
          }}
        />
      </div>
      <div data-wm-ctl="ROAD-CURVE">
        <Slider
          id="wm-rc"
          label="曲线平滑"
          min={0}
          max={4}
          step={1}
          value={r.curve}
          onChange={(curve) => {
            ed.patch('road', { curve });
            if (editing) void setObjectCurved(ed, so.object.id, curve > 0);
          }}
        />
      </div>
      <div className="wm-row">
        <label>长度</label>
        <span className="wm-hint" data-wm-ctl="ROAD-LENGTH">
          {length ? fmtLen(length) : '—'}
        </span>
      </div>
      <Hint>
        {r.mode === 'grade'
          ? '“自动修整地形”：道路沿线会被整平到路面高程，应用后可以在地图上看到地形被修整的范围；它和“沿现有地形铺设”不同。'
          : '“沿现有地形铺设”：道路贴合现有地形，不改地形。'}
      </Hint>
      {editing ? (
        <Hint>已选中 {so.object.name}：调整路宽 / 平滑会立即应用（可撤销）。</Hint>
      ) : (
        <Hint>
          {drafting
            ? `已有 ${drafting.points} 个点${drafting.done ? '，已完成绘制，可创建' : '：双击或回车完成，Esc 取消'}`
            : '先选择“绘制道路”，然后在地图上点击。'}
        </Hint>
      )}
      <Actions
        ed={ed}
        s={s}
        ctl="ROAD"
        applyLabel="创建道路"
        applyEnabled={Boolean(drafting && drafting.done && drafting.points >= 2)}
      />
      <div className="wm-chipline">
        <StateRow s={s} />
      </div>
    </>
  );
}

// ---- building --------------------------------------------------------------------------------

function BuildPanel({
  ed,
  s,
  onImportModel,
}: {
  ed: WorldEditor;
  s: EditorState;
  onImportModel: () => void;
}): React.ReactElement {
  const bl = s.build;
  const so = ed.getSelectedObject();
  const editing = so && so.object.kind === 'BUILDING' && !s.draft;
  const drafting = s.draft && s.draft.kind === 'BUILDING' ? s.draft : null;
  const [pendingFloors, setPendingFloors] = useState<{
    count: number;
    spacing: number;
    id: string;
  } | null>(null);
  return (
    <>
      <div className="wm-lab">建筑预设（选后在地图点击即放）</div>
      <div className="wm-preset-grid">
        {BUILDING_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="wm-preset-card"
            aria-pressed={
              !editing && !drafting && s.tool === 'place-building' && bl.presetId === p.id
            }
            data-wm-ctl={`BLD-PRESET-${p.id.toUpperCase()}`}
            onClick={() => {
              ed.setBuildingPreset(p.id, { floors: p.floors, height: p.height });
              if (!editing) ed.setTool('place-building');
            }}
          >
            <b>{p.label}</b>
            <span>{p.hint}</span>
          </button>
        ))}
      </div>
      <div className="wm-row" style={{ flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-secondary sm"
          aria-pressed={s.tool === 'place-building'}
          data-wm-ctl="BLD-STAMP"
          onClick={() => ed.setTool('place-building')}
        >
          点击即放
        </button>
        {drawBtn(ed, s, 'draw-fp', '自由轮廓', 'BLD-FOOTPRINT')}
        {drawBtn(ed, s, 'draw-rect', '拉框矩形', 'BLD-RECT')}
      </div>
      <div className="wm-row">
        <label htmlFor="wm-bh">高度</label>
        <span data-wm-ctl="BLD-HEIGHT">
          <NumberField
            id="wm-bh"
            value={editing ? so.object.geometry.height : bl.height}
            min={3}
            step={1}
            onCommit={(height) => {
              ed.patch('build', { height });
              if (editing) void setObjectHeight(ed, so.object.id, height);
            }}
          />
        </span>
        <span className="wm-hint">米</span>
      </div>
      <div className="wm-row">
        <label htmlFor="wm-bf">楼层数</label>
        <span data-wm-ctl="BLD-FLOORS">
          <NumberField
            id="wm-bf"
            value={editing ? (so.floorCount ?? bl.floors) : bl.floors}
            min={1}
            max={60}
            step={1}
            onCommit={(floors) => {
              const n = Math.round(floors);
              if (n < 1 || n > 60) {
                ed.setStatus('invalid', '楼层数需要是 1 到 60 的整数');
                return;
              }
              ed.patch('build', { floors: n });
              if (!editing) return;
              const current = so.floorCount ?? 0;
              const spacing = so.object.geometry.height / Math.max(1, n);
              if (n < current) {
                setPendingFloors({ count: n, spacing, id: so.object.id });
              } else void setBuildingFloors(ed, so.object.id, n, spacing, false);
            }}
          />
        </span>
      </div>
      <div className="wm-row">
        <label htmlFor="wm-br">旋转</label>
        <span data-wm-ctl="BLD-ROT">
          <NumberField
            id="wm-br"
            value={editing ? so.world.rotation : bl.rotation}
            step={5}
            onCommit={(rotation) => {
              ed.patch('build', { rotation });
              if (editing) void setObjectRotation(ed, so.object.id, rotation);
            }}
          />
        </span>
        <span className="wm-hint">度</span>
      </div>
      <Hint>
        {editing
          ? `已选中 ${so.object.name}：修改高度 / 楼层 / 旋转立即应用（可撤销）。`
          : drafting
            ? `轮廓已有 ${drafting.points} 个点${drafting.done ? '，可生成体量' : '：双击或回车完成'}`
            : s.tool === 'place-building'
              ? '当前为“点击即放”模式：直接左键点击 3D 或 2D 地图，即可落地一栋带楼层房间的建筑。'
              : '在地图上绘制任意多边形或拉框矩形轮廓，完成后生成可编辑的三维体量。'}
      </Hint>
      <div className="wm-row">
        <button className="btn btn-secondary sm" data-wm-ctl="BLD-IMPORT" onClick={onImportModel}>
          放置导入的建筑模型…
        </button>
      </div>
      <Actions
        ed={ed}
        s={s}
        ctl="BLD"
        applyCtl="BLD-GENERATE"
        applyLabel="生成建筑体量"
        applyEnabled={Boolean(drafting && drafting.done && drafting.points >= 3)}
      />
      <div className="wm-chipline">
        <StateRow s={s} />
      </div>
      {pendingFloors && (
        <ConfirmDialog
          title="减少楼层？"
          body={`减少到 ${pendingFloors.count} 层会删除多出的楼层及其房间和家具。删除后仍可用撤销恢复。`}
          okLabel="减少楼层"
          danger
          onConfirm={() =>
            setBuildingFloors(
              ed,
              pendingFloors.id,
              pendingFloors.count,
              pendingFloors.spacing,
              true,
            ).then(() => undefined)
          }
          onClose={() => setPendingFloors(null)}
        />
      )}
    </>
  );
}

// ---- object ----------------------------------------------------------------------------------

function ObjectPanel({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const o = s.object;
  const asset = ASSETS.find((a) => a.id === o.assetId) ?? ASSETS[0];
  const dk =
    s.draft && (s.draft.kind === 'AREA_ARRANGEMENT' || s.draft.kind === 'PATH_ARRANGEMENT');
  const setMode = (mode: 'place' | 'area' | 'path'): void => {
    ed.setObjectMode(mode);
    ed.cancelDrafts();
    ed.ui.draftDone = false;
    ed.setTool(mode === 'place' ? 'place' : mode === 'area' ? 'draw-area' : 'draw-path');
  };
  const vegItems = ASSETS.filter((a) => !a.roomOnly && !a.fromFile && a.kind === 'TREE');
  const streetItems = ASSETS.filter((a) => !a.roomOnly && !a.fromFile && a.kind !== 'TREE');
  const pickAsset = (id: string): void => {
    ed.patch('object', { assetId: id });
    if (o.mode === 'place') ed.setTool('place');
  };
  return (
    <>
      <div className="wm-row">
        <span className="wm-lab">已选资产</span>
        <b>{asset?.name}</b>
      </div>
      <div className="wm-lab">自然植被</div>
      <div className="wm-preset-grid">
        {vegItems.map((a) => {
          const ok = ed.layerEditable(KIND_LAYER[a.kind]).ok;
          return (
            <button
              key={a.id}
              type="button"
              className="wm-preset-card"
              aria-pressed={o.assetId === a.id}
              disabled={!ok}
              onClick={() => pickAsset(a.id)}
            >
              <b>{a.name}</b>
              <span>{a.height ? `${a.height}m 高` : '地形植被'}</span>
            </button>
          );
        })}
      </div>
      <div className="wm-lab">街景与院落构件</div>
      <div className="wm-preset-grid">
        {streetItems.map((a) => {
          const ok = ed.layerEditable(KIND_LAYER[a.kind]).ok;
          return (
            <button
              key={a.id}
              type="button"
              className="wm-preset-card"
              aria-pressed={o.assetId === a.id}
              disabled={!ok}
              onClick={() => pickAsset(a.id)}
            >
              <b>{a.name}</b>
              <span>{a.kind === 'FENCE' ? '沿路径/墙体' : a.width && a.depth ? `${a.width}×${a.depth}m` : '地面构件'}</span>
            </button>
          );
        })}
      </div>
      <div className="wm-lab">放置方式</div>
      <Seg
        items={[
          { value: 'place', label: '直接放置', ctl: 'OBJ-MODE-PLACE' },
          { value: 'area', label: '区域排布', ctl: 'OBJ-MODE-AREA' },
          { value: 'path', label: '沿路径排布', ctl: 'OBJ-MODE-PATH' },
        ]}
        value={o.mode}
        onChange={setMode}
      />
      {o.mode !== 'place' && (
        <div data-wm-ctl="OBJ-DENSITY">
          <Slider
            id="wm-od"
            label={o.mode === 'area' ? '密度' : '间距'}
            min={o.mode === 'area' ? 5 : 2}
            max={o.mode === 'area' ? 100 : 40}
            step={o.mode === 'area' ? 5 : 1}
            value={o.density}
            unit={o.mode === 'area' ? '' : ' m'}
            onChange={(density) => ed.patch('object', { density })}
          />
        </div>
      )}
      <div className="wm-lab">高度跟随</div>
      <Seg
        items={[
          { value: 'follow', label: '跟随地形', ctl: 'OBJ-ELEV-FOLLOW' },
          { value: 'fixed', label: '固定世界高度', ctl: 'OBJ-ELEV-FIXED' },
        ]}
        value={o.follow ? 'follow' : 'fixed'}
        onChange={(v) => ed.patch('object', { follow: v === 'follow' })}
      />
      <Hint>
        {o.mode === 'place'
          ? '点击地图放置；每个对象都能单独选中编辑。'
          : dk
            ? `已有 ${s.draft.points} 个点${s.draft.done ? '，可生成' : '：双击或回车完成'}`
            : o.mode === 'area'
              ? '先在地图上点击圈出区域，再生成多个对象。'
              : '先在地图上画一条路径，再沿路径生成对象。'}
      </Hint>
      <Actions
        ed={ed}
        s={s}
        ctl="OBJ"
        applyLabel="生成对象"
        applyEnabled={Boolean(o.mode !== 'place' && dk && s.draft.done)}
      />
      <div className="wm-chipline">
        <StateRow s={s} />
      </div>
    </>
  );
}

// ---- expand ----------------------------------------------------------------------------------

function ExpandPanel({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const e = s.expand;
  const preview = previewExpansion(ed);
  const dirs = [
    ['n', '北'],
    ['w', '西'],
    ['e', '东'],
    ['s', '南'],
  ] as const;
  const toggle = (d: 'n' | 'e' | 's' | 'w'): void => {
    const next = e.dirs.includes(d) ? e.dirs.filter((x) => x !== d) : [...e.dirs, d];
    ed.patch('expand', { dirs: next });
  };
  const btn = (d: 'n' | 'e' | 's' | 'w', label: string): React.ReactElement => (
    <button
      className="wm-tool"
      aria-pressed={e.dirs.includes(d)}
      data-wm-ctl="EXP-DIR"
      onClick={() => toggle(d)}
    >
      {label}
    </button>
  );
  return (
    <>
      <div className="wm-lab">扩展方向（可多选）</div>
      <div className="wm-grid4" style={{ gridTemplateColumns: 'repeat(3,1fr)' }}>
        <span />
        {btn('n', dirs[0][1])}
        <span />
        {btn('w', dirs[1][1])}
        <span className="wm-hint" style={{ textAlign: 'center' }}>
          现有地图
        </span>
        {btn('e', dirs[2][1])}
        <span />
        {btn('s', dirs[3][1])}
        <span />
      </div>
      <div className="wm-row">
        <label htmlFor="wm-ex">扩展范围</label>
        <span data-wm-ctl="EXP-EXTENT">
          <NumberField
            id="wm-ex"
            value={e.extent}
            min={s.world.spacing * 4}
            step={100}
            onCommit={(extent) => ed.patch('expand', { extent: Math.max(s.world.spacing, extent) })}
          />
        </span>
        <span className="wm-hint" style={{ whiteSpace: 'nowrap' }}>
          米 / 方向
        </span>
      </div>
      <div className="wm-lab">扩展策略</div>
      <Seg
        items={[
          { value: 'natural', label: '自然延续', ctl: 'EXP-STRAT-NATURAL' },
          { value: 'flat', label: '平坦扩展', ctl: 'EXP-STRAT-FLAT' },
        ]}
        value={e.strategy}
        onChange={(strategy) => ed.patch('expand', { strategy })}
      />
      <Hint err={preview.over}>
        {preview.reason ??
          `扩展后 ${preview.cells.x + 1} × ${preview.cells.y + 1} 个格点，边长 ${fmtLen(preview.meters.x)} × ${fmtLen(preview.meters.y)}。虚线框是将新增的区域；只有你确认才会扩展，移动相机不会自动生成。`}
      </Hint>
      <div className="wm-actions">
        <button
          className="btn btn-secondary sm"
          data-wm-ctl="EXP-CANCEL"
          onClick={() => closePanel(ed, true)}
        >
          取消
        </button>
        <button
          className="btn btn-primary sm"
          data-wm-ctl="EXP-CONFIRM"
          disabled={preview.over || s.busy}
          onClick={() => void confirmExpansion(ed)}
        >
          确认扩展
        </button>
      </div>
      <div className="wm-chipline">
        <StateRow s={s} />
      </div>
    </>
  );
}

export function ContextPanel({
  ed,
  s,
  onImportModel,
}: {
  ed: WorldEditor;
  s: EditorState;
  onImportModel: () => void;
}): React.ReactElement | null {
  const { toast } = useFeedback();
  void toast;
  void KIND_NAME;
  const p = s.panel;
  if (!p) return null;
  return (
    <div className="wm-ctx wm-glass" data-wm-panel={p}>
      <div className="wm-ctx-h">
        <h3>{PANEL_TITLE[p]}</h3>
        <button
          className="wm-icon"
          data-wm-ctl="TOOL-CLOSE-PANEL"
          aria-label="收起工具面板"
          onClick={() => closePanel(ed, false)}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="wm-ctx-b">
        {p === 'terrain' && <TerrainPanel ed={ed} s={s} />}
        {p === 'prec' && <PrecisionPanel ed={ed} s={s} />}
        {p === 'water' && <WaterPanel ed={ed} s={s} />}
        {p === 'road' && <RoadPanel ed={ed} s={s} />}
        {p === 'build' && <BuildPanel ed={ed} s={s} onImportModel={onImportModel} />}
        {p === 'object' && <ObjectPanel ed={ed} s={s} />}
        {p === 'expand' && <ExpandPanel ed={ed} s={s} />}
      </div>
    </div>
  );
}
