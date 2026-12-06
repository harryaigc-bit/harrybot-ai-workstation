/**
 * 总设置 (U3 only, no U2): two-column Studio Settings shell with categorized sticky
 * navigation rail, Ctrl+K instant keyword filter, bottom status card, and smooth scroll-spy.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppVersionInfo } from '@hairuibo/shared-types';
import { ApiManager } from '../api-settings/ApiManager';
import { Icon } from '../shell/Icon';
import type { IconName } from '../shell/icons.data';
import type { ModuleSlotProps } from '../shell/shell-types';
import { AgentSection } from './AgentSection';
import {
  AppearanceSection,
  BaseSection,
  CharactersSection,
  ComfySection,
  TokenSection,
  VideoModelsSection,
} from './PreferenceSections';
import { SettingsSectionHeader } from './SettingsPrimitives';
import { ShortcutsSection } from './ShortcutsSection';
import {
  AboutSection,
  AccountSection,
  LogSection,
  SubscriptionSection,
  UpdateSection,
} from './StaticSections';
import { CacheSection, StorageSection } from './StorageCacheSections';
import './settings.css';

interface SettingsNavItem {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly group: string;
  readonly keywords: string;
}

const SECTIONS: readonly SettingsNavItem[] = [
  { id: 's-base', label: '基础', icon: 'sliders', group: '工作站与外观', keywords: '启动 助手 默认 悬浮球 导航 复位' },
  { id: 's-look', label: '外观', icon: 'layers', group: '工作站与外观', keywords: '浅色 深色 主题 皮肤 theme' },
  { id: 's-api', label: 'API 管理', icon: 'globe', group: 'AI 模型与 CLI / MCP', keywords: 'prompt video assistant openai deepseek gemini claude key' },
  { id: 's-agent', label: 'CLI 与 MCP', icon: 'share', group: 'AI 模型与 CLI / MCP', keywords: 'codex agy antigravity claude qwen mcp 令牌 nano kokoro 声纹' },
  { id: 's-token', label: 'Prompt / Token', icon: 'prompt', group: '创作流程与算力', keywords: '分段 时长 策略 规划 模型' },
  { id: 's-video', label: '视频模型', icon: 'video', group: '创作流程与算力', keywords: 'colabs 算力 异步 视频 model' },
  { id: 's-comfy', label: 'ComfyUI', icon: 'workflow', group: '创作流程与算力', keywords: '连接 状态 会话 工作流' },
  { id: 's-chars', label: '角色库', icon: 'users', group: '创作流程与算力', keywords: '分组 密度 标签 预设' },
  { id: 's-path', label: '存储路径', icon: 'folder', group: '存储、缓存与快捷键', keywords: 'user-data 工作区 数据库 声纹 路径' },
  { id: 's-cache', label: '缓存', icon: 'trash', group: '存储、缓存与快捷键', keywords: 'chromium 预览图 临时 清理 释放' },
  { id: 's-keys', label: '快捷键', icon: 'edit', group: '存储、缓存与快捷键', keywords: '剧本 元素 alt' },
  { id: 's-acct', label: '账号 · 暂未开放', icon: 'user', group: '系统、诊断与支持', keywords: '账号 登录' },
  { id: 's-sub', label: '订阅 · 暂未开放', icon: 'star', group: '系统、诊断与支持', keywords: '订阅 额度' },
  { id: 's-update', label: '版本与本地升级', icon: 'download', group: '系统、诊断与支持', keywords: '更新 升级 版本 备份' },
  { id: 's-log', label: '日志与诊断', icon: 'file', group: '系统、诊断与支持', keywords: 'log 诊断 原生数据库' },
  { id: 's-about', label: '关于 / 帮助', icon: 'help', group: '系统、诊断与支持', keywords: '帮助 上手 faq 版本 electron' },
];

const GROUPS: readonly string[] = [
  '工作站与外观',
  'AI 模型与 CLI / MCP',
  '创作流程与算力',
  '存储、缓存与快捷键',
  '系统、诊断与支持',
];

const FIRST_SECTION = SECTIONS[0]?.id ?? 's-base';
const LAST_SECTION = SECTIONS[SECTIONS.length - 1]?.id ?? FIRST_SECTION;

export function SettingsPage({ navigate, subRoute, active }: ModuleSlotProps): React.ReactElement {
  const bodyRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState(FIRST_SECTION);
  const [search, setSearch] = useState('');
  const [versionInfo, setVersionInfo] = useState<AppVersionInfo | null>(null);
  const [dbOk, setDbOk] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    window.hairuiboAPI
      ?.getAppVersion?.()
      .then((value) => {
        if (alive) setVersionInfo(value);
      })
      .catch(() => {
        if (alive) setVersionInfo(null);
      });
    window.hairuiboPreferences
      ?.getLogsOverview?.()
      .then((value) => {
        if (alive) setDbOk(value.nativeDb.ok);
      })
      .catch(() => {
        if (alive) setDbOk(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);

  const offsetIn = (container: HTMLElement, id: string): number | null => {
    const target = container.querySelector<HTMLElement>(`#${id}`);
    if (!target) return null;
    return target.getBoundingClientRect().top - container.getBoundingClientRect().top;
  };

  const go = useCallback((id: string): void => {
    const container = bodyRef.current;
    if (!container) return;
    const offset = offsetIn(container, id);
    if (offset !== null) {
      container.scrollTo({ top: container.scrollTop + offset - 12, behavior: 'smooth' });
    }
    setCurrent(id);
  }, []);

  useEffect(() => {
    const target = subRoute === 's-agent-mcp' ? 's-agent' : subRoute;
    if (active && target && SECTIONS.some(({ id }) => id === target)) go(target);
  }, [active, go, subRoute]);

  useEffect(() => {
    const container = bodyRef.current;
    if (!container) return undefined;
    const onScroll = (): void => {
      let next = FIRST_SECTION;
      for (const section of SECTIONS) {
        const offset = offsetIn(container, section.id);
        if (offset !== null && offset < 120) next = section.id;
      }
      if (container.scrollTop + container.clientHeight >= container.scrollHeight - 4) {
        next = LAST_SECTION;
      }
      setCurrent(next);
    };
    container.addEventListener('scroll', onScroll);
    return () => container.removeEventListener('scroll', onScroll);
  }, []);

  const groupedNav = useMemo(() => {
    const q = search.trim().toLowerCase();
    return GROUPS.map((group) => ({
      group,
      items: SECTIONS.filter(
        (item) =>
          item.group === group &&
          (!q ||
            item.label.toLowerCase().includes(q) ||
            item.keywords.toLowerCase().includes(q)),
      ),
    })).filter((g) => g.items.length > 0);
  }, [search]);

  return (
    <div className="set-layout" data-od-id="settings-page">
      <aside className="set-rail" aria-label="总设置目录">
        <div className="set-rail-head">
          <div className="set-rail-title-row">
            <h1>总设置</h1>
            {versionInfo && <span className="set-version-pill">v{versionInfo.version}</span>}
          </div>
          <div className="set-search-wrap">
            <span className="set-search-ico" aria-hidden="true">
              <Icon name="search" size={14} />
            </span>
            <input
              ref={searchRef}
              type="search"
              className="set-search-input"
              aria-label="搜索设置项"
              data-od-id="settings-search"
              placeholder="搜索设置"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {!search ? (
              <kbd className="set-search-kbd" aria-hidden="true">
                Ctrl K
              </kbd>
            ) : (
              <button
                type="button"
                className="set-search-clear"
                aria-label="清除筛选"
                onClick={() => setSearch('')}
              >
                <Icon name="close" size={12} />
              </button>
            )}
          </div>
        </div>
        <nav className="set-rail-scroll pills" aria-label="设置分类">
          {groupedNav.length === 0 ? (
            <div className="set-nav-empty">未找到匹配的设置分类</div>
          ) : (
            groupedNav.map((block) => (
              <div className="set-nav-group" key={block.group}>
                <div className="set-nav-group-title">{block.group}</div>
                {block.items.map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    className="pill set-nav-item"
                    data-s={section.id}
                    aria-current={section.id === current}
                    onClick={() => go(section.id)}
                  >
                    <Icon name={section.icon} size={14} />
                    <span className="set-nav-label">{section.label}</span>
                  </button>
                ))}
              </div>
            ))
          )}
        </nav>
        <div className="set-rail-foot">
          <button
            type="button"
            className="set-rail-status-card"
            onClick={() => go('s-log')}
            title="点击查看运行日志与数据库诊断"
          >
            <span className="set-rail-status-left">
              <span
                className={`set-rail-status-dot${dbOk === true ? ' ok' : dbOk === false ? ' bad' : ''}`}
                aria-hidden="true"
              />
              <span>{dbOk === true ? '数据库正常' : dbOk === false ? '数据库异常' : '本地工作站'}</span>
            </span>
            <span className="set-rail-status-ver">
              {versionInfo ? `v${versionInfo.version}` : 'Studio'}
            </span>
          </button>
        </div>
      </aside>

      <div className="u3-body set-canvas" ref={bodyRef}>
        <div className="col set-col">
          <BaseSection />
          <AppearanceSection />
          <section className="sec is-group-start" id="s-api" data-od-id="set-api-management">
            <SettingsSectionHeader
              icon="globe"
              groupEyebrow="AI 模型与 CLI / MCP"
              title="API 管理"
            />
            <ApiManager />
          </section>
          <AgentSection focusMcp={active && subRoute === 's-agent-mcp'} />
          <TokenSection />
          <VideoModelsSection navigate={navigate} onJumpSection={go} />
          <ComfySection navigate={(target) => navigate(target)} />
          <CharactersSection />
          <StorageSection />
          <CacheSection />
          <ShortcutsSection />
          <AccountSection />
          <SubscriptionSection />
          <UpdateSection />
          <LogSection />
          <AboutSection navigate={navigate} />
        </div>
      </div>
    </div>
  );
}
