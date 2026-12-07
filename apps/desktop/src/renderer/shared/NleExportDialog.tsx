import { useEffect, useState } from 'react';
import type {
  FilmProductionApi,
  NleExportFormat,
  NleExportFrameRate,
  NleExportPreviewResponse,
  NleExportRunResponse,
  NleExportScope,
  NleMediaTransferMode,
  SceneDpLockAspectRatio,
} from '@hairuibo/ipc-contracts';
import { Dialog } from '../shell/Dialog';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';

export interface NleExportDialogProps {
  readonly projectId: string;
  readonly workId: string;
  readonly workTitle?: string | undefined;
  readonly divisionId?: string | undefined;
  readonly onClose: () => void;
}

function getOptionalFilmApi(): Partial<FilmProductionApi> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } })
    .hairuiboAPI?.film;
}

const FPS_OPTIONS: readonly { value: NleExportFrameRate; label: string }[] = [
  { value: 24, label: '24 fps（电影标准）' },
  { value: 23.976, label: '23.976 fps（NTSC 影视）' },
  { value: 25, label: '25 fps（PAL 广电）' },
  { value: 30, label: '30 fps（网络/短剧）' },
];

const ASPECT_OPTIONS: readonly { value: '' | SceneDpLockAspectRatio; label: string }[] = [
  { value: '', label: '自动（沿用摄影锁 DP Lock）' },
  { value: '2.39:1', label: '2.39:1 变形宽银幕 (2048×858)' },
  { value: '21:9', label: '21:9 电影宽屏 (2560×1080)' },
  { value: '1.85:1', label: '1.85:1 美标宽银幕 (1998×1080)' },
  { value: '16:9', label: '16:9 高清横屏 (1920×1080)' },
  { value: '9:16', label: '9:16 竖屏成片 (1080×1920)' },
];

const TRANSFER_OPTIONS: readonly { value: NleMediaTransferMode; label: string }[] = [
  { value: 'copy', label: '拷贝媒体文件到导出包（独立便携，推荐跨盘）' },
  { value: 'hardlink', label: '硬链接媒体（省空间，跨盘符时自动降级拷贝）' },
  { value: 'reference', label: '仅引用项目内原路径（零拷贝，不可移动原工程）' },
];

function formatDurationMs(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return min > 0 ? `${min} 分 ${rem} 秒` : `${rem} 秒`;
}

