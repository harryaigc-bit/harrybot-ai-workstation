/**
 * Application shell: title bar + single U1 + module host. Layout and behaviour follow the frozen
 * M14 design (workstation.html): 36 px title bar, 56 px U1, 200 px U2 per module, flexible U3, and
 * ComfyUI without U2.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiSettingsProvider } from '../api-settings/ApiSettingsProvider';
import { useExitCoordinator } from './exit-coordinator';
import { FeedbackProvider } from './FeedbackProvider';
import { GeminiMcpApprovalDialog } from './GeminiMcpApprovalDialog';
import { ModuleHost } from './ModuleHost';
import { ProjectProvider, useShellProject } from './ProjectProvider';
import { ThemeProvider } from './ThemeProvider';
import { TitleBar } from './TitleBar';
import { U1Nav } from './U1Nav';
import { WorldMapProvider } from '../worldmap/WorldMapProvider';
import { usePortfolioVideoRecovery } from '../portfolio/portfolio-video-recovery';
import { SHELL_MODULES } from './modules';
import { formatShellRoute, parseShellRoute } from './shell-route';
import {
  NAV_CORNER_EVENT,
  readLastModule,
  readNavCorner,
  readProjectModule,
  readStartupModuleMode,
  writeLastModule,
  writeProjectModule,
  type NavCornerPosition,
} from './shell-preferences';
import { useShellFocus } from './shell-focus';
import type { ModuleSlotProps, ShellModuleId, ShellProject } from './shell-types';
import '../styles/design-system.css';
import './shell.css';
import { CodexAssistant } from '../codex/CodexAssistant';

const MODULE_IDS: readonly ShellModuleId[] = SHELL_MODULES.map((module) => module.id);
const DEFAULT_MODULE: ShellModuleId = 'workflow';
const NO_PROJECT_KEY = 'no-project';

interface ShellState {
  readonly active: ShellModuleId;
  readonly subRoutes: Readonly<Partial<Record<ShellModuleId, string | null>>>;
  /** Project session the `mounted` set belongs to; a different session starts a fresh set. */
  readonly sessionKey: string;
  readonly mounted: ReadonlySet<ShellModuleId>;
}

/**
 * Where the shell starts. A route in the address wins; otherwise an open project restores the module
 * it was last left on (提示词 when it has none), and with no project the last module used is kept.
 */
function initialState(
  sessionKey: string,
  project: ShellProject | null,
  useHash: boolean,
): ShellState {
  const fromHash = useHash ? parseShellRoute(window.location.hash, MODULE_IDS) : null;
  const startupMode = readStartupModuleMode();
  const startupTarget =
    startupMode !== 'last' &&
    MODULE_IDS.includes(startupMode) &&
    (project !== null || !SHELL_MODULES.find((item) => item.id === startupMode)?.requiresProject)
      ? startupMode
      : null;
  const remembered = project
    ? (readProjectModule(project.projectId, MODULE_IDS) ?? DEFAULT_MODULE)
    : readLastModule(MODULE_IDS);
  const active = fromHash?.module ?? startupTarget ?? remembered ?? DEFAULT_MODULE;
  return {
    active,
    subRoutes: fromHash?.subRoute ? { [active]: fromHash.subRoute } : {},
    sessionKey,
    mounted: new Set([active]),
  };
}

function ShellLayout({
  active,
  stealth,
  onSelect,
  children,
}: {
  readonly active: ShellModuleId | null;
  readonly stealth?: boolean;
  readonly onSelect: (id: ShellModuleId) => void;
  readonly children: React.ReactNode;
}): React.ReactElement {
  const focus = useShellFocus();
  const [navCorner, setNavCorner] = useState<NavCornerPosition>(readNavCorner);
  const [radialOpen, setRadialOpen] = useState(false);

  useEffect(() => {
    const syncCorner = (): void => setNavCorner(readNavCorner());
    window.addEventListener(NAV_CORNER_EVENT, syncCorner);
    return () => window.removeEventListener(NAV_CORNER_EVENT, syncCorner);
  }, []);

  return (
    <div className="win" data-shell data-od-id="shell">
      <TitleBar />
      <div
        className="shell-app"
        data-focus={focus ? 'true' : undefined}
        data-nav-corner={navCorner}
        data-radial-open={radialOpen ? 'true' : undefined}
      >
        {children}
        <U1Nav
          modules={SHELL_MODULES}
          active={active}
          corner={navCorner}
          stealth={stealth || active === 'comfyui'}
          onExpandedChange={setRadialOpen}
          onSelect={onSelect}
        />
      </div>
    </div>
  );
}

