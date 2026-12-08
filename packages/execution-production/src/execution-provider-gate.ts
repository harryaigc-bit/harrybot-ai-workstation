import {
  createWorkspaceExecutionAdapter,
  createWorkspaceProviderBridge,
  loadDirectorCore,
  resolveWorkspaceProvider,
} from '@hairuibo/prompt-engine';
import type { WorkspaceProviderCapability } from '@hairuibo/prompt-engine';
import {
  ExecutionContractError,
  ExecutionFailureError,
  projectCoreExecutionStatus,
} from '@hairuibo/execution-domain';
import type {
  ExecutionRuntimePhase,
  ExecutionStatus,
  RuntimeAvailability,
} from '@hairuibo/execution-domain';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
export type CanonicalExecutionPackage = PromptWorkspaceState['executionPackages'][number];
type CoreExecutionProvider = Parameters<typeof createWorkspaceExecutionAdapter>[0];
export const COMFYUI_PROVIDER = { id: 'comfyui', name: 'ComfyUI' } as const;
export const COMFYUI_EXECUTION_SCOPE: Readonly<
  Record<string, { target: 'COMFYUI'; format: 'COMFYUI_UI'; modelId: string; modelVersion: string }>
> = {
  'hairuibo-h3-ui/1': {
    target: 'COMFYUI',
    format: 'COMFYUI_UI',
    modelId: 'minimax_h3',
    modelVersion: 'h3',
  },
};
export interface WorkflowUnitDeclaration {
  target: string;
  format: string;
  adapterVersion: string;
}
export interface ExecutionAdmission {
  providerId: string;
  providerName: string;
  capabilityId: string;
  coreTask: { schemaVersion: string; id: string; status: string; packageId: string };
}
function detail(reasons: readonly { path: string; message: string }[]): string {
  return reasons
    .map((reason) => `${reason.path}: ${reason.message}`)
    .join('; ')
    .slice(0, 1000);
}
export async function admitExecutionPackage(input: {
  pkg: CanonicalExecutionPackage;
  unit: WorkflowUnitDeclaration;
  runtime: RuntimeAvailability;
  now: () => string;
}): Promise<ExecutionAdmission> {
  const { pkg, unit, runtime } = input;
  const core = await loadDirectorCore();
  const validation = core.validateExecutionPackageForAdapter(globalThis.structuredClone(pkg));
  if (!validation.valid)
    throw new ExecutionFailureError(
      validation.status === 'needs_capability' ? 'CAPABILITY_MISMATCH' : 'PACKAGE_INVALID',
      detail(validation.errors),
    );
  const scope = COMFYUI_EXECUTION_SCOPE[unit.adapterVersion];
  if (!scope || unit.target !== scope.target || unit.format !== scope.format)
    throw new ExecutionFailureError(
      'WORKFLOW_INVALID',
      `ComfyUI 执行环境不支持工作流适配器 ${unit.adapterVersion}。`,
    );
  if (pkg.targetModel !== scope.modelId || pkg.modelVersion !== scope.modelVersion)
    throw new ExecutionFailureError(
      'CAPABILITY_MISMATCH',
      `工作流适配器 ${unit.adapterVersion} 不执行模型 ${pkg.targetModel}/${pkg.modelVersion}。`,
    );
  const definition = core.createDefaultTargetPlatform().models.get(pkg.targetModel);
  if (!definition)
    throw new ExecutionFailureError('CAPABILITY_MISMATCH', `模型 ${pkg.targetModel} 没有定义。`);
  const capabilityId = `${COMFYUI_PROVIDER.id}:${unit.adapterVersion}:${pkg.targetModel}:${pkg.modelVersion}`;
  const capability: WorkspaceProviderCapability = {
    id: capabilityId,
    profile: globalThis.structuredClone(pkg.capabilityProfile),
    modelDefinition: definition,
    source: pkg.capabilitySource,
    multiSegment: true,
  };
  const { resolver } = await createWorkspaceProviderBridge(
    [
      {
        id: COMFYUI_PROVIDER.id,
        name: COMFYUI_PROVIDER.name,
        ...(runtime.runtimeVersion ? { version: runtime.runtimeVersion } : {}),
        capabilityProfile: capabilityId,
        status: runtime.available ? 'active' : 'unavailable',
      },
    ],
    [capability],
  );
  const compatibility = resolveWorkspaceProvider(resolver, pkg, COMFYUI_PROVIDER.id);
  if (compatibility.status !== 'compatible') {
    const inactive = compatibility.reasons.some((reason) => reason.path === '$.provider.status');
    throw new ExecutionFailureError(
      inactive ? 'PROVIDER_UNAVAILABLE' : 'CAPABILITY_MISMATCH',
      detail(compatibility.reasons),
    );
  }
  const admission: CoreExecutionProvider = {
    id: COMFYUI_PROVIDER.id,
    submit: (value) => ({
      schemaVersion: core.PROVIDER_TASK_VERSION,
      id: `admission:${value.id}`,
      providerId: COMFYUI_PROVIDER.id,
      packageId: value.id,
      segmentId: value.segmentId,
      status: 'queued',
    }),
    query: (taskId) => ({
      schemaVersion: core.PROVIDER_TASK_VERSION,
      id: taskId,
      providerId: COMFYUI_PROVIDER.id,
      packageId: pkg.id,
      segmentId: pkg.segmentId,
      status: 'queued',
    }),
    cancel: (taskId) => ({
      schemaVersion: core.PROVIDER_TASK_VERSION,
      id: taskId,
      providerId: COMFYUI_PROVIDER.id,
      packageId: pkg.id,
      segmentId: pkg.segmentId,
      status: 'cancelled',
    }),
  };
  const adapter = await createWorkspaceExecutionAdapter(admission, resolver, input.now);
  try {
    const task = adapter.submit(globalThis.structuredClone(pkg));
    return {
      providerId: COMFYUI_PROVIDER.id,
      providerName: COMFYUI_PROVIDER.name,
      capabilityId,
      coreTask: {
        schemaVersion: task.schemaVersion,
        id: task.id,
        status: task.status,
        packageId: task.packageId,
      },
    };
  } catch (error) {
    throw new ExecutionFailureError(
      'CAPABILITY_MISMATCH',
      error instanceof Error ? error.message.slice(0, 1000) : 'Core 未接受此执行包。',
    );
  }
}
export async function assertCoreTransition(
  from: { status: ExecutionStatus; phase: ExecutionRuntimePhase },
  to: { status: ExecutionStatus; phase: ExecutionRuntimePhase },
): Promise<void> {
  const core = await loadDirectorCore();
  const result = core.validateExecutionTransition(
    projectCoreExecutionStatus(from.status, from.phase),
    projectCoreExecutionStatus(to.status, to.phase),
  );
  if (!result.valid)
    throw new ExecutionContractError(
      'ILLEGAL_TRANSITION',
      `Core 执行状态不允许：${detail(result.errors)}`,
    );
}
