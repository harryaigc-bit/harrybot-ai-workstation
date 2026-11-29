/** Right dock: layers (with object lists), the property inspector and the object library. */
import { useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import type { WorldEditor } from './editor/WorldEditor';
import { KIND_LAYER, KIND_NAME, LAYER_NAME, type EditorState, type LayerKey } from './editor/types';
import {
  ASSETS,
  COLOR_SWATCHES,
  addRoomToCurrentFloor,
  deleteObject,
  duplicateObject,
  enterLevel,
  focusObject,
  initializeLayers,
  renameObject,
  selectObject,
  setActiveLayer,
  setObjectAnchor,
  setObjectColor,
  setObjectDimensions,
  setObjectHeight,
  setObjectPosition,
  setObjectRotation,
  toggleLayerLock,
  toggleLayerVisible,
} from './editor/ops-scene';
import { openPanel } from './editor/ops-panels';
import { HierarchyTab } from './Hierarchy';
import { NumberField, WmIcon, fmtLen, type WmIconName } from './wm-ui';
import { useWorldMap } from './WorldMapProvider';
import { useAvoidZoneRef } from '../codex/assistant-dock';

const PAGE = 30;

function LayersTab({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const { toast } = useFeedback();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Partial<Record<LayerKey, boolean>>>({});
  const [shown, setShown] = useState<Partial<Record<LayerKey, number>>>({});
  const query = q.trim();
  const items = useMemo(() => {
    const scene = ed.scene();
    const byId = new Map((scene?.objects ?? []).map((o) => [o.id, o]));
    const metaOf = (id: string): string => {
      const o = byId.get(id);
      if (!o) return '';
      const chain: string[] = [];
      let p = o.parentId ? byId.get(o.parentId) : undefined;
      while (p) {
        chain.unshift(p.name);
        p = p.parentId ? byId.get(p.parentId) : undefined;
      }
      return chain.length ? chain.join(' · ') : KIND_NAME[o.kind];
    };
    const out = new Map<LayerKey, { id: string; name: string; meta: string; kind: string }[]>();
    for (const o of s.objects) {
      if (o.kind === 'FLOOR' || o.kind === 'ROOM') continue;
      const list = out.get(o.layer) ?? [];
      list.push({ id: o.id, name: o.name, meta: metaOf(o.id), kind: o.kind });
      out.set(o.layer, list);
    }
    return out;
  }, [ed, s.objects, s.revision]);

  return (
    <>
      {!s.layersInitialized && (
        <div className="wm-note warn">
          这张地图还没有语义图层。
          <button
            className="btn btn-secondary sm"
            style={{ marginLeft: 8 }}
            disabled={s.readOnly}
            onClick={() => void initializeLayers(ed)}
          >
            建立图层
          </button>
        </div>
      )}
      <input
        className="input wm-search"
        placeholder="搜索图层内的对象"
        aria-label="搜索图层内的对象"
        data-wm-ctl="LAYER-SEARCH"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {s.layers.map((L) => {
        const all = L.key === 'terrain' ? [] : (items.get(L.key) ?? []);
        const list = query
          ? all.filter((i) => i.name.includes(query) || i.meta.includes(query))
          : all;
        const isOpen = Boolean(open[L.key]) || (query !== '' && list.length > 0);
        const limit = shown[L.key] ?? PAGE;
        return (
          <div
            key={L.key}
            className={`wm-layer${s.activeLayer === L.key ? ' active' : ''}${L.visible ? '' : ' off'}${L.locked ? ' locked' : ''}`}
            data-layer={L.key}
          >
            <div className="wm-layer-h">
              <button
                className="wm-icon"
                aria-expanded={isOpen}
                aria-label={`展开${L.name}内容`}
                data-wm-ctl="LAYER-EXPAND"
                disabled={L.key === 'terrain' || all.length === 0}
                onClick={() => setOpen({ ...open, [L.key]: !open[L.key] })}
              >
                <span
                  style={{ display: 'inline-block', transform: `rotate(${isOpen ? 90 : 0}deg)` }}
                >
                  <WmIcon name="chev" size={14} />
                </span>
              </button>
              <button
                className="nm"
                data-wm-ctl="LAYER-ROW"
                onClick={() => setActiveLayer(ed, L.key)}
              >
                {L.name}
                <small>{L.key === 'terrain' ? '—' : L.count}</small>
              </button>
              <button
                className="wm-icon"
                aria-pressed={L.visible}
                aria-label={`${L.visible ? '隐藏' : '显示'}${L.name}`}
                data-wm-ctl="LAYER-VIS"
                disabled={s.readOnly || !L.id}
                title={s.readOnly ? '只读地图不能修改图层显示' : undefined}
                onClick={() => void toggleLayerVisible(ed, L.key)}
              >
                <WmIcon name={L.visible ? 'eye' : 'eyeoff'} size={16} />
              </button>
              <button
                className="wm-icon"
                aria-pressed={L.locked}
                aria-label={`${L.locked ? '解锁' : '锁定'}${L.name}`}
                data-wm-ctl="LAYER-LOCK"
                disabled={s.readOnly || !L.id}
                title={s.readOnly ? '只读地图不能修改图层锁定' : undefined}
                onClick={() => void toggleLayerLock(ed, L.key)}
              >
                <WmIcon name={L.locked ? 'lock' : 'unlock'} size={16} />
              </button>
            </div>
            {L.locked && (
              <div className="wm-lock-note">
                图层已锁定：其中的对象和相关工具不能编辑。点右侧锁图标解锁。
              </div>
            )}
            {!L.visible && (
              <div className="wm-lock-note">图层已隐藏（只是不显示，数据没有被删除）。</div>
            )}
            {isOpen && list.length > 0 && (
              <div className="wm-items">
                {list.slice(0, limit).map((i) => (
                  <button
                    key={i.id}
                    aria-pressed={s.selection.id === i.id}
                    data-wm-ctl="LAYER-ITEM"
                    onClick={() => {
                      if (!L.visible) {
                        toast('这个对象所在的图层已隐藏，请先在图层面板里显示它');
                        return;
                      }
                      if (i.kind === 'FURNITURE') {
                        const o = ed.scene()?.objects.find((x) => x.id === i.id);
                        const room = o?.parentId;
                        const floor = ed.scene()?.objects.find((x) => x.id === room)?.parentId;
                        const building = ed.scene()?.objects.find((x) => x.id === floor)?.parentId;
                        if (room && floor && building) {
                          enterLevel(ed, 'furn', {
                            buildingId: building,
                            floorId: floor,
                            roomId: room,
                            furnitureId: i.id,
                          });
                          return;
                        }
                      }
                      selectObject(ed, i.id, { focus: true });
                    }}
                  >
                    <span>{i.name}</span>
                    <span className="meta">{i.meta}</span>
                  </button>
                ))}
                {list.length > limit && (
                  <button
                    data-wm-ctl="LAYER-MORE"
                    onClick={() => setShown({ ...shown, [L.key]: limit + 40 })}
                  >
                    显示更多（还有 {list.length - limit} 项）
                  </button>
                )}
              </div>
            )}
            {isOpen && list.length === 0 && all.length > 0 && (
              <div className="wm-lock-note">没有匹配的对象。</div>
            )}
          </div>
        );
      })}
    </>
  );
}

function PropsTab({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const { workId } = useWorldMap();
  void workId;
  const { showDialogFor } = useReplaceHook();
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const sel = ed.getSelectedObject();
  if (s.hierarchy.level !== 'world' && !sel) {
    return (
      <div className="wm-empty-s">
        当前编辑层级：
        {
          { building: '建筑', floor: '楼层', room: '房间', furn: '家具', world: '世界' }[
            s.hierarchy.level
          ]
        }
        。在地图上或层级里选择一个对象查看属性。
      </div>
    );
  }
  if (!sel) {
    if (s.selection.kind === 'terrain') {
      return (
        <>
          <div className="wm-field">
            <label>已选择</label>
            <b>地形</b>
          </div>
          <dl className="wm-kv">
            <dt>尺寸</dt>
            <dd>
              {fmtLen(s.world.widthMeters)} × {fmtLen(s.world.heightMeters)}
            </dd>
            <dt>网格</dt>
            <dd>
              {s.world.cells.x + 1} × {s.world.cells.y + 1}（每格 {s.world.spacing.toFixed(1)} 米）
            </dd>
            <dt>修订</dt>
            <dd>
              r{s.revision}
              {s.savedRevision > 0 ? `（已保存到版本 ${s.savedRevision}）` : '（未保存）'}
            </dd>
          </dl>
        </>
      );
    }
    return <div className="wm-empty-s">没有选中对象。在地图上点击对象，或在“图层”面板里选择。</div>;
  }
  const o = sel.object;
  const layer: LayerKey = KIND_LAYER[o.kind];
  const block = ed.layerEditable(layer);
  const dis = !block.ok;
  const hasHeight = o.kind !== 'RIVER' && o.kind !== 'ROAD' && o.kind !== 'LAKE';
  const follow = o.anchor !== 'FIXED_WORLD';
  return (
    <>
      {dis && <div className="wm-note warn">{block.reason}。</div>}
      <div className="wm-field">
        <label htmlFor="wm-in">名称</label>
        <input
          key={o.id + o.name}
          className="input"
          id="wm-in"
          defaultValue={o.name}
          disabled={dis}
          data-wm-ctl="INSP-NAME"
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v === o.name) return;
            if (!v) {
              e.target.setAttribute('aria-invalid', 'true');
              e.target.value = o.name;
              ed.setStatus('invalid', '名称不能为空');
              return;
            }
            void renameObject(ed, o.id, v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
      </div>
      <div className="wm-field">
        <label>类型 / 图层</label>
        <span>
          {KIND_NAME[o.kind]} · {LAYER_NAME[layer]}
        </span>
      </div>
      <div className="wm-two">
        <div className="wm-field">
          <label htmlFor="wm-ix">位置 X（米）</label>
          <span data-wm-ctl="INSP-POS">
            <NumberField
              id="wm-ix"
              value={Number(sel.world.east.toFixed(1))}
              disabled={dis}
              onCommit={(east) => void setObjectPosition(ed, o.id, east, sel.world.north)}
            />
          </span>
        </div>
        <div className="wm-field">
          <label htmlFor="wm-iy">位置 Y（米）</label>
          <span data-wm-ctl="INSP-POS">
            <NumberField
              id="wm-iy"
              value={Number(sel.world.north.toFixed(1))}
              disabled={dis}
              onCommit={(north) => void setObjectPosition(ed, o.id, sel.world.east, north)}
            />
          </span>
        </div>
      </div>
      <div className="wm-two">
        <div className="wm-field">
          <label htmlFor="wm-irot">旋转（度）</label>
          <span data-wm-ctl="INSP-ROT">
            <NumberField
              id="wm-irot"
              value={o.transform.rotation}
              disabled={dis}
              onCommit={(deg) => void setObjectRotation(ed, o.id, deg)}
            />
          </span>
        </div>
        {hasHeight ? (
          <div className="wm-field">
            <label htmlFor="wm-ih">高度（米）</label>
            <span data-wm-ctl="INSP-HEIGHT">
              <NumberField
                id="wm-ih"
                value={o.geometry.height}
                min={0.2}
                step={0.5}
                disabled={dis}
                onCommit={(h) => void setObjectHeight(ed, o.id, h)}
              />
            </span>
          </div>
        ) : (
          <div />
        )}
      </div>
      <div className="wm-row" style={{ flexWrap: 'wrap', gap: 4 }}>
        <span className="wm-lab">快转</span>
        {[-90, -15, 15, 90].map((d) => (
          <button
            key={d}
            type="button"
            className="btn btn-secondary sm"
            disabled={dis}
            onClick={() => void setObjectRotation(ed, o.id, o.transform.rotation + d)}
          >
            {d > 0 ? `+${d}°` : `${d}°`}
          </button>
        ))}
      </div>
      {(o.geometry.type === 'BOX' || o.kind === 'BUILDING' || o.kind === 'OBSTACLE') && (
        <div className="wm-two">
          <div className="wm-field">
            <label htmlFor="wm-iw">宽度 W（米）</label>
            <NumberField
              id="wm-iw"
              value={Number(o.geometry.width.toFixed(1))}
              min={0.3}
              step={0.5}
              disabled={dis}
              onCommit={(width) => void setObjectDimensions(ed, o.id, { width })}
            />
          </div>
          <div className="wm-field">
            <label htmlFor="wm-id">进深 D（米）</label>
            <NumberField
              id="wm-id"
              value={Number(o.geometry.depth.toFixed(1))}
              min={0.3}
              step={0.5}
              disabled={dis}
              onCommit={(depth) => void setObjectDimensions(ed, o.id, { depth })}
            />
          </div>
        </div>
      )}
      <div className="wm-field">
        <label>材质配色</label>
        <div className="wm-swatches">
          {COLOR_SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              className="wm-swatch"
              style={{ background: hex }}
              aria-pressed={o.color.toLowerCase() === hex.toLowerCase()}
              title={hex}
              disabled={dis}
              onClick={() => void setObjectColor(ed, o.id, hex)}
            />
          ))}
          <input
            type="color"
            className="wm-color-input"
            value={o.color}
            disabled={dis}
            aria-label="自定义颜色"
            onChange={(e) => void setObjectColor(ed, o.id, e.target.value)}
          />
        </div>
      </div>
      {o.kind === 'FLOOR' && (
        <div className="wm-row">
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={dis}
            data-wm-ctl="INSP-ADD-ROOM"
            onClick={() => void addRoomToCurrentFloor(ed, undefined, o.id)}
          >
            在此楼层新增隔间
          </button>
        </div>
      )}
      {(o.kind === 'RIVER' || o.kind === 'ROAD') && (
        <dl className="wm-kv">
          <dt>宽度</dt>
          <dd>{o.geometry.width} 米</dd>
          <dt>长度</dt>
          <dd>{sel.lengthMeters === null ? '—' : fmtLen(sel.lengthMeters)}</dd>
        </dl>
      )}
      {o.kind === 'LAKE' && (
        <dl className="wm-kv">
          <dt>水面高程</dt>
          <dd>{sel.world.up.toFixed(1)} 米</dd>
          <dt>面积</dt>
          <dd>
            {sel.areaSquareMeters === null
              ? '—'
              : `${(sel.areaSquareMeters / 1e4).toFixed(1)} 公顷`}
          </dd>
        </dl>
      )}
      {o.kind === 'BUILDING' && (
        <dl className="wm-kv">
          <dt>楼层</dt>
          <dd>{sel.floorCount ?? 0}</dd>
          <dt>占地</dt>
          <dd>
            {sel.areaSquareMeters === null ? '—' : `${sel.areaSquareMeters.toFixed(0)} 平方米`}
          </dd>
          <dt>外观</dt>
          <dd>{o.geometry.type === 'MODEL' ? '导入模型' : '简易体量（可替换为详细模型）'}</dd>
        </dl>
      )}
      <div className="wm-field">
        <label>高度跟随</label>
        <div className="seg" role="group">
          <button
            aria-pressed={follow}
            disabled={dis}
            data-wm-ctl="INSP-ELEV-FOLLOW"
            onClick={() => void setObjectAnchor(ed, o.id, true)}
          >
            跟随地形
          </button>
          <button
            aria-pressed={!follow}
            disabled={dis}
            data-wm-ctl="INSP-ELEV-FIXED"
            onClick={() => void setObjectAnchor(ed, o.id, false)}
          >
            固定世界高度
          </button>
        </div>
      </div>
      <div className="wm-actions" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
        {(o.kind === 'BUILDING' || o.kind === 'OBSTACLE' || o.kind === 'MODEL') && (
          <button
            className="btn btn-secondary sm"
            disabled={dis}
            data-wm-ctl="INSP-REPLACE"
            onClick={() => showDialogFor(o.id)}
          >
            替换为详细模型
          </button>
        )}
        <button
          className="btn btn-secondary sm"
          disabled={dis}
          data-wm-ctl="INSP-DUP"
          onClick={() => void duplicateObject(ed, o.id)}
        >
          复制
        </button>
        <button
          className="btn btn-secondary sm"
          style={{ color: 'var(--danger)' }}
          disabled={dis}
          data-wm-ctl="INSP-DELETE"
          onClick={() => setConfirmDelete(o.id)}
        >
          删除
        </button>
        <button
          className="btn btn-ghost sm"
          data-wm-ctl="INSP-CLOSE"
          onClick={() => selectObject(ed, null)}
        >
          取消选择
        </button>
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title="删除这个对象？"
          body={`${
            o.kind === 'BUILDING'
              ? `删除建筑「${o.name}」会同时删除它的楼层、房间和家具。`
              : `删除「${o.name}」。`
          }删除后仍可用撤销恢复，但在保存前不会写入历史版本。`}
          okLabel="删除"
          danger
          onConfirm={() => deleteObject(ed, confirmDelete).then(() => undefined)}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </>
  );
}

function useReplaceHook(): { showDialogFor: (id: string) => void } {
  const w = useWorldMap();
  return { showDialogFor: (id) => w.showDialog({ kind: 'replace', id }) };
}

const ASSET_ICON: Record<string, WmIconName> = {
  tree: 'tree',
  willow: 'tree',
  pine: 'tree',
  blossom: 'tree',
  flowerbed: 'tree',
  fence: 'fence',
  gate: 'build',
  lamp: 'obstacle',
  bench: 'furniture',
  trash: 'obstacle',
  busstop: 'build',
  stall: 'obstacle',
  pavilion: 'build',
  well: 'water',
  plaza: 'region',
  ebike: 'road',
  vehicle: 'road',
  obstacle: 'obstacle',
  furniture: 'furniture',
  model: 'model',
};

function AssetsTab({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const query = q.trim();
  const inRoom = s.hierarchy.level === 'room' || s.hierarchy.level === 'furn';
  const list = ASSETS.filter((a) => !query || a.name.includes(query));
  const choose = (id: string): void => {
    if (id === 'model') {
      input.current?.click();
      return;
    }
    ed.patch('object', { assetId: id });
    if (ed.getState().panel !== 'object') openPanel(ed, 'object');
    if (ed.getState().panel !== 'object') return;
    ed.setObjectMode('place');
    ed.setTool('place');
  };
  return (
    <>
      <input
        className="input wm-search"
        placeholder="搜索资产"
        aria-label="搜索资产"
        data-wm-ctl="OBJ-SEARCH"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <input
        ref={input}
        type="file"
        accept=".glb,.gltf,.obj"
        hidden
        data-wm-ctl="OBJ-IMPORT-FILE"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          ed.pendingModel = { file, kind: 'OBSTACLE' };
          ed.patch('object', { assetId: 'model' });
          if (ed.getState().panel !== 'object') openPanel(ed, 'object');
          ed.setObjectMode('place');
          ed.setTool('place');
          ed.setStatus('editing', `已选择模型「${file.name}」：点击地图放置`);
        }}
      />
      <div className="wm-asset-grid">
        {list.map((a) => {
          const layer: LayerKey = KIND_LAYER[a.kind];
          const chk = a.roomOnly
            ? inRoom
              ? { ok: true, reason: '' }
              : {
                  ok: false,
                  reason: '家具只能放进房间：先进入建筑的房间，再用楼层条里的“添加家具”',
                }
            : ed.layerEditable(layer);
          return (
            <button
              key={a.id}
              className="wm-asset"
              aria-pressed={s.object.assetId === a.id}
              data-wm-ctl="OBJ-ITEM"
              disabled={!chk.ok}
              title={chk.ok ? undefined : chk.reason}
              onClick={() => choose(a.id)}
            >
              <i>
                <WmIcon name={ASSET_ICON[a.id] ?? 'object'} size={18} />
              </i>
              {a.name}
            </button>
          );
        })}
      </div>
      {list.length === 0 && <div className="wm-empty-s">没有匹配的资产。</div>}
      <div className="wm-hint">
        选中资产后，在“对象”面板里选择直接放置、区域排布或沿路径排布。家具通过楼层条里的“添加家具”放进房间；导入的模型只能直接放置。
      </div>
    </>
  );
}

export function Dock({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  void focusObject;
  const avoidRef = useAvoidZoneRef('worldmap-dock');
  return (
    <aside ref={avoidRef} className="wm-dock">
      <div className="tabs" role="tablist">
        {(
          [
            ['layers', '图层', 'LAYER-TAB'],
            ['hier', '层级', 'HIER-TAB'],
            ['props', '属性', 'INSP-TAB'],
            ['assets', '对象库', 'OBJ-TAB'],
          ] as const
        ).map(([id, label, ctl]) => (
          <button
            key={id}
            className="tab"
            role="tab"
            aria-selected={s.dockTab === id}
            data-wm-ctl={ctl}
            onClick={() => ed.setDockTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="wm-dock-b">
        {s.dockTab === 'layers' && <LayersTab ed={ed} s={s} />}
        {s.dockTab === 'hier' && <HierarchyTab ed={ed} s={s} />}
        {s.dockTab === 'props' && <PropsTab ed={ed} s={s} />}
        {s.dockTab === 'assets' && <AssetsTab ed={ed} s={s} />}
      </div>
    </aside>
  );
}
