import { useMemo, useState } from 'react';
import type { PortfolioAssetMeta } from '@hairuibo/ipc-contracts';
import type { PortfolioCharacterView } from '@hairuibo/portfolio-production';
import { AppSelect } from '../shell/AppSelect';
import type { PortfolioViewProps } from './portfolio-view-props';
import { portfolioDisabled } from './portfolio-view-props';
import { selectedPortfolioScope } from './portfolio-ui-state';
import { PortfolioModal } from './portfolio-modal';
import { PortfolioAssetSelect, type PortfolioAssetSelectItem } from './portfolio-asset-select';

export interface FilteredCharacterAssetsResult {
  readonly visible: readonly PortfolioAssetSelectItem[];
  readonly hiddenViewCount: number;
  readonly recommendedIds: readonly string[];
}

function isTurnaroundMetaItem(meta: PortfolioAssetMeta | undefined): boolean {
  return meta?.isTurnaround === true || meta?.roleLabel === '四视图' || meta?.roleLabel === '三视图';
}

function toAssetSelectItem(
  asset: { readonly id: string; readonly label: string; readonly type?: string },
  meta: PortfolioAssetMeta | undefined,
): PortfolioAssetSelectItem {
  const badge = meta?.stateName
    ? meta.roleLabel
      ? `${meta.stateName} · ${meta.roleLabel}`
      : meta.stateName
    : meta?.roleLabel;
  return {
    id: asset.id,
    label: asset.label,
    ...(asset.type ? { type: asset.type } : {}),
    ...(badge ? { badge } : {}),
    ...(meta?.ownerName ? { subtitle: meta.ownerName } : {}),
  };
}

/**
 * Filters project assets down to the chosen character/state. Prefers turnaround sheets when
 * available and hides redundant directional crops behind an explicit expand toggle.
 */
export function filterCharacterEditorAssets({
  assets,
  assetMeta,
  characterName,
  stateName,
  selectedIds,
  showAllViews,
}: {
  readonly assets: readonly { readonly id: string; readonly label: string; readonly type?: string }[];
  readonly assetMeta: Readonly<Record<string, PortfolioAssetMeta | undefined>>;
  readonly characterName?: string;
  readonly stateName?: string;
  readonly selectedIds: readonly string[];
  readonly showAllViews: boolean;
}): FilteredCharacterAssetsResult {
  const normalizedChar = characterName?.trim() ?? '';
  const normalizedState = stateName?.trim() ?? '';
  const selectedSet = new Set(selectedIds);

  if (!normalizedChar && selectedSet.size === 0) {
    return { visible: [], hiddenViewCount: 0, recommendedIds: [] };
  }

  const charPool = normalizedChar
    ? assets.filter((asset) => {
        const meta = assetMeta[asset.id];
        const belongs =
          meta?.ownerName === normalizedChar &&
          meta.kind === 'CHARACTER' &&
          meta.roleLabel !== '旧版裁切图';
        return belongs || selectedSet.has(asset.id);
      })
    : assets.filter((asset) => selectedSet.has(asset.id));

  const stateMatched = normalizedState
    ? charPool.filter((asset) => {
        const meta = assetMeta[asset.id];
        return meta?.ownerName === normalizedChar && meta.stateName === normalizedState;
      })
    : [];

  const activePool =
    stateMatched.length > 0
      ? charPool.filter((asset) => {
          const meta = assetMeta[asset.id];
          return (
            (meta?.ownerName === normalizedChar && meta.stateName === normalizedState) ||
            selectedSet.has(asset.id)
          );
        })
      : charPool;

  const turnarounds = activePool.filter((asset) => isTurnaroundMetaItem(assetMeta[asset.id]));
  const others = activePool.filter((asset) => !isTurnaroundMetaItem(assetMeta[asset.id]));

  if (turnarounds.length > 0) {
    const visibleRaw = showAllViews
      ? [...turnarounds, ...others]
      : [...turnarounds, ...others.filter((asset) => selectedSet.has(asset.id))];
    const hiddenViewCount = showAllViews
      ? 0
      : others.filter((asset) => !selectedSet.has(asset.id)).length;
    return {
      visible: visibleRaw.map((asset) => toAssetSelectItem(asset, assetMeta[asset.id])),
      hiddenViewCount,
      recommendedIds: [turnarounds[0]!.id],
    };
  }

  return {
    visible: others.map((asset) => toAssetSelectItem(asset, assetMeta[asset.id])),
    hiddenViewCount: 0,
    recommendedIds: others[0] ? [others[0].id] : [],
  };
}

