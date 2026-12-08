import { useState } from 'react';
import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import type { PortfolioAssetMeta, SceneDpLockDto } from '@hairuibo/ipc-contracts';
import type { PortfolioCharacterView } from '@hairuibo/portfolio-production';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import { Icon } from '../../shell/Icon';
import { PortfolioPortrait } from '../portfolio-media';
import type { PortfolioViewProps } from '../portfolio-view-props';
import { durationLabel } from '../portfolio-view-props';
import type { VideoPreview } from '../portfolio-video-preview';
import { MODEL_PRESET_LABELS } from './studio-types';
type InspectorTab = 'visual' | 'cast' | 'audio';
export interface ShotInspectorProps {
  readonly store: PortfolioViewProps['store'];
  readonly selectedSegment: PortfolioSegment | null;
  readonly dpLock: SceneDpLockDto | null;
  readonly boundCharactersForShot: readonly PortfolioCharacterView[];
  readonly boundAssetsForShot: readonly {
    readonly id: string;
    readonly asset: { readonly id: string; readonly label: string } | undefined;
    readonly meta: PortfolioAssetMeta | undefined;
  }[];
  readonly matchedVoiceSeedCharacters: readonly string[];
  readonly promptDraft: string;
  readonly setPromptDraft: (text: string) => void;
  readonly promptDirty: boolean;
  readonly setPromptDirty: (dirty: boolean) => void;
  readonly promptSaving: boolean;
  readonly includeVoiceSeeds: boolean;
  readonly setIncludeVoiceSeeds: (v: boolean) => void;
  readonly readOnly: boolean;
  readonly videoPreset: VideoPreview['preset'];
  readonly comfyConnection: ComfyConnectionView | null;
  readonly shootingStage: string | null;
  readonly workId: string;
  readonly divisionId: string;
  readonly onOpenDurationModal: () => void;
  readonly onEditCharacter: (charView: PortfolioCharacterView) => void;
  readonly onOpenMaterialsModal: () => void;
  readonly onSavePrompt: () => Promise<void>;
  readonly onRegeneratePrompt: () => Promise<void>;
  readonly onShootTake: (segment: PortfolioSegment) => Promise<boolean>;
}
export function ShotInspector(props: ShotInspectorProps): React.ReactElement {
  const {
    store,
    selectedSegment,
    dpLock,
    boundCharactersForShot,
    boundAssetsForShot,
    matchedVoiceSeedCharacters,
    promptDraft,
    setPromptDraft,
    promptDirty,
    setPromptDirty,
    promptSaving,
    includeVoiceSeeds,
    setIncludeVoiceSeeds,
    readOnly,
    videoPreset,
    comfyConnection,
    shootingStage,
    workId,
    divisionId,
    onOpenDurationModal,
    onEditCharacter,
    onOpenMaterialsModal,
    onSavePrompt,
    onRegeneratePrompt,
    onShootTake,
  } = props;
  const [activeTab, setActiveTab] = useState<InspectorTab>('visual');
  const shotNumber = selectedSegment ? String(selectedSegment.order + 1).padStart(2, '0') : '--';
  const refCount = boundCharactersForShot.length + boundAssetsForShot.length;
  const focalLabel = dpLock?.defaultFocalMm ? `${dpLock.defaultFocalMm}mm` : null;
  return (
    <aside className="clean-inspector-card" data-testid="clean-shot-inspector">
      <div className="clean-inspector-head">
        <div>
          <div className="clean-shot-eyebrow">SHOT</div>
          <h2>镜头 {shotNumber}</h2>
        </div>
        <div className="clean-inspector-badges">
          {focalLabel && <span className="clean-mini-pill">{focalLabel}</span>}
          {selectedSegment && (
            <button
              type="button"
              className="clean-mini-pill"
              onClick={onOpenDurationModal}
              title="调整镜头时长"
            >
              {durationLabel(selectedSegment.durationSeconds)}
            </button>
          )}
        </div>
      </div>

      <div className="seg" role="tablist" aria-label="镜头检查器页签">
        <button
          type="button"
          role="tab"
          aria-pressed={activeTab === 'visual'}
          aria-selected={activeTab === 'visual'}
          onClick={() => setActiveTab('visual')}
        >
          <span>画面</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-pressed={activeTab === 'cast'}
          aria-selected={activeTab === 'cast'}
          onClick={() => setActiveTab('cast')}
        >
          <span>出镜</span>
          {refCount > 0 && <span className="clean-seg-count">{refCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-pressed={activeTab === 'audio'}
          aria-selected={activeTab === 'audio'}
          onClick={() => setActiveTab('audio')}
        >
          <span>声音</span>
          {matchedVoiceSeedCharacters.length > 0 && (
            <span className="clean-seg-count">{matchedVoiceSeedCharacters.length}</span>
          )}
        </button>
      </div>

      <div key={selectedSegment?.id ?? 'none'} className="clean-inspector-body">
        {activeTab === 'visual' && (
          <div className="clean-form-label">
            <div className="clean-section-head">
              <span>画面提示词</span>
              <div className="clean-inline-actions">
                {promptDirty && (
                  <button
                    type="button"
                    className="clean-mini-pill is-active"
                    disabled={promptSaving || readOnly}
                    onClick={() => void onSavePrompt()}
                  >
                    {promptSaving ? '保存中…' : '保存修改'}
                  </button>
                )}
                <button
                  type="button"
                  className="clean-script-link"
                  disabled={!selectedSegment || promptSaving || readOnly}
                  onClick={() => void onRegeneratePrompt()}
                >
                  <Icon name="prompt" size={12} />
                  <span>AI 重写</span>
                </button>
              </div>
            </div>
            <div className="clean-prompt-card">
              <textarea
                className="clean-prompt-box"
                value={promptDraft}
                placeholder="暂无画面提示词，可点击「AI 重写」或直接在此输入拍摄描述…"
                disabled={readOnly}
                onChange={(e) => {
                  setPromptDraft(e.target.value);
                  setPromptDirty(true);
                }}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && promptDirty) {
                    e.preventDefault();
                    void onSavePrompt();
                  }
                }}
                onBlur={() => {
                  if (promptDirty) void onSavePrompt();
                }}
              />
              <div className="clean-prompt-meta">
                <span>{promptDraft.trim().length} 字</span>
                <span>{promptSaving ? '保存中…' : promptDirty ? '未保存（Ctrl+Enter）' : '已自动保存'}</span>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'cast' && (
          <div className="clean-form-label">
            <div className="clean-section-head">
              <span>出镜参考（点击可换造型或资产）</span>
              <button
                type="button"
                className="clean-script-link"
                disabled={readOnly}
                onClick={() =>
                  void store.mutate({
                    action: 'sync-scene-assets',
                    workId,
                    actOrEpisodeId: divisionId,
                  })
                }
              >
                <Icon name="sync" size={12} />
                <span>自动同步</span>
              </button>
            </div>
            <div className="clean-ref-row">
              {boundCharactersForShot.map((charView) => (
                <button
                  key={charView.binding.id}
                  type="button"
                  className="clean-ref-chip"
                  disabled={readOnly}
                  onClick={() => onEditCharacter(charView)}
                  title="点击更换本镜头角色造型或服装"
                >
                  <span className="clean-ref-avatar">
                    <PortfolioPortrait
                      store={store}
                      assetId={charView.snapshot?.portraitAssetId}
                      assetVersionId={charView.snapshot?.portraitAssetVersionId}
                    />
                  </span>
                  <span className="clean-ref-chip-text">
                    {charView.snapshot?.name ?? '角色'}
                    {charView.snapshot?.stateName ? ` · ${charView.snapshot.stateName}` : ''}
                  </span>
                </button>
              ))}
              {boundAssetsForShot.map(({ id, asset, meta }) => (
                <button
                  key={id}
                  type="button"
                  className="clean-ref-chip"
                  disabled={readOnly}
                  onClick={onOpenMaterialsModal}
                  title={asset?.label}
                >
                  <span className="clean-ref-avatar">
                    <Icon
                      name={meta?.kind === 'SCENE' ? 'scene' : meta?.kind === 'COSTUME' ? 'layers' : 'cube'}
                      size={12}
                    />
                  </span>
                  <span className="clean-ref-chip-text">{asset?.label}</span>
                </button>
              ))}
              <button
                type="button"
                className="clean-mini-pill is-dashed"
                disabled={readOnly}
                onClick={onOpenMaterialsModal}
              >
                <Icon name="plus" size={11} />
                <span>增减参考</span>
              </button>
            </div>
          </div>
        )}

        {activeTab === 'audio' && (
          <div className="clean-form-label">
            <span>角色音色与对白参考</span>
            {matchedVoiceSeedCharacters.length > 0 ? (
              <label className="clean-voice-seed-check" data-testid="clean-h3-voice-seed-toggle">
                <input
                  type="checkbox"
                  checked={includeVoiceSeeds}
                  onChange={(e) => setIncludeVoiceSeeds(e.target.checked)}
                />
                <span>
                  附带角色音色参考（{matchedVoiceSeedCharacters.join('、')} · 供支持原声的模型参考）
                </span>
              </label>
            ) : (
              <div className="clean-empty-note">
                当前镜头出场角色暂未绑定音色参考，可在人物卡内绑定声线后自动带入。
              </div>
            )}
          </div>
        )}
      </div>

      <div className="clean-inspector-foot">
        <span className="clean-model-meta">
          模型{' '}
          <strong>
            {videoPreset && MODEL_PRESET_LABELS[videoPreset]
              ? MODEL_PRESET_LABELS[videoPreset]
              : comfyConnection?.status === 'CONNECTED'
                ? '已连云端算力'
                : '未连接云端模型'}
          </strong>
        </span>
        <button
          type="button"
          className="clean-pill-btn is-accent"
          data-testid="clean-generate-video-btn"
          disabled={!selectedSegment || readOnly || Boolean(shootingStage)}
          onClick={() => selectedSegment && void onShootTake(selectedSegment)}
        >
          {shootingStage ?? '生成视频'}
        </button>
      </div>
    </aside>
  );
}
