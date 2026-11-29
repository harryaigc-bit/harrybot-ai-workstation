/**
 * M13 ComfyUI Runtime Adapter. Executes one unit of a completed M11 workflow package on the ComfyUI
 * the M12 mirror is connected to:
 *
 *   prepare  → M11 package verification (via M12 `preparePackage`), exact Prompt Version check and
 *              missing node types in the live frontend (MODEL_MISSING)
 *   submit   → verified media upload (M12 uploader), ComfyUI-native open + graphToPrompt + queue
 *   status   → `/history/{id}` then `/queue`
 *   cancel   → remove from queue, or interrupt when it is the running execution
 *   collect  → `type=output` files from history; bytes via `/view`
 *
 * It implements no node engine, never edits the workflow beyond the M11 binding paths that M12 also
 * rewrites for staged media, and installs nothing.
 */
import type {
  RuntimeAdapter,
  RuntimeAvailability,
  RuntimeCancelOutcome,
  RuntimeOutputDescriptor,
  RuntimeStatusReport,
  RuntimeSubmission,
  RuntimeWorkflowUnit,
} from '@hairuibo/execution-domain';
import { ExecutionFailureError } from '@hairuibo/execution-domain';
import { isComfyOriginUrl } from '@hairuibo/workflow-domain';
import type { ComfyEndpoint, JsonValue } from '@hairuibo/workflow-domain';
import type { ComfyConnection } from './comfy-connection';
import { buildMissingNodesScript, parseMissingNodes } from './comfy-frontend-bridge';
import { ComfyImportError } from './comfy-graph';
import { preparePackage, setAt } from './comfy-package';
import type { PackageUnit, PreparedPackage } from './comfy-package';
import { ComfyUploadError, uploadAndVerifyInput } from './comfy-uploader';
import type { ComfyFetch } from './comfy-uploader';
import {
  deleteQueued,
  interruptRunning,
  postPrompt,
  readHistory,
  readOutputBytes,
  readQueue,
  readRuntimeVersion,
  classifyPromptRejection,
  supportsTargetedInterrupt,
} from './comfy-runtime-api';

const CANCEL_CONFIRM_CHECKS = 5;
const CANCEL_CONFIRM_INTERVAL_MS = 300;
import { apiPromptCarries, buildQueueScript, parseQueueReadback } from './comfy-runtime-scripts';

export interface ComfyRuntimeDependencies {
  connection: ComfyConnection;
  executeInMirror: (script: string) => Promise<unknown>;
  mirrorUrl: () => string;
  fetcher: ComfyFetch;
}

interface LoadedUnit {
  endpoint: ComfyEndpoint;
  prepared: PreparedPackage;
  unit: PackageUnit;
}

function graphContains(value: JsonValue, expected: string): boolean {
  if (value === expected) return true;
  if (Array.isArray(value)) return value.some((item) => graphContains(item, expected));
  if (value !== null && typeof value === 'object')
    return Object.values(value).some((item) => graphContains(item, expected));
  return false;
}

/** M12 package/import failures as M13 failure codes. */
export function mapPackageError(error: unknown): ExecutionFailureError {
  if (error instanceof ExecutionFailureError) return error;
  if (error instanceof ComfyImportError) {
    const detail = error.detail;
    switch (error.code) {
      case 'FILE_UNREADABLE':
      case 'MANIFEST_MISSING':
        return new ExecutionFailureError('SOURCE_CHANGED', detail ?? '工作流包不存在或无法读取。');
      case 'PACKAGE_UNSUPPORTED':
        return new ExecutionFailureError('WORKFLOW_INVALID', detail ?? '工作流包类型不受支持。');
      default:
        return new ExecutionFailureError('WORKFLOW_INVALID', detail ?? '工作流包校验未通过。');
    }
  }
  return new ExecutionFailureError('WORKFLOW_INVALID', '工作流包校验未通过。');
}

export class ComfyRuntimeAdapter implements RuntimeAdapter {
  readonly kind = 'COMFYUI' as const;

  constructor(private readonly deps: ComfyRuntimeDependencies) {}

  availability(): RuntimeAvailability {
    const view = this.deps.connection.view();
    const endpoint = this.deps.connection.endpoint;
    const available =
      view.status === 'CONNECTED' &&
      view.frontendReady &&
      endpoint !== null &&
      isComfyOriginUrl(endpoint, this.deps.mirrorUrl());
    return {
      available,
      endpoint: endpoint?.display ?? null,
      runtimeVersion: view.frontendVersion,
    };
  }

  async prepare(unit: RuntimeWorkflowUnit, signal: AbortSignal): Promise<void> {
    await this.load(unit, signal);
  }

