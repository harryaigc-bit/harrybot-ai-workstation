import type { ShellModuleId } from './shell-types';
export type ShellTheme = 'light' | 'dark';
const THEME_KEY = 'hairuibo.shell.theme';
const LAST_MODULE_KEY = 'hairuibo.shell.lastModule';
const LAST_RENDER_ENGINE_KEY = 'hairuibo.shell.lastRenderEngine';
const PROJECT_MODULE_PREFIX = 'hairuibo.shell.projectModule.';
export type RenderEnginePreference = 'comfyui' | 'tela';
const LAST_WORKSPACE_KEY = 'hairuibo.shell.lastWorkspace';
const U1_ORDER_KEY = 'hairuibo.shell.u1Order';
function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage is a convenience only; the in-memory state stays authoritative.
  }
}
export function readTheme(): ShellTheme {
  return readStored(THEME_KEY) === 'dark' ? 'dark' : 'light';
}
export function writeTheme(theme: ShellTheme): void {
  writeStored(THEME_KEY, theme);
}
export function readLastModule(valid: readonly ShellModuleId[]): ShellModuleId | null {
  const stored = readStored(LAST_MODULE_KEY);
  return valid.find((id) => id === stored) ?? null;
}
export function writeLastModule(id: ShellModuleId): void {
  writeStored(LAST_MODULE_KEY, id);
}
export function readLastRenderEngine(): RenderEnginePreference {
  return readStored(LAST_RENDER_ENGINE_KEY) === 'tela' ? 'tela' : 'comfyui';
}
export function writeLastRenderEngine(engine: RenderEnginePreference): void {
  writeStored(LAST_RENDER_ENGINE_KEY, engine);
}
export function readProjectModule(
  projectId: string,
  valid: readonly ShellModuleId[],
): ShellModuleId | null {
  const stored = readStored(PROJECT_MODULE_PREFIX + projectId);
  return valid.find((id) => id === stored) ?? null;
}
export function writeProjectModule(projectId: string, id: ShellModuleId): void {
  writeStored(PROJECT_MODULE_PREFIX + projectId, id);
}
export interface LastWorkspace {
  readonly projectId: string;
  readonly readOnly: boolean;
}
export function readLastWorkspace(): LastWorkspace | null {
  const stored = readStored(LAST_WORKSPACE_KEY);
  if (stored === null) return null;
  try {
    const value: unknown = JSON.parse(stored);
    if (
      typeof value === 'object' &&
      value !== null &&
      'projectId' in value &&
      typeof value.projectId === 'string' &&
      'readOnly' in value &&
      typeof value.readOnly === 'boolean'
    ) {
      return { projectId: value.projectId, readOnly: value.readOnly };
    }
  } catch {
    // an unreadable note is the same as none
  }
  return null;
}
export function writeLastWorkspace(workspace: LastWorkspace): void {
  writeStored(LAST_WORKSPACE_KEY, JSON.stringify(workspace));
}
export function applyTheme(theme: ShellTheme): void {
  document.documentElement.dataset['theme'] = theme;
}
export function readU1Order(): string[] {
  try {
    const parsed: unknown = JSON.parse(readStored(U1_ORDER_KEY) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}
export function writeU1Order(ids: readonly string[]): void {
  writeStored(U1_ORDER_KEY, JSON.stringify(ids));
}
export const U1_ORDER_EVENT = 'hairuibo:u1-order-changed';
export function resetU1Order(): void {
  try {
    window.localStorage.removeItem(U1_ORDER_KEY);
  } catch {
    // ignore storage errors
  }
  try {
    window.dispatchEvent(new Event(U1_ORDER_EVENT));
  } catch {
    // ignore in non-window test environments
  }
}
export type StartupModuleMode =
  | 'last'
  | 'prompts'
  | 'writing'
  | 'characters'
  | 'portfolio'
  | 'workflow';
export const STARTUP_MODULE_MODES: readonly StartupModuleMode[] = [
  'last',
  'prompts',
  'writing',
  'characters',
  'portfolio',
  'workflow',
];
export const STARTUP_MODULE_LABELS: Readonly<Record<StartupModuleMode, string>> = {
  last: '恢复上次离开的页面（默认）',
  prompts: '提示词',
  writing: '写作台',
  characters: '角色库',
  portfolio: '作品集',
  workflow: '工作流',
};
const STARTUP_MODULE_KEY = 'hairuibo.shell.startupModule';
export function readStartupModuleMode(): StartupModuleMode {
  const stored = readStored(STARTUP_MODULE_KEY);
  return STARTUP_MODULE_MODES.find((item) => item === stored) ?? 'last';
}
export function writeStartupModuleMode(mode: StartupModuleMode): boolean {
  try {
    window.localStorage.setItem(STARTUP_MODULE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}
export type AssistantEngineProvider = import('../../shared/codex').AssistantProvider;
export const ASSISTANT_PROVIDER_EVENT = 'hairuibo:assistant-provider-changed';
const ASSISTANT_PROVIDER_KEY = 'hairuibo.assistant.provider';
export function readDefaultAssistantProvider(): AssistantEngineProvider {
  const saved = readStored(ASSISTANT_PROVIDER_KEY);
  return saved === 'ollama' || saved === 'gemini' ? saved : 'codex';
}
export function writeDefaultAssistantProvider(provider: AssistantEngineProvider): boolean {
  let ok = true;
  try {
    window.localStorage.setItem(ASSISTANT_PROVIDER_KEY, provider);
  } catch {
    ok = false;
  }
  try {
    window.dispatchEvent(new Event(ASSISTANT_PROVIDER_EVENT));
  } catch {
    // ignore in non-window test environments
  }
  return ok;
}
export const FLOATING_ORB_EVENT = 'hairuibo:floating-orb-changed';
const FLOATING_ORB_VISIBLE_KEY = 'hairuibo.assistant.floatingOrbVisible';
const FLOATING_ORB_BALL_KEY = 'hairuibo.codex.ball';
export function readFloatingOrbVisible(): boolean {
  return readStored(FLOATING_ORB_VISIBLE_KEY) !== 'false';
}
export function writeFloatingOrbVisible(visible: boolean): boolean {
  let ok = true;
  try {
    window.localStorage.setItem(FLOATING_ORB_VISIBLE_KEY, visible ? 'true' : 'false');
  } catch {
    ok = false;
  }
  try {
    window.dispatchEvent(new Event(FLOATING_ORB_EVENT));
  } catch {
    // ignore in non-window test environments
  }
  return ok;
}
export function resetFloatingOrbPosition(): void {
  try {
    window.localStorage.removeItem(FLOATING_ORB_BALL_KEY);
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new Event(FLOATING_ORB_EVENT));
  } catch {
    // ignore
  }
}
export type NavCornerPosition = 'bottom-left' | 'top-left';
export const NAV_CORNER_OPTIONS: readonly NavCornerPosition[] = ['top-left', 'bottom-left'];
export const NAV_CORNER_LABELS: Readonly<Record<NavCornerPosition, string>> = {
  'bottom-left': '左下角',
  'top-left': '左上角',
};
export const NAV_CORNER_EVENT = 'hairuibo:nav-corner-changed';
const NAV_CORNER_KEY = 'hairuibo.shell.navCorner';
export function readNavCorner(): NavCornerPosition {
  return readStored(NAV_CORNER_KEY) === 'bottom-left' ? 'bottom-left' : 'top-left';
}
export function writeNavCorner(corner: NavCornerPosition): boolean {
  let ok = true;
  try {
    window.localStorage.setItem(NAV_CORNER_KEY, corner);
  } catch {
    ok = false;
  }
  try {
    window.dispatchEvent(new Event(NAV_CORNER_EVENT));
  } catch {
    // ignore in non-window test environments
  }
  return ok;
}
