/**
 * M14 application shell contracts.
 *
 * The shell owns the title bar, the single U1 rail and the module host. A module supplies a U3
 * component and, optionally, a U2 component. The shell passes only the open project, the read-only
 * flag, whether the module is visible and a navigation callback — modules own everything else.
 */
import type { ComponentType, ReactNode } from 'react';
import type { IconName } from './icons.data';

export type ShellModuleId =
  | 'prompts'
  | 'writing'
  | 'characters'
  | 'portfolio'
  | 'database'
  | 'workflow'
  | 'comfyui'
  | 'settings';

/** The project open in the main process, as the shell shows it (no filesystem path). */
export interface ShellProject {
  readonly projectId: string;
  readonly name: string | null;
  /** One of PROJECT_TYPES, or null when the project data cannot be read. */
  readonly type: string | null;
  /** True when the project was opened read-only; every write must stay blocked. */
  readonly readOnly: boolean;
  /** Changes on every open; modules reset their project-scoped state when it changes. */
  readonly sessionId: string;
}

export interface ModuleSlotProps {
  readonly project: ShellProject | null;
  readonly readOnly: boolean;
  /** True while the module is the visible one. */
  readonly active: boolean;
  /** Sub-route inside the module (for example `map` in the portfolio), or null. */
  readonly subRoute: string | null;
  readonly navigate: (target: ShellModuleId, subRoute?: string | null) => void;
}

/** Props of a module-level provider: the slot props plus the frame it wraps. */
export interface ModuleProviderProps extends ModuleSlotProps {
  readonly children: ReactNode;
}

export interface ShellModuleDefinition {
  readonly id: ShellModuleId;
  readonly label: string;
  readonly icon: IconName;
  /** `footer` modules are pinned to the bottom of U1 (总设置). */
  readonly placement: 'upper' | 'footer';
  /** False for modules whose native view must go away when hidden (ComfyUI). */
  readonly keepMounted: boolean;
  /** True when the module cannot show anything without an open project. */
  readonly requiresProject: boolean;
  /** Wraps U2 and U3 so both share state (selection, loaded data). Mounted with the module. */
  readonly Provider?: ComponentType<ModuleProviderProps>;
  readonly U2?: ComponentType<ModuleSlotProps>;
  readonly U3: ComponentType<ModuleSlotProps>;
}

export interface ShellRoute {
  readonly module: ShellModuleId;
  readonly subRoute: string | null;
}