  async submit(unit: RuntimeWorkflowUnit, signal: AbortSignal): Promise<RuntimeSubmission> {
    const loaded = await this.load(unit, signal);
    const graph = structuredClone(loaded.unit.graph) as JsonValue;
    const references = new Map<string, string>();
    for (const binding of loaded.unit.materialBindings) {
      if (references.has(binding.comfyUIInput)) continue;
      const material = loaded.prepared.materials.find(
        (item) => item.comfyUIInput === binding.comfyUIInput,
      );
      if (!material) throw new ExecutionFailureError('WORKFLOW_INVALID', '工作流引用的素材缺失。');
      try {
        const staged = await uploadAndVerifyInput(
          this.deps.fetcher,
          loaded.endpoint,
          {
            subfolder: material.subfolder,
            filename: material.filename,
            bytes: material.bytes,
            hashSha256: material.hashSha256,
          },
          signal,
        );
        references.set(binding.comfyUIInput, staged.reference);
      } catch (error) {
        if (signal.aborted) throw new ExecutionFailureError('INTERRUPTED', '提交已取消。');
        throw new ExecutionFailureError(
          error instanceof ComfyUploadError && error.reason !== 'ACCESS'
            ? 'RUNTIME_REJECTED'
            : 'PROVIDER_UNAVAILABLE',
          '参考素材上传或校验失败。',
        );
      }
    }
    for (const binding of loaded.unit.materialBindings)
      setAt(graph, binding.path, references.get(binding.comfyUIInput) as string);
    this.assertSameTarget(loaded.endpoint);

    const name = `哈睿波特执行 ${unit.taskId.slice(0, 8)}`;
    const readback = parseQueueReadback(
      await this.deps.executeInMirror(buildQueueScript(name, graph)),
      loaded.unit.nodeIds,
    );
    if (readback.status === 'UNSUPPORTED')
      throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', 'ComfyUI 页面不支持提交执行。');
    if (readback.status === 'LOAD_FAILED' || readback.status === 'CONVERT_FAILED')
      throw new ExecutionFailureError(
        'WORKFLOW_INVALID',
        readback.detail ?? 'ComfyUI 未能载入或转换此工作流。',
      );
    if (!readback.confirmed)
      throw new ExecutionFailureError('WORKFLOW_INVALID', 'ComfyUI 载入的工作流与工作流包不一致。');
    if (!apiPromptCarries(readback.output, unit.promptText))
      throw new ExecutionFailureError('WORKFLOW_INVALID', '转换后的工作流不再包含原提示词。');
    if (readback.status === 'REJECTED' || readback.rejection) {
      const rejection = classifyPromptRejection(readback.rejection);
      throw new ExecutionFailureError(rejection.code, rejection.detail || readback.detail);
    }
    let promptId = readback.promptId;
    let clientId = readback.clientId;
    if (readback.status === 'CONVERTED') {
      clientId = `hairuibo-${unit.taskId}`;
      promptId = (
        await postPrompt(
          this.deps.fetcher,
          loaded.endpoint,
          { output: readback.output, workflow: readback.workflow, clientId },
          signal,
        )
      ).promptId;
    }
    if (!promptId) throw new ExecutionFailureError('RUNTIME_REJECTED', 'ComfyUI 未返回执行编号。');
    return {
      executionId: promptId,
      clientId: clientId ?? '',
      endpoint: loaded.endpoint.display,
      runtimeVersion: await readRuntimeVersion(this.deps.fetcher, loaded.endpoint, signal),
      workflowName: readback.name,
      queuePosition: null,
    };
  }

  async queryStatus(executionId: string, signal: AbortSignal): Promise<RuntimeStatusReport> {
    const endpoint = this.liveEndpoint();
    const history = await readHistory(this.deps.fetcher, endpoint, executionId, signal);
    if (history)
      return {
        state:
          history.state === 'SUCCEEDED'
            ? 'SUCCEEDED'
            : history.state === 'CANCELLED'
              ? 'CANCELLED'
              : 'FAILED',
        queuePosition: null,
        detail: history.detail,
      };
    const queue = await readQueue(this.deps.fetcher, endpoint, signal);
    if (queue.running.includes(executionId))
      return { state: 'EXECUTING', queuePosition: null, detail: null };
    const position = queue.pending.indexOf(executionId);
    if (position >= 0) return { state: 'QUEUED', queuePosition: position, detail: null };
    return { state: 'UNKNOWN', queuePosition: null, detail: null };
  }