export function NleExportDialog({
  projectId,
  workId,
  workTitle,
  divisionId,
  onClose,
}: NleExportDialogProps): React.ReactElement {
  const feedback = useOptionalFeedback();
  const [scope, setScope] = useState<NleExportScope>(divisionId ? 'SCENE' : 'WORK');
  const [formats, setFormats] = useState<readonly NleExportFormat[]>(['FCPXML', 'OTIO']);
  const [fps, setFps] = useState<NleExportFrameRate>(24);
  const [aspectRatio, setAspectRatio] = useState<'' | SceneDpLockAspectRatio>('');
  const [transferMode, setTransferMode] = useState<NleMediaTransferMode>('copy');
  const [includeAllCoverageSetups, setIncludeAllCoverageSetups] = useState(true);
  const [includeAlternateTakes, setIncludeAlternateTakes] = useState(false);
  const [fallbackToLatestTake, setFallbackToLatestTake] = useState(true);
  const [openFolderAfterExport, setOpenFolderAfterExport] = useState(true);

  const [preview, setPreview] = useState<NleExportPreviewResponse | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<NleExportRunResponse | null>(null);

  useEffect(() => {
    const filmApi = getOptionalFilmApi();
    if (!filmApi || typeof filmApi.previewNleExport !== 'function') return;
    let alive = true;
    setPreviewing(true);
    setErrorMsg(null);
    void filmApi
      .previewNleExport({
        projectId,
        workId,
        scope: divisionId ? scope : 'WORK',
        ...(scope === 'SCENE' && divisionId ? { divisionId } : {}),
        fps,
        ...(aspectRatio ? { aspectRatio } : {}),
        includeAllCoverageSetups,
        includeAlternateTakes,
        fallbackToLatestTake,
      })
      .then((res) => {
        if (alive) setPreview(res);
      })
      .catch((err) => {
        if (alive) setErrorMsg(describeIpcError(err));
      })
      .finally(() => {
        if (alive) setPreviewing(false);
      });
    return () => {
      alive = false;
    };
  }, [
    projectId,
    workId,
    divisionId,
    scope,
    fps,
    aspectRatio,
    includeAllCoverageSetups,
    includeAlternateTakes,
    fallbackToLatestTake,
  ]);

  const toggleFormat = (fmt: NleExportFormat): void => {
    setFormats((prev) =>
      prev.includes(fmt) ? prev.filter((item) => item !== fmt) : [...prev, fmt],
    );
  };

  const handleRunExport = async (): Promise<void> => {
    if (exporting || formats.length === 0) return;
    const filmApi = getOptionalFilmApi();
    if (!filmApi || typeof filmApi.runNleExport !== 'function') {
      feedback?.toast('当前版本尚未接入 NLE 导出接口');
      return;
    }
    setExporting(true);
    setErrorMsg(null);
    try {
      const res = await filmApi.runNleExport({
        projectId,
        workId,
        scope: divisionId ? scope : 'WORK',
        ...(scope === 'SCENE' && divisionId ? { divisionId } : {}),
        fps,
        ...(aspectRatio ? { aspectRatio } : {}),
        includeAllCoverageSetups,
        includeAlternateTakes,
        fallbackToLatestTake,
        formats,
        mediaTransferMode: transferMode,
        openFolderAfterExport,
      });
      setResult(res);
      if (res.cancelled) {
        feedback?.toast('已取消选择导出目录');
      } else {
        feedback?.toast(`NLE 工程包已导出至 ${res.outputDirName ?? ''}`);
      }
    } catch (err) {
      const msg = describeIpcError(err);
      setErrorMsg(msg);
      feedback?.toast(msg);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog
      title="导出专业非编工程（FCPXML 1.10 / OTIO）"
      lead={
        workTitle
          ? `作品「${workTitle}」· 支持 DaVinci Resolve / Final Cut Pro / Premiere 整帧时间线互通`
          : '支持 DaVinci Resolve / Final Cut Pro / Premiere 整帧时间线互通'
      }
      wide
      busy={exporting}
      onClose={onClose}
      dataOdId="nle-export-dialog"
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={exporting}
            onClick={onClose}
          >
            关闭
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="nle-export-run-btn"
            disabled={exporting || formats.length === 0}
            onClick={() => void handleRunExport()}
          >
            {exporting ? '正在打包导出…' : '选择目录并导出 NLE 工程'}
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>导出范围</span>
            <select
              value={divisionId ? scope : 'WORK'}
              disabled={!divisionId || exporting}
              onChange={(e) => setScope(e.target.value as NleExportScope)}
            >
              <option value="WORK">整部作品连续时间线</option>
              {divisionId && <option value="SCENE">仅当前场次 / 分集</option>}
            </select>
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>时间基帧率</span>
            <select
              value={String(fps)}
              disabled={exporting}
              onChange={(e) => setFps(Number(e.target.value) as NleExportFrameRate)}
            >
              {FPS_OPTIONS.map((opt) => (
                <option key={opt.value} value={String(opt.value)}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>画幅尺寸</span>
            <select
              value={aspectRatio}
              disabled={exporting}
              onChange={(e) => setAspectRatio(e.target.value as '' | SceneDpLockAspectRatio)}
            >
              {ASPECT_OPTIONS.map((opt) => (
                <option key={opt.value || 'auto'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>媒体文件打包方式</span>
            <select
              value={transferMode}
              disabled={exporting}
              onChange={(e) => setTransferMode(e.target.value as NleMediaTransferMode)}
            >
              {TRANSFER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 12 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={formats.includes('FCPXML')}
              disabled={exporting}
              onChange={() => toggleFormat('FCPXML')}
            />
            FCPXML 1.10 (.fcpxml)
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={formats.includes('OTIO')}
              disabled={exporting}
              onChange={() => toggleFormat('OTIO')}
            />
            OpenTimelineIO (.otio)
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={includeAllCoverageSetups}
              disabled={exporting}
              onChange={(e) => setIncludeAllCoverageSetups(e.target.checked)}
            />
            同拍多机位自动叠轨 (lane=1..N)
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={includeAlternateTakes}
              disabled={exporting}
              onChange={(e) => setIncludeAlternateTakes(e.target.checked)}
            />
            包含备选 Take
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={fallbackToLatestTake}
              disabled={exporting}
              onChange={(e) => setFallbackToLatestTake(e.target.checked)}
            />
            未标保底时回退最新样片
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={openFolderAfterExport}
              disabled={exporting}
              onChange={(e) => setOpenFolderAfterExport(e.target.checked)}
            />
            导出后打开目录
          </label>
        </div>

        <div
          data-testid="nle-export-preview"
          style={{
            border: '1px solid var(--line, #2a2f3a)',
            borderRadius: 8,
            padding: 10,
            fontSize: 12,
            display: 'grid',
            gap: 6,
          }}
        >
          <strong>
            {previewing
              ? '正在扫描选片室成片与机位轨…'
              : preview
                ? `序列预检：${preview.sequenceName} · ${preview.width}×${preview.height} (${preview.aspectRatio}) · ${preview.fps} fps`
                : '等待读取序列预览'}
          </strong>
          {preview && (
            <div style={{ color: 'var(--muted, #9aa4b2)' }}>
              {preview.sceneCount} 场 / {preview.segmentCount} 段 · V1 主轨 {preview.primaryClipCount}{' '}
              段 · 多机位叠轨 {preview.overlayClipCount} 条 · 穿帮/审片标记 {preview.totalMarkerCount}{' '}
              个 · 预计总长 {formatDurationMs(preview.estimatedDurationMs)}
            </div>
          )}
          {preview && preview.warnings.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--warn, #d99b26)' }}>
              {preview.warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          )}
        </div>

        {errorMsg && (
          <div role="alert" style={{ color: 'var(--danger, #e5534b)', fontSize: 12 }}>
            {errorMsg}
          </div>
        )}

        {result && (
          <div
            data-testid="nle-export-result"
            style={{
              border: '1px solid var(--line, #2a2f3a)',
              borderRadius: 8,
              padding: 10,
              fontSize: 12,
              display: 'grid',
              gap: 4,
            }}
          >
            {result.cancelled ? (
              <span>已取消选择保存目录，未导出任何 NLE 文件。</span>
            ) : (
              <>
                <strong>导出完成：{result.outputDirName}</strong>
                <span>
                  文件：
                  {[result.fcpxmlFileName, result.otioFileName, result.manifestFileName]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span>
                  主轨 {result.primaryClipCount} · 叠轨 {result.overlayClipCount} · 拷贝{' '}
                  {result.copiedCount} · 硬链接 {result.hardlinkedCount}
                  {result.fallbackCopiedCount > 0
                    ? ` · 跨盘降级拷贝 ${result.fallbackCopiedCount}`
                    : ''}
                  {result.referencedCount > 0 ? ` · 引用 ${result.referencedCount}` : ''}
                </span>
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
