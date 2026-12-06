/**
 * Module registry of the approved U1 order: 工作流 | 写作台 | 角色库 | 提示词 | 作品集 | 数据库 |
 * ComfyUI, with 总设置 pinned at the bottom. Modules without an approved production UI yet use the
 * honest PendingModule.
 */
import { ComfyUiPage } from '../comfyui/ComfyUiPage';
import { DatabaseModuleProvider } from '../database/reference/ReferenceNav';
import { DatabaseU2 } from '../database/DatabaseU2';
import { DatabaseU3 } from '../database/DatabaseU3';
import { CharactersProvider } from '../characters/CharactersProvider';
import { CharactersU2 } from '../characters/CharactersU2';
import { CharactersU3 } from '../characters/CharactersU3';
import { PromptProvider } from '../prompt-workspace/PromptProvider';
import { PromptU2 } from '../prompt-workspace/PromptU2';
import { PromptU3 } from '../prompt-workspace/PromptU3';
import { PortfolioProvider } from '../portfolio/PortfolioProvider';
import { PortfolioU2 } from '../portfolio/PortfolioU2';
import { PortfolioU3 } from '../portfolio/PortfolioU3';
import { SettingsPage } from '../settings/SettingsPage';
import { WritingDeskProvider } from '../writing-desk/WritingDeskProvider';
import { WritingU2 } from '../writing-desk/WritingU2';
import { WritingU3 } from '../writing-desk/WritingU3';
import { WorkflowProvider } from '../workflow/WorkflowProvider';
import { WorkflowU2 } from '../workflow/WorkflowU2';
import { WorkflowU3 } from '../workflow/WorkflowU3';
import type { ShellModuleDefinition } from './shell-types';

export const SHELL_MODULES: readonly ShellModuleDefinition[] = [
  {
    id: 'workflow',
    label: '工作流',
    icon: 'workflow',
    placement: 'upper',
    keepMounted: true,
    requiresProject: true,
    Provider: WorkflowProvider,
    U2: WorkflowU2,
    U3: WorkflowU3,
  },
  {
    id: 'writing',
    label: '写作台',
    icon: 'write',
    placement: 'upper',
    keepMounted: true,
    requiresProject: true,
    Provider: WritingDeskProvider,
    U2: WritingU2,
    U3: WritingU3,
  },
  {
    id: 'characters',
    label: '角色库',
    icon: 'user',
    placement: 'upper',
    keepMounted: true,
    requiresProject: true,
    Provider: CharactersProvider,
    U2: CharactersU2,
    U3: CharactersU3,
  },
  {
    id: 'prompts',
    label: '提示词',
    icon: 'prompt',
    placement: 'upper',
    keepMounted: true,
    requiresProject: true,
    Provider: PromptProvider,
    U2: PromptU2,
    U3: PromptU3,
  },
  {
    id: 'portfolio',
    label: '作品集',
    icon: 'film',
    placement: 'upper',
    keepMounted: true,
    requiresProject: true,
    Provider: PortfolioProvider,
    U2: PortfolioU2,
    U3: PortfolioU3,
  },
  {
    id: 'database',
    label: '数据库',
    icon: 'db',
    placement: 'upper',
    keepMounted: true,
    requiresProject: false,
    Provider: DatabaseModuleProvider,
    U2: DatabaseU2,
    U3: DatabaseU3,
  },
  {
    id: 'comfyui',
    label: 'ComfyUI',
    icon: 'monitor',
    placement: 'upper',
    keepMounted: false,
    requiresProject: false,
    U3: () => <ComfyUiPage />,
  },
  {
    id: 'settings',
    label: '总设置',
    icon: 'gear',
    placement: 'footer',
    keepMounted: true,
    requiresProject: false,
    U3: SettingsPage,
  },
];
