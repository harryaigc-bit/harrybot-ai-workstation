import { useState } from 'react';
import type { SegmentShotBinding } from '@hairuibo/portfolio-domain';
import type { PortfolioViewProps } from './portfolio-view-props';
import { portfolioDisabled } from './portfolio-view-props';
import { selectedPortfolioScope } from './portfolio-ui-state';
import { PortfolioShotEditor } from './portfolio-shot-editor';
import { PortfolioGenerationControls } from './portfolio-generation-controls';
export function PortfolioShotPanel({ state, store }: PortfolioViewProps): React.ReactElement {
  const [selectedId, setSelectedId] = useState(''),
    [editing, setEditing] = useState<{ shot: SegmentShotBinding | null } | null>(null);
  const shots = state.segmentView?.shots ?? [],
    selection = selectedPortfolioScope(state);
  const selected = shots.find((item) => item.shot.shotId === selectedId) ?? shots[0];
  const disabled = portfolioDisabled(state);
  const move = async (id: string, direction: number): Promise<void> => {
    if (!selection) return;
    const ids = shots.map((item) => item.shot.shotId),
      index = ids.indexOf(id),
      next = index + direction;
    if (next < 0 || next >= ids.length) return;
    const currentId = ids[index],
      nextId = ids[next];
    if (!currentId || !nextId) return;
    [ids[index], ids[next]] = [nextId, currentId];
    await store.mutate({ action: 'reorder-shots', ...selection, shotIds: ids });
  };
  return (
    <section className="pf-panel" data-panel="SHOT">
      <div className="pf-panel-head">
        <h4>镜头资产</h4>
        {shots.length > 0 && <span className="pf-panel-count">{shots.length}</span>}
      </div>
      <div className="pf-panel-actions">
        <button
          className="pf-primary-btn"
          disabled={disabled || !selection}
          onClick={() => setEditing({ shot: null })}
        >
          ＋ 添加镜头
        </button>
        <button
          disabled={disabled || !selection}
          onClick={() => {
            if (selection) void store.mutate({ action: 'import-director', ...selection });
          }}
        >
          载入已接受的导演镜头
        </button>
      </div>
      {!shots.length && (
        <p className="pf-empty-hint">尚无镜头。先在提示词页接受导演结果，或添加人工镜头。</p>
      )}
      <ol className="pf-shot-list">
        {shots.map((item, index) => (
          <li key={item.shot.shotId}>
            <button
              aria-pressed={selected?.shot.shotId === item.shot.shotId}
              onClick={() => setSelectedId(item.shot.shotId)}
            >
              {index + 1}. {item.shot.label}
            </button>
            <small>
              {item.shot.manualConfirmed ? '人工确认' : '未人工确认'} ·{' '}
              {item.promptBinding ? 'Prompt 已关联' : 'Prompt 未关联'} ·{' '}
              {item.generationSegmentCount} 个生成段 · {item.shot.linkedAssetIds.length} 项资产
            </small>
            <div>
              <button
                disabled={disabled || index === 0}
                aria-label={`上移镜头${index + 1}`}
                onClick={() => void move(item.shot.shotId, -1)}
              >
                ↑
              </button>
              <button
                disabled={disabled || index === shots.length - 1}
                aria-label={`下移镜头${index + 1}`}
                onClick={() => void move(item.shot.shotId, 1)}
              >
                ↓
              </button>
              <button disabled={disabled} onClick={() => setEditing({ shot: item.shot })}>
                管理资产
              </button>
              <button
                disabled={disabled || !selection}
                onClick={() => {
                  if (selection && window.confirm('归档本镜头并保留来源和生产历史？'))
                    void store.mutate({
                      action: 'archive-shot',
                      ...selection,
                      shotId: item.shot.shotId,
                      confirmArchive: true,
                    });
                }}
              >
                删除
              </button>
            </div>
          </li>
        ))}
      </ol>
      {selected && (
        <PortfolioGenerationControls
          key={selected.shot.shotId}
          state={state}
          store={store}
          shot={selected.shot}
        />
      )}
      {editing && (
        <PortfolioShotEditor
          state={state}
          store={store}
          shot={editing.shot}
          onClose={() => setEditing(null)}
        />
      )}
      <details className="pf-archived-shots">
        <summary>已归档镜头</summary>
        {state.production?.state.shots
          .filter((item) => item.segmentId === selection?.segmentId && item.state === 'ARCHIVED')
          .map((item) => (
            <div key={item.shotId}>
              {item.label}
              <button
                disabled={disabled || !selection}
                onClick={() => {
                  if (selection)
                    void store.mutate({
                      action: 'restore-shot',
                      ...selection,
                      shotId: item.shotId,
                    });
                }}
              >
                恢复镜头
              </button>
            </div>
          ))}
      </details>
    </section>
  );
}
