import { useEffect, useState } from 'react';
import type {
  FilmProductionApi,
  SceneDpLockAspectRatio,
  SceneDpLockDofStyle,
  SceneDpLockDto,
} from '@hairuibo/ipc-contracts';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';

export interface SceneDpLockCardProps {
  readonly projectId: string;
  readonly sceneId: string;
  readonly workCategory?: 'MOVIE' | 'SHORT_DRAMA' | null;
  readonly readOnly?: boolean;
  readonly previousSceneId?: string | null;
  readonly compact?: boolean;
  readonly onUpdated?: (dpLock: SceneDpLockDto) => void;
}

const ASPECT_OPTIONS: readonly SceneDpLockAspectRatio[] = [
  '21:9',
  '2.39:1',
  '1.85:1',
  '16:9',
  '9:16',
];

const DOF_OPTIONS: readonly { value: '' | SceneDpLockDofStyle; label: string }[] = [
  { value: '', label: '未限定' },
  { value: 'SHALLOW', label: '浅景深 (Shallow)' },
  { value: 'MEDIUM', label: '中等景深 (Medium)' },
  { value: 'DEEP', label: '深景深 (Deep)' },
];

function getOptionalFilmApi(): Partial<FilmProductionApi> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } })
    .hairuiboAPI?.film;
}

