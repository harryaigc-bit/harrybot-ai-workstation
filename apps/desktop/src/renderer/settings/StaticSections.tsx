/**
 * 总设置 sections:
 * - 账号 (s-acct) & 订阅 (s-sub) stay untouched placeholders (`暂未开放`).
 * - 版本与本地升级 (s-update), 日志与诊断 (s-log), 关于 / 帮助 (s-about) are fully wired.
 */
import { useCallback, useEffect, useState } from 'react';
import type { AppVersionInfo } from '@hairuibo/shared-types';
import type { LogsOverview, StorageOverview } from '../../shared/app-preferences';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import type { IconName } from '../shell/icons.data';
import { describeIpcError } from '../shell/ipc-error';
import type { ShellModuleId } from '../shell/shell-types';
import {
  SettingsAlert,
  SettingsEmptyState,
  SettingsSectionHeader,
} from './SettingsPrimitives';
import { formatBytes } from './StorageCacheSections';
import { GitHubUpdateControls } from './GitHubUpdateControls';

interface PlaceholderProps {
  readonly id: string;
  readonly odId: string;
  readonly icon: IconName;
  readonly groupEyebrow?: string;
  readonly className?: string;
  readonly title: string;
  readonly lead: string;
  readonly text: string;
  readonly tag: '待确认' | '暂未开放';
}

function PlaceholderSection({
  id,
  odId,
  icon,
  groupEyebrow,
  className = 'sec',
  title,
  lead,
  text,
  tag,
}: PlaceholderProps): React.ReactElement {
  return (
    <section className={className} id={id} data-od-id={odId}>
      <SettingsSectionHeader
        icon={icon}
        tone="neutral"
        groupEyebrow={groupEyebrow}
        title={title}
        lead={lead}
      />
      <div className="group">
        <div className="item">
          <span className="t muted">{text}</span>
          <span className="tag">{tag}</span>
        </div>
      </div>
    </section>
  );
}

export const AccountSection = (): React.ReactElement => (
  <PlaceholderSection
    id="s-acct"
    odId="set-account"
    icon="user"
    groupEyebrow="系统、诊断与支持"
    className="sec is-group-start"
    title="账号"
    lead="本版本不提供账号功能。"
    text="不显示账号信息，也没有登录或退出操作。"
    tag="暂未开放"
  />
);

export const SubscriptionSection = (): React.ReactElement => (
  <PlaceholderSection
    id="s-sub"
    odId="set-subscription"
    icon="star"
    title="订阅"
    lead="本版本不提供订阅功能。"
    text="不显示套餐、余额、额度或支付信息。"
    tag="暂未开放"
  />
);

