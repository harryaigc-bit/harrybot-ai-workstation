/** The outline board: 幕/集 sections with their scene cards, as in the approved card-based outline. */
import { Icon } from '../../shell/Icon';
import { SceneCard } from './SceneCard';
import type { DropMark } from './SceneCard';
import { metadataObject, unitAddLabel, unitLabel } from './outline-model';
import type { OutlineUnit } from './outline-model';
import type { OutlineApi } from './use-outline';
import type { WorkDto } from '@hairuibo/ipc-contracts';

/** A pre-existing Act the user has not confirmed as an episode (see `unitReadAs`). */
export function isLegacyAct(unit: OutlineUnit, work: WorkDto): boolean {
  return (
    work.category === 'SHORT_DRAMA' &&
    /^第[一-龥\d]+幕/.test(unit.act.title ?? '') &&
    !readsAsEpisode(unit)
  );
}

export function readsAsEpisode(unit: OutlineUnit): boolean {
  return metadataObject(unit.act.metadata)['ep'] === true;
}

export interface BoardHandlers {
  readonly onAddUnit: () => void;
  readonly onAddScene: (unitId?: string) => void;
  readonly onAiFillOutline?: () => void;
  readonly onToggleUnit: (actId: string) => void;
  readonly onToggleScene: (sceneId: string) => void;
  readonly onToggleBeats: (sceneId: string) => void;
  readonly onUnitMore: (unit: OutlineUnit, anchor: HTMLElement) => void;
  readonly onUnitContext: (unit: OutlineUnit, x: number, y: number) => void;
  readonly onSceneMore: (sceneId: string, anchor: HTMLElement) => void;
  readonly onSceneContext: (sceneId: string, x: number, y: number) => void;
  readonly onAddCast: (sceneId: string) => void;
  readonly onReadAsEpisode: (unit: OutlineUnit) => void;
  readonly onDragStart: (sceneId: string) => void;
  readonly onDragOver: (sceneId: string, x: number, y: number, element: HTMLElement) => void;
  readonly onDrop: (sceneId: string, x: number, y: number, element: HTMLElement) => void;
  readonly onDragEnd: () => void;
}

export interface OutlineBoardProps extends BoardHandlers {
  readonly work: WorkDto;
  readonly outline: OutlineApi;
  readonly readOnly: boolean;
  readonly open: string | null;
  readonly collapsed: ReadonlySet<string>;
  readonly beatsOpen: ReadonlySet<string>;
  readonly dragId: string | null;
  readonly dropTarget: { readonly id: string; readonly mark: DropMark } | null;
}

export function OutlineBoard(props: OutlineBoardProps): React.ReactElement {
  const { work, outline, readOnly, open, collapsed, beatsOpen, dragId, dropTarget } = props;
  const unit = unitLabel(work.category);
  const add = unitAddLabel(work.category);

  return (
    <div className="col ob">
      <h1 className="h-page">{work.title} · 故事大纲</h1>
      <div className="ob-bar">
        <button
          type="button"
          className="btn btn-secondary sm"
          data-act="addact"
          disabled={readOnly}
          onClick={props.onAddUnit}
        >
          新增{add}
        </button>
        <button
          type="button"
          className="btn btn-secondary sm"
          data-ob="addscene"
          disabled={readOnly}
          onClick={() => props.onAddScene()}
        >
          新增场
        </button>
        {outline.outline.units.length > 0 && props.onAiFillOutline && (
          <button
            type="button"
            className="btn btn-secondary sm"
            data-ob="ai-fill-outline"
            disabled={readOnly}
            onClick={props.onAiFillOutline}
          >
            AI 补全目的与节拍
          </button>
        )}
      </div>
      {outline.outline.units.length === 0 && (
        <div className="pending">
          <Icon name="book" size={28} />
          <b>还没有{unit}</b>
          <span>点击“新增{add}”开始搭建大纲。</span>
        </div>
      )}
      {outline.outline.units.map((entry) => {
        const isCollapsed = collapsed.has(entry.act.id);
        const legacy = isLegacyAct(entry, work);
        return (
          <section
            className="ob-unit"
            key={entry.act.id}
            data-oc={entry.act.id}
            data-kind="unit"
            onContextMenu={(event) => props.onUnitContext(entry, event.clientX, event.clientY)}
          >
            <header className="ob-uh">
              <button
                type="button"
                className="icon-btn"
                data-tg={entry.act.id}
                aria-label={`${isCollapsed ? '展开' : '折叠'}${entry.act.title ?? ''}`}
                onClick={() => props.onToggleUnit(entry.act.id)}
              >
                <span className={`chev${isCollapsed ? '' : ' open'}`}>
                  <Icon name="chevR" size={16} />
                </span>
              </button>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row-flex" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <h2 className="h-sect ob-ut">{entry.act.title ?? '未命名'}</h2>
                  {legacy && (
                    <>
                      <span className="tag" title="这是旧版结构里的“幕”，标题和内容保持原样">
                        旧版「幕」
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost sm"
                        data-ob="asep"
                        disabled={readOnly}
                        onClick={() => props.onReadAsEpisode(entry)}
                      >
                        按“集”理解
                      </button>
                    </>
                  )}
                  {!legacy && work.category === 'SHORT_DRAMA' && readsAsEpisode(entry) && (
                    <span className="tag" title="已确认按“集”理解；标题没有被改动">
                      按集理解
                    </span>
                  )}
                </div>
                <p className="ob-us">{entry.act.summary || '暂无概述'}</p>
                <small className="muted">{entry.scenes.length} 场</small>
              </div>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-ob="addscene"
                disabled={readOnly}
                onClick={() => props.onAddScene(entry.act.id)}
              >
                新增场
              </button>
              <button
                type="button"
                className="icon-btn"
                data-ob="more"
                aria-label="更多操作"
                onClick={(event) => props.onUnitMore(entry, event.currentTarget)}
              >
                ⋯
              </button>
            </header>
            {!isCollapsed && (
              <>
                <div className="ob-grid">
                  {entry.scenes.map((item) => (
                    <SceneCard
                      key={item.scene.id}
                      item={item}
                      outline={outline}
                      open={open === item.scene.id}
                      readOnly={readOnly}
                      beatsOpen={beatsOpen.has(item.scene.id)}
                      dragging={dragId === item.scene.id}
                      dropMark={dropTarget?.id === item.scene.id ? dropTarget.mark : null}
                      onToggle={() => props.onToggleScene(item.scene.id)}
                      onToggleBeats={() => props.onToggleBeats(item.scene.id)}
                      onAddCast={() => props.onAddCast(item.scene.id)}
                      onMore={(anchor) => props.onSceneMore(item.scene.id, anchor)}
                      onContextMenu={(x, y) => props.onSceneContext(item.scene.id, x, y)}
                      onDragStart={() => props.onDragStart(item.scene.id)}
                      onDragOver={(x, y, element) => props.onDragOver(item.scene.id, x, y, element)}
                      onDrop={(x, y, element) => props.onDrop(item.scene.id, x, y, element)}
                      onDragEnd={props.onDragEnd}
                    />
                  ))}
                  <button
                    type="button"
                    className="ob-add"
                    data-ob="addscene"
                    disabled={readOnly}
                    onClick={() => props.onAddScene(entry.act.id)}
                  >
                    ＋ 新增场
                  </button>
                </div>
                {entry.scenes.length === 0 && (
                  <p className="muted" style={{ margin: '8px 0 0', fontSize: 13 }}>
                    本{unit}还没有场景，点“新增场”开始。
                  </p>
                )}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
