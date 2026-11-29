/** Dock tab 层级: the map switcher and the world → building → floor → room → furniture tree. */
import { enterLevel, floorsOf } from './editor/ops-scene';
import type { WorldEditor } from './editor/WorldEditor';
import type { EditorState } from './editor/types';
import { WmIcon } from './wm-ui';
import { useWorldMap } from './WorldMapProvider';

function Tree({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const h = s.hierarchy;
  const scene = ed.scene();
  const objects = scene?.objects ?? [];
  const buildings = objects.filter((o) => o.kind === 'BUILDING');
  const cap = 40;
  const shown = buildings.slice(0, cap);
  const current =
    h.buildingId && !shown.some((b) => b.id === h.buildingId)
      ? buildings.filter((b) => b.id === h.buildingId)
      : [];
  const node = (b: (typeof buildings)[number]): React.ReactElement => {
    const open = h.buildingId === b.id;
    const floors = floorsOf(scene, b.id);
    return (
      <div key={b.id} style={{ display: 'contents' }}>
        <button
          className="lv1"
          aria-expanded={open || undefined}
          aria-current={open && h.level === 'building' ? 'true' : undefined}
          data-wm-ctl="HIER-NODE"
          onClick={() => enterLevel(ed, 'building', { buildingId: b.id })}
        >
          <WmIcon name="build" size={14} />
          <span className="grow">{b.name}</span>
          <span className="meta">{floors.length} 层</span>
        </button>
        {open &&
          floors.map((f) => {
            const rooms = objects.filter((o) => o.parentId === f.id && o.kind === 'ROOM');
            const showRooms =
              h.floorId === f.id &&
              (h.level === 'floor' || h.level === 'room' || h.level === 'furn');
            return (
              <div key={f.id} style={{ display: 'contents' }}>
                <button
                  className="lv2"
                  aria-current={h.floorId === f.id && h.level === 'floor' ? 'true' : undefined}
                  data-wm-ctl="HIER-NODE"
                  onClick={() => enterLevel(ed, 'floor', { buildingId: b.id, floorId: f.id })}
                >
                  <span className="grow">{f.name}</span>
                  <span className="meta">{rooms.length} 间</span>
                </button>
                {showRooms &&
                  rooms.map((r) => {
                    const furniture = objects.filter((o) => o.parentId === r.id);
                    return (
                      <div key={r.id} style={{ display: 'contents' }}>
                        <button
                          className="lv3"
                          aria-current={
                            h.roomId === r.id && h.level === 'room' ? 'true' : undefined
                          }
                          data-wm-ctl="HIER-NODE"
                          onClick={() =>
                            enterLevel(ed, 'room', {
                              buildingId: b.id,
                              floorId: f.id,
                              roomId: r.id,
                            })
                          }
                        >
                          <span className="grow">{r.name}</span>
                          <span className="meta">{furniture.length}</span>
                        </button>
                        {h.roomId === r.id &&
                          furniture.map((m) => (
                            <button
                              key={m.id}
                              className="lv4"
                              aria-current={
                                h.furnitureId === m.id && h.level === 'furn' ? 'true' : undefined
                              }
                              data-wm-ctl="HIER-NODE"
                              onClick={() =>
                                enterLevel(ed, 'furn', {
                                  buildingId: b.id,
                                  floorId: f.id,
                                  roomId: r.id,
                                  furnitureId: m.id,
                                })
                              }
                            >
                              <span className="grow">{m.name}</span>
                            </button>
                          ))}
                      </div>
                    );
                  })}
              </div>
            );
          })}
      </div>
    );
  };
  return (
    <div className="wm-tree">
      <button
        aria-current={h.level === 'world' ? 'true' : undefined}
        data-wm-ctl="HIER-NODE"
        onClick={() => enterLevel(ed, 'world')}
      >
        <WmIcon name="terrain" size={14} />
        <span className="grow">{s.info.name}</span>
        <span className="meta">世界</span>
      </button>
      {shown.map(node)}
      {current.map(node)}
      {buildings.length > cap && (
        <p className="wm-u2-note">
          …还有 {buildings.length - cap} 栋建筑。可在“图层”面板的建筑图层中搜索并选中。
        </p>
      )}
      {buildings.length === 0 && (
        <p className="wm-u2-note">
          这张地图还没有建筑。用左侧“建筑”工具绘制轮廓并生成体量后，会出现在这里。
        </p>
      )}
    </div>
  );
}

export function HierarchyTab({ ed, s }: { ed: WorldEditor; s: EditorState }): React.ReactElement {
  const w = useWorldMap();
  const unsaved = s.dirty || s.savedRevision < 1;
  return (
    <>
      <div className="wm-field">
        <label htmlFor="wm-mapsel">当前地图</label>
        <span className="select-wrap">
          <select
            className="select"
            id="wm-mapsel"
            data-wm-ctl="ENTRY-SWITCH-MAP"
            value={s.info.worldMapId}
            onChange={(event) => {
              const id = event.target.value;
              if (id === s.info.worldMapId) return;
              w.guard(() => {
                w.closeEditor();
                setTimeout(() => w.openImported(id), 0);
              });
            }}
          >
            {!w.maps?.some((m) => m.worldMapId === s.info.worldMapId) && (
              <option value={s.info.worldMapId}>{s.info.name}（未保存）</option>
            )}
            {(w.maps ?? []).map((m) => (
              <option key={m.worldMapId} value={m.worldMapId}>
                {m.name}
                {m.worldMapId === s.info.worldMapId && unsaved ? '（未保存）' : ''}
              </option>
            ))}
          </select>
        </span>
      </div>
      <div className="wm-lab" style={{ marginTop: 4 }}>
        世界 → 建筑 → 楼层 → 房间 → 家具
      </div>
      <Tree ed={ed} s={s} />
    </>
  );
}
