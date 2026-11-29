import { useMemo, useState } from 'react';
import type { PortfolioCharacterView } from '@hairuibo/portfolio-production';
import { PortfolioPortrait } from './portfolio-media';
import { PortfolioCharacterEditor } from './portfolio-character-editor';
import { selectedPortfolioScope } from './portfolio-ui-state';
import type { PortfolioViewProps } from './portfolio-view-props';
import { portfolioDisabled } from './portfolio-view-props';
import { lookColor } from '../shell/look-color';

export function PortfolioCharacterPanel({ state, store }: PortfolioViewProps): React.ReactElement {
  const [editing, setEditing] = useState<{ existing: PortfolioCharacterView | null } | null>(null);
  const scope = selectedPortfolioScope(state);
  const characters = state.segmentView?.characters ?? [];
  const assetMetaMap = state.sources?.assetMeta ?? {};

  const groupedCharacters = useMemo(() => {
    const map = new Map<
      string,
      {
        primary: PortfolioCharacterView;
        stateNames: string[];
        assetIds: Set<string>;
      }
    >();
    for (const item of characters) {
      const charId = item.binding.characterId;
      const stateName = item.snapshot?.stateName?.trim() || '默认形象';
      const existing = map.get(charId);
      if (!existing) {
        map.set(charId, {
          primary: item,
          stateNames: [stateName],
          assetIds: new Set(item.binding.selectedAssetIds),
        });
      } else {
        if (!existing.stateNames.includes(stateName)) {
          existing.stateNames.push(stateName);
        }
        for (const id of item.binding.selectedAssetIds) existing.assetIds.add(id);
      }
    }
    return [...map.values()];
  }, [characters]);

  return (
    <section className="pf-panel" data-panel="CHARACTER">
      <div className="pf-panel-head">
        <div className="pf-panel-head-title">
          <h4>角色资产</h4>
          {groupedCharacters.length > 0 && (
            <span className="pf-panel-count">{groupedCharacters.length}</span>
          )}
        </div>
        {scope && (
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="pf-sync-segment-characters"
            disabled={portfolioDisabled(state)}
            title="按本场各段提示词动作文本、分场人物与关联状态同步本场全部分段的角色与素材"
            onClick={() =>
              void store.mutate({
                action: 'sync-scene-assets',
                workId: scope.workId,
                actOrEpisodeId: scope.actOrEpisodeId,
              })
            }
          >
            同步本场角色
          </button>
        )}
      </div>
      <div className={`pf-character-grid${groupedCharacters.length === 0 ? ' is-empty' : ''}`}>
        {groupedCharacters.map(({ primary: item, stateNames, assetIds }) => {
          const hasTurnaround = [...assetIds].some((id) => {
            const meta = assetMetaMap[id];
            return meta?.isTurnaround === true || meta?.roleLabel === '四视图' || meta?.roleLabel === '三视图';
          });
          const lookLabel = stateNames.join(' → ');
          return (
            <article
              className={`pf-character-card${item.updateAvailable ? ' needs-update' : ''}`}
              key={item.binding.characterId}
            >
              {item.updateAvailable && (
                <span className="pf-character-badge" title="角色库有更新，作品未自动同步">
                  需更新
                </span>
              )}
              <PortfolioPortrait
                store={store}
                assetId={item.snapshot?.portraitAssetId}
                assetVersionId={item.snapshot?.portraitAssetVersionId}
              />
              <strong>{item.snapshot?.name ?? '角色快照缺失'}</strong>
              {item.binding.stateId && item.snapshot?.stateName ? (
                <span className="pf-character-look" title="本段采用的形象">
                  <i style={{ background: lookColor(item.binding.stateId) }} />
                  {lookLabel}
                </span>
              ) : (
                <span className="pf-character-look is-default" title="本段采用的形象">
                  <i style={{ background: lookColor(null) }} />
                  {lookLabel}
                </span>
              )}
              <span className="pf-identity">{item.snapshot?.identity || '身份未填写'}</span>
              <span
                className={`pf-character-sheet-status${hasTurnaround ? ' is-ready' : ' is-missing'}`}
                title="四视图请在「素材」页查看或管理"
              >
                {hasTurnaround ? '✓ 四视图已就绪' : '待补四视图'}
              </span>
              <button
                disabled={portfolioDisabled(state)}
                onClick={() => setEditing({ existing: item })}
              >
                管理角色关联
              </button>
              {item.sourceGap && <small>来源缺失 GAP，作品快照保留</small>}
              {item.updateAvailable && (
                <button
                  className="pf-character-sync"
                  disabled={portfolioDisabled(state) || item.sourceGap}
                  onClick={() =>
                    void store.mutate({
                      action: 'sync-character',
                      workId: item.binding.workId,
                      characterId: item.binding.characterId,
                    })
                  }
                >
                  一键同步
                </button>
              )}
            </article>
          );
        })}
        <button
          className="pf-character-card pf-character-add"
          disabled={portfolioDisabled(state)}
          onClick={() => setEditing({ existing: null })}
        >
          ＋<span>请添加角色</span>
        </button>
      </div>
      {editing && (
        <PortfolioCharacterEditor
          state={state}
          store={store}
          existing={editing.existing}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
