import { lazy } from 'react';
import type { ComponentType } from 'react';
import { WorkflowProvider } from '../workflow/WorkflowProvider';
import { WorkflowU2 } from '../workflow/WorkflowU2';
import { WorkflowU3 } from '../workflow/WorkflowU3';
import { requestPortfolioTargetHandoff } from '../prompt-workspace/prompt-handoff';
import type { ShellModuleDefinition } from './shell-types';

function lazyNamed<TModule, TKey extends keyof TModule>(
  loader: () => Promise<TModule>,
  key: TKey,
): TModule[TKey] {
  return lazy(() =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    loader().then((mod) => ({ default: mod[key] as ComponentType<any> })),
  ) as unknown as TModule[TKey];
}

const WritingDeskProvider = lazyNamed(
  () => import('../writing-desk/WritingDeskProvider'),
  'WritingDeskProvider',
);
const WritingU2 = lazyNamed(() => import('../writing-desk/WritingU2'), 'WritingU2');
const WritingU3 = lazyNamed(() => import('../writing-desk/WritingU3'), 'WritingU3');

const CharactersProvider = lazyNamed(
  () => import('../characters/CharactersProvider'),
  'CharactersProvider',
);
const CharactersU2 = lazyNamed(() => import('../characters/CharactersU2'), 'CharactersU2');
const CharactersU3 = lazyNamed(() => import('../characters/CharactersU3'), 'CharactersU3');

const PromptProvider = lazyNamed(
  () => import('../prompt-workspace/PromptProvider'),
  'PromptProvider',
);
const PromptU2 = lazyNamed(() => import('../prompt-workspace/PromptU2'), 'PromptU2');
const PromptU3 = lazyNamed(() => import('../prompt-workspace/PromptU3'), 'PromptU3');

const PortfolioProvider = lazyNamed(
  () => import('../portfolio/PortfolioProvider'),
  'PortfolioProvider',
);
const PortfolioU2 = lazyNamed(() => import('../portfolio/PortfolioU2'), 'PortfolioU2');
const PortfolioU3 = lazyNamed(() => import('../portfolio/PortfolioU3'), 'PortfolioU3');

const DatabaseModuleProvider = lazyNamed(
  () => import('../database/reference/ReferenceNav'),
  'DatabaseModuleProvider',
);
const DatabaseU2 = lazyNamed(() => import('../database/DatabaseU2'), 'DatabaseU2');
const DatabaseU3 = lazyNamed(() => import('../database/DatabaseU3'), 'DatabaseU3');

const ComfyUiPage = lazyNamed(() => import('../comfyui/ComfyUiPage'), 'ComfyUiPage');
const SettingsPage = lazyNamed(() => import('../settings/SettingsPage'), 'SettingsPage');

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
    label: '渲染引擎',
    icon: 'monitor',
    placement: 'upper',
    keepMounted: false,
    requiresProject: false,
    U3: ({ project, subRoute, navigate }) => (
      <ComfyUiPage
        project={project}
        engine={subRoute === 'tela' ? 'TELA' : 'COMFYUI'}
        onOpenPortfolioShot={(workId, divisionId, segmentId, shotId) => {
          if (project?.projectId) {
            requestPortfolioTargetHandoff({
              projectId: project.projectId,
              workId,
              divisionId,
              segmentId,
              ...(shotId ? { shotId } : {}),
            });
          }
          navigate('portfolio');
        }}
        onOpenColab={() => navigate('workflow')}
      />
    ),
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
