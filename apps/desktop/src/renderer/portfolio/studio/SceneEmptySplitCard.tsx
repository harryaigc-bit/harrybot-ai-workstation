import type { PortfolioVideoEngine } from '../portfolio-video-tasks';
import { durationLabel } from '../portfolio-view-props';
import type { FilmShootingMode } from '../film-pipeline/PortfolioFilmStepper';
import {
  SHOT_MAX_CAP_OPTIONS,
  type SceneScriptStats,
  type ShotMaxCapChoice,
  type TargetDurationMode,
} from './studio-types';
export interface SceneEmptySplitCardProps {
  readonly workKind?: 'MOVIE' | 'SHORT_DRAMA';
  readonly sceneNumberLabel: string;
  readonly divisionTitle: string;
  readonly scriptStats: SceneScriptStats;
  readonly targetDurationMode: TargetDurationMode;
  readonly setTargetDurationMode: (mode: TargetDurationMode) => void;
  readonly targetMinutes: string;
  readonly setTargetMinutes: (value: string) => void;
  readonly targetSeconds: string;
  readonly setTargetSeconds: (value: string) => void;
  readonly fixedTargetSeconds: number | null;
  readonly shotMaxCapChoice: ShotMaxCapChoice;
  readonly onSelectShotMaxCap: (choice: ShotMaxCapChoice) => void;
  readonly effectiveMaxShotSec: number;
  readonly videoEngine: PortfolioVideoEngine;
  readonly onVideoEngineChange: (engine: PortfolioVideoEngine) => void;
  readonly shootingMode: FilmShootingMode;
  readonly onChangeShootingMode: (mode: FilmShootingMode) => void;
  readonly autoSplitting: boolean;
  readonly autoSplitNotice: string | null;
  readonly autoSplitStep: 0 | 1 | 2 | 3;
  readonly showManualSplit: boolean;
  readonly setShowManualSplit: React.Dispatch<React.SetStateAction<boolean>>;
  readonly manualCount: string;
  readonly setManualCount: (value: string) => void;
  readonly manualPerSec: string;
  readonly setManualPerSec: (value: string) => void;
  readonly readOnly: boolean;
  readonly hasProject: boolean;
  readonly onAutoSplit: () => Promise<void>;
  readonly onManualSplit: () => Promise<void>;
}
export function SceneEmptySplitCard(props: SceneEmptySplitCardProps): React.ReactElement {
  const {
    workKind = 'MOVIE',
    sceneNumberLabel,
    divisionTitle,
    scriptStats,
    targetDurationMode,
    setTargetDurationMode,
    targetMinutes,
    setTargetMinutes,
    targetSeconds,
    setTargetSeconds,
    fixedTargetSeconds,
    onSelectShotMaxCap,
    effectiveMaxShotSec, videoEngine, onVideoEngineChange,
    shootingMode,
    onChangeShootingMode,
    autoSplitting,
    autoSplitNotice,
    autoSplitStep,
    showManualSplit,
    setShowManualSplit,
    manualCount,
    setManualCount,
    manualPerSec,
    setManualPerSec,
    readOnly,
    hasProject,
    onAutoSplit,
    onManualSplit,
  } = props;
  const recommendedSeconds =
    scriptStats.estimatedDurationSeconds ?? scriptStats.performableEstimatedSeconds;
  const effectiveTarget = targetDurationMode === 'fixed' ? fixedTargetSeconds : recommendedSeconds;
  const estLow = effectiveTarget ? Math.max(1, Math.round(effectiveTarget / effectiveMaxShotSec)) : null;
  const estHigh = effectiveTarget
    ? Math.max(estLow ?? 1, Math.round(effectiveTarget / Math.max(3, Math.min(8, effectiveMaxShotSec - 2))))
    : null;
  const estRangeLabel =
    estLow !== null && estHigh !== null
      ? estLow === estHigh
        ? `约 ${estLow} 个镜头`
        : `约 ${estLow}–${estHigh} 个镜头`
      : '按剧本节拍自动定镜数';
  const progressPct = autoSplitStep === 1 ? 30 : autoSplitStep === 2 ? 62 : autoSplitStep === 3 ? 90 : 0;
  return (
    <div className="clean-empty-wrap">
      <div className="clean-empty-card" data-testid="clean-scene-empty-card">
        <div className="clean-empty-head">
          <div className="clean-empty-eyebrow">
            {sceneNumberLabel} · {workKind === 'SHORT_DRAMA' ? '短剧台（单集基准约 3 分钟 / 150–210s）' : '电影台（按单场独立定长）'} · 尚未分镜
          </div>
          <h2 className="clean-empty-title">{divisionTitle}</h2>
          <span className="clean-empty-desc">
            AI 读取本场纯表演剧本，按叙事节拍切分长短错落的镜头，并自动绑定出镜角色、服装与道具
          </span>
        </div>

        <div className="clean-empty-stats">
          <div className="clean-stat-tile">
            <span className="clean-stat-val">
              {scriptStats.performableCharCount !== null
                ? scriptStats.performableCharCount.toLocaleString()
                : scriptStats.charCount !== null
                  ? scriptStats.charCount.toLocaleString()
                  : '—'}
            </span>
            <span className="clean-stat-label">
              {scriptStats.performableCharCount !== null ? '纯表演字数（已滤设定块）' : '剧本字数'}
            </span>
          </div>
          <div className="clean-stat-tile">
            <span className="clean-stat-val">{scriptStats.castCount}</span>
            <span className="clean-stat-label">出场人物</span>
          </div>
          <div className="clean-stat-tile">
            <span className="clean-stat-val">
              {recommendedSeconds !== null ? durationLabel(recommendedSeconds) : '由 AI 估算'}
            </span>
            <span className="clean-stat-label">
              {scriptStats.estimatedDurationSeconds !== null ? '剧本标注时长' : '表演节奏建议时长'}
            </span>
          </div>
        </div>

        <div className="clean-form-row-2">
          <div className="clean-form-label">
            <span>本场目标时长</span>
            <div className="seg" role="group" aria-label="本场目标时长模式">
              <button
                type="button"
                aria-pressed={targetDurationMode === 'auto'}
                onClick={() => setTargetDurationMode('auto')}
              >
                {recommendedSeconds
                  ? `AI 估算（约 ${durationLabel(recommendedSeconds)}）`
                  : 'AI 按剧情节奏估算'}
              </button>
              <button
                type="button"
                aria-pressed={targetDurationMode === 'fixed'}
                onClick={() => setTargetDurationMode('fixed')}
              >
                指定总时长
              </button>
            </div>
            {targetDurationMode === 'fixed' ? (
              <div className="clean-mmss-row" data-testid="clean-target-duration-input">
                <label className="clean-mmss-field">
                  <input
                    className="clean-mmss-input"
                    type="number"
                    min={0}
                    max={30}
                    aria-label="目标分钟"
                    value={targetMinutes}
                    onChange={(e) => setTargetMinutes(e.target.value)}
                  />
                  <span>分</span>
                </label>
                <label className="clean-mmss-field">
                  <input
                    className="clean-mmss-input"
                    type="number"
                    min={0}
                    max={59}
                    aria-label="目标秒数"
                    value={targetSeconds}
                    onChange={(e) => setTargetSeconds(e.target.value)}
                  />
                  <span>秒</span>
                </label>
                <span className="clean-target-hint">
                  {fixedTargetSeconds && fixedTargetSeconds >= 3
                    ? `共 ${fixedTargetSeconds}s`
                    : '总时长至少 3 秒'}
                </span>
              </div>
            ) : (
              <span className="clean-target-hint">
                已过滤场景/道具设定与对白时间词，仅按实际动作与台词定银幕时长
              </span>
            )}
          </div>

          <div className="clean-form-label">
            <span>单镜头时长上限</span>
            <select aria-label="视频生成引擎" value={videoEngine}
              onChange={(event) => onVideoEngineChange(event.target.value === 'TELA' ? 'TELA' : 'COMFYUI')}>
              <option value="COMFYUI">ComfyUI</option>
              <option value="TELA">Tela</option>
            </select>
            <div className="seg" role="group" aria-label="单镜头时长上限">
              {SHOT_MAX_CAP_OPTIONS.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={effectiveMaxShotSec === Number(choice)}
                  onClick={() => onSelectShotMaxCap(choice)}
                >
                  {choice}s
                </button>
              ))}
            </div>
            <span className="clean-target-hint">
              镜头将在 3–{effectiveMaxShotSec}s 间按剧情节奏长短错落分布
            </span>
          </div>
        </div>

        {workKind !== 'SHORT_DRAMA' ? (
          <div className="clean-form-row-2">
            <div className="clean-form-label">
              <span>机位模式</span>
              <div className="seg" role="group" aria-label="拍摄机位模式">
                <button
                  type="button"
                  aria-pressed={shootingMode === 'multi'}
                  onClick={() => onChangeShootingMode('multi')}
                >
                  多角度实拍（先拍再剪 · Coverage）
                </button>
                <button
                  type="button"
                  aria-pressed={shootingMode === 'single'}
                  onClick={() => onChangeShootingMode('single')}
                >
                  单机位快拍（1:1 省算力）
                </button>
              </div>
            </div>
            <div className="clean-empty-estimate">
              {shootingMode === 'multi' ? (
                effectiveTarget ? (
                  (() => {
                    const targetSec = Math.round(effectiveTarget);
                    const estBeats = Math.max(
                      1,
                      Math.round(targetSec / Math.min(effectiveMaxShotSec, 12)),
                    );
                    const estSetups = estBeats * 3;
                    const estRawSec = Math.round(targetSec * 2.7);
                    return (
                      <>
                        <span>
                          预计成片轴长：<strong>{targetSec}s</strong>（约 {estBeats} 个戏剧节拍）
                        </span>
                        <span>
                          预计多角度实拍：约 <strong>{estSetups}</strong> 个机位视频 · 原始素材 ~
                          <strong>{estRawSec}s</strong>（片比 ~2.7x）
                        </span>
                      </>
                    );
                  })()
                ) : (
                  <>
                    <span>
                      预计按戏剧节拍拆为 <strong>2–4 机位 / Beat</strong>（片比 ~2.7x）
                    </span>
                    <span>单节拍上限 {effectiveMaxShotSec}s · 1 个满拍 Master + 副机位</span>
                  </>
                )
              ) : (
                <>
                  <span>
                    预估：<strong>{estRangeLabel}</strong> · 上限 {effectiveMaxShotSec}s
                  </span>
                  <span>
                    规划渠道：可在「设置 → 作品集」切换（默认跟随 AI 助手）
                  </span>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="clean-empty-estimate">
            <span>
              预估：<strong>{estRangeLabel}</strong> · 上限 {effectiveMaxShotSec}s（短剧台固定线性直拍）
            </span>
            <span>
              规划渠道：可在「设置 → 作品集」切换（默认跟随 AI 助手）
            </span>
          </div>
        )}

        {autoSplitting && (
          <div className="clean-split-progress" role="status">
            <div className="clean-split-steps">
              <span className={autoSplitStep === 1 ? 'is-on' : autoSplitStep > 1 ? 'is-done' : ''}>
                1. 拆解镜头
              </span>
              <span className={autoSplitStep === 2 ? 'is-on' : autoSplitStep > 2 ? 'is-done' : ''}>
                2. 绑定角色道具
              </span>
              <span className={autoSplitStep === 3 ? 'is-on' : ''}>3. 批量生成画面提示词</span>
            </div>
            <div className="clean-split-bar">
              <div className="clean-split-bar-fill" style={{ width: `${progressPct}%` }} />
            </div>
            {autoSplitNotice && <span className="clean-target-hint">{autoSplitNotice}</span>}
          </div>
        )}
        {!autoSplitting && autoSplitNotice && (
          <div className="clean-target-hint" role="status">
            {autoSplitNotice}
          </div>
        )}

        <div className="clean-empty-actions">
          <button
            type="button"
            className="clean-script-link is-muted"
            onClick={() => setShowManualSplit((v) => !v)}
          >
            手动划分时间段
          </button>
          <button
            type="button"
            className="clean-pill-btn is-charcoal"
            data-testid="clean-auto-split-btn"
            disabled={readOnly || autoSplitting || !hasProject}
            onClick={() => void onAutoSplit()}
          >
            {autoSplitting ? '拆分与生成中…' : '按剧本自动拆分镜头并生成提示词'}
          </button>
        </div>

        {showManualSplit && (
          <div className="clean-manual-split-grid">
            <label className="clean-form-label">
              <span>镜头数</span>
              <input
                className="input"
                type="number"
                min={1}
                max={120}
                value={manualCount}
                onChange={(e) => setManualCount(e.target.value)}
              />
            </label>
            <label className="clean-form-label">
              <span>每镜秒数</span>
              <input
                className="input"
                type="number"
                min={3}
                max={30}
                value={manualPerSec}
                onChange={(e) => setManualPerSec(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="clean-pill-btn is-charcoal"
              disabled={readOnly || autoSplitting}
              onClick={() => void onManualSplit()}
            >
              创建
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