export function SceneDpLockCard({
  projectId,
  sceneId,
  workCategory,
  readOnly = false,
  previousSceneId = null,
  compact = false,
  onUpdated,
}: SceneDpLockCardProps): React.ReactElement | null {
  const feedback = useOptionalFeedback();
  const toast = (msg: string) => {
    feedback?.toast(msg);
  };

  const [dpLock, setDpLock] = useState<SceneDpLockDto | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [enabled, setEnabled] = useState(true);
  const [aspectRatio, setAspectRatio] = useState<SceneDpLockAspectRatio>('21:9');
  const [keyLightDirection, setKeyLightDirection] = useState('');
  const [contrastRatio, setContrastRatio] = useState('');
  const [colorTempKelvin, setColorTempKelvin] = useState('');
  const [lutPresetId, setLutPresetId] = useState('');
  const [colorPaletteNotes, setColorPaletteNotes] = useState('');
  const [defaultFocalMm, setDefaultFocalMm] = useState('');
  const [dofStyle, setDofStyle] = useState<'' | SceneDpLockDofStyle>('');
  const [axisRuleNote, setAxisRuleNote] = useState('');
  // [FIX-5] Default OFF so copying optical settings from another scene never leaks spatial anchors/blocking.
  const [includeSpatialAnchors, setIncludeSpatialAnchors] = useState(false);

  const applyRow = (row: SceneDpLockDto | null) => {
    setDpLock(row);
    if (!row) {
      setEnabled(true);
      setAspectRatio('21:9');
      setKeyLightDirection('');
      setContrastRatio('');
      setColorTempKelvin('');
      setLutPresetId('');
      setColorPaletteNotes('');
      setDefaultFocalMm('');
      setDofStyle('');
      setAxisRuleNote('');
      return;
    }
    setEnabled(row.enabled);
    setAspectRatio(row.aspectRatio);
    setKeyLightDirection(row.keyLightDirection ?? '');
    setContrastRatio(row.contrastRatio ?? '');
    setColorTempKelvin(row.colorTempKelvin !== null ? String(row.colorTempKelvin) : '');
    setLutPresetId(row.lutPresetId ?? '');
    setColorPaletteNotes(row.colorPaletteNotes ?? '');
    setDefaultFocalMm(row.defaultFocalMm !== null ? String(row.defaultFocalMm) : '');
    setDofStyle(row.dofStyle ?? '');
    setAxisRuleNote(row.axisRuleNote ?? '');
  };

  useEffect(() => {
    if (!projectId || !sceneId || workCategory === 'SHORT_DRAMA') return;
    const filmApi = getOptionalFilmApi();
    if (!filmApi || typeof filmApi.getDpLock !== 'function') {
      setLoaded(true);
      return;
    }
    let alive = true;
    setLoaded(false);
    setStatusMessage(null);
    void filmApi
      .getDpLock({ projectId, sceneId })
      .then((res) => {
        if (!alive) return;
        applyRow(res.dpLock);
        setLoaded(true);
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [projectId, sceneId, workCategory]);

  if (!projectId || !sceneId || workCategory === 'SHORT_DRAMA') return null;

  const handleSave = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!filmApi?.upsertDpLock || busy || readOnly) return;
    const parsedKelvin = colorTempKelvin.trim() ? Number(colorTempKelvin.trim()) : null;
    if (
      parsedKelvin !== null &&
      (!Number.isInteger(parsedKelvin) || parsedKelvin < 1500 || parsedKelvin > 15000)
    ) {
      toast('色温须为 1500K – 15000K 的整数');
      return;
    }
    const parsedFocal = defaultFocalMm.trim() ? Number(defaultFocalMm.trim()) : null;
    if (
      parsedFocal !== null &&
      (!Number.isInteger(parsedFocal) || parsedFocal < 12 || parsedFocal > 300)
    ) {
      toast('默认焦段须为 12mm – 300mm 的整数');
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await filmApi.upsertDpLock({
        projectId,
        sceneId,
        enabled,
        aspectRatio,
        keyLightDirection: keyLightDirection.trim() || null,
        contrastRatio: contrastRatio.trim() || null,
        colorTempKelvin: parsedKelvin,
        lutPresetId: lutPresetId.trim() || null,
        colorPaletteNotes: colorPaletteNotes.trim() || null,
        defaultFocalMm: parsedFocal,
        dofStyle: dofStyle || null,
        axisRuleNote: axisRuleNote.trim() || null,
      });
      applyRow(res.dpLock);
      setStatusMessage('摄影锁已保存');
      onUpdated?.(res.dpLock);
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusy(false);
    }
  };

  const handleSyncFromScene = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!filmApi?.syncDpLockFromScene || busy || readOnly) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await filmApi.syncDpLockFromScene({ projectId, sceneId });
      applyRow(res.dpLock);
      setStatusMessage('已从场次与地点同步参数');
      onUpdated?.(res.dpLock);
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyPrevious = async (): Promise<void> => {
    const filmApi = getOptionalFilmApi();
    if (!filmApi?.copyDpLock || !previousSceneId || busy || readOnly) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await filmApi.copyDpLock({
        projectId,
        fromSceneId: previousSceneId,
        toSceneId: sceneId,
        includeSpatialAnchors,
      });
      applyRow(res.dpLock);
      setStatusMessage(
        includeSpatialAnchors ? '已复制上一场 DP Lock（含空间锁定）' : '已复制上一场光学与色彩 DP Lock',
      );
      onUpdated?.(res.dpLock);
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusy(false);
    }
  };

  const summaryBits = dpLock?.enabled
    ? [
        dpLock.aspectRatio,
        dpLock.colorTempKelvin !== null ? `${dpLock.colorTempKelvin}K` : null,
        dpLock.defaultFocalMm !== null ? `${dpLock.defaultFocalMm}mm` : null,
        dpLock.keyLightDirection,
      ].filter(Boolean)
    : [];

  return (
    <details
      className={`dp-lock-card${compact ? ' is-compact' : ''}`}
      data-testid="scene-dp-lock-card"
      style={{
        border: '1px solid var(--line, #d8d4cb)',
        borderRadius: 10,
        padding: compact ? '8px 12px' : '12px 14px',
        background: 'var(--panel, rgba(255,255,255,0.72))',
        marginBottom: 10,
      }}
    >
      <summary
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          cursor: 'pointer',
          fontWeight: 600,
          fontSize: 13,
        }}
      >
        <span>场次摄影锁（DP Lock）</span>
        <span
          style={{
            fontSize: 12,
            fontWeight: 500,
            color: dpLock?.enabled ? 'var(--accent, #2e6b5e)' : 'var(--muted, #6f6a61)',
          }}
        >
          {!loaded
            ? '读取中…'
            : dpLock?.enabled
              ? `已启用${summaryBits.length ? ` · ${summaryBits.join(' · ')}` : ''}`
              : '未启用'}
        </span>
        {statusMessage && (
          <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--muted, #6f6a61)' }}>
            {statusMessage}
          </span>
        )}
      </summary>

      <div style={{ marginTop: 10, display: 'grid', gap: 10 }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <input
            type="checkbox"
            checked={enabled}
            disabled={readOnly || busy}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span>启用本场摄影一致性锁定（自动注入本场导演规划与提示词指纹）</span>
        </label>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: 8,
          }}
        >
          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>目标画幅</span>
            <select
              className="input"
              aria-label="DP Lock 目标画幅"
              value={aspectRatio}
              disabled={readOnly || busy}
              onChange={(e) => setAspectRatio(e.target.value as SceneDpLockAspectRatio)}
            >
              {ASPECT_OPTIONS.map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ratio}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>主光方向（Key Light）</span>
            <input
              className="input"
              aria-label="主光方向"
              placeholder="如 LEFT_45_HIGH / 侧逆冷光"
              value={keyLightDirection}
              disabled={readOnly || busy}
              onChange={(e) => setKeyLightDirection(e.target.value)}
            />
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>光比（Contrast）</span>
            <input
              className="input"
              aria-label="光比"
              placeholder="如 4:1 / 8:1"
              value={contrastRatio}
              disabled={readOnly || busy}
              onChange={(e) => setContrastRatio(e.target.value)}
            />
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>色温 (1500–15000K)</span>
            <input
              className="input"
              type="number"
              min={1500}
              max={15000}
              aria-label="色温"
              placeholder="5600"
              value={colorTempKelvin}
              disabled={readOnly || busy}
              onChange={(e) => setColorTempKelvin(e.target.value)}
            />
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>默认焦段 (12–300mm)</span>
            <input
              className="input"
              type="number"
              min={12}
              max={300}
              aria-label="默认焦段"
              placeholder="35"
              value={defaultFocalMm}
              disabled={readOnly || busy}
              onChange={(e) => setDefaultFocalMm(e.target.value)}
            />
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>景深风格</span>
            <select
              className="input"
              aria-label="景深风格"
              value={dofStyle}
              disabled={readOnly || busy}
              onChange={(e) => setDofStyle(e.target.value as '' | SceneDpLockDofStyle)}
            >
              {DOF_OPTIONS.map((opt) => (
                <option key={opt.value || 'unset'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>色彩 LUT 预设</span>
            <input
              className="input"
              aria-label="色彩 LUT 预设"
              placeholder="如 teal-amber-film"
              value={lutPresetId}
              disabled={readOnly || busy}
              onChange={(e) => setLutPresetId(e.target.value)}
            />
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            <span>180° 轴线约束</span>
            <input
              className="input"
              aria-label="180° 轴线约束"
              placeholder="如 摄影机保持在二人连线南侧"
              value={axisRuleNote}
              disabled={readOnly || busy}
              onChange={(e) => setAxisRuleNote(e.target.value)}
            />
          </label>
        </div>

        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          <span>色调与用光禁忌备注</span>
          <textarea
            className="input"
            rows={2}
            aria-label="色调与用光禁忌备注"
            placeholder="例如：冷青高光、琥珀阴影；严禁出现现代霓虹高饱和紫光"
            value={colorPaletteNotes}
            disabled={readOnly || busy}
            onChange={(e) => setColorPaletteNotes(e.target.value)}
          />
        </label>

        <div style={{ fontSize: 12, color: 'var(--muted, #6f6a61)' }}>
          空间锁定状态：{dpLock?.blockingPresetId ? '已关联走位预设' : '未关联走位预设'} ·{' '}
          {dpLock?.spatialAnchorAssetIds.length ?? 0} 项空间参考资产
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary sm"
            disabled={readOnly || busy}
            onClick={() => void handleSave()}
          >
            保存摄影锁
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={readOnly || busy}
            onClick={() => void handleSyncFromScene()}
          >
            从本场同步
          </button>
          {previousSceneId && (
            <>
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={readOnly || busy}
                onClick={() => void handleCopyPrevious()}
              >
                复制上一场 DP Lock
              </button>
              <label
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}
              >
                <input
                  type="checkbox"
                  checked={includeSpatialAnchors}
                  disabled={readOnly || busy}
                  onChange={(e) => setIncludeSpatialAnchors(e.target.checked)}
                />
                <span>同时复制空间参考图与走位预设</span>
              </label>
            </>
          )}
        </div>
      </div>
    </details>
  );
}