/** Created only after the first read of the main-process session, so the first project is not mistaken for a switch. */
function ReadyShell({ project }: { readonly project: ShellProject | null }): React.ReactElement {
  usePortfolioVideoRecovery(project?.projectId, project?.sessionId);
  const sessionKey = project?.sessionId ?? NO_PROJECT_KEY;
  const [state, setState] = useState<ShellState>(() => initialState(sessionKey, project, true));
  const [activeU2Collapsed, setActiveU2Collapsed] = useState(false);
  // Opening or switching a project restores that project's own navigation state (not the previous one's).
  const [seenKey, setSeenKey] = useState(sessionKey);
  if (seenKey !== sessionKey) {
    setSeenKey(sessionKey);
    setState(initialState(sessionKey, project, false));
  }

  // A different project session drops every module except the visible one, so nothing scoped to the
  // previous project stays mounted.
  const mounted = useMemo(
    () => (state.sessionKey === sessionKey ? state.mounted : new Set([state.active])),
    [state.sessionKey, state.mounted, state.active, sessionKey],
  );

  const navigate = useCallback<ModuleSlotProps['navigate']>(
    (target, subRoute) => {
      setState((current) => {
        const sameSession = current.sessionKey === sessionKey;
        const subRoutes =
          subRoute === undefined ? current.subRoutes : { ...current.subRoutes, [target]: subRoute };
        return {
          active: target,
          subRoutes,
          sessionKey,
          mounted: new Set([...(sameSession ? current.mounted : []), target]),
        };
      });
    },
    [sessionKey],
  );

  useEffect(() => {
    const module = SHELL_MODULES.find((item) => item.id === state.active);
    if (!module) return;
    const hash = formatShellRoute({
      module: state.active,
      subRoute: state.subRoutes[state.active] ?? null,
    });
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
    document.title = `${module.label} · 哈睿波特 AI 工作站`;
    if (project) writeProjectModule(project.projectId, state.active);
    else writeLastModule(state.active);
  }, [state.active, state.subRoutes, project]);

  useEffect(() => {
    const onHashChange = (): void => {
      const route = parseShellRoute(window.location.hash, MODULE_IDS);
      if (route) navigate(route.module, route.subRoute);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [navigate]);

  const handleSelect = useCallback((id: ShellModuleId) => navigate(id), [navigate]);

  return (
    <>
      <WorldMapProvider key={sessionKey}>
        <ShellLayout active={state.active} stealth={activeU2Collapsed} onSelect={handleSelect}>
          <ModuleHost
            key={sessionKey}
            modules={SHELL_MODULES}
            active={state.active}
            mounted={mounted}
            subRoutes={state.subRoutes}
            project={project}
            navigate={navigate}
            onActiveU2CollapsedChange={setActiveU2Collapsed}
          />
        </ShellLayout>
      </WorldMapProvider>
      <GeminiMcpApprovalDialog project={project} onOpenSettings={() => navigate('settings', 's-agent-mcp')} />
      <CodexAssistant
        project={project}
        activeModule={state.active}
        onOpenWorkflow={() => navigate('workflow')}
      />
    </>
  );
}

function ShellFrame(): React.ReactElement {
  const { project, isReady } = useShellProject();
  useExitCoordinator();
  if (!isReady) {
    return (
      <ShellLayout active={null} onSelect={() => undefined}>
        <div className="shell-views" aria-busy="true" />
      </ShellLayout>
    );
  }
  return <ReadyShell project={project} />;
}

export function AppShell(): React.ReactElement {
  return (
    <ThemeProvider>
      <FeedbackProvider>
        <ApiSettingsProvider>
          <ProjectProvider>
            <ShellFrame />
          </ProjectProvider>
        </ApiSettingsProvider>
      </FeedbackProvider>
    </ThemeProvider>
  );
}
