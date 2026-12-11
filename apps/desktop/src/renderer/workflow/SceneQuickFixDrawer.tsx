import { usePortfolioVideoEngine } from '../portfolio/portfolio-video-engine';
import { useEffect, useState } from 'react';
import type { AssetInfoResponse, VideoPreparationScene } from '@hairuibo/ipc-contracts';
import { portfolioSegmentAssetIds } from '@hairuibo/portfolio-domain';
import { readWorkPackPart } from '../../shared/work-pack';
import { requestAssistantCompose } from '../codex/assistant-compose';
import { generateScenePromptsInBatches } from '../portfolio/portfolio-scene-batch-prompts';
import { PortfolioStore } from '../portfolio/portfolio-store';
import { planSceneSegmentsWithAi } from '../prompt-workspace/scene-auto-segment';
import { Icon } from '../shell/Icon';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { emitStructureChanged } from '../shell/structure-events';

export type QuickFixTarget =
  | { readonly mode: 'assets'; readonly scene: VideoPreparationScene }
  | { readonly mode: 'split-prompt'; readonly scene: VideoPreparationScene };

export interface SceneQuickFixDrawerProps {
  readonly projectId: string;
  readonly sessionId: string;
  readonly workId: string;
  readonly workTitle: string;
  readonly platform: 'MOVIE' | 'SHORT_DRAMA';
  readonly readOnly: boolean;
  readonly target: QuickFixTarget;
  readonly onClose: () => void;
  readonly onUpdated: () => void;
}

const CAP_CHOICES = [5, 10, 15, 30] as const;

