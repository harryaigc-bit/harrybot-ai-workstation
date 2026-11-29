/**
 * Module host. Every module is mounted once, on first visit, and only hidden afterwards, so
 * scroll position, input and selection survive switching U1 (workspace-memory design §2).
 * Modules with `keepMounted: false` (ComfyUI, whose native view must disappear) mount only while
 * visible. The host is keyed by the project session by the caller, so no project-scoped state of a
 * previous project survives opening another one.
 */
import { memo, useMemo } from 'react';
import { useShellProject } from './ProjectProvider';
import { useU2Collapsed } from './u2-collapse';
import type {
  ModuleSlotProps,
  ShellModuleDefinition,
  ShellModuleId,
  ShellProject,
} from './shell-types';

export interface ModuleHostProps {
  readonly modules: readonly ShellModuleDefinition[];
  readonly active: ShellModuleId;
  /** Modules visited since the current project session started. */
  readonly mounted: ReadonlySet<ShellModuleId>;
  /** Last sub-route of every module; a module keeps its sub-view while hidden. */
  readonly subRoutes: Readonly<Partial<Record<ShellModuleId, string | null>>>;
  readonly project: ShellProject | null;
  readonly navigate: ModuleSlotProps['navigate'];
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
              : recovery.name
                ? `上次使用的《${recovery.name}》无法打开`
                : '上次使用的数据无法打开'}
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

function ModuleFrame({
  module,
  slot,
}: {
  readonly module: ShellModuleDefinition;
  readonly slot: ModuleSlotProps;
}): React.ReactElement {
  const blocked = module.requiresProject && !slot.project;
  const { U2, U3, Provider } = module;
  const frame = (
    <div className={`module-frame${U2 ? '' : ' no-u2'}`}>
      {U2 && (
        <aside className="u2" data-od-id={`${module.id}-u2`}>
          {blocked ? (
            <div className="u2-head">
              <div className="u2-title">{module.label}</div>
            </div>
          ) : (
            <U2 {...slot} />
          )}
        </aside>
      )}
      <main className="u3" data-od-id={`${module.id}-u3`}>
        {blocked ? <NoProjectState module={module} /> : <U3 {...slot} />}
      </main>
    </div>
  );
  return Provider && !blocked ? <Provider {...slot}>{frame}</Provider> : frame;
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
      <ModuleFrame module={module} slot={slot} />
    </section>
  );
});

export function ModuleHost({
  modules,
  active,
  mounted,
  subRoutes,
  project,
  navigate,
}: ModuleHostProps): React.ReactElement {
  const collapsedModules = useU2Collapsed();
  const readOnly = project?.readOnly ?? false;
  return (
    <div className="shell-views" data-od-id="module-views">
      {modules.map((module) => {
        const isActive = module.id === active;
        const shouldRender = module.keepMounted ? isActive || mounted.has(module.id) : isActive;
        if (!shouldRender) return null;
        return (
          <ModuleViewSlot
            key={module.id}
            module={module}
            project={project}
            readOnly={readOnly}
            active={isActive}
            subRoute={subRoutes[module.id] ?? null}
            navigate={navigate}
            u2Collapsed={collapsedModules.has(module.id)}
          />
        );
      })}
    </div>
  );
}
