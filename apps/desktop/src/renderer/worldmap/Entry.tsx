/** Entry page: this work's maps (cards) and the global template library. */
import { useMemo } from 'react';
import type { WorldMapV2CatalogMapView, WorldMapV2Origin } from '@hairuibo/ipc-contracts';
import { Icon } from '../shell/Icon';
import { useFeedback } from '../shell/FeedbackProvider';
import { useWorldMap } from './WorldMapProvider';
import { Thumb, fmtLen } from './wm-ui';

const ORIGIN_LABEL: Record<WorldMapV2Origin, string> = {
  BLANK: '空白地形',
  GENERATED: '生成地形',
  IMPORTED_HEIGHTMAP: '导入高度图',
  IMPORTED_MODEL: '导入模型',
  TEMPLATE: '来自模板',
  PACKAGE: '来自整图包',
  SCENE_GENERATION: '场景生成',
  CONFLICT_COPY: '冲突副本',
};

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString('zh-CN', { hour12: false }).replace(/\//g, '-');
}

export function EntryPage(): React.ReactElement {
  const w = useWorldMap();
  const { showMenu } = useFeedback();
  const q = w.query.trim();
  const projectMaps = useMemo(
    () => (w.maps ?? []).filter((m) => !q || m.name.includes(q)),
    [w.maps, q],
  );
  const libs = useMemo(
    () => (w.templates ?? []).filter((t) => !q || t.name.includes(q)),
    [w.templates, q],
  );
  const unavailable = w.status && !w.status.available;
  const statusReason = w.status?.reason ?? '这个项目的世界地图存储暂时不可用。';
  const noWork = !w.workId;
  const list = w.tab === 'project' ? projectMaps : libs;
  const blocked = w.readOnly || Boolean(unavailable) || noWork;

  const openCardMenu = (event: React.MouseEvent, card: WorldMapV2CatalogMapView): void => {
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    showMenu(rect.left - 150, rect.bottom + 4, [
      { label: '打开', run: () => w.openMap(card.worldMapId) },
      {
        label: '存为全局模板',
        run: () => w.showDialog({ kind: 'template-save', worldMapId: card.worldMapId }),
      },
    ]);
  };

  return (
    <>
      <div className="u3-top">
        <div className="tabs" role="tablist">
          <button
            className="tab"
            role="tab"
            aria-selected={w.tab === 'project'}
            data-wm-ctl="ENTRY-TAB-PROJECT"
            onClick={() => w.setTab('project')}
          >
            作品内地图
          </button>
          <button
            className="tab"
            role="tab"
            aria-selected={w.tab === 'library'}
            data-wm-ctl="ENTRY-TAB-LIBRARY"
            onClick={() => w.setTab('library')}
          >
            全局地图库
          </button>
        </div>
        <span className="row-flex" style={{ gap: 10 }}>
          <input
            className="input"
            style={{ width: 200, height: 30 }}
            placeholder="搜索地图"
            aria-label="搜索地图"
            value={w.query}
            data-wm-ctl="ENTRY-SEARCH"
            onChange={(event) => w.setQuery(event.target.value)}
          />
          <button
            className="btn btn-secondary sm wm-ai-btn"
            disabled={blocked}
            data-wm-ctl="ENTRY-AI-LOCATION"
            title={blocked ? '当前项目只读或暂不可用' : '让 AI 根据剧本自动搭建整套 3D 故事场景'}
            onClick={() => w.showDialog({ kind: 'ai-location' })}
          >
            AI 复刻故事场景
          </button>
          <button
            className="btn btn-primary sm"
            disabled={blocked}
            data-wm-ctl="ENTRY-NEWMAP"
            title={
              w.readOnly
                ? '新建地图：当前项目是只读的'
                : unavailable
                  ? `新建地图：${statusReason}`
                  : '新建地图：空白、生成或导入'
            }
            onClick={() => w.showDialog({ kind: 'create', tab: 'blank' })}
          >
            <Icon name="plus" size={15} />
            新建地图
          </button>
        </span>
      </div>
      <div className="wm-entry-body">
        <div className="wm-entry-head">
          <div className="grow">
            <h1>{w.tab === 'project' ? '这部作品的世界地图' : '全局地图库'}</h1>
            <p className="lead" style={{ margin: 0 }}>
              {w.tab === 'project'
                ? '选择一张地图进入编辑，或新建一张。作品集和数据库里打开的是同一份。'
                : '全局模板不会被直接编辑。把模板“添加到作品”会创建一份独立副本——之后改副本不会影响模板，也不会影响别的作品。'}
            </p>
          </div>
        </div>
        {w.readOnly && (
          <div className="wm-note warn" role="status" style={{ marginBottom: 12 }}>
            当前项目是只读的：可以浏览已保存的地图，但不能新建、保存或导入。
          </div>
        )}
        {unavailable && (
          <div className="wm-note warn" role="alert" style={{ marginBottom: 12 }}>
            {statusReason}
          </div>
        )}
        {w.statusError && !unavailable && (
          <div className="wm-note warn" role="alert" style={{ marginBottom: 12 }}>
            {w.statusError}
          </div>
        )}
        {noWork ? (
          <div className="wm-empty">
            <b>没有选择作品</b>
            <span>请从“作品集 · 地图”页签或“数据库 · 场景库”进入某部作品的世界地图。</span>
          </div>
        ) : (w.tab === 'project' ? w.maps === null : w.templates === null) ? (
          <div className="wm-empty">
            <b>正在读取…</b>
          </div>
        ) : list.length === 0 ? (
          q || w.tab !== 'project' ? (
            <div className="wm-empty">
              <b>{q ? '没有匹配的地图' : '全局地图库还是空的'}</b>
              <span>
                {q
                  ? '换个关键词试试。'
                  : '打开一张已保存的地图，在“更多”里选择“存为全局模板”，它就会出现在这里。'}
              </span>
            </div>
          ) : (
            <div className="wm-empty">
              <b>这部作品还没有世界地图</b>
              <span>点击右上角“新建地图”，或在“全局地图库”里把模板添加到作品。</span>
            </div>
          )
        ) : w.tab === 'project' ? (
          <div className="wm-grid">
            {projectMaps.map((card) => (
              <div className="wm-card-wrap" key={card.worldMapId}>
                <button
                  className="wm-card"
                  data-wm-ctl="ENTRY-OPEN-CARD"
                  disabled={w.opening !== null}
                  onClick={() => w.openMap(card.worldMapId)}
                >
                  <Thumb bytes={card.thumbnail} />
                  <span className="wm-card-b">
                    <h3>{card.name}</h3>
                    <p>{card.note || `最近保存 ${formatWhen(card.updatedAt)}`}</p>
                    <span className="wm-card-meta">
                      <span className="tag">{ORIGIN_LABEL[card.origin]}</span>
                      {card.meta && (
                        <span className="tag">
                          {fmtLen(card.meta.widthMeters)} × {fmtLen(card.meta.heightMeters)}
                        </span>
                      )}
                      {card.meta && <span className="tag">{card.meta.objectCount} 个对象</span>}
                      <span className="tag ok">版本 {card.headRevision}</span>
                      {w.readOnly && <span className="tag">只读</span>}
                      {w.opening === card.worldMapId && <span className="tag">正在打开…</span>}
                    </span>
                  </span>
                </button>
                <button
                  className="icon-btn wm-card-more"
                  data-wm-ctl="ENTRY-CARD-MENU"
                  aria-label="更多操作"
                  onClick={(event) => openCardMenu(event, card)}
                >
                  <Icon name="more" size={16} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="wm-grid">
            {libs.map((template) => (
              <div className="wm-card-wrap" key={template.id}>
                <div className="wm-card" style={{ cursor: 'default' }}>
                  <div className="wm-thumb" aria-hidden="true" />
                  <span className="wm-card-b">
                    <h3>{template.name}</h3>
                    <p>
                      {template.historyOmitted ? '只包含最新保存的状态' : '包含完整保存历史'} ·{' '}
                      {(template.byteLength / 1024 / 1024).toFixed(1)} MB
                    </p>
                    <span className="wm-card-meta">
                      <span className="tag">全局模板</span>
                      <span className="tag">独立副本方式使用</span>
                    </span>
                    <span className="wm-card-actions">
                      <button
                        className="btn btn-secondary sm"
                        data-wm-ctl="ENTRY-LIB-ADD"
                        disabled={blocked}
                        title={blocked ? '添加到作品：当前不能写入这个项目' : undefined}
                        onClick={() => w.showDialog({ kind: 'template-add', template })}
                      >
                        添加到作品（创建独立副本）
                      </button>
                    </span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