function filterScopedCategoryAssets(
  assets: readonly { readonly id: string; readonly label: string; readonly type?: string }[],
  assetMeta: Readonly<Record<string, PortfolioAssetMeta | undefined>>,
  targetKind: 'COSTUME' | 'PROP',
  selectedIds: readonly string[],
  characterName: string | undefined,
  otherCharacterNames: ReadonlySet<string>,
): readonly PortfolioAssetSelectItem[] {
  const normalizedChar = characterName?.trim() ?? '';
  const selectedSet = new Set(selectedIds);
  const matching = assets.filter((asset) => {
    if (selectedSet.has(asset.id)) return true;
    const meta = assetMeta[asset.id];
    if (meta?.kind !== targetKind) return false;
    if (meta.ownerName && meta.ownerName !== normalizedChar && otherCharacterNames.has(meta.ownerName)) {
      return false;
    }
    return true;
  });
  return matching.map((asset) => toAssetSelectItem(asset, assetMeta[asset.id]));
}

export function PortfolioCharacterEditor({
  state,
  store,
  existing,
  onClose,
}: PortfolioViewProps & {
  existing: PortfolioCharacterView | null;
  onClose: () => void;
}): React.ReactElement {
  const binding = existing?.binding;
  const [characterId, setCharacterId] = useState(binding?.characterId ?? '');
  const [role, setRole] = useState(binding?.role ?? '');
  const [usage, setUsage] = useState(binding?.usage ?? '');
  const [stateId, setStateId] = useState(binding?.stateId ?? '');
  const [assets, setAssets] = useState<string[]>(binding?.selectedAssetIds ?? []);
  const [costumes, setCostumes] = useState<string[]>(binding?.costumeAssetIds ?? []);
  const [props, setProps] = useState<string[]>(binding?.propAssetIds ?? []);
  const [relationships, setRelationships] = useState(binding?.relationshipNotes ?? '');
  const [showAllViews, setShowAllViews] = useState(false);
  const [applyToOtherSceneSegments, setApplyToOtherSceneSegments] = useState(false);

  const selection = selectedPortfolioScope(state);
  const characters = state.sources?.characters ?? [];
  const allAssets = state.sources?.assets ?? [];
  const assetMeta = state.sources?.assetMeta ?? {};

  const otherSceneSegments = useMemo(() => {
    if (existing || !selection || !characterId) return [];
    const prod = state.production?.state;
    if (!prod) return [];
    const alreadyBoundSegmentIds = new Set(
      prod.characterBindings
        .filter((b) => b.characterId === characterId && b.state !== 'ARCHIVED')
        .map((b) => b.segmentId),
    );
    return prod.segments
      .filter(
        (seg) =>
          seg.workId === selection.workId &&
          seg.actOrEpisodeId === selection.actOrEpisodeId &&
          seg.state === 'ACTIVE' &&
          seg.id !== selection.segmentId &&
          !alreadyBoundSegmentIds.has(seg.id),
      )
      .sort((a, b) => a.order - b.order);
  }, [existing, selection, characterId, state.production]);

  const currentCharacter = characters.find((item) => item.id === characterId);
  const characterName = currentCharacter?.label ?? existing?.snapshot?.name ?? '';
  const states = currentCharacter?.states ?? [];
  const stateName =
    states.find((item) => item.id === stateId)?.label ??
    (stateId === binding?.stateId ? (existing?.snapshot?.stateName ?? '') : '');

  const otherCharacterNames = useMemo(
    () =>
      new Set(
        characters
          .filter((item) => item.id !== characterId)
          .map((item) => item.label.trim())
          .filter(Boolean),
      ),
    [characters, characterId],
  );

  const filteredCharAssets = useMemo(
    () =>
      filterCharacterEditorAssets({
        assets: allAssets,
        assetMeta,
        characterName,
        stateName,
        selectedIds: assets,
        showAllViews,
      }),
    [allAssets, assetMeta, characterName, stateName, assets, showAllViews],
  );

  const costumeItems = useMemo(
    () =>
      existing
        ? filterScopedCategoryAssets(
            allAssets,
            assetMeta,
            'COSTUME',
            costumes,
            characterName,
            otherCharacterNames,
          )
        : [],
    [existing, allAssets, assetMeta, costumes, characterName, otherCharacterNames],
  );

  const propItems = useMemo(
    () =>
      existing
        ? filterScopedCategoryAssets(
            allAssets,
            assetMeta,
            'PROP',
            props,
            characterName,
            otherCharacterNames,
          )
        : [],
    [existing, allAssets, assetMeta, props, characterName, otherCharacterNames],
  );

  const handleCharacterChange = (nextId: string): void => {
    setCharacterId(nextId);
    setShowAllViews(false);
    const nextChar = characters.find((item) => item.id === nextId);
    if (!nextChar) {
      setStateId('');
      if (!existing) setAssets([]);
      return;
    }
    const preferredState =
      nextChar.states.find((st) => st.label === '默认状态' || st.label === '默认') ??
      nextChar.states[0];
    const nextStateId = preferredState?.id ?? '';
    const nextStateLabel = preferredState?.label ?? '';
    setStateId(nextStateId);
    if (!existing) {
      const nextFiltered = filterCharacterEditorAssets({
        assets: allAssets,
        assetMeta,
        characterName: nextChar.label,
        stateName: nextStateLabel,
        selectedIds: [],
        showAllViews: false,
      });
      setAssets([...nextFiltered.recommendedIds]);
    }
  };

  const handleStateChange = (nextStateId: string): void => {
    setStateId(nextStateId);
    if (!existing && currentCharacter) {
      const nextStateLabel = states.find((st) => st.id === nextStateId)?.label ?? '';
      const nextFiltered = filterCharacterEditorAssets({
        assets: allAssets,
        assetMeta,
        characterName: currentCharacter.label,
        stateName: nextStateLabel,
        selectedIds: [],
        showAllViews,
      });
      setAssets([...nextFiltered.recommendedIds]);
    }
  };

  const apply = async (): Promise<void> => {
    if (!selection || !characterId) return;
    const resolvedRole = role.trim() || '出场角色';
    const resolvedUsage = usage.trim() || '本段出场';
    const saved = binding
      ? await store.mutate({
          action: 'edit-character',
          ...selection,
          bindingId: binding.id,
          patch: {
            role: resolvedRole,
            usage: resolvedUsage,
            selectedAssetIds: assets,
            stateId: stateId || undefined,
            costumeAssetIds: costumes,
            propAssetIds: props,
            relationshipNotes: relationships.trim() || undefined,
          },
        })
      : await store.mutate({
          action: 'add-character',
          ...selection,
          characterId,
          options: {
            role: resolvedRole,
            usage: resolvedUsage,
            selectedAssetIds: assets,
            ...(stateId ? { stateId } : {}),
          },
        });
    if (!saved) return;
    if (!binding && applyToOtherSceneSegments && otherSceneSegments.length > 0) {
      const targetOptions = {
        role: resolvedRole,
        usage: resolvedUsage,
        selectedAssetIds: assets,
        ...(stateId ? { stateId } : {}),
      };
      for (const seg of otherSceneSegments) {
        const ok = await store.mutate({
          action: 'add-character',
          workId: selection.workId,
          actOrEpisodeId: selection.actOrEpisodeId,
          segmentId: seg.id,
          characterId,
          options: targetOptions,
        });
        if (!ok) break;
      }
      // Restore selection focus on the segment the author started from if needed.
    }
    onClose();
  };

  return (
    <PortfolioModal title={existing ? '管理角色关联' : '添加角色'} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void apply();
        }}
      >
        <div className="pf-field">
          <span className="pf-field-label">正式角色库</span>
          <AppSelect
            ariaLabel="正式角色库"
            dataOdId="pf-char-library-select"
            value={characterId}
            disabled={Boolean(existing)}
            maxMenuHeight={220}
            searchable={characters.length > 8}
            searchPlaceholder="搜索角色名称…"
            placeholder="请选择角色"
            options={[
              { value: '', label: '请选择角色' },
              ...characters.map((item) => ({ value: item.id, label: item.label })),
            ]}
            onChange={handleCharacterChange}
          />
        </div>
        <div className="pf-field">
          <span className="pf-field-label">角色状态</span>
          <AppSelect
            ariaLabel="角色状态"
            dataOdId="pf-char-state-select"
            value={stateId}
            disabled={!characterId}
            maxMenuHeight={200}
            placeholder={states.length > 0 ? '未选择状态' : '暂无状态（将使用默认形象）'}
            options={[
              { value: '', label: '未选择状态' },
              ...states.map((item) => ({ value: item.id, label: item.label })),
            ]}
            onChange={handleStateChange}
          />
        </div>
        <PortfolioAssetSelect
          state={state}
          store={store}
          dataOdId="pf-char-asset-select"
          label="角色相关资产"
          items={filteredCharAssets.visible}
          selected={assets}
          onChange={setAssets}
          maxHeight={160}
          emptyHint={
            !characterId
              ? '请先选择角色，系统将自动筛选该角色的四视图参考图'
              : '该角色当前状态暂无已绑定参考图（可直接添加角色）'
          }
          headerAction={
            (filteredCharAssets.hiddenViewCount > 0 || showAllViews) && (
              <button
                type="button"
                className="btn btn-ghost sm pf-asset-select-toggle"
                data-od-id="pf-char-toggle-all-views"
                onClick={() => setShowAllViews((cur) => !cur)}
              >
                {showAllViews ? '仅看四视图' : `展开其他视图 (+${filteredCharAssets.hiddenViewCount})`}
              </button>
            )
          }
        />
        {!existing && otherSceneSegments.length > 0 && (
          <label className="pf-field pf-field-inline" data-od-id="pf-char-sync-other-segments">
            <input
              type="checkbox"
              checked={applyToOtherSceneSegments}
              onChange={(event) => setApplyToOtherSceneSegments(event.target.checked)}
            />
            <span>
              同时绑定到本场其余 {otherSceneSegments.length} 个未包含该角色的分段
            </span>
          </label>
        )}
        {existing && (
          <details className="pf-char-advanced" data-od-id="pf-char-advanced">
            <summary>更多可选设置（角色定位、出场用途、服装道具与备注）</summary>
            <div className="pf-char-advanced-body">
              <label>
                角色定位
                <input
                  aria-label="角色定位"
                  placeholder="默认：出场角色"
                  value={role}
                  onChange={(event) => setRole(event.target.value)}
                />
              </label>
              <label>
                出场用途
                <input
                  aria-label="出场用途"
                  placeholder="默认：本段出场"
                  value={usage}
                  onChange={(event) => setUsage(event.target.value)}
                />
              </label>
              <PortfolioAssetSelect
                state={state}
                store={store}
                label="服装资产"
                items={costumeItems}
                selected={costumes}
                onChange={setCostumes}
                maxHeight={140}
                emptyHint="暂无可选服装资产"
              />
              <PortfolioAssetSelect
                state={state}
                store={store}
                label="物品资产"
                items={propItems}
                selected={props}
                onChange={setProps}
                maxHeight={140}
                emptyHint="暂无可选物品资产"
              />
              <label>
                出场关系
                <textarea
                  aria-label="出场关系"
                  value={relationships}
                  onChange={(event) => setRelationships(event.target.value)}
                />
              </label>
            </div>
          </details>
        )}
        <div className="foot">
          {binding && (
            <button
              type="button"
              className="btn btn-danger"
              style={{ marginRight: 'auto' }}
              disabled={portfolioDisabled(state)}
              onClick={() => {
                if (
                  selection &&
                  window.confirm('只移除此段角色关联并保留历史，角色库本体不受影响。确认移除？')
                )
                  void store
                    .mutate({ action: 'remove-character', ...selection, bindingId: binding.id })
                    .then((saved) => {
                      if (saved) onClose();
                    });
              }}
            >
              移除本段关联
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            aria-label="关闭对话框"
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={portfolioDisabled(state) || !characterId}
          >
            {existing ? '保存角色关联' : '添加角色'}
          </button>
        </div>
      </form>
    </PortfolioModal>
  );
}
