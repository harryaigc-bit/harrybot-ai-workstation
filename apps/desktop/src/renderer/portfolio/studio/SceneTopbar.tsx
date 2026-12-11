import { useEffect, useRef, useState } from 'react';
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
  readonly sceneScriptText?: string | null;
  readonly currentShotExcerpt?: string | null;
  readonly batchPrompting?: boolean;
  readonly batchPromptProgress?: {
    readonly completed: number;
    readonly total: number;
    readonly detailText?: string;
  } | null;
  readonly splitPreviewPending?: {
    readonly shotCount: number;
    readonly totalSeconds: number;
  } | null;
  readonly totalSceneDurationLabel?: string;
  readonly onCancelBatchPrompts?: () => void;
  readonly onBatchGeneratePrompts?: () => Promise<void>;
  readonly onRequestResplit?: () => void;
  readonly ffmpegMissingNotice?: boolean;
  readonly ffmpegInstalling?: boolean;
  readonly onInstallFfmpeg?: () => Promise<void>;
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
    sceneScriptText,
    currentShotExcerpt,
    batchPrompting = false,
    batchPromptProgress = null,
    splitPreviewPending = null,
    totalSceneDurationLabel,
    onCancelBatchPrompts,
    onBatchGeneratePrompts,
    onRequestResplit,
    ffmpegMissingNotice = false,
    ffmpegInstalling = false,
    onInstallFfmpeg,
  } = props;
  const moodBtnRef = useRef<HTMLButtonElement | null>(null);
  const exportBtnRef = useRef<HTMLButtonElement | null>(null);
  const topbarRef = useRef<HTMLElement | null>(null);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [promptPopoverOpen, setPromptPopoverOpen] = useState(false);
  const [ffmpegPopoverOpen, setFfmpegPopoverOpen] = useState(false);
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
  useEffect(() => {
    if (!scriptOpen && !promptPopoverOpen && !ffmpegPopoverOpen && !moodOpen && !exportOpen) {
      return undefined;
    }
    const onDocDown = (event: MouseEvent): void => {
      if (topbarRef.current && !topbarRef.current.contains(event.target as Node)) {
        setScriptOpen(false);
        setPromptPopoverOpen(false);
        setFfmpegPopoverOpen(false);
        setMoodOpen(false);
        setExportOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setScriptOpen(false);
        setPromptPopoverOpen(false);
        setFfmpegPopoverOpen(false);
        setMoodOpen(false);
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [
    scriptOpen,
    promptPopoverOpen,
    ffmpegPopoverOpen,
    moodOpen,
    exportOpen,
    setMoodOpen,
    setExportOpen,
  ]);
  const unitLabel = sceneHeader?.unitLabel || '场';
  const moodSummaryBadge = dpLock?.enabled
    ? [dpLock.aspectRatio, dpLock.colorTempKelvin ? `${dpLock.colorTempKelvin}K` : null]
        .filter(Boolean)
        .join(' · ')
    : null;
  const cov = pipeline.coverageSummary;
  const total = cov ? cov.setupCount : pipeline.totalShots;
  const readyPromptCount = cov ? cov.readySetupPrompts : pipeline.promptReadyShots;
  const readyVideoCount = cov ? cov.filmedSetups : pipeline.videoReadyShots;
  const promptTotal = batchPromptProgress?.total ?? total;
  const promptDone = batchPromptProgress?.completed ?? readyPromptCount;
  const promptRemaining = Math.max(0, total - readyPromptCount);
  const promptPct =
    promptTotal > 0 ? Math.min(100, Math.round((promptDone / promptTotal) * 100)) : 0;
  const showPromptStatus = batchPrompting || promptRemaining > 0;
  return (
    <header ref={topbarRef} className="clean-topbar" data-testid="clean-scene-topbar">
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
          {sceneHeader?.sceneFacts && (
            <div className="clean-scene-sub">
              <span className="clean-scene-facts">{sceneHeader.sceneFacts}</span>
            </div>
          )}
        </div>
        <div className="clean-popover-wrap">
          <button
            type="button"
            className="clean-pill-btn"
            data-testid="clean-script-ref-btn"
            aria-expanded={scriptOpen}
            onClick={() => {
              setScriptOpen((v) => !v);
              setMoodOpen(false);
              setExportOpen(false);
              setPromptPopoverOpen(false);
              setFfmpegPopoverOpen(false);
            }}
          >
            <span>📜 剧本对照 ▾</span>
          </button>
          {scriptOpen && (
            <div
              className="clean-popover is-left clean-script-popover"
              data-testid="clean-script-popover"
              role="dialog"
              aria-label="本场剧本对照"
            >
              <div className="clean-section-head">
                <strong>本场剧本对照</strong>
                {sceneHeader?.onOpenWriting && (
                  <button
                    type="button"
                    className="clean-script-link"
                    onClick={() => {
                      setScriptOpen(false);
                      sceneHeader.onOpenWriting?.();
                    }}
                  >
                    <span>在写作台编辑 ↗</span>
                  </button>
                )}
              </div>
              <div className="clean-script-popover-body">
                {sceneScriptText?.trim()
                  ? sceneScriptText
                  : '当前场次暂无已匹配剧本正文，可点击右上角进入写作台查看或撰写。'}
                {currentShotExcerpt?.trim() && (
                  <div className="clean-script-highlight">
                    <div>
                      <strong>当前镜头段落：</strong>
                    </div>
                    <div>{currentShotExcerpt}</div>
                  </div>
                )}
              </div>
              <div className="clean-popover-foot">
                <span className="clean-target-hint">
                  {sceneHeader?.sceneFacts || divisionTitle}
                </span>
                <button
                  type="button"
                  className="clean-mini-pill"
                  onClick={() => setScriptOpen(false)}
                >
                  收起
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {cov && (
        <span className="clean-dual-ledger" data-testid="clean-coverage-dual-ledger">
          <span>成片轴 <strong>{cov.editSec}s</strong></span>
          <span>·</span>
          <span>
            实拍 <strong>{cov.setupCount}镜</strong> / {cov.rawSec}s
            <span className="clean-footage-ratio"> (片比 {cov.ratio}x)</span>
          </span>
        </span>
      )}
      <nav className="clean-pipeline" aria-label="本场制作进度">
        {!cov && (
          <>
            <PipeStep label={total > 0 ? '分镜 ' + total : '分镜'} done={total > 0} active={false} />
            <span className="clean-pipe-sep" aria-hidden="true" />
          </>
        )}
        <PipeStep
          label={total > 0 ? `提示词 ${readyPromptCount}/${total}` : '提示词'}
          done={total > 0 && readyPromptCount >= total}
          active={total > 0 && readyPromptCount > 0 && readyPromptCount < total}
        />
        {workKind === 'SHORT_DRAMA' && (
          <>
            <span className="clean-pipe-sep" aria-hidden="true" />
            <PipeStep
              label={`配音 ${pipeline.voiceReadyShots ?? 0}`}
              done={pipeline.totalShots > 0 && (pipeline.voiceReadyShots ?? 0) >= pipeline.totalShots}
              active={
                (pipeline.voiceReadyShots ?? 0) > 0 &&
                (pipeline.voiceReadyShots ?? 0) < pipeline.totalShots
              }
            />
          </>
        )}
        <span className="clean-pipe-sep" aria-hidden="true" />
        <PipeStep
          label={total > 0 ? `视频 ${readyVideoCount}/${total}` : '视频'}
          done={total > 0 && readyVideoCount >= total}
          active={total > 0 && readyVideoCount > 0 && readyVideoCount < total}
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
        {showPromptStatus && (
          <div className="clean-popover-wrap">
            <button
              type="button"
              className={`clean-pill-btn ${batchPrompting ? 'is-running' : 'is-warn'}`}
              data-testid="clean-prompt-status-pill"
              aria-expanded={promptPopoverOpen}
              onClick={() => {
                setPromptPopoverOpen((v) => !v);
                setFfmpegPopoverOpen(false);
                setMoodOpen(false);
                setExportOpen(false);
                setScriptOpen(false);
              }}
            >
              {batchPrompting
                ? `⚡ 出词中 ${promptDone}/${promptTotal} ▾`
                : `⚠ 待补提示词 ${promptRemaining} ▾`}
            </button>
            {promptPopoverOpen && (
              <div
                className="clean-popover clean-status-popover"
                role="dialog"
                aria-label="分镜提示词批量状态"
              >
                {batchPrompting ? (
                  <>
                    <strong>
                      正在生成提示词 ({promptDone} / {promptTotal} 镜)
                    </strong>
                    <div className="clean-split-bar">
                      <div className="clean-split-bar-fill" style={{ width: `${promptPct}%` }} />
                    </div>
                    {batchPromptProgress?.detailText && (
                      <div className="clean-target-hint">{batchPromptProgress.detailText}</div>
                    )}
                    <div className="clean-popover-foot">
                      <span />
                      <button
                        type="button"
                        className="clean-pill-btn"
                        data-testid="clean-stop-prompts-btn"
                        onClick={() => {
                          onCancelBatchPrompts?.();
                          setPromptPopoverOpen(false);
                        }}
                      >
                        停止并保留已生成提示词
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <strong>
                      {splitPreviewPending
                        ? `已拆分为 ${total} 镜${totalSceneDurationLabel ? `（共 ${totalSceneDurationLabel}）` : ''}，待生成提示词`
                        : `本场还有 ${promptRemaining}/${total} 个镜头尚未生成提示词`}
                    </strong>
                    <div className="clean-target-hint">
                      支持断点续生与按 60 秒滑窗连戏写入，可在下方微调镜头后生成。
                    </div>
                    <div className="clean-popover-foot">
                      <button
                        type="button"
                        className="clean-pill-btn"
                        disabled={readOnly}
                        onClick={() => {
                          setPromptPopoverOpen(false);
                          onRequestResplit?.();
                        }}
                      >
                        重调拆分
                      </button>
                      <button
                        type="button"
                        className="clean-pill-btn is-charcoal"
                        data-testid="clean-generate-all-prompts-btn"
                        disabled={readOnly}
                        onClick={() => {
                          setPromptPopoverOpen(false);
                          if (onBatchGeneratePrompts) void onBatchGeneratePrompts();
                        }}
                      >
                        {readyPromptCount > 0 && !splitPreviewPending
                          ? `补齐剩余 ${promptRemaining} 镜`
                          : '一键生成全部'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
        {ffmpegMissingNotice && (
          <div className="clean-popover-wrap">
            <button
              type="button"
              className="clean-pill-btn is-warn"
              data-testid="clean-ffmpeg-pill"
              aria-expanded={ffmpegPopoverOpen}
              onClick={() => {
                setFfmpegPopoverOpen((v) => !v);
                setPromptPopoverOpen(false);
                setMoodOpen(false);
                setExportOpen(false);
                setScriptOpen(false);
              }}
            >
              ⚠ 合成环境 ▾
            </button>
            {ffmpegPopoverOpen && (
              <div
                className="clean-popover clean-status-popover"
                role="dialog"
                aria-label="FFmpeg 合成环境状态"
              >
                <strong>尚未检测到 FFmpeg 可执行文件</strong>
                <div className="clean-target-hint">
                  本地 MP4 拼接导出需要 FFmpeg，可一键下载安装内置便携版。
                </div>
                <div className="clean-popover-foot">
                  <span />
                  <button
                    type="button"
                    className="clean-pill-btn is-charcoal"
                    disabled={ffmpegInstalling}
                    onClick={() => {
                      if (onInstallFfmpeg) void onInstallFfmpeg();
                    }}
                  >
                    {ffmpegInstalling ? '正在下载安装…' : '一键安装便携版 FFmpeg'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {workKind === 'MOVIE' && (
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
                setScriptOpen(false);
                setPromptPopoverOpen(false);
                setFfmpegPopoverOpen(false);
              }}
            >
              {moodSummaryBadge ? `🎨 ${moodSummaryBadge} ▾` : '🎨 画面基调 ▾'}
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
        )}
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
      {batchPrompting && (
        <div className="clean-topbar-progress-line" role="progressbar" aria-valuenow={promptPct}>
          <div className="clean-topbar-progress-fill" style={{ width: `${promptPct}%` }} />
        </div>
      )}
    </header>
  );
}
