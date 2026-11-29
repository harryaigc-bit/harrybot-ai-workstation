/** Strict structural validation for Execution Tasks read from storage or built in memory. */
import { ExecutionContractError } from './execution-contract-error';
import { isExecutionStatus } from './execution-status';
import { isExecutionFailureCode } from './execution-failure';
import type { ExecutionTask } from './execution-task';

export const EXECUTION_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
// Director Core identities are opaque strings; only control characters and excess length are refused.
// eslint-disable-next-line no-control-regex
export const EXECUTION_OPAQUE_ID = /^[^\u0000-\u001f\u007f]{1,200}$/u;

const SOURCE_UUIDS = [
  'projectId',
  'workId',
  'divisionId',
  'segmentId',
  'shotId',
  'generationSegmentId',
  'packageBindingId',
  'workflowPackageId',
  'workflowRecordId',
  'promptBindingId',
] as const;
const SOURCE_OPAQUE = [
  'sceneId',
  'coreShotId',
  'coreGenerationSegmentId',
  'generationPackageId',
  'promptVersionId',
] as const;
const PHASES = ['NOT_SUBMITTED', 'QUEUED', 'EXECUTING', 'FINISHED'];

function fail(message: string): never {
  throw new ExecutionContractError('INVALID_TASK', message);
}
function record(value: unknown, message: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(message);
  return value as Record<string, unknown>;
}
const isText = (value: unknown, max = 200): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max;
const isTextOrNull = (value: unknown, max = 2048): boolean => value === null || isText(value, max);
const isIndex = (value: unknown): boolean =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function assertSource(value: unknown): void {
  const source = record(value, '执行来源无效。');
  for (const key of SOURCE_UUIDS)
    if (typeof source[key] !== 'string' || !EXECUTION_UUID.test(source[key]))
      fail(`执行来源 ${key} 无效。`);
  for (const key of SOURCE_OPAQUE)
    if (typeof source[key] !== 'string' || !EXECUTION_OPAQUE_ID.test(source[key]))
      fail(`执行来源 ${key} 无效。`);
  if (source['workKind'] !== 'MOVIE' && source['workKind'] !== 'SHORT_DRAMA')
    fail('作品类型无效。');
  if (!isIndex(source['segmentOrder']) || !isIndex(source['workflowUnitOrder']))
    fail('执行来源顺序无效。');
}

function assertRuntime(value: unknown): Record<string, unknown> {
  const runtime = record(value, '执行环境信息无效。');
  if (runtime['kind'] !== 'COMFYUI') fail('执行环境无效。');
  if (!PHASES.includes(String(runtime['phase']))) fail('执行阶段无效。');
  for (const key of [
    'endpoint',
    'runtimeVersion',
    'clientId',
    'workflowName',
    'submittedAt',
    'lastCheckedAt',
  ])
    if (!isTextOrNull(runtime[key])) fail(`执行环境 ${key} 无效。`);
  const executionId = runtime['executionId'];
  if (
    executionId !== null &&
    (typeof executionId !== 'string' || !EXECUTION_OPAQUE_ID.test(executionId))
  )
    fail('执行编号无效。');
  if (runtime['queuePosition'] !== null && !isIndex(runtime['queuePosition']))
    fail('排队位置无效。');
  return runtime;
}

function assertFailure(value: unknown): void {
  const failure = record(value, '失败记录无效。');
  const retry = record(failure['retry'], '重试信息无效。');
  if (
    !isExecutionFailureCode(failure['code']) ||
    !isText(failure['message'], 500) ||
    !isExecutionStatus(failure['stage']) ||
    !isTextOrNull(failure['detail'], 1000) ||
    !isText(failure['occurredAt'], 64) ||
    typeof retry['retryable'] !== 'boolean' ||
    !isIndex(retry['attempt']) ||
    !isIndex(retry['maxAttempts'])
  )
    fail('失败记录无效。');
}

export function assertExecutionTask(value: unknown): asserts value is ExecutionTask {
  const task = record(value, '执行任务无效。');
  if (task['schemaVersion'] !== 'hairuibo-generation-execution-task/1') fail('执行任务版本无效。');
  if (typeof task['id'] !== 'string' || !EXECUTION_UUID.test(task['id']))
    fail('执行任务编号无效。');
  if (!isText(task['name'], 300)) fail('任务名称无效。');
  assertSource(task['source']);
  const model = record(task['model'], '执行模型信息无效。');
  for (const key of ['targetModel', 'modelVersion', 'generationMode', 'capabilityVersion'])
    if (!isText(model[key])) fail('执行模型信息无效。');
  const provider = record(task['provider'], '执行提供方无效。');
  if (
    typeof provider['providerId'] !== 'string' ||
    !EXECUTION_OPAQUE_ID.test(provider['providerId']) ||
    !isText(provider['providerName']) ||
    provider['runtimeKind'] !== 'COMFYUI'
  )
    fail('执行提供方无效。');
  const runtime = assertRuntime(task['runtime']);
  const status = task['status'];
  if (!isExecutionStatus(status)) fail('执行状态无效。');
  if (typeof task['attempt'] !== 'number' || !Number.isSafeInteger(task['attempt']))
    fail('执行次数无效。');
  if (task['attempt'] < 1) fail('执行次数无效。');
  const retryOf = task['retryOfTaskId'];
  if (retryOf !== null && (typeof retryOf !== 'string' || !EXECUTION_UUID.test(retryOf)))
    fail('重试来源无效。');
  for (const key of ['createdAt', 'updatedAt']) if (!isText(task[key], 64)) fail('执行时间无效。');
  for (const key of ['startedAt', 'finishedAt'])
    if (!isTextOrNull(task[key], 64)) fail('执行时间无效。');
  if (typeof task['revision'] !== 'number' || !Number.isSafeInteger(task['revision']))
    fail('执行任务修订号无效。');
  if (task['revision'] < 1) fail('执行任务修订号无效。');
  const outputs = task['outputAssetIds'];
  if (
    !Array.isArray(outputs) ||
    outputs.some((id) => typeof id !== 'string' || !EXECUTION_UUID.test(id))
  )
    fail('输出素材列表无效。');
  if ((status === 'FAILED') !== (task['failure'] !== null)) fail('失败记录与状态不一致。');
  if (task['failure'] !== null) assertFailure(task['failure']);
  if (status === 'COMPLETED' && outputs.length === 0) fail('完成的任务必须有输出素材。');
  if ((status === 'RUNNING' || status === 'PROCESSING_OUTPUT') && runtime['executionId'] === null)
    fail('运行中的任务必须有执行编号。');
  const origin = task['originProjectId'];
  if (origin !== undefined && (typeof origin !== 'string' || !EXECUTION_UUID.test(origin)))
    fail('来源项目无效。');
}
