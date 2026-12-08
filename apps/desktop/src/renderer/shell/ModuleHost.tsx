import { Suspense, memo, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { useShellProject } from './ProjectProvider';
import { useOptionalTheme } from './ThemeProvider';
import { U2ArcActionsContext } from './u2-arc-slot';
import { isU2Collapsible, u2Collapse, useU2Collapsed } from './u2-collapse';
import type {
  ModuleSlotProps,
  ShellModuleDefinition,
  ShellModuleId,
  ShellProject,
} from './shell-types';
export interface ModuleHostProps {
  readonly modules: readonly ShellModuleDefinition[];
  readonly active: ShellModuleId;
  readonly mounted: ReadonlySet<ShellModuleId>;
  readonly subRoutes: Readonly<Partial<Record<ShellModuleId, string | null>>>;
  readonly project: ShellProject | null;
  readonly navigate: ModuleSlotProps['navigate'];
  readonly onActiveU2CollapsedChange?: (collapsed: boolean) => void;
}
function NoProjectState({
  module,
}: {
  readonly module: ShellModuleDefinition;
}): React.ReactElement {
  const { recovery } = useShellProject();
  return (
    <div className="u3-body" data-od-id={`${module.id}-no-project`}>
      <div className="col">
        <h1 className="h-page">{module.label}</h1>
        <div className="pending" role="alert">
          <b>
            {recovery === null || recovery.empty
              ? '暂时没有可用的数据'
              : '本地数据暂时无法打开'}
          </b>
          <span>{recovery?.message ?? '数据尚未就绪。'}</span>
          {recovery !== null && !recovery.empty && (
            <span>
              你的数据没有被改动。请重新启动应用；问题持续时请查看日志 startup-diagnostics.log。
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
const MODULE_STUDIO_TAG: Readonly<Record<ShellModuleId, string>> = {
  workflow: 'WORKFLOW',
  writing: 'WRITING',
  characters: 'CAST',
  prompts: 'DIRECTOR',
  portfolio: 'PORTFOLIO',
  database: 'LIBRARY',
  comfyui: 'COMFYUI',
  settings: 'SETTINGS',
};
function ThemeGlyph({ theme }: { readonly theme: 'light' | 'dark' }): React.ReactElement {
  if (theme === 'dark') {
    return (
      <svg className="ic" width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2.5 12h2M19.5 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
    );
  }
  return (
    <svg className="ic" width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
    </svg>
  );
}
function ModuleFrame({
  module,
  slot,
  u2Collapsed,
}: {
  readonly module: ShellModuleDefinition;
  readonly slot: ModuleSlotProps;
  readonly u2Collapsed: boolean;
}): React.ReactElement {
  const blocked = module.requiresProject && !slot.project;
  const collapsible = isU2Collapsible(module.id);
  const themeCtx = useOptionalTheme();
  const [bayActionsEl, setBayActionsEl] = useState<HTMLDivElement | null>(null);
  const { U2, U3, Provider } = module;
  const frame = (
    <div className={`module-frame${U2 ? '' : ' no-u2'}`}>
      {U2 && (
        <aside className="u2" data-od-id={`${module.id}-u2`}>
          <div className="u2-arc-header" data-od-id="u2-arc-header">
            <div className="u2-arc-titlebar">
              <span className="u2-arc-module-name">{module.label}</span>
            </div>
            <div className="u2-arc-bay">
              <div className="u2-arc-bay-meta">
                <span className="u2-arc-dot" aria-hidden="true" />
                <span className="u2-arc-en">{MODULE_STUDIO_TAG[module.id]}</span>
              </div>
              <div className="u2-arc-bay-actions" ref={setBayActionsEl}>
                {themeCtx && (
                  <button
                    type="button"
                    className="u2-arc-chip"
                    data-od-id="u2-arc-theme-toggle"
                    aria-label={themeCtx.theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
                    title={themeCtx.theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
                    onClick={() => themeCtx.setTheme(themeCtx.theme === 'dark' ? 'light' : 'dark')}
                  >
                    <ThemeGlyph theme={themeCtx.theme} />
                    <span>{themeCtx.theme === 'dark' ? '浅色' : '深色'}</span>
                  </button>
                )}
                {collapsible && (
                  <button
                    type="button"
                    className="u2-arc-chip is-icon u2-collapse-trigger"
                    data-od-id="u1-u2-toggle"
                    aria-label="收起侧边栏"
                    aria-pressed={false}
                    title="收起侧边栏"
                    onClick={() => u2Collapse.toggle(module.id)}
                  >
                    <Icon name="sidebar" size={14} />
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="u2-inner">
            {blocked ? (
              <div className="u2-head">
                <div className="u2-title">{module.label}</div>
              </div>
            ) : (
              <U2ArcActionsContext.Provider value={bayActionsEl}>
                <U2 {...slot} />
              </U2ArcActionsContext.Provider>
            )}
          </div>
        </aside>
      )}
      <main className="u3" data-od-id={`${module.id}-u3`}>
        {U2 && u2Collapsed && collapsible && (
          <button
            type="button"
            className="u3-u2-restore"
            data-od-id="u1-u2-toggle"
            aria-label="展开侧边栏"
            aria-pressed={true}
            title="展开侧边栏"
            onClick={() => u2Collapse.toggle(module.id)}
          >
            <Icon name="sidebar" size={15} />
          </button>
        )}
        {blocked ? <NoProjectState module={module} /> : <U3 {...slot} />}
      </main>
    </div>
  );
  const inner = Provider && !blocked ? <Provider {...slot}>{frame}</Provider> : frame;
  return <Suspense fallback={null}>{inner}</Suspense>;
}
const ModuleViewSlot = memo(function ModuleViewSlot({
  module,
  project,
  readOnly,
  active,
  subRoute,
  navigate,
  u2Collapsed,
}: {
  readonly module: ShellModuleDefinition;
  readonly project: ShellProject | null;
  readonly readOnly: boolean;
  readonly active: boolean;
  readonly subRoute: string | null;
  readonly navigate: ModuleSlotProps['navigate'];
  readonly u2Collapsed: boolean;
}): React.ReactElement {
  const slot = useMemo<ModuleSlotProps>(
    () => ({
      project,
      readOnly,
      active,
      subRoute,
      navigate,
    }),
    [active, navigate, project, readOnly, subRoute],
  );
  return (
    <section
      className="shell-view"
      id={`view-${module.id}`}
      data-module={module.id}
      data-od-id={`view-${module.id}`}
      aria-label={module.label}
      hidden={!active}
      data-u2-collapsed={u2Collapsed ? 'true' : undefined}
    >
      <ModuleFrame module={module} slot={slot} u2Collapsed={u2Collapsed} />
    </section>
  );
});
const NARROW_VIEWPORT_BREAKPOINT = 960;
export function ModuleHost({
  modules,
  active,
  mounted,
  subRoutes,
  project,
  navigate,
  onActiveU2CollapsedChange,
}: ModuleHostProps): React.ReactElement {
  const collapsedModules = useU2Collapsed();
  const readOnly = project?.readOnly ?? false;
  const [narrowViewport, setNarrowViewport] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < NARROW_VIEWPORT_BREAKPOINT,
  );
  const [narrowExpanded, setNarrowExpanded] = useState<ReadonlySet<ShellModuleId>>(() => new Set());
  const prevCollapsedRef = useRef(collapsedModules);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = (): void => {
      const nextNarrow = window.innerWidth < NARROW_VIEWPORT_BREAKPOINT;
      setNarrowViewport((prev) => {
        if (prev && !nextNarrow) setNarrowExpanded(new Set());
        return nextNarrow;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    const prev = prevCollapsedRef.current;
    prevCollapsedRef.current = collapsedModules;
    if (!narrowViewport || prev === collapsedModules) return;
    if (isU2Collapsible(active) && collapsedModules.has(active) !== prev.has(active)) {
      setNarrowExpanded((cur) => {
        const next = new Set(cur);
        if (!next.delete(active)) next.add(active);
        return next;
      });
    }
  }, [active, collapsedModules, narrowViewport]);
  const activeU2Collapsed =
    narrowViewport && isU2Collapsible(active)
      ? !narrowExpanded.has(active)
      : collapsedModules.has(active);
  useEffect(() => {
    onActiveU2CollapsedChange?.(activeU2Collapsed);
  }, [activeU2Collapsed, onActiveU2CollapsedChange]);
  return (
    <div className="shell-views" data-od-id="module-views">
      {modules.map((module) => {
        const isActive = module.id === active;
        const shouldRender = module.keepMounted ? isActive || mounted.has(module.id) : isActive;
        if (!shouldRender) return null;
        const u2Collapsed =
          narrowViewport && isU2Collapsible(module.id)
            ? !narrowExpanded.has(module.id)
            : collapsedModules.has(module.id);
        return (
          <ModuleViewSlot
            key={module.id}
            module={module}
            project={project}
            readOnly={readOnly}
            active={isActive}
            subRoute={subRoutes[module.id] ?? null}
            navigate={navigate}
            u2Collapsed={u2Collapsed}
          />
        );
      })}
    </div>
  );
}
