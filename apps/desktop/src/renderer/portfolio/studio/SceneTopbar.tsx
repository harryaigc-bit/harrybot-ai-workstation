import { useEffect, useRef } from 'react';
import type {
  SceneDpLockAspectRatio,
  SceneDpLockDofStyle,
  SceneDpLockDto,
} from '@hairuibo/ipc-contracts';
import { Icon } from '../../shell/Icon';
import {
  ASPECT_RATIO_OPTIONS,
  FOCAL_OPTIONS,
  MOOD_QUICK_PRESETS,
  type CleanSceneHeaderProps,
  type ScenePipelineStats,
} from './studio-types';
export interface SceneTopbarProps {
  readonly sceneHeader?: CleanSceneHeaderProps;
  readonly divisionTitle: string;
  readonly workKind: 'MOVIE' | 'SHORT_DRAMA';
  readonly pipeline: ScenePipelineStats;
  readonly readOnly: boolean;
  readonly dpLock: SceneDpLockDto | null;
  readonly moodOpen: boolean;
  readonly setMoodOpen: React.Dispatch<React.SetStateAction<boolean>>;
  readonly moodRatio: SceneDpLockAspectRatio;
  readonly setMoodRatio: (v: SceneDpLockAspectRatio) => void;
  readonly moodKeyLight: string;
  readonly setMoodKeyLight: (v: string) => void;
  readonly moodKelvin: string;
  readonly setMoodKelvin: (v: string) => void;
  readonly moodFocalMm: string;
  readonly setMoodFocalMm: (v: string) => void;
  readonly moodAxisNote: string;
  readonly setMoodAxisNote: (v: string) => void;
  readonly moodLutId: string;
  readonly setMoodLutId: (v: string) => void;
  readonly setMoodContrast: (v: string) => void;
  readonly setMoodDof: (v: SceneDpLockDofStyle | '') => void;
  readonly moodBusy: boolean;
  readonly onSaveMood: () => Promise<void>;
  readonly onCopyPreviousMood: () => Promise<void>;
  readonly exportOpen: boolean;
  readonly setExportOpen: React.Dispatch<React.SetStateAction<boolean>>;
  readonly exportingMp4: boolean;
  readonly hasSegments: boolean;
  readonly onExportMp4: () => Promise<void>;
  readonly onOpenNleExport: () => void;
}
function PipeStep({
  label,
  done,
  active,
}: {
  readonly label: string;
  readonly done: boolean;
  readonly active: boolean;
}): React.ReactElement {
  return (
    <div className={`clean-pipe-step${done ? ' is-done' : active ? ' is-active' : ''}`}>
      <span className="clean-pipe-badge" aria-hidden="true">
        {done && <Icon name="check" size={10} />}
      </span>
      <span>{label}</span>
    </div>
  );
}
export function SceneTopbar(props: SceneTopbarProps): React.ReactElement {
  const {
    sceneHeader,
    divisionTitle,
    workKind,
    pipeline,
    readOnly,
    dpLock,
    moodOpen,
    setMoodOpen,
    moodRatio,
    setMoodRatio,
    moodKeyLight,
    setMoodKeyLight,
    moodKelvin,
    setMoodKelvin,
    moodFocalMm,
    setMoodFocalMm,
    moodAxisNote,
    setMoodAxisNote,
    moodLutId,
    setMoodLutId,
    setMoodContrast,
    setMoodDof,
    moodBusy,
    onSaveMood,
    onCopyPreviousMood,
    exportOpen,
    setExportOpen,
    exportingMp4,
    hasSegments,
    onExportMp4,
    onOpenNleExport,
  } = props;
  const moodBtnRef = useRef<HTMLButtonElement | null>(null);
  const exportBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevMoodOpen = useRef(false);
  const prevExportOpen = useRef(false);
  useEffect(() => {
    if (prevMoodOpen.current && !moodOpen) moodBtnRef.current?.focus();
    prevMoodOpen.current = moodOpen;
  }, [moodOpen]);
  useEffect(() => {
    if (prevExportOpen.current && !exportOpen) exportBtnRef.current?.focus();
    prevExportOpen.current = exportOpen;
  }, [exportOpen]);
  const unitLabel = sceneHeader?.unitLabel || '场';
  const moodSummaryBadge = dpLock?.enabled
    ? [dpLock.aspectRatio, dpLock.colorTempKelvin ? `${dpLock.colorTempKelvin}K` : null]
        .filter(Boolean)
        .join(' · ')
    : null;
  const total = pipeline.totalShots;
  return (
    <header className="clean-topbar" data-testid="clean-scene-topbar">
      <div className="clean-topbar-left">
        {sceneHeader && sceneHeader.totalScenes > 0 && (
          <div className="clean-scene-pager" role="group" aria-label="切换场次">
            <button
              type="button"
              className="clean-pager-btn"
              aria-label={`上一${unitLabel}`}
              title={`上一${unitLabel}（Alt + ←）`}
              disabled={sceneHeader.sceneIndex <= 0}
              onClick={() => sceneHeader.onStepScene?.(-1)}
            >
              <Icon name="chevL" size={13} />
            </button>
            <span className="clean-pager-label">
              第 {sceneHeader.sceneIndex + 1} {unitLabel} / {sceneHeader.totalScenes}
            </span>
            <button
              type="button"
              className="clean-pager-btn"
              aria-label={`下一${unitLabel}`}
              title={`下一${unitLabel}（Alt + →）`}
              disabled={sceneHeader.sceneIndex >= sceneHeader.totalScenes - 1}
              onClick={() => sceneHeader.onStepScene?.(1)}
            >
              <Icon name="chevR" size={13} />
            </button>
          </div>
        )}
        <div className="clean-title-stack">
          <h1 className="clean-scene-title" title={divisionTitle}>
            {divisionTitle}
          </h1>
          {(sceneHeader?.sceneFacts || sceneHeader?.onOpenWriting) && (
            <div className="clean-scene-sub">
              {sceneHeader.sceneFacts && (
                <span className="clean-scene-facts">{sceneHeader.sceneFacts}</span>
              )}
              {sceneHeader.onOpenWriting && (
                <button
                  type="button"
                  className="clean-script-link"
                  onClick={sceneHeader.onOpenWriting}
                >
                  <span>查看剧本</span>
                  <Icon name="external" size={11} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Progress Pipeline */}
      <nav className="clean-pipeline" aria-label="本场制作进度">
        <PipeStep
          label={total > 0 ? `分镜 ${total}` : '分镜'}
          done={total > 0}
          active={false}
        />
        <span className="clean-pipe-sep" aria-hidden="true" />
        <PipeStep
          label={total > 0 ? `提示词 ${pipeline.promptReadyShots}/${total}` : '提示词'}
          done={total > 0 && pipeline.promptReadyShots >= total}
          active={total > 0 && pipeline.promptReadyShots > 0 && pipeline.promptReadyShots < total}
        />
        {workKind === 'SHORT_DRAMA' && (
          <>
            <span className="clean-pipe-sep" aria-hidden="true" />
            <PipeStep
              label={`配音 ${pipeline.voiceReadyShots ?? 0}`}
              done={total > 0 && (pipeline.voiceReadyShots ?? 0) >= total}
              active={(pipeline.voiceReadyShots ?? 0) > 0 && (pipeline.voiceReadyShots ?? 0) < total}
            />
          </>
        )}
        <span className="clean-pipe-sep" aria-hidden="true" />
        <PipeStep
          label={total > 0 ? `视频 ${pipeline.videoReadyShots}/${total}` : '视频'}
          done={total > 0 && pipeline.videoReadyShots >= total}
          active={total > 0 && pipeline.videoReadyShots > 0 && pipeline.videoReadyShots < total}
        />
        <span className="clean-pipe-sep" aria-hidden="true" />
        <PipeStep label="成片" done={pipeline.hasFinalCut} active={false} />
      </nav>

      <div className="clean-topbar-right">
        {sceneHeader?.saveStatusText && (
          <span className="clean-save-pill" role="status">
            <span className="clean-save-dot" aria-hidden="true" />
            {sceneHeader.saveStatusText}
          </span>
        )}
        <div className="clean-popover-wrap">
          <button
            ref={moodBtnRef}
            type="button"
            className="clean-pill-btn"
            data-testid="clean-mood-btn"
            aria-expanded={moodOpen}
            onClick={() => {
              setMoodOpen((v) => !v);
              setExportOpen(false);
            }}
          >
            {moodSummaryBadge ? `影调 · ${moodSummaryBadge}` : '本场影调'}
          </button>
          {moodOpen && (
            <div
              className="clean-popover clean-mood-popover"
              data-testid="clean-mood-popover"
              role="dialog"
              aria-label="本场影调设置"
            >
              <div className="clean-form-label">
                <span>快速影调预设</span>
                <div className="clean-mini-pills">
                  {MOOD_QUICK_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`clean-mini-pill${moodLutId === preset.lutPresetId ? ' is-active' : ''}`}
                      onClick={() => {
                        setMoodKeyLight(preset.keyLightDirection);
                        setMoodContrast(preset.contrastRatio);
                        setMoodKelvin(String(preset.colorTempKelvin));
                        setMoodLutId(preset.lutPresetId);
                        setMoodFocalMm(String(preset.defaultFocalMm));
                        setMoodDof(preset.dofStyle);
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="clean-form-label">
                <span>画幅比例</span>
                <div className="clean-mini-pills">
                  {ASPECT_RATIO_OPTIONS.map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      className={`clean-mini-pill${moodRatio === ratio ? ' is-active' : ''}`}
                      onClick={() => setMoodRatio(ratio)}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>
              <div className="clean-form-row-mood">
                <label className="clean-form-label">
                  <span>光线风格</span>
                  <input
                    className="input"
                    value={moodKeyLight}
                    placeholder="例如：4800K 冷雨夜侧逆光"
                    onChange={(e) => setMoodKeyLight(e.target.value)}
                  />
                </label>
                <label className="clean-form-label">
                  <span>色温 (K)</span>
                  <input
                    className="input"
                    type="number"
                    min={1500}
                    max={15000}
                    value={moodKelvin}
                    onChange={(e) => setMoodKelvin(e.target.value)}
                  />
                </label>
              </div>
              <div className="clean-form-label">
                <span>主力焦段</span>
                <div className="clean-mini-pills">
                  {FOCAL_OPTIONS.map((mm) => (
                    <button
                      key={mm}
                      type="button"
                      className={`clean-mini-pill${moodFocalMm === String(mm) ? ' is-active' : ''}`}
                      onClick={() => setMoodFocalMm(String(mm))}
                    >
                      {mm}mm
                    </button>
                  ))}
                </div>
              </div>
              <label className="clean-form-label">
                <span>人物站位轴线</span>
                <input
                  className="input"
                  value={moodAxisNote}
                  placeholder="例如：左沈渡 / 右林见月（禁止越轴）"
                  onChange={(e) => setMoodAxisNote(e.target.value)}
                />
              </label>
              <div className="clean-popover-foot">
                {sceneHeader?.previousSceneId ? (
                  <button
                    type="button"
                    className="clean-pill-btn"
                    disabled={moodBusy || readOnly}
                    onClick={() => void onCopyPreviousMood()}
                  >
                    沿用上一场影调
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  className="clean-pill-btn is-charcoal"
                  data-testid="clean-mood-save-btn"
                  disabled={moodBusy || readOnly}
                  onClick={() => void onSaveMood()}
                >
                  {moodBusy ? '保存中…' : '保存影调'}
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="clean-popover-wrap">
          <button
            ref={exportBtnRef}
            type="button"
            className="clean-pill-btn is-charcoal"
            data-testid="clean-export-btn"
            aria-expanded={exportOpen}
            disabled={exportingMp4}
            onClick={() => {
              setExportOpen((v) => !v);
              setMoodOpen(false);
            }}
          >
            <span>{exportingMp4 ? '合成导出中…' : '导出本场'}</span>
            <Icon name="chevD" size={12} />
          </button>
          {exportOpen && (
            <div className="clean-popover clean-export-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="clean-menu-item"
                data-testid="clean-export-mp4"
                disabled={readOnly || !hasSegments}
                onClick={() => void onExportMp4()}
              >
                <strong>合成画面 MP4</strong>
                <small>自动按 ★ 采用条与特写切镜拼出纯画面成片</small>
              </button>
              <button
                type="button"
                role="menuitem"
                className="clean-menu-item"
                data-testid="clean-export-nle"
                onClick={() => {
                  setExportOpen(false);
                  onOpenNleExport();
                }}
              >
                <strong>导出 FCPXML / OTIO 至达芬奇</strong>
                <small>含各镜保底条与多机位时间线工程包</small>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