export function SceneQuickFixDrawer({
  projectId,
  sessionId,
  workId,
  workTitle,
  platform,
  readOnly,
  target,
  onClose,
  onUpdated,
}: SceneQuickFixDrawerProps): React.ReactElement {
  const { toast } = useFeedback();
  const [maxShotSec, setMaxShotSec] = useState<number>(15);
  const [engine, setEngine] = usePortfolioVideoEngine(projectId);
  const [busyText, setBusyText] = useState<string | null>(null);
  const [sharedAssets, setSharedAssets] = useState<readonly AssetInfoResponse[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (target.mode !== 'assets') return;
    const part = readWorkPackPart(workTitle);
    const api = window.hairuiboAPI.seriesBible;
    if (!part || !api) {
      setSharedAssets([]);
      return;
    }
    let cancelled = false;
    void Promise.all([
      api.GET({ projectId, platform, seriesName: part.name }),
      window.hairuiboAPI.listAssets({ projectId }),
    ])
      .then(([bibleRes, assetsRes]) => {
        if (cancelled) return;
        const sharedSet = new Set(bibleRes.record.sharedAssetIds);
        setSharedAssets(assetsRes.assets.filter((a) => sharedSet.has(a.assetId)));
      })
      .catch(() => {
        if (!cancelled) setSharedAssets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [target.mode, projectId, platform, workTitle]);

  const missingGaps = Array.from(new Set(target.scene.segments.flatMap((s) => s.materialGaps)));
  const missingLocationName =
    target.scene.location && !target.scene.location.assetSaved ? target.scene.location.name : null;

  const bindAssetToFirstSegment = async (assetId: string): Promise<boolean> => {
    const divisionId = target.scene.divisionId;
    const firstSeg = target.scene.segments[0];
    if (!divisionId || !firstSeg) return false;
    const loaded = await window.hairuiboAPI.portfolio.LOAD({
      projectId,
      sessionId,
      requestId: crypto.randomUUID(),
      revision: 0,
    });
    if (!loaded.production) return false;
    const currentIds = portfolioSegmentAssetIds(loaded.production.state, firstSeg.id);
    const nextIds = Array.from(new Set([...currentIds, assetId]));
    await window.hairuiboAPI.portfolio.MUTATE({
      projectId,
      sessionId,
      requestId: crypto.randomUUID(),
      revision: loaded.production.revision,
      command: {
        action: 'set-segment-assets',
        workId,
        actOrEpisodeId: divisionId,
        segmentId: firstSeg.id,
        assetIds: nextIds,
      },
    });
    return true;
  };

  const handleImportImage = async (): Promise<void> => {
    if (readOnly) return;
    setBusyText('正在导入本地参考图…');
    try {
      let imported = await window.hairuiboAPI.importAsset({ projectId, accept: 'IMAGE' });
      if (imported.status === 'DUPLICATE_DECISION_REQUIRED') {
        imported = await window.hairuiboAPI.importAsset({
          projectId,
          stagingId: imported.stagingId,
          duplicateDecision: 'KEEP_BOTH',
        });
      }
      if (imported.status === 'IMPORTED') {
        const bound = await bindAssetToFirstSegment(imported.assetId);
        if (bound) {
          emitStructureChanged({ scope: 'work', source: 'portfolio', projectId });
          onUpdated();
          toast(`已导入并绑定图片：${imported.name}`);
        } else {
          toast(`已导入项目图片库：${imported.name}`);
        }
      }
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusyText(null);
    }
  };

  const handleBindSharedAsset = async (assetId: string, name: string): Promise<void> => {
    if (readOnly) return;
    if (!target.scene.divisionId || !target.scene.segments[0]) {
      toast('请先完成本场拆镜分段后再绑定系列共享资产');
      return;
    }
    setBusyText(`正在绑定系列共享资产「${name}」…`);
    try {
      const bound = await bindAssetToFirstSegment(assetId);
      if (bound) {
        onUpdated();
        toast(`已绑定系列共享资产：${name}`);
      }
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusyText(null);
    }
  };

  const handleAiGenerateImage = (): void => {
    const items = [...(missingLocationName ? [missingLocationName] : []), ...missingGaps];
    requestAssistantCompose({
      projectId,
      text: `请为作品《${workTitle}》场次「${target.scene.title}」补齐缺失的场景/道具参考图：${
        items.length > 0 ? items.join('、') : target.scene.title
      }。生成后请绑定到对应条目。`,
      autoSend: false,
    });
    toast('已将补图指令写入随行 AI 助手');
  };

  const handleAutoSplitAndPrompt = async (): Promise<void> => {
    if (readOnly) return;
    const divisionId = target.scene.divisionId;
    if (!divisionId) {
      toast('本场尚未关联作品集单元，请先在写作台同步分场结构');
      return;
    }
    setBusyText('正在自动拆镜并生成分镜提示词…');
    try {
      const divisionKind = target.scene.divisionKind ?? 'SCENE';
      if (target.scene.segments.length === 0) {
        const splitRes = await planSceneSegmentsWithAi({
          projectId,
          sessionId,
          storyId: workId,
          divisionId,
          divisionKind,
          maxSegmentSeconds: maxShotSec,
          videoEngine: engine,
        });
        if (splitRes.skippedReason && splitRes.segmentCount === 0) {
          toast(splitRes.skippedReason);
          return;
        }
      }
      const loaded = await window.hairuiboAPI.portfolio.LOAD({
        projectId,
        sessionId,
        requestId: crypto.randomUUID(),
        revision: 0,
      });
      const production = loaded.production;
      if (production) {
        await window.hairuiboAPI.portfolio.MUTATE({
          projectId,
          sessionId,
          requestId: crypto.randomUUID(),
          revision: production.revision,
          command: {
            action: 'sync-scene-assets',
            workId,
            actOrEpisodeId: divisionId,
          },
        });
      }
      const tempStore = new PortfolioStore(window.hairuiboAPI, null);
      await tempStore.init();
      const batchRes = await generateScenePromptsInBatches({
        projectId,
        sessionId,
        store: tempStore,
        workId,
        divisionId,
        divisionKind,
        divisionTitle: target.scene.title,
        workKind: platform,
      });
      toast(`已完成拆镜与出词（成功 ${batchRes.completed}/${batchRes.total} 段）`);
      onUpdated();
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusyText(null);
    }
  };

  const estimatedSec = target.scene.segments.reduce((s, item) => s + item.durationSeconds, 0);

  return (
    <>
      <div className="wf-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        className="wf-quickfix-drawer"
        role="dialog"
        aria-label={target.mode === 'assets' ? '场景与道具缺项快修' : '原地拆镜与提示词生成'}
      >
        <div className="wf-assistant-dock-bar">
          <div className="wf-side-dock-title">
            <span className="wf-assistant-dock-title">
              {target.mode === 'assets' ? '🖼 缺项资产快修' : '⚡ 原地拆镜出词'}
            </span>
          </div>
          <button
            type="button"
            className="wf-assistant-dock-toggle"
            aria-label="关闭抽屉"
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        <div className="wf-quickfix-body">
          <div className="wf-quickfix-card">
            <div className="wf-quickfix-title">{target.scene.title}</div>
            <div className="wf-quickfix-sub">
              {target.scene.script === 'saved' ? '剧本正文已就绪' : '剧本尚未保存'} ·{' '}
              {target.scene.segments.length > 0
                ? `${target.scene.segments.length} 镜 · 约 ${Math.round(estimatedSec)}s`
                : '尚未拆镜分段'}
            </div>
          </div>

          {target.mode === 'assets' ? (
            <>
              <div className="wf-quickfix-card">
                <div className="wf-quickfix-title">缺失资产清单</div>
                {missingLocationName && (
                  <div className="wf-quickfix-sub">
                    • 场景地点「{missingLocationName}」缺少主视觉参考图
                  </div>
                )}
                {missingGaps.map((gap) => (
                  <div key={gap} className="wf-quickfix-sub">
                    • {gap}
                  </div>
                ))}
                {!missingLocationName && missingGaps.length === 0 && (
                  <div className="wf-quickfix-sub">
                    当前场次主要参考图已齐备，可补充额外参考图。
                  </div>
                )}
                <div className="wf-quickfix-actions">
                  <button
                    type="button"
                    className="wf-deck-btn is-primary"
                    disabled={readOnly || Boolean(busyText)}
                    onClick={() => void handleImportImage()}
                  >
                    从磁盘导入图片
                  </button>
                  <button type="button" className="wf-deck-btn" onClick={handleAiGenerateImage}>
                    一键发给 AI 助手生图
                  </button>
                </div>
              </div>

              <div className="wf-quickfix-card">
                <div className="wf-quickfix-title">选用系列共享池资产</div>
                {sharedAssets.length === 0 ? (
                  <div className="wf-quickfix-sub">
                    暂无系列共享池资产（可在写作台「系列总纲台 → 共享资产池」添加）。
                  </div>
                ) : (
                  <div className="wf-quickfix-actions">
                    {sharedAssets.map((asset) => (
                      <button
                        key={asset.assetId}
                        type="button"
                        className="wf-deck-btn"
                        disabled={readOnly || Boolean(busyText)}
                        onClick={() => void handleBindSharedAsset(asset.assetId, asset.name)}
                      >
                        + {asset.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="wf-quickfix-card">
              <div className="wf-quickfix-title">单镜时长上限（默认 15s）</div>
              <div className="wf-sbx-filter-pills">
                <select aria-label="视频生成引擎" value={engine}
                  onChange={(event) => setEngine(event.target.value === 'TELA' ? 'TELA' : 'COMFYUI')}>
                  <option value="COMFYUI">ComfyUI</option>
                  <option value="TELA">Tela</option>
                </select>
                {CAP_CHOICES.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`wf-sbx-pill${maxShotSec === sec ? ' is-active' : ''}`}
                    onClick={() => setMaxShotSec(sec)}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
              <div className="wf-quickfix-sub">
                将原地完成智能拆镜（若未拆镜）、自动匹配出场角色与参考图，并批量生成采用提示词。
              </div>
              <button
                type="button"
                className="wf-deck-btn is-primary"
                disabled={readOnly || Boolean(busyText)}
                onClick={() => void handleAutoSplitAndPrompt()}
              >
                {busyText ?? '⚡ 立即自动拆镜并生成提示词'}
              </button>
            </div>
          )}

          {busyText && <div className="wf-quickfix-sub">{busyText}</div>}
        </div>
      </aside>
    </>
  );
}
