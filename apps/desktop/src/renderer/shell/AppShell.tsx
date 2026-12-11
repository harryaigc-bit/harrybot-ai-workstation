import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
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
import { onOpenTelaShot } from '../tela/tela-shot-handoff';
import { SHELL_MODULES } from './modules';
import { formatShellRoute, parseShellRoute } from './shell-route';
import {
  NAV_CORNER_EVENT,
  readLastModule,
  readLastRenderEngine,
  readNavCorner,
  readProjectModule,
  readStartupModuleMode,
  writeLastModule,
  writeLastRenderEngine,
  writeProjectModule,
  type NavCornerPosition,
} from './shell-preferences';
import { useShellFocus } from './shell-focus';
import { ShellRadialOpenContext } from './shell-radial-context';
import type { ModuleSlotProps, ShellModuleId, ShellProject } from './shell-types';
import '../styles/design-system.css';
import './shell.css';
const CodexAssistant = lazy(() =>
  import('../codex/CodexAssistant').then((m) => ({ default: m.CodexAssistant })),
);
const MODULE_IDS: readonly ShellModuleId[] = SHELL_MODULES.map((module) => module.id);
const DEFAULT_MODULE: ShellModuleId = 'workflow';
const NO_PROJECT_KEY = 'no-project';
interface ShellState {
  readonly active: ShellModuleId;
  readonly subRoutes: Readonly<Partial<Record<ShellModuleId, string | null>>>;
  readonly sessionKey: string;
  readonly mounted: ReadonlySet<ShellModuleId>;
}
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
  const rememberedEngine = readLastRenderEngine();
  if (fromHash?.module === 'comfyui' && fromHash.subRoute === 'tela') {
    writeLastRenderEngine('tela');
  }
  const subRoutes: Partial<Record<ShellModuleId, string | null>> = {
    ...(rememberedEngine === 'tela' ? { comfyui: 'tela' } : {}),
    ...(fromHash?.subRoute ? { [active]: fromHash.subRoute } : {}),
  };
  return {
    active,
    subRoutes,
    sessionKey,
    mounted: new Set([active]),
  };
}
function ShellLayout({
  active,
  activeSubRoute,
  nativeCanvas,
  stealth,
  onSelect,
  children,
}: {
  readonly active: ShellModuleId | null;
  readonly activeSubRoute?: string | null;
  readonly nativeCanvas?: boolean;
  readonly stealth?: boolean;
  readonly onSelect: (id: ShellModuleId, subRoute?: string | null) => void;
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
        <ShellRadialOpenContext.Provider value={radialOpen}>
          {children}
        </ShellRadialOpenContext.Provider>
        <U1Nav
          modules={SHELL_MODULES}
          active={active}
          activeSubRoute={activeSubRoute}
          corner={navCorner}
          stealth={stealth || nativeCanvas}
          onExpandedChange={setRadialOpen}
          onSelect={onSelect}
        />
      </div>
    </div>
  );
}
function ReadyShell({ project }: { readonly project: ShellProject | null }): React.ReactElement {
  usePortfolioVideoRecovery(project?.projectId, project?.sessionId);
  const sessionKey = project?.sessionId ?? NO_PROJECT_KEY;
  const [state, setState] = useState<ShellState>(() => initialState(sessionKey, project, true));
  const [activeU2Collapsed, setActiveU2Collapsed] = useState(false);
  const [seenKey, setSeenKey] = useState(sessionKey);
  if (seenKey !== sessionKey) {
    setSeenKey(sessionKey);
    setState(initialState(sessionKey, project, false));
  }
  const mounted = useMemo(
    () => (state.sessionKey === sessionKey ? state.mounted : new Set([state.active])),
    [state.sessionKey, state.mounted, state.active, sessionKey],
  );
  const navigate = useCallback<ModuleSlotProps['navigate']>(
    (target, subRoute) => {
      if (target === 'comfyui') {
        if (subRoute === 'tela') writeLastRenderEngine('tela');
        else if (subRoute === null) writeLastRenderEngine('comfyui');
      }
      setState((current) => {
        const sameSession = current.sessionKey === sessionKey;
        const resolvedSubRoute =
          target === 'comfyui' && subRoute === undefined
            ? current.subRoutes.comfyui !== undefined
              ? current.subRoutes.comfyui
              : readLastRenderEngine() === 'tela'
                ? 'tela'
                : null
            : subRoute;
        const subRoutes =
          resolvedSubRoute === undefined
            ? current.subRoutes
            : { ...current.subRoutes, [target]: resolvedSubRoute };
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
    const titleLabel =
      state.active === 'comfyui' && state.subRoutes.comfyui === 'tela'
        ? 'Tela 操作台'
        : module.label;
    document.title = `${titleLabel} · 哈睿波特 AI 工作站`;
    if (project) writeProjectModule(project.projectId, state.active);
    else writeLastModule(state.active);
  }, [state.active, state.subRoutes, project]);
  useEffect(() => {
    const onHashChange = (): void => {
      const route = parseShellRoute(window.location.hash, MODULE_IDS);
      if (route) {
        if (route.module === 'comfyui' && route.subRoute === null) navigate('comfyui');
        else navigate(route.module, route.subRoute);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [navigate]);
  useEffect(() => onOpenTelaShot(() => navigate('comfyui', 'tela')), [navigate]);
  const handleSelect = useCallback(
    (id: ShellModuleId, subRoute?: string | null) => navigate(id, subRoute),
    [navigate],
  );
  return (
    <>
      <WorldMapProvider key={sessionKey}>
        <ShellLayout
          active={state.active}
          activeSubRoute={state.subRoutes[state.active] ?? null}
          nativeCanvas={state.active === 'comfyui'}
          stealth={activeU2Collapsed}
          onSelect={handleSelect}
        >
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
      <GeminiMcpApprovalDialog
        project={project}
        onOpenSettings={() => navigate('settings', 's-agent-mcp')}
      />
      <Suspense fallback={null}>
        <CodexAssistant
          project={project}
          activeModule={state.active}
          onOpenWorkflow={() => navigate('workflow')}
        />
      </Suspense>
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
