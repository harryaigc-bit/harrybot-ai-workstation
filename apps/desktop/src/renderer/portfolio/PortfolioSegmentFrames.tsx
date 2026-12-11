import { useEffect, useMemo, useState } from 'react';
import { portfolioSegmentAssetIds } from '@hairuibo/portfolio-domain';
import type { DuplicateChoice, DuplicateQuestion } from '../characters/use-state-assets';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { DuplicateDialog } from '../writing-desk/tabs/AssetsTab';
import { usePortfolioMedia } from './portfolio-media';
import { PortfolioModal } from './portfolio-modal';
import {
  buildSceneSegmentFramesMap,
  FRAME_ASPECT_PRESETS,
  loadWorkFrameAspect,
  resolveEffectiveFrameAspect,
  resolveWorkDefaultAspectRatio,
  saveWorkFrameAspect,
  shotFrameKey,
  type SegmentFrameRef,
  type SegmentFrameSlot,
  type WorkFrameAspectSetting,
} from './portfolio-segment-frames';
import type { PortfolioStore } from './portfolio-store';
import type { PortfolioViewProps } from './portfolio-view-props';
function PickerImageThumb({
  store,
  assetId,
  assetVersionId,
  label,
}: {
  store: PortfolioStore;
  assetId: string;
  assetVersionId?: string;
  label: string;
}): React.ReactElement {
  const media = usePortfolioMedia(store, assetId, assetVersionId);
  return (
    <div className="pf-frame-picker-thumb">
      {media.value?.mimeType.startsWith('image/') ? (
        <img src={media.value.url} alt={label} />
      ) : (
        <Icon name="image" size={18} />
      )}
    </div>
  );
}
function FramePreviewModal({
  store,
  slot,
  frame,
  disabled,
  onReplace,
  onClear,
  onClose,
}: {
  store: PortfolioStore;
  slot: SegmentFrameSlot;
  frame: SegmentFrameRef;
  disabled: boolean;
  onReplace: () => void;
  onClear: () => void;
  onClose: () => void;
}): React.ReactElement {
  const media = usePortfolioMedia(store, frame.assetId, frame.assetVersionId);
  const slotTitle = slot === 'first' ? '首帧画面预览' : '尾帧画面预览';
  return (
    <PortfolioModal wide title={`${slotTitle} · ${frame.label}`} onClose={onClose}>
      <div className="pf-frame-preview-dialog" data-od-id={`pf-frame-preview-${slot}`}>
        <div className="pf-frame-preview-stage">
          {media.value?.mimeType.startsWith('image/') ? (
            <img src={media.value.url} alt={frame.label} />
          ) : (
            <span className="muted">{media.missing ? '图片文件已移除' : '图片载入中…'}</span>
          )}
        </div>
        <div className="pf-frame-preview-foot">
          <span className="pf-frame-preview-name" title={frame.label}>
            {frame.label}
          </span>
          <div className="pf-frame-preview-actions">
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={disabled}
              onClick={onReplace}
            >
              更换
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={disabled}
              onClick={onClear}
            >
              清除
            </button>
            <button type="button" className="btn btn-primary sm" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>
      </div>
    </PortfolioModal>
  );
}
function FrameSlotCard({
  store,
  slot,
  frame,
  disabled,
  uploading,
  onPreview,
  onUpload,
  onPick,
  onClear,
}: {
  store: PortfolioStore;
  slot: SegmentFrameSlot;
  frame?: SegmentFrameRef;
  disabled: boolean;
  uploading: boolean;
  onPreview: () => void;
  onUpload: () => void;
  onPick: () => void;
  onClear: () => void;
}): React.ReactElement {
  const media = usePortfolioMedia(store, frame?.assetId, frame?.assetVersionId);
  const slotLabel = slot === 'first' ? '首帧' : '尾帧';
  const emptyLabel = slot === 'first' ? '暂未设置首帧' : '暂未设置尾帧';
  const hasImage = Boolean(media.value?.mimeType.startsWith('image/'));
  return (
    <div className="pf-frame-card" data-od-id={`pf-frame-slot-${slot}`}>
      <div className="pf-frame-stage-wrap">
        <div className={frame && hasImage ? 'pf-frame-stage' : 'pf-frame-stage is-empty'}>
          <span className="pf-frame-badge">{slotLabel}</span>
          {frame ? (
            <button
              type="button"
              className="pf-frame-stage-btn"
              data-od-id={`pf-frame-stage-${slot}`}
              aria-label={`查看${slotLabel}：${frame.label}`}
              title={`点击查看大图：${frame.label}`}
              onClick={onPreview}
            >
              {hasImage ? (
                <img src={media.value!.url} alt={frame.label} />
              ) : (
                <span className="pf-frame-stage-status">
                  {media.missing ? '图片文件已移除' : '图片载入中…'}
                </span>
              )}
            </button>
          ) : (
            <div className="pf-frame-empty-inner">
              <span className="pf-frame-empty-icon" aria-hidden="true">
                <Icon name="image" size={18} />
              </span>
              <span>{emptyLabel}</span>
            </div>
          )}
        </div>
      </div>
      <div className="pf-frame-foot">
        {frame ? (
          <>
            <span className="pf-frame-caption" title={frame.label}>
              {frame.label}
            </span>
            <div className="pf-frame-actions">
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id={`pf-frame-pick-${slot}`}
                disabled={disabled || uploading}
                onClick={onPick}
              >
                更换
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id={`pf-frame-clear-${slot}`}
                disabled={disabled || uploading}
                onClick={onClear}
              >
                清除
              </button>
            </div>
          </>
        ) : (
          <div className="pf-frame-actions is-full">
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id={`pf-frame-upload-${slot}`}
              disabled={disabled || uploading}
              onClick={onUpload}
            >
              {uploading ? '上传中…' : '上传图片'}
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id={`pf-frame-pick-${slot}`}
              disabled={disabled || uploading}
              onClick={onPick}
            >
              从素材选
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
export function PortfolioSegmentFrames({
  state,
  store,
  segmentId,
  shotId,
  disabled,
}: {
  state: PortfolioViewProps['state'];
  store: PortfolioViewProps['store'];
  segmentId: string;
  shotId?: string | null;
  disabled: boolean;
}): React.ReactElement {
  const feedback = useOptionalFeedback();
  const toast = (message: string): void => {
    feedback?.toast(message);
  };
  const projectId = state.project?.projectId ?? '';
  const workId = state.navigation?.workId ?? '';
  const divisionId = state.navigation?.actOrEpisodeId ?? '';
  const aspectScopeKey = workId || divisionId;
  const activeWorkKind =
    state.production?.state.works.find((w) => w.id === workId)?.kind ??
    (state.navigation?.platform === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE');
  const promptAspectRatio = useMemo(() => {
    const bindings = state.segmentView?.prompt.bindings ?? [];
    const preferred = bindings.find((b) => b.adopted) ?? bindings[0];
    const cfg = preferred?.configuration as Record<string, unknown> | null | undefined;
    return typeof cfg?.['aspectRatio'] === 'string' ? cfg['aspectRatio'] : undefined;
  }, [state.segmentView?.prompt.bindings]);
  const defaultRatio = useMemo(
    () => resolveWorkDefaultAspectRatio(activeWorkKind, promptAspectRatio),
    [activeWorkKind, promptAspectRatio],
  );
  const [aspectSetting, setAspectSetting] = useState<WorkFrameAspectSetting>(() =>
    loadWorkFrameAspect(projectId, aspectScopeKey, defaultRatio.label),
  );
  const framesMap = useMemo(
    () =>
      buildSceneSegmentFramesMap(
        state.production?.state,
        divisionId,
        state.sources?.assets,
        projectId,
      ),
    [state.production?.state, divisionId, state.sources?.assets, projectId],
  );
  const [pickerSlot, setPickerSlot] = useState<SegmentFrameSlot | null>(null);
  const [previewSlot, setPreviewSlot] = useState<SegmentFrameSlot | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [uploadingSlot, setUploadingSlot] = useState<SegmentFrameSlot | null>(null);
  const [duplicate, setDuplicate] = useState<{
    readonly question: DuplicateQuestion;
    readonly answer: (choice: DuplicateChoice | null) => void;
  } | null>(null);
  useEffect(() => {
    setAspectSetting(loadWorkFrameAspect(projectId, aspectScopeKey, defaultRatio.label));
  }, [projectId, aspectScopeKey, defaultRatio.label]);
  const effectiveAspect = useMemo(
    () => resolveEffectiveFrameAspect(aspectSetting, defaultRatio),
    [aspectSetting, defaultRatio],
  );
  const updateAspectSetting = (next: WorkFrameAspectSetting): void => {
    setAspectSetting(next);
    saveWorkFrameAspect(projectId, aspectScopeKey, next);
  };
  useEffect(() => {
    setPickerSlot(null);
    setPreviewSlot(null);
    setPickerQuery('');
  }, [segmentId, shotId]);
  const orderedSegments = useMemo(
    () =>
      (state.production?.state.segments ?? [])
        .filter((item) => item.actOrEpisodeId === divisionId && item.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order),
    [state.production?.state.segments, divisionId],
  );
  const segShots = useMemo(
    () =>
      (state.production?.state.shots ?? []).filter(
        (sh) => sh.segmentId === segmentId && sh.state === 'ACTIVE',
      ),
    [state.production?.state.shots, segmentId],
  );
  const currentSeg = orderedSegments.find((item) => item.id === segmentId);
  const isMultiSetupCoverage = currentSeg?.productionMode === 'COVERAGE' || segShots.length > 1;
  const activeKey = shotId ? shotFrameKey(segmentId, shotId) : segmentId;
  const currentIdx = orderedSegments.findIndex((item) => item.id === segmentId);
  const prevSegment = currentIdx > 0 ? orderedSegments[currentIdx - 1] : undefined;
  const prevSegFirstShot = prevSegment
    ? (state.production?.state.shots ?? [])
        .filter((sh) => sh.segmentId === prevSegment.id && sh.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order)[0]
    : undefined;
  const prevLastFrame = prevSegment
    ? framesMap[prevSegment.id]?.last ??
      (prevSegFirstShot ? framesMap[shotFrameKey(prevSegment.id, prevSegFirstShot.shotId)]?.last : undefined)
    : undefined;
  const pair =
    shotId && !isMultiSetupCoverage
      ? framesMap[activeKey] ?? framesMap[segmentId] ?? {}
      : framesMap[activeKey] ?? {};
  const canInheritPrev = Boolean(
    prevLastFrame &&
      (!pair.first ||
        pair.first.assetId !== prevLastFrame.assetId ||
        pair.first.assetVersionId !== prevLastFrame.assetVersionId),
  );
  const statusText =
    pair.first && pair.last
      ? '已设首尾帧'
      : pair.first
        ? '已设首帧'
        : pair.last
          ? '已设尾帧'
          : '待设置';
  const commitSlot = (slot: SegmentFrameSlot, ref: SegmentFrameRef | null): void => {
    if (!workId || !divisionId || !segmentId) return;
    void store
      .mutate({
        action: 'set-segment-frames',
        workId,
        actOrEpisodeId: divisionId,
        segmentId,
        ...(shotId ? { shotId } : {}),
        ...(slot === 'first'
          ? {
              firstFrameAssetId: ref?.assetId ?? null,
              firstFrameVersionId: ref?.assetVersionId ?? null,
            }
          : {
              lastFrameAssetId: ref?.assetId ?? null,
              lastFrameVersionId: ref?.assetVersionId ?? null,
            }),
      })
      .then((ok) => {
        if (!ok && store.getState().error) toast(store.getState().error!);
      });
  };
  const askDuplicate = (question: DuplicateQuestion): Promise<DuplicateChoice | null> =>
    new Promise((resolve) => setDuplicate({ question, answer: resolve }));
  const refreshSourcesBestEffort = async () => {
    const portfolioApi = (store as { api?: PortfolioStore['api'] }).api?.portfolio;
    if (!portfolioApi?.LOAD || typeof store.scope !== 'function') return null;
    try {
      const fresh = await portfolioApi.LOAD(store.scope());
      store.update({ sources: fresh.sources });
      return fresh.sources;
    } catch {
      return null;
    }
  };
  const handleUploadForSlot = async (slot: SegmentFrameSlot): Promise<void> => {
    if (!projectId || typeof window === 'undefined' || typeof window.hairuiboAPI?.importAsset !== 'function') {
      toast('当前环境暂不支持本地图片上传，请点击「从素材选」');
      return;
    }
    setUploadingSlot(slot);
    try {
      let result = await window.hairuiboAPI.importAsset({ projectId, accept: 'IMAGE' });
      if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
        const choice = await askDuplicate({
          originalName: result.originalName,
          existingAssetName: result.duplicateInfo.existingAssetName,
        });
        if (!choice) return;
        result = await window.hairuiboAPI.importAsset({
          projectId,
          stagingId: result.stagingId,
          duplicateDecision: choice,
        });
      }
      if (
        result.status !== 'IMPORTED' &&
        result.status !== 'REPLACED_DUPLICATE' &&
        result.status !== 'SKIPPED_DUPLICATE'
      ) {
        return;
      }
      const refreshedSources = await refreshSourcesBestEffort();
      const assetsPool = refreshedSources?.assets ?? state.sources?.assets ?? [];
      const matchedAsset = assetsPool.find((item) => item.id === result.assetId);
      const storedFile = 'storedFile' in result ? result.storedFile : undefined;
      const resolvedVersionId = storedFile?.versionId ?? matchedAsset?.versionIds.at(-1);
      const fallbackName =
        'originalName' in result && typeof result.originalName === 'string' && result.originalName
          ? result.originalName
          : '已上传图片';
      const label = matchedAsset?.label ?? fallbackName;
      commitSlot(slot, {
        assetId: result.assetId,
        ...(resolvedVersionId ? { assetVersionId: resolvedVersionId } : {}),
        label,
        updatedAt: new Date().toISOString(),
      });
      setPickerSlot(null);
      toast(`已设为当前段${slot === 'first' ? '首帧' : '尾帧'}`);
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setUploadingSlot(null);
    }
  };
  const imageAssets = useMemo(
    () => (state.sources?.assets ?? []).filter((item) => item.type === 'IMAGE'),
    [state.sources?.assets],
  );
  const linkedSegmentAssetIdSet = useMemo(() => {
    const ids = state.production ? portfolioSegmentAssetIds(state.production.state, segmentId) : [];
    return new Set(ids);
  }, [state.production, segmentId]);
  const { linkedImages, otherImages } = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    const assetMeta = state.sources?.assetMeta ?? {};
    const filtered = imageAssets.filter((asset) => {
      if (!q) return true;
      const meta = assetMeta[asset.id];
      const hay = [asset.label, meta?.ownerName, meta?.stateName, meta?.roleLabel]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    return {
      linkedImages: filtered.filter((asset) => linkedSegmentAssetIdSet.has(asset.id)),
      otherImages: filtered.filter((asset) => !linkedSegmentAssetIdSet.has(asset.id)),
    };
  }, [imageAssets, linkedSegmentAssetIdSet, pickerQuery, state.sources?.assetMeta]);
  const pickAssetForSlot = (slot: SegmentFrameSlot, assetId: string): void => {
    const asset = imageAssets.find((item) => item.id === assetId);
    if (!asset) return;
    const versionId = asset.versionIds.at(-1);
    commitSlot(slot, {
      assetId: asset.id,
      ...(versionId ? { assetVersionId: versionId } : {}),
      label: asset.label,
      updatedAt: new Date().toISOString(),
    });
    setPickerSlot(null);
    toast(`已设为当前段${slot === 'first' ? '首帧' : '尾帧'}`);
  };
  const previewFrame = previewSlot ? pair[previewSlot] : undefined;
  return (
    <section
      className="pf-frames-section"
      aria-label="首尾帧画面"
      data-od-id="pf-segment-frames"
      data-frame-orientation={effectiveAspect.orientation}
      data-frame-ratio-mode={effectiveAspect.mode}
      data-frame-ratio={effectiveAspect.label}
      style={
        {
          '--pf-frame-ar': effectiveAspect.cssRatio,
          '--pf-frame-ar-num': String(effectiveAspect.numeric),
        } as React.CSSProperties
      }
    >
      <div className="pf-frames-head">
        <div className="pf-frames-title-group">
          <span className="pf-frames-title">首尾帧画面</span>
          <span
            className={`pf-status-pill pf-frames-status${pair.first && pair.last ? ' is-accent' : ''}`}
          >
            {statusText}
          </span>
        </div>
        <div className="pf-frames-head-actions">
          <div
            className="pf-frame-ratio-toggle"
            role="group"
            aria-label="首尾帧画幅比例"
            data-od-id="pf-frame-aspect-toggle"
          >
            {FRAME_ASPECT_PRESETS.map((preset) => {
              const pressed = aspectSetting.preset === preset;
              const slug = preset.replace(':', '-');
              return (
                <button
                  key={preset}
                  type="button"
                  className="pf-frame-ratio-btn"
                  data-od-id={`pf-frame-aspect-${slug}`}
                  aria-pressed={pressed}
                  disabled={disabled}
                  title={preset === '21:9' ? '21:9 电影宽银幕' : '16:9 横屏'}
                  onClick={() => updateAspectSetting({ preset })}
                >
                  {preset}
                </button>
              );
            })}
          </div>
          {canInheritPrev && prevLastFrame && (
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="pf-frame-inherit-prev"
              disabled={disabled}
              onClick={() => {
                commitSlot('first', {
                  ...prevLastFrame,
                  updatedAt: new Date().toISOString(),
                });
                toast('已沿用上段尾帧作为首帧');
              }}
            >
              沿用上段尾帧
            </button>
          )}
          {(pair.first || pair.last) && (
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="pf-frame-swap"
              disabled={disabled}
              onClick={() => {
                if (!workId || !divisionId || !segmentId) return;
                void store.mutate({
                  action: 'set-segment-frames',
                  workId,
                  actOrEpisodeId: divisionId,
                  segmentId,
                  ...(shotId ? { shotId } : {}),
                  firstFrameAssetId: pair.last?.assetId ?? null,
                  firstFrameVersionId: pair.last?.assetVersionId ?? null,
                  lastFrameAssetId: pair.first?.assetId ?? null,
                  lastFrameVersionId: pair.first?.assetVersionId ?? null,
                });
              }}
            >
              互换
            </button>
          )}
        </div>
      </div>
      <div className="pf-frames-grid">
        <FrameSlotCard
          store={store}
          slot="first"
          {...(pair.first ? { frame: pair.first } : {})}
          disabled={disabled}
          uploading={uploadingSlot === 'first'}
          onPreview={() => setPreviewSlot('first')}
          onUpload={() => void handleUploadForSlot('first')}
          onPick={() => {
            setPickerQuery('');
            setPickerSlot('first');
          }}
          onClear={() => commitSlot('first', null)}
        />
        <FrameSlotCard
          store={store}
          slot="last"
          {...(pair.last ? { frame: pair.last } : {})}
          disabled={disabled}
          uploading={uploadingSlot === 'last'}
          onPreview={() => setPreviewSlot('last')}
          onUpload={() => void handleUploadForSlot('last')}
          onPick={() => {
            setPickerQuery('');
            setPickerSlot('last');
          }}
          onClear={() => commitSlot('last', null)}
        />
      </div>
      {pickerSlot && (
        <PortfolioModal
          wide
          title={pickerSlot === 'first' ? '选择首帧画面' : '选择尾帧画面'}
          onClose={() => setPickerSlot(null)}
        >
          <div
            className="pf-frame-picker-dialog"
            data-od-id="pf-frame-picker-modal"
            data-frame-orientation={effectiveAspect.orientation}
            data-frame-ratio-mode={effectiveAspect.mode}
            data-frame-ratio={effectiveAspect.label}
            style={
              {
                '--pf-frame-ar': effectiveAspect.cssRatio,
                '--pf-frame-ar-num': String(effectiveAspect.numeric),
              } as React.CSSProperties
            }
          >
            <div className="pf-frame-picker-bar">
              <input
                type="search"
                className="pf-frame-picker-search"
                aria-label="搜索项目图片"
                placeholder="搜索图片名称或关联角色/场景…"
                value={pickerQuery}
                onChange={(event) => setPickerQuery(event.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="pf-frame-picker-upload"
                disabled={disabled || uploadingSlot !== null}
                onClick={() => void handleUploadForSlot(pickerSlot)}
              >
                {uploadingSlot === pickerSlot ? '上传中…' : '上传本地图片'}
              </button>
            </div>
            {linkedImages.length === 0 && otherImages.length === 0 ? (
              <p className="muted pf-frame-picker-empty">
                {imageAssets.length === 0
                  ? '项目内暂无可用图片资产，请先点击「上传本地图片」。'
                  : '没有匹配搜索条件的相关图片。'}
              </p>
            ) : (
              <div className="pf-frame-picker-groups">
                {linkedImages.length > 0 && (
                  <div className="pf-frame-picker-group">
                    <span className="pf-frame-picker-group-title">
                      本段已关联素材（{linkedImages.length}）
                    </span>
                    <div className="pf-frame-picker-grid">
                      {linkedImages.map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          className="pf-frame-picker-card"
                          data-od-id={`pf-frame-pick-item-${asset.id}`}
                          onClick={() => pickAssetForSlot(pickerSlot, asset.id)}
                        >
                          <PickerImageThumb
                            store={store}
                            assetId={asset.id}
                            {...(asset.versionIds.at(-1)
                              ? { assetVersionId: asset.versionIds.at(-1)! }
                              : {})}
                            label={asset.label}
                          />
                          <span className="pf-frame-picker-label" title={asset.label}>
                            {asset.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {otherImages.length > 0 && (
                  <div className="pf-frame-picker-group">
                    <span className="pf-frame-picker-group-title">
                      全部项目图片（{otherImages.length}）
                    </span>
                    <div className="pf-frame-picker-grid">
                      {otherImages.map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          className="pf-frame-picker-card"
                          data-od-id={`pf-frame-pick-item-${asset.id}`}
                          onClick={() => pickAssetForSlot(pickerSlot, asset.id)}
                        >
                          <PickerImageThumb
                            store={store}
                            assetId={asset.id}
                            {...(asset.versionIds.at(-1)
                              ? { assetVersionId: asset.versionIds.at(-1)! }
                              : {})}
                            label={asset.label}
                          />
                          <span className="pf-frame-picker-label" title={asset.label}>
                            {asset.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className="foot">
              <button type="button" className="btn btn-secondary sm" onClick={() => setPickerSlot(null)}>
                取消
              </button>
            </div>
          </div>
        </PortfolioModal>
      )}
      {previewSlot && previewFrame && (
        <FramePreviewModal
          store={store}
          slot={previewSlot}
          frame={previewFrame}
          disabled={disabled}
          onReplace={() => {
            const targetSlot = previewSlot;
            setPreviewSlot(null);
            setPickerQuery('');
            setPickerSlot(targetSlot);
          }}
          onClear={() => {
            const targetSlot = previewSlot;
            commitSlot(targetSlot, null);
            setPreviewSlot(null);
          }}
          onClose={() => setPreviewSlot(null)}
        />
      )}
      {duplicate && (
        <DuplicateDialog
          question={duplicate.question}
          onAnswer={(choice) => {
            const answer = duplicate.answer;
            setDuplicate(null);
            answer(choice);
          }}
        />
      )}
    </section>
  );
}