  /**
   * Cancel only THIS execution. Queued: removed by prompt id, then re-checked (it may have started
   * meanwhile). Running: interrupted with `prompt_id` only on servers verified to honour it; older
   * or unknown servers get nothing (NOT_SUPPORTED) because their interrupt is global. An interrupt
   * is reported CANCELLED only after ComfyUI's history confirms it.
   */
  async cancel(executionId: string, signal: AbortSignal): Promise<RuntimeCancelOutcome> {
    const endpoint = this.liveEndpoint();
    let queue = await readQueue(this.deps.fetcher, endpoint, signal);
    if (queue.pending.includes(executionId)) {
      await deleteQueued(this.deps.fetcher, endpoint, executionId, signal);
      queue = await readQueue(this.deps.fetcher, endpoint, signal);
      if (queue.pending.includes(executionId)) return 'REQUESTED';
      if (!queue.running.includes(executionId)) {
        const history = await readHistory(this.deps.fetcher, endpoint, executionId, signal);
        return history ? 'NOT_ACTIVE' : 'CANCELLED';
      }
    }
    if (!queue.running.includes(executionId)) return 'NOT_ACTIVE';
    const version = await readRuntimeVersion(this.deps.fetcher, endpoint, signal);
    if (!supportsTargetedInterrupt(version)) return 'NOT_SUPPORTED';
    await interruptRunning(this.deps.fetcher, endpoint, executionId, signal);
    for (let check = 0; check < CANCEL_CONFIRM_CHECKS; check += 1) {
      const history = await readHistory(this.deps.fetcher, endpoint, executionId, signal);
      if (history) return history.state === 'CANCELLED' ? 'CANCELLED' : 'NOT_ACTIVE';
      await new Promise((done) => setTimeout(done, CANCEL_CONFIRM_INTERVAL_MS));
    }
    return 'REQUESTED';
  }

  async collectResult(
    executionId: string,
    signal: AbortSignal,
  ): Promise<RuntimeOutputDescriptor[]> {
    const history = await readHistory(this.deps.fetcher, this.liveEndpoint(), executionId, signal);
    if (!history || history.state !== 'SUCCEEDED')
      throw new ExecutionFailureError('OUTPUT_MISSING', 'ComfyUI 没有此任务的完成记录。');
    if (!history.outputs.length)
      throw new ExecutionFailureError(
        'OUTPUT_MISSING',
        'ComfyUI 没有为此任务保存图片、视频或音频输出。',
      );
    return history.outputs;
  }

  readOutput(output: RuntimeOutputDescriptor, signal: AbortSignal): Promise<Uint8Array> {
    return readOutputBytes(this.deps.fetcher, this.liveEndpoint(), output, signal);
  }

  private liveEndpoint(): ComfyEndpoint {
    const endpoint = this.deps.connection.endpoint;
    if (!endpoint || !this.availability().available)
      throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', 'ComfyUI 未连接。');
    return endpoint;
  }

  private assertSameTarget(endpoint: ComfyEndpoint): void {
    if (this.liveEndpoint().origin !== endpoint.origin)
      throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', 'ComfyUI 地址已变化。');
  }

  private async load(unit: RuntimeWorkflowUnit, signal: AbortSignal): Promise<LoadedUnit> {
    const endpoint = this.liveEndpoint();
    let prepared: PreparedPackage;
    try {
      prepared = await preparePackage(unit.packageLocation);
    } catch (error) {
      throw mapPackageError(error);
    }
    if (signal.aborted) throw new ExecutionFailureError('INTERRUPTED', '验证已取消。');
    if (prepared.exportId !== unit.workflowPackageId)
      throw new ExecutionFailureError('SOURCE_CHANGED', '工作流包编号与任务记录不一致。');
    const packageUnit = prepared.units.find(
      (item) => item.generationSegmentId === unit.generationSegmentId,
    );
    if (!packageUnit)
      throw new ExecutionFailureError('SOURCE_CHANGED', '工作流包中没有此生成单元。');
    if (!graphContains(packageUnit.graph, unit.promptText))
      throw new ExecutionFailureError(
        'SOURCE_CHANGED',
        '工作流中的提示词与采纳的提示词版本不一致。',
      );
    const missing = parseMissingNodes(
      await this.deps.executeInMirror(
        buildMissingNodesScript(packageUnit.nodeTypes, packageUnit.subgraphIds),
      ),
    );
    if (!missing) throw new ExecutionFailureError('PROVIDER_UNAVAILABLE', 'ComfyUI 页面尚未就绪。');
    if (missing.length)
      throw new ExecutionFailureError(
        'MODEL_MISSING',
        `ComfyUI 缺少节点：${missing.slice(0, 8).join('、')}`,
      );
    this.assertSameTarget(endpoint);
    return { endpoint, prepared, unit: packageUnit };
  }
}