export function UpdateSection(): React.ReactElement {
  const { toast } = useFeedback();
  const [info, setInfo] = useState<AppVersionInfo | null>(null);
  const [storage, setStorage] = useState<StorageOverview | null>(null);

  useEffect(() => {
    let alive = true;
    window.hairuiboAPI
      ?.getAppVersion?.()
      .then((value) => {
        if (alive) setInfo(value);
      })
      .catch(() => {
        if (alive) setInfo(null);
      });
    window.hairuiboPreferences
      ?.getStorageOverview?.()
      .then((value) => {
        if (alive) setStorage(value);
      })
      .catch(() => {
        if (alive) setStorage(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  const openDir = (key: 'software' | 'userData'): void => {
    const fn = window.hairuiboPreferences?.openStoragePath;
    if (typeof fn !== 'function') {
      toast('当前环境暂不支持打开本地目录');
      return;
    }
    void fn(key)
      .then((res) => {
        if (!res.ok) toast(res.error ?? '无法打开目录');
      })
      .catch((err) => toast(describeIpcError(err)));
  };

  const versionSummary = info
    ? `哈睿波特 AI 工作站 v${info.version} (Electron ${info.electronVersion || '-'} · Chrome ${info.chromeVersion || '-'} · Node ${info.nodeVersion || '-'})`
    : '哈睿波特 AI 工作站';

  return (
    <section className="sec" id="s-update" data-od-id="set-update">
      <SettingsSectionHeader
        icon="download"
        title="版本与本地升级"
        lead="检查 GitHub 发布、下载并覆盖安装，保留本地创作数据。"
      />
      <div className="group">
        <div className="item">
          <span className="t">
            <b>当前已安装版本</b>
            <small>
              {info
                ? `v${info.version} · Electron ${info.electronVersion || '-'} · Node ${info.nodeVersion || '-'}`
                : '正在读取版本信息…'}
            </small>
          </span>
          <div className="set-inline-actions">
            <span className="set-badge ok">{info ? `v${info.version}` : '读取中'}</span>
            <button
              type="button"
              className="btn btn-ghost sm"
              data-od-id="set-update-copy-version"
              onClick={() =>
                void navigator.clipboard
                  .writeText(versionSummary)
                  .then(() => toast('已复制版本信息'))
                  .catch(() => toast('复制失败'))
              }
            >
              <Icon name="copy" size={13} /> 复制版本信息
            </button>
          </div>
        </div>
        <GitHubUpdateControls />
        <div className="item">
          <span className="t">
            <b>覆盖升级与便携数据保护</b>
            <small>
              {storage?.mode === 'portable'
                ? `当前为便携模式，作品与模型保存在 ${storage.userDataDir}；安装新版本时请直接安装到同一软件目录，升级前建议备份 user-data。`
                : '运行新版 Setup 安装包直接覆盖安装目录即可保留本地项目数据。'}
            </small>
          </span>
          <div className="set-inline-actions">
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={!window.hairuiboPreferences?.openStoragePath}
              onClick={() => openDir('userData')}
            >
              打开数据目录备份
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={!window.hairuiboPreferences?.openStoragePath}
              onClick={() => openDir('software')}
            >
              打开安装目录
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function LogSection(): React.ReactElement {
  const { toast } = useFeedback();
  const prefs = window.hairuiboPreferences;
  const supported = typeof prefs?.getLogsOverview === 'function';
  const [overview, setOverview] = useState<LogsOverview | null>(null);
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [logContent, setLogContent] = useState<string>('');
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(supported);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const loadOverview = useCallback((): void => {
    const fn = window.hairuiboPreferences?.getLogsOverview;
    if (typeof fn !== 'function') {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    void fn()
      .then((data) => {
        setOverview(data);
        setSelectedFile(data.latestFileName ?? '');
        setLogContent(data.latestTail);
        setTruncated(data.truncated);
      })
      .catch((err: unknown) => setError(describeIpcError(err)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const selectFile = async (fileName: string): Promise<void> => {
    setSelectedFile(fileName);
    const reader = window.hairuiboPreferences?.readLogFile;
    if (!fileName || typeof reader !== 'function') return;
    setLoading(true);
    try {
      const res = await reader(fileName);
      setLogContent(res.content);
      setTruncated(res.truncated);
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setLoading(false);
    }
  };

  const copyDiagnosticSummary = (): void => {
    const rt = overview?.runtime;
    const summary = [
      `哈睿波特 AI 工作站诊断摘要`,
      `版本: ${rt?.appVersion ?? '-'} | 平台: ${rt?.platform ?? '-'} | 存储模式: ${rt?.storageMode ?? '-'}`,
      `Electron: ${rt?.electron ?? '-'} | Chrome: ${rt?.chrome ?? '-'} | Node: ${rt?.node ?? '-'}`,
      `原生数据库 (better-sqlite3): ${overview?.nativeDb.ok ? 'OK' : `FAIL (${overview?.nativeDb.detail ?? '未知'})`}`,
      `日志目录: ${overview?.logsDir ?? '-'}`,
      selectedFile ? `--- ${selectedFile} 末尾日志 ---\n${logContent}` : '暂无日志文件',
    ].join('\n');
    void navigator.clipboard
      .writeText(summary)
      .then(() => toast('已复制诊断摘要到剪贴板'))
      .catch(() => toast('复制诊断摘要失败'));
  };

  const handleClearLogs = async (): Promise<void> => {
    const cleaner = window.hairuiboPreferences?.clearLogs;
    if (typeof cleaner !== 'function' || clearing) return;
    setClearing(true);
    try {
      const res = await cleaner();
      toast(
        res.removedFiles > 0
          ? `已清理 ${res.removedFiles} 个日志文件，释放 ${formatBytes(res.freedBytes)}`
          : res.skippedFiles > 0
            ? '当前日志文件正在占用，已跳过清理'
            : '暂无可清理的日志文件',
      );
      setConfirmClear(false);
      loadOverview();
    } catch (err) {
      toast(describeIpcError(err));
    } finally {
      setClearing(false);
    }
  };

  return (
    <section className="sec" id="s-log" data-od-id="set-log">
      <SettingsSectionHeader
        icon="file"
        title="日志与诊断"
        lead="查看主进程启动诊断日志、数据库原生模块状态，并一键导出排查摘要。"
      />
      {!supported ? (
        <div className="group">
          <SettingsEmptyState
            icon="file"
            title="运行日志接口不可用"
            description="当前环境未接入运行日志诊断接口。"
          />
        </div>
      ) : error ? (
        <SettingsAlert
          tone="bad"
          role="alert"
          title="无法读取日志与诊断信息"
          message={error}
          action={
            <button type="button" className="btn btn-secondary sm" onClick={loadOverview}>
              重试
            </button>
          }
        />
      ) : (
        <div className="set-log-panel">
          <div className="group">
            <div className="item">
              <span className="t">
                <b>原生数据库模块（better-sqlite3）</b>
                <small>
                  {overview
                    ? overview.nativeDb.ok
                      ? '运行时 ABI 检查通过，可正常读写本地项目与角色库。'
                      : overview.nativeDb.detail || '模块加载失败，请查看下方日志。'
                    : '正在检查运行环境…'}
                </small>
              </span>
              <span
                className={`set-badge ${
                  !overview ? '' : overview.nativeDb.ok ? 'ok' : 'bad'
                }`}
                data-od-id="set-log-native-status"
              >
                {!overview ? '检查中…' : overview.nativeDb.ok ? '运行正常' : '异常'}
              </span>
            </div>

            <div className="item storage-path-item">
              <div className="t">
                <b>日志目录与文件</b>
                <small>
                  {overview
                    ? `${overview.files.length} 个文件 · 共 ${formatBytes(overview.totalBytes)}`
                    : '正在扫描日志目录…'}
                </small>
                {overview?.logsDir && (
                  <div className="set-path-chip-row">
                    <span className="path set-path-chip">{overview.logsDir}</span>
                  </div>
                )}
              </div>
              <div className="storage-actions">
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="set-log-refresh"
                  disabled={loading}
                  onClick={loadOverview}
                >
                  {loading ? '读取中…' : '刷新日志'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="set-log-copy"
                  disabled={!overview}
                  onClick={copyDiagnosticSummary}
                >
                  复制诊断摘要
                </button>
                {prefs?.openStoragePath && (
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() =>
                      void prefs
                        .openStoragePath!('logs')
                        .then((r) => {
                          if (!r.ok) toast(r.error ?? '无法打开日志目录');
                        })
                        .catch((err) => toast(describeIpcError(err)))
                    }
                  >
                    打开日志目录
                  </button>
                )}
                {prefs?.clearLogs && (
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    data-od-id="set-log-clear"
                    disabled={clearing || (overview?.files.length ?? 0) === 0}
                    onClick={() => setConfirmClear(true)}
                  >
                    清理历史日志
                  </button>
                )}
              </div>
              {confirmClear && (
                <div className="storage-inline-confirm" data-od-id="set-log-confirm-bar">
                  <span>确认清理全部运行日志文件？不会影响任何项目数据库或设置。</span>
                  <div className="storage-actions">
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={clearing}
                      onClick={() => setConfirmClear(false)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger sm"
                      data-od-id="set-log-confirm-clear"
                      disabled={clearing}
                      onClick={() => void handleClearLogs()}
                    >
                      {clearing ? '清理中…' : '确认清理'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {overview && overview.files.length > 0 && (
              <div className="item" style={{ display: 'block' }}>
                <div className="set-log-toolbar">
                  <label className="set-log-file-label">
                    <span>日志文件</span>
                    <span className="select-wrap" style={{ width: 240 }}>
                      <select
                        className="select"
                        aria-label="选择日志文件"
                        data-od-id="set-log-file-select"
                        value={selectedFile}
                        onChange={(event) => void selectFile(event.target.value)}
                      >
                        {overview.files.map((file) => (
                          <option key={file.name} value={file.name}>
                            {file.name} ({formatBytes(file.sizeBytes)})
                          </option>
                        ))}
                      </select>
                    </span>
                  </label>
                  {truncated && <span className="tag">仅显示最近 150 行 / 48 KB</span>}
                </div>
                <pre className="set-log-viewer" data-od-id="set-log-viewer">
                  {logContent || '（该日志文件暂无内容）'}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

const HELP_WORKFLOW_STEPS: readonly {
  readonly num: string;
  readonly title: string;
  readonly desc: string;
  readonly module: ShellModuleId;
}[] = [
  {
    num: '01',
    title: '写作台写剧本',
    desc: '导入或编写剧本与场次结构',
    module: 'writing',
  },
  {
    num: '02',
    title: '角色库建资产',
    desc: '生成四视图、声纹与关联道具',
    module: 'characters',
  },
  {
    num: '03',
    title: '提示词出分镜',
    desc: '结合导演内核生成连续分镜提示词',
    module: 'prompts',
  },
  {
    num: '04',
    title: '作品集排时间线',
    desc: '管理分段素材与生成视频预览',
    module: 'portfolio',
  },
  {
    num: '05',
    title: '工作流联调跑图',
    desc: 'AI 助手 · Colab 算力 · ComfyUI',
    module: 'workflow',
  },
];

export function AboutSection({
  navigate,
  onJumpSection,
}: {
  readonly navigate?: (target: ShellModuleId, subRoute?: string | null) => void;
  readonly onJumpSection?: (sectionId: string) => void;
} = {}): React.ReactElement {
  const [info, setInfo] = useState<AppVersionInfo | null>(null);
  useEffect(() => {
    let alive = true;
    window.hairuiboAPI
      ?.getAppVersion?.()
      .then((value) => {
        if (alive) setInfo(value);
      })
      .catch(() => {
        if (alive) setInfo(null);
      });
    return () => {
      alive = false;
    };
  }, []);
  return (
    <section className="sec" id="s-about" data-od-id="set-about" style={{ paddingBottom: 20 }}>
      <SettingsSectionHeader
        icon="help"
        title="关于 / 帮助"
        lead="工作站运行时版本信息、标准创作流水线快速引导与常见问题排查。"
      />

      <div className="set-kv-grid">
        <div className="set-kv-cell">
          <span>软件版本</span>
          <strong>{info ? info.version : '读取中…'}</strong>
        </div>
        <div className="set-kv-cell">
          <span>Electron</span>
          <strong>{info?.electronVersion || '桌面环境'}</strong>
        </div>
        <div className="set-kv-cell">
          <span>Chromium</span>
          <strong>{info?.chromeVersion || '-'}</strong>
        </div>
        <div className="set-kv-cell">
          <span>Node.js · 平台</span>
          <strong>{info?.nodeVersion ? `${info.nodeVersion} · Win` : 'Windows 桌面端'}</strong>
        </div>
      </div>

      <h3 className="set-help-subhead">创作流水线快速上手</h3>
      <div className="set-help-steps" data-od-id="set-help-steps">
        {HELP_WORKFLOW_STEPS.map((step) => (
          <button
            key={step.module}
            type="button"
            className="set-help-step"
            data-od-id={`set-help-step-${step.module}`}
            onClick={() => navigate?.(step.module)}
          >
            <span className="set-help-step-num">{step.num}</span>
            <strong>{step.title}</strong>
            <small>{step.desc}</small>
          </button>
        ))}
      </div>

      <h3 className="set-help-subhead">常见问题与快捷入口</h3>
      <div className="set-faq-list" data-od-id="set-help-faq">
        <details className="set-disclosure set-faq-item">
          <summary>
            <span className="set-disclosure-chev" aria-hidden="true">
              <Icon name="chevR" size={14} />
            </span>
            <span>如何免填 API Key 直接使用 Codex 或反重力（agy）AI 助手？</span>
          </summary>
          <div className="set-faq-body">
            <span>前往「CLI 与 MCP 接入」一键安装并登录 Codex CLI 或 Antigravity CLI，工作站助手会自动免 Key 接管。</span>
            {onJumpSection && (
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() => onJumpSection('s-agent')}
              >
                跳转 CLI 与 MCP
              </button>
            )}
          </div>
        </details>
        <details className="set-disclosure set-faq-item">
          <summary>
            <span className="set-disclosure-chev" aria-hidden="true">
              <Icon name="chevR" size={14} />
            </span>
            <span>重装或转移电脑时，如何完整备份作品集与参考库？</span>
          </summary>
          <div className="set-faq-body">
            <span>
              便携模式下全部作品、角色与声纹模型均在 <code>user-data</code> 目录。升级直接覆盖主程序即可，重装前先在「存储路径」复制备份该目录。
            </span>
            {onJumpSection && (
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() => onJumpSection('s-path')}
              >
                跳转存储路径
              </button>
            )}
          </div>
        </details>
        <details className="set-disclosure set-faq-item">
          <summary>
            <span className="set-disclosure-chev" aria-hidden="true">
              <Icon name="chevR" size={14} />
            </span>
            <span>遇到提示词或数据库连接异常时如何定位问题？</span>
          </summary>
          <div className="set-faq-body">
            <span>
              可在「日志与诊断」实时查看 <code>startup-diagnostics.log</code> 并一键复制诊断摘要反馈排查。
            </span>
            {onJumpSection && (
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() => onJumpSection('s-log')}
              >
                跳转日志与诊断
              </button>
            )}
          </div>
        </details>
      </div>
    </section>
  );
}
