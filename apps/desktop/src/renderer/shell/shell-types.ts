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
export interface ShellProject {
  readonly projectId: string;
  readonly name: string | null;
  readonly type: string | null;
  readonly readOnly: boolean;
  readonly sessionId: string;
}
export interface ModuleSlotProps {
  readonly project: ShellProject | null;
  readonly readOnly: boolean;
  readonly active: boolean;
  readonly subRoute: string | null;
  readonly navigate: (target: ShellModuleId, subRoute?: string | null) => void;
}
export interface ModuleProviderProps extends ModuleSlotProps {
  readonly children: ReactNode;
}
export interface ShellModuleDefinition {
  readonly id: ShellModuleId;
  readonly label: string;
  readonly icon: IconName;
  readonly placement: 'upper' | 'footer';
  readonly keepMounted: boolean;
  readonly requiresProject: boolean;
  readonly Provider?: ComponentType<ModuleProviderProps>;
  readonly U2?: ComponentType<ModuleSlotProps>;
  readonly U3: ComponentType<ModuleSlotProps>;
}
export interface ShellRoute {
  readonly module: ShellModuleId;
  readonly subRoute: string | null;
}
