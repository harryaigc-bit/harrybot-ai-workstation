import { portfolioSegmentAssetIds } from '@hairuibo/portfolio-domain';
import { useEffect, useState } from 'react';
import type { SegmentShotBinding } from '@hairuibo/portfolio-domain';
import type { PortfolioViewProps } from './portfolio-view-props';
import { portfolioDisabled } from './portfolio-view-props';
import { selectedPortfolioScope } from './portfolio-ui-state';
export function PortfolioGenerationControls({
  state,
  store,
  shot: initialShot,
}: PortfolioViewProps & { shot: SegmentShotBinding }): React.ReactElement {
  const [profileId, setProfileId] = useState(''),
    [bindingId, setBindingId] = useState('');
  const profiles = state.models?.execution ?? [],
    selection = selectedPortfolioScope(state);
  const bindings = state.segmentView?.prompt.bindings ?? [];
  const binding = bindings.find((item) => item.binding.id === bindingId);
  const shot =
    state.segmentView?.shots.find((item) => item.shot.coreShotId === binding?.version?.shotId)
      ?.shot ?? initialShot;
  const assetIds =
    state.production && selection
      ? portfolioSegmentAssetIds(state.production.state, selection.segmentId)
      : [];
  const profile = profiles.find((item) => item.id === profileId);
  const target = state.models?.targets.find(
    (item) =>
      item.definition.id === profile?.targetModel &&
      item.definition.version === profile.modelVersion,
  );
  const currentShotBinding = state.segmentView?.shots.find(
    (item) => item.shot.shotId === shot.shotId,
  )?.promptBinding;
  useEffect(() => {
    setBindingId(currentShotBinding?.promptBindingId ?? '');
  }, [shot.shotId, currentShotBinding?.promptBindingId]);
  const disabled = portfolioDisabled(state);
  const origin =
    binding?.configuration ?? bindings.find((item) => item.configuration)?.configuration;
  const generation =
    state.production?.state.generationSegments.filter((item) => item.shotId === shot.shotId) ?? [];
  const compatible =
    profile?.available &&
    binding?.version?.shotId === shot.coreShotId &&
    binding?.configuration?.targetModel === profile.targetModel &&
    binding.configuration.modelVersion === profile.modelVersion;
  const compile = async (): Promise<void> => {
    if (!selection || !target || !origin || !profile) return;
    const config = {
      ...origin,
      targetModel: target.definition.id,
      modelVersion: target.definition.version,
      outputMode: target.definition.supportedOutputModes.some(
        (item) => item.id === origin.outputMode,
      )
        ? origin.outputMode
        : (target.definition.defaultOutputMode ??
          target.definition.supportedOutputModes[0]?.id ??
          ''),
    };
    const before = new Set(bindings.map((item) => item.binding.id));
    if (
      await store.mutate({
        action: 'compile-prompt',
        ...selection,
        shotId: shot.shotId,
        configuration: config,
        modelProfileId: profile.id,
        adopt: false,
      })
    ) {
      const added = store
        .getState()
        .segmentView?.prompt.bindings.find((item) => !before.has(item.binding.id));
      if (added) setBindingId(added.binding.id);
    }
  };
  return (
    <div className="pf-generation-controls">
      <label>
        生成目标配置
        <select
          aria-label="生成目标配置"
          value={profileId}
          onChange={(event) => setProfileId(event.target.value)}
        >
          <option value="">
            {profiles.some((item) => item.available) ? '选择视频模型' : '暂无可用视频模型'}
          </option>
          {profiles.map((item) => (
            <option key={item.id} value={item.id} disabled={!item.available}>
              {item.label}
              {item.available ? '' : ' · 能力不可用'}
            </option>
          ))}
        </select>
      </label>
      <button
        disabled={
          disabled ||
          !shot.coreShotId ||
          !target?.compileAvailable ||
          !origin ||
          !profile?.available
        }
        onClick={() => void compile()}
      >
        更新提示词
      </button>
      <label>
        提示词版本
        <select
          aria-label="提示词版本"
          value={bindingId}
          onChange={(event) => setBindingId(event.target.value)}
        >
          <option value="">请选择绑定</option>
          {bindings.map((item) => (
            <option key={item.binding.id} value={item.binding.id}>
              V{item.version?.version ?? '?'} · {item.configuration?.targetModel}
              {item.stale ? ' · 已过期' : ''}
            </option>
          ))}
        </select>
      </label>
      <button
        disabled={disabled || !selection || !binding || binding.sourceGap || binding.stale}
        onClick={() => {
          if (!selection || !binding) return;
          if (
            currentShotBinding &&
            currentShotBinding.promptBindingId !== bindingId &&
            !window.confirm('保留历史并替换本镜头采用的 Prompt 绑定？')
          )
            return;
          void store.mutate({
            action: 'bind-shot-prompt',
            ...selection,
            shotId: shot.shotId,
            promptBindingId: bindingId,
            confirmReplace: Boolean(currentShotBinding),
          });
        }}
      >
        使用此版本
      </button>
      <button
        disabled={disabled || !selection || !compatible || binding.stale || binding.sourceGap}
        onClick={() => {
          if (selection && profile)
            void store.mutate({
              action: 'create-generation',
              ...selection,
              shotId: shot.shotId,
              promptBindingId: bindingId,
              modelProfileId: profile.id,
              assetIds,
            });
        }}
      >
        准备生成
      </button>
      {generation.map((item) => {
        const scoped = selection
          ? { ...selection, shotId: shot.shotId, generationSegmentId: item.generationSegmentId }
          : null;
        const packages =
          state.segmentView?.packages.filter(
            (pkg) => pkg.binding.generationSegmentId === item.generationSegmentId,
          ) ?? [];
        return (
          <div className="pf-generation-row" key={item.generationSegmentId}>
            <strong>
              生成段 {item.order + 1} · {item.durationSeconds.toFixed(1)}秒
            </strong>
            <p>
              {item.targetModel} · {item.status} · 能力上限 {item.capabilityLimitSeconds}秒
            </p>
            <small>
              {item.capabilityVersion} · {item.capabilitySource}
            </small>
            <button
              disabled={
                disabled ||
                !scoped ||
                !profile?.available ||
                profile.targetModel !== item.targetModel ||
                profile.modelVersion !== item.modelVersion ||
                item.status !== 'READY'
              }
              onClick={() => {
                if (scoped && profile)
                  void store.mutate({
                    action: 'create-package',
                    ...scoped,
                    modelProfileId: profile.id,
                  });
              }}
            >
              验证生成配置
            </button>
            {packages.map((pkg) => (
              <div key={pkg.binding.id}>
                <small>
                  {pkg.adopted ? '已使用此配置' : '执行包历史'} · {pkg.binding.status}{' '}
                  {pkg.sourceGap ? 'GAP' : ''}
                </small>
                <button
                  disabled={
                    disabled ||
                    !scoped ||
                    pkg.adopted ||
                    pkg.sourceGap ||
                    pkg.binding.status !== 'PREPARED'
                  }
                  onClick={() => {
                    if (
                      scoped &&
                      (!item.adoptedPackageBindingId ||
                        window.confirm('保留历史并采用这个执行包？'))
                    )
                      void store.mutate({
                        action: 'adopt-package',
                        ...scoped,
                        packageBindingId: pkg.binding.id,
                        confirmReplace: Boolean(item.adoptedPackageBindingId),
                      });
                  }}
                >
                  使用此配置
                </button>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
