/**
 * 总设置 sections backed by real Main storage inspection and cache maintenance:
 * 存储路径 (s-path) & 缓存 (s-cache).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CacheCategoryKey,
  StorageMode,
  StorageOverview,
  StoragePathKey,
} from '../../shared/app-preferences';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import {
  SettingsAlert,
  SettingsEmptyState,
  SettingsSectionHeader,
} from './SettingsPrimitives';

const REFRESH_EVENT = 'hairuibo:storage-overview-refresh';

const STORAGE_COLORS: readonly string[] = [
  '#3b82f6',
  '#10b981',
  '#8b5cf6',
  '#f59e0b',
  '#06b6d4',
  '#ec4899',
  '#71717a',
];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function storageModeLabel(mode: StorageMode): string {
  if (mode === 'portable') return '便携模式 · 与软件同目录';
  if (mode === 'env') return '环境变量隔离目录';
  return '系统默认目录';
}

function notifyOverviewRefresh(): void {
  window.dispatchEvent(new Event(REFRESH_EVENT));
}

function useStorageOverview(): {
  readonly supported: boolean;
  readonly loading: boolean;
  readonly overview: StorageOverview | null;
  readonly error: string | null;
  readonly refresh: () => void;
} {
  const fetcher = window.hairuiboPreferences?.getStorageOverview;
  const supported = typeof fetcher === 'function';
  const [overview, setOverview] = useState<StorageOverview | null>(null);
  const [loading, setLoading] = useState(supported);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((): void => {
    const fn = window.hairuiboPreferences?.getStorageOverview;
    if (typeof fn !== 'function') {
      setOverview(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    void fn()
      .then((data) => {
        setOverview(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        setError(describeIpcError(err));
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    load();
    const onRefresh = (): void => load();
    window.addEventListener(REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(REFRESH_EVENT, onRefresh);
  }, [load]);

  return { supported, loading, overview, error, refresh: load };
}

interface UsageSegment {
  readonly key: string;
  readonly label: string;
  readonly bytes: number;
  readonly color: string;
}

function UsageBar({
  totalBytes,
  segments,
}: {
  readonly totalBytes: number;
  readonly segments: readonly UsageSegment[];
}): React.ReactElement | null {
  const visible = segments.filter((seg) => seg.bytes > 0);
  if (totalBytes <= 0 || visible.length === 0) return null;
  const sum = Math.max(
    totalBytes,
    visible.reduce((acc, item) => acc + item.bytes, 0),
  );
  return (
    <div className="set-usage-wrap">
      <div className="set-usage-bar" aria-hidden="true">
        {visible.map((seg) => (
          <span
            key={seg.key}
            className="set-usage-seg"
            style={{
              flexGrow: Math.max(0.02, seg.bytes / sum),
              background: seg.color,
            }}
            title={`${seg.label}：${formatBytes(seg.bytes)}`}
          />
        ))}
      </div>
      <div className="set-usage-legend">
        {visible.map((seg) => (
          <span className="set-usage-legend-item" key={seg.key}>
            <span className="set-usage-dot" style={{ background: seg.color }} aria-hidden="true" />
            <span>
              {seg.label} · {formatBytes(seg.bytes)}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function StorageSection(): React.ReactElement {
  const { toast } = useFeedback();
  const { supported, loading, overview, error, refresh } = useStorageOverview();
  const [openingKey, setOpeningKey] = useState<StoragePathKey | null>(null);

  const storageSegments = useMemo<UsageSegment[]>(() => {
    if (!overview) return [];
    const childKeys = overview.locations.filter(
      (loc) => loc.key !== 'userData' && loc.key !== 'software' && loc.sizeBytes > 0,
    );
    const knownSum = childKeys.reduce((acc, loc) => acc + loc.sizeBytes, 0);
    const otherBytes = Math.max(0, overview.totalUserDataBytes - knownSum);
    const list: UsageSegment[] = childKeys.map((loc, idx) => ({
      key: loc.key,
      label: loc.label,
      bytes: loc.sizeBytes,
      color: STORAGE_COLORS[idx % (STORAGE_COLORS.length - 1)]!,
    }));
    if (otherBytes > 0) {
      list.push({
        key: 'other',
        label: '运行配置与其他',
        bytes: otherBytes,
        color: STORAGE_COLORS[STORAGE_COLORS.length - 1]!,
      });
    }
    return list;
  }, [overview]);

  const openDirectory = async (key: StoragePathKey): Promise<void> => {
    const opener = window.hairuiboPreferences?.openStoragePath;
    if (typeof opener !== 'function') {
      toast('当前环境暂不支持打开本地目录');
      return;
    }
    setOpeningKey(key);
    try {
      const result = await opener(key);
      if (!result.ok) {
        toast(result.error ?? '无法打开该目录');
      }
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setOpeningKey(null);
    }
  };

  return (
    <section className="sec is-group-start" id="s-path" data-od-id="set-storage">
      <SettingsSectionHeader
        icon="folder"
        groupEyebrow="存储、缓存与快捷键"
        title="存储路径"
        lead="当前应用的数据根目录、项目工作区、参考素材库、AI 助手数据与运行日志位置。"
      />
      {!supported ? (
        <div className="group">
          <SettingsEmptyState
            icon="folder"
            title="存储路径接口不可用"
            description="当前环境未接入存储路径查看接口。"
          />
        </div>
      ) : error ? (
        <SettingsAlert
          tone="bad"
          role="alert"
          title="无法读取存储路径"
          message={error}
          action={
            <button type="button" className="btn btn-secondary sm" onClick={refresh}>
              重试
            </button>
          }
        />
      ) : (
        <>
          <div className="group">
            <div className="item">
              <span className="t">
                <b>数据存放模式</b>
                <small>
                  {overview
                    ? `应用数据目录总计占用：${formatBytes(overview.totalUserDataBytes)}`
                    : '正在统计目录占用…'}
                </small>
              </span>
              <div className="storage-actions">
                {overview && (
                  <span className="tag" data-od-id="set-storage-mode-tag">
                    {storageModeLabel(overview.mode)}
                  </span>
                )}
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="set-storage-refresh"
                  disabled={loading}
                  onClick={refresh}
                >
                  {loading ? '统计中…' : '刷新'}
                </button>
              </div>
            </div>
            {overview && (
              <UsageBar totalBytes={overview.totalUserDataBytes} segments={storageSegments} />
            )}
            {overview?.locations.map((item) => (
              <div className="item storage-path-item" key={item.key}>
                <div className="t">
                  <b>{item.label}</b>
                  <small>{item.description}</small>
                  <div className="set-path-chip-row">
                    <span className="path set-path-chip" data-od-id={`set-storage-path-${item.key}`}>
                      {item.path}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost sm"
                      data-od-id={`set-storage-copy-${item.key}`}
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(item.path)
                          .then(() => toast(`已复制「${item.label}」路径`))
                          .catch(() => toast('复制路径失败'))
                      }
                    >
                      <Icon name="copy" size={12} /> 复制路径
                    </button>
                  </div>
                </div>
                <div className="storage-actions">
                  <span className="storage-meta">
                    {item.exists
                      ? `${formatBytes(item.sizeBytes)} · ${item.fileCount} 个文件`
                      : '尚未创建'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    data-od-id={`set-storage-open-${item.key}`}
                    disabled={openingKey === item.key}
                    onClick={() => void openDirectory(item.key)}
                  >
                    {openingKey === item.key ? '打开中…' : '打开目录'}
                  </button>
                </div>
              </div>
            ))}
          </div>
          {overview?.mode === 'portable' && (
            <p className="storage-note">
              当前处于便携模式，全部项目数据库、资产与参考素材库都存放在软件目录内的 user-data
              文件夹中；卸载或覆盖重装软件前请先备份该文件夹。
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function CacheSection(): React.ReactElement {
  const { toast } = useFeedback();
  const { supported, loading, overview, error, refresh } = useStorageOverview();
  const [confirmKey, setConfirmKey] = useState<CacheCategoryKey | null>(null);
  const [clearingKey, setClearingKey] = useState<CacheCategoryKey | null>(null);

  const clearCache = async (key: CacheCategoryKey): Promise<void> => {
    const cleaner = window.hairuiboPreferences?.clearCacheCategory;
    if (typeof cleaner !== 'function') {
      toast('当前环境暂不支持清理缓存');
      return;
    }
    setClearingKey(key);
    try {
      const result = await cleaner(key);
      if (result.removedFiles === 0 && result.skippedFiles > 0) {
        toast(
          key === 'directorTemp'
            ? '本次运行或近期的解包文件已保留'
            : '缓存文件当前正被程序占用，可退出重开后再清理',
        );
      } else if (result.removedFiles === 0) {
        toast('没有可清理的缓存文件');
      } else {
        const skippedNote =
          result.skippedFiles > 0
            ? `（另有 ${result.skippedFiles} 个${key === 'directorTemp' ? '解包文件已保留' : '占用中文件已跳过'}）`
            : '';
        toast(`已清理 ${result.removedFiles} 个文件，释放 ${formatBytes(result.freedBytes)}${skippedNote}`);
      }
      setConfirmKey(null);
      notifyOverviewRefresh();
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setClearingKey(null);
    }
  };

  const totalCacheBytes = (overview?.caches ?? []).reduce((sum, item) => sum + item.sizeBytes, 0);
  const totalCacheFiles = (overview?.caches ?? []).reduce((sum, item) => sum + item.fileCount, 0);
  const cacheSegments: UsageSegment[] = (overview?.caches ?? []).map((item, idx) => ({
    key: item.key,
    label: item.label,
    bytes: item.sizeBytes,
    color: STORAGE_COLORS[idx % STORAGE_COLORS.length]!,
  }));

  return (
    <section className="sec" id="s-cache" data-od-id="set-cache">
      <SettingsSectionHeader
        icon="trash"
        title="缓存"
        lead="分类查看并安全清理可再生缓存（不会影响任何项目数据库、剧本或已入库资产）。"
      />
      {!supported ? (
        <div className="group">
          <SettingsEmptyState
            icon="trash"
            title="缓存统计接口不可用"
            description="当前环境未接入缓存统计与清理接口。"
          />
        </div>
      ) : error ? (
        <SettingsAlert
          tone="bad"
          role="alert"
          title="无法读取缓存状态"
          message={error}
          action={
            <button type="button" className="btn btn-secondary sm" onClick={refresh}>
              重试
            </button>
          }
        />
      ) : (
        <div className="group">
          <div className="item">
            <span className="t">
              <b>可清理缓存总计</b>
              <small>
                {overview
                  ? `${formatBytes(totalCacheBytes)} · ${totalCacheFiles} 个文件`
                  : '正在统计缓存…'}
              </small>
            </span>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="set-cache-refresh"
              disabled={loading || clearingKey !== null}
              onClick={refresh}
            >
              {loading ? '统计中…' : '刷新'}
            </button>
          </div>
          {overview && <UsageBar totalBytes={totalCacheBytes} segments={cacheSegments} />}
          {overview?.caches.map((item) => {
            const isConfirming = confirmKey === item.key;
            const isClearing = clearingKey === item.key;
            return (
              <div className="item storage-path-item" key={item.key}>
                <div className="t">
                  <b>{item.label}</b>
                  <small>{item.description}</small>
                  <div className="set-path-chip-row">
                    <span className="path set-path-chip">{item.path}</span>
                  </div>
                </div>
                <div className="storage-actions">
                  <span className="storage-meta">
                    {item.fileCount > 0
                      ? `${formatBytes(item.sizeBytes)} · ${item.fileCount} 个文件`
                      : '0 B · 无缓存'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    data-od-id={`set-cache-clear-${item.key}`}
                    disabled={clearingKey !== null || item.fileCount === 0}
                    onClick={() => setConfirmKey(item.key)}
                  >
                    {isClearing ? '清理中…' : '清理'}
                  </button>
                </div>
                {isConfirming && (
                  <div
                    className="storage-inline-confirm"
                    data-od-id={`set-cache-confirm-bar-${item.key}`}
                  >
                    <span>
                      确认清理“{item.label}”？仅移除临时与预览缓存，不会影响项目数据与已入库资产。
                    </span>
                    <div className="storage-actions">
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        disabled={isClearing}
                        onClick={() => setConfirmKey(null)}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger sm"
                        data-od-id={`set-cache-confirm-${item.key}`}
                        disabled={isClearing}
                        onClick={() => void clearCache(item.key)}
                      >
                        {isClearing ? '清理中…' : '确认清理'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
