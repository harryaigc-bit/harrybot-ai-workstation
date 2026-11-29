/**
 * ComfyUI import orchestration (M12). Main-only: dialogs, file reads, verification, uploads and
 * graph loading. Success is reported only for graphs ComfyUI's own workflow store confirms.
 */
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { analyzeWorkflowJson, MAX_WORKFLOW_JSON_BYTES } from '@hairuibo/workflow-production';
import {
  COMFY_IMPORT_MESSAGES,
  COMFY_IMPORT_STEPS,
  WorkflowContractError,
  isComfyOriginUrl,
  summarizeComfyImport,
} from '@hairuibo/workflow-domain';
import type {
  ComfyEndpoint,
  ComfyImportFailureCode,
  ComfyImportKind,
  ComfyImportOutcome,
  ComfyImportProgress,
  ComfyImportStep,
  ComfyImportUnitResult,
  JsonValue,
} from '@hairuibo/workflow-domain';
import type { ComfyConnection } from './comfy-connection';
import {
  buildLoadScript,
  buildMissingNodesScript,
  isConfirmedOpen,
  OPEN_WORKFLOWS_SCRIPT,
  parseLoadReadback,
  parseMissingNodes,
  parseOpenWorkflows,
} from './comfy-frontend-bridge';
import { ComfyImportError, collectSubgraphIds, graphNodeSummary } from './comfy-graph';
import { preparePackage, setAt } from './comfy-package';
import type { PackageUnit } from './comfy-package';
import { ComfyUploadError, uploadAndVerifyInput } from './comfy-uploader';
import type { ComfyFetch } from './comfy-uploader';

export interface ComfyImportDependencies {
  connection: ComfyConnection;
  /** Runs a fixed script in the mirror's main world and returns its JSON result. */
  executeInMirror: (script: string) => Promise<unknown>;
  mirrorUrl: () => string;
  fetcher: ComfyFetch;
  chooseJsonFile: () => Promise<string | null>;
  chooseDirectory: () => Promise<string | null>;
  onProgress: (progress: ComfyImportProgress) => void;
  onBusyChange: (busy: boolean) => void;
}

const UNSAFE_CODES = new Set(['UNSAFE_CONTENT', 'JSON_LIMIT', 'EXECUTABLE_NODE', 'JSON_NUMBER']);

export function mapJsonAnalysisError(error: unknown): ComfyImportError {
  if (!(error instanceof WorkflowContractError)) return new ComfyImportError('INVALID_JSON');
  if (error.code === 'INVALID_JSON' || error.code === 'JSON_SIZE')
    return new ComfyImportError('INVALID_JSON', error.message);
  if (UNSAFE_CODES.has(error.code)) return new ComfyImportError('UNSAFE_CONTENT', error.message);
  if (error.code === 'INVALID_FILENAME')
    return new ComfyImportError('FILE_UNREADABLE', error.message);
  return new ComfyImportError('NOT_COMFYUI');
}

/** ComfyUI tab name from a file name: no path separators or control characters. */
export function workflowNameFromFile(filename: string): string {
  const stem = basename(filename).replace(/\.json$/iu, '');
  const cleaned = Array.from(stem)
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join('')
    .replace(/[\\/:*?"<>|]/gu, '_')
    .trim()
    .slice(0, 80);
  return cleaned || '导入的工作流';
}

export class ComfyImportService {
  private busy = false;
  private controller: AbortController | null = null;

  constructor(private readonly deps: ComfyImportDependencies) {}

  get importing(): boolean {
    return this.busy;
  }

  cancel(): boolean {
    if (!this.controller) return false;
    this.controller.abort();
    return true;
  }

  importJson(): Promise<ComfyImportOutcome> {
    return this.run('JSON', async (guard, step) => {
      step('PREPARING');
      const file = await this.deps.chooseJsonFile();
      if (!file) throw new ComfyImportError('CANCELLED');
      guard();
      step('VERIFYING');
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) throw new ComfyImportError('FILE_UNREADABLE');
      if (info.size > MAX_WORKFLOW_JSON_BYTES)
        throw new ComfyImportError('INVALID_JSON', '工作流文件为空或超过 5 MB 限制。');
      const text = await readFile(file, 'utf8').catch(() => {
        throw new ComfyImportError('FILE_UNREADABLE');
      });
      let format: string;
      try {
        format = analyzeWorkflowJson(text, basename(file)).format;
      } catch (error) {
        throw mapJsonAnalysisError(error);
      }
      if (format !== 'COMFYUI_UI') throw new ComfyImportError('API_FORMAT_UNSUPPORTED');
      const graph = JSON.parse(text) as Record<string, JsonValue>;
      const summary = graphNodeSummary(graph);
      guard();
      step('LOADING');
      const missing = await this.missingNodes(summary.types, collectSubgraphIds(graph), guard);
      const result = await this.openGraph(
        { order: 0, label: workflowNameFromFile(file), generationSegmentId: null },
        workflowNameFromFile(file),
        graph,
        summary.ids,
        guard,
      );
      // A user's own JSON opens like ComfyUI's native drop does; missing node types are reported.
      if (result.state === 'OPENED' && missing.length)
        result.warning = `ComfyUI 缺少 ${missing.length} 种节点：${missing.slice(0, 5).join('、')}，工作流已打开，但暂时无法运行。`;
      return [result];
    });
  }

  importPackage(): Promise<ComfyImportOutcome> {
    return this.run('PACKAGE', async (guard, step) => {
      step('PREPARING');
      const directory = await this.deps.chooseDirectory();
      if (!directory) throw new ComfyImportError('CANCELLED');
      guard();
      step('VERIFYING');
      const prepared = await preparePackage(directory);
      guard();
      // Block every unit up front if the target lacks required node types.
      const allTypes = [...new Set(prepared.units.flatMap((unit) => unit.nodeTypes))];
      const missing = await this.missingNodes(allTypes, [], guard);
      if (missing.length)
        throw new ComfyImportError('NODES_MISSING', `缺少节点：${missing.slice(0, 8).join('、')}`);
      const endpoint = this.liveEndpoint();
      if (prepared.materials.length) {
        step('UPLOADING');
        const staged = new Map<string, string>();
        for (const material of prepared.materials) {
          guard();
          try {
            const result = await uploadAndVerifyInput(
              this.deps.fetcher,
              endpoint,
              {
                subfolder: material.subfolder,
                filename: material.filename,
                bytes: material.bytes,
                hashSha256: material.hashSha256,
              },
              this.signal(),
            );
            staged.set(material.comfyUIInput, result.reference);
          } catch (error) {
            if (this.signal().aborted) throw new ComfyImportError('CANCELLED');
            throw new ComfyImportError(
              'UPLOAD_FAILED',
              error instanceof ComfyUploadError && error.reason === 'ACCESS'
                ? 'ComfyUI 拒绝了素材上传。'
                : null,
            );
          }
        }
        guard();
        for (const unit of prepared.units)
          for (const binding of unit.materialBindings) {
            const reference = staged.get(binding.comfyUIInput);
            if (!reference) throw new ComfyImportError('MEDIA_MISSING');
            setAt(unit.graph, binding.path, reference);
          }
      }
      step('LOADING');
      return this.openUnits(prepared.exportId, prepared.units, guard);
    });
  }

  private async openUnits(
    exportId: string,
    units: PackageUnit[],
    guard: () => void,
  ): Promise<ComfyImportUnitResult[]> {
    const results: ComfyImportUnitResult[] = units.map((unit) => ({
      order: unit.order,
      label: unit.label,
      generationSegmentId: unit.generationSegmentId,
      state: 'NOT_ATTEMPTED',
      failureCode: null,
      message: null,
    }));
    const opened = new Map<number, string>();
    for (const [index, unit] of units.entries()) {
      try {
        guard();
      } catch (error) {
        return this.withRemaining(results, error);
      }
      const name = `哈睿波特 ${exportId.slice(0, 8)} · ${String(index + 1).padStart(2, '0')}`;
      const result = await this.openGraph(
        results[index] as ComfyImportUnitResult,
        name,
        unit.graph,
        unit.nodeIds,
        guard,
      ).catch((error: unknown): ComfyImportUnitResult => {
        const code: ComfyImportFailureCode =
          error instanceof ComfyImportError ? error.code : 'TARGET_LOAD_FAILED';
        return {
          ...(results[index] as ComfyImportUnitResult),
          state: 'FAILED',
          failureCode: code,
          message: COMFY_IMPORT_MESSAGES[code],
        };
      });
      results[index] = result;
      if (result.state === 'OPENED' && result.message) opened.set(index, result.message);
      if (
        result.failureCode === 'TARGET_CHANGED' ||
        result.failureCode === 'CANCELLED' ||
        result.failureCode === 'TARGET_LOAD_UNSUPPORTED'
      )
        return this.withRemaining(results, new ComfyImportError(result.failureCode));
    }
    // Native multi-open check: every graph opened earlier must still be an open ComfyUI tab.
    if (opened.size > 0 && units.length > 1) {
      guard();
      const names = parseOpenWorkflows(await this.deps.executeInMirror(OPEN_WORKFLOWS_SCRIPT));
      guard();
      for (const [index, name] of opened)
        if (!names?.includes(name))
          results[index] = {
            ...(results[index] as ComfyImportUnitResult),
            state: 'FAILED',
            failureCode: 'MULTI_OPEN_UNSUPPORTED',
            message: COMFY_IMPORT_MESSAGES.MULTI_OPEN_UNSUPPORTED,
          };
    }
    for (const [index, name] of opened) {
      const result = results[index] as ComfyImportUnitResult;
      if (result.state === 'OPENED') result.message = `已在 ComfyUI 中打开：${name}`;
    }
    return results;
  }

  private withRemaining(results: ComfyImportUnitResult[], error: unknown): ComfyImportUnitResult[] {
    const code: ComfyImportFailureCode =
      error instanceof ComfyImportError ? error.code : 'TARGET_LOAD_FAILED';
    return results.map((result) =>
      result.state === 'NOT_ATTEMPTED'
        ? { ...result, state: 'FAILED', failureCode: code, message: COMFY_IMPORT_MESSAGES[code] }
        : result,
    );
  }

  /** Opens one graph; returns OPENED only with confirmed read-back. Message holds the tab name. */
  private async openGraph(
    base: Pick<ComfyImportUnitResult, 'order' | 'label' | 'generationSegmentId'>,
    name: string,
    graph: JsonValue,
    nodeIds: string[],
    guard: () => void,
  ): Promise<ComfyImportUnitResult> {
    guard();
    const readback = parseLoadReadback(
      await this.deps.executeInMirror(buildLoadScript(name, graph)),
    );
    guard();
    if (readback.status === 'UNSUPPORTED') throw new ComfyImportError('TARGET_LOAD_UNSUPPORTED');
    if (isConfirmedOpen(readback, nodeIds))
      return { ...base, state: 'OPENED', failureCode: null, message: readback.name };
    return {
      ...base,
      state: 'FAILED',
      failureCode: 'TARGET_LOAD_FAILED',
      message: COMFY_IMPORT_MESSAGES.TARGET_LOAD_FAILED,
    };
  }

  private async missingNodes(
    types: string[],
    subgraphIds: string[],
    guard: () => void,
  ): Promise<string[]> {
    guard();
    const missing = parseMissingNodes(
      await this.deps.executeInMirror(buildMissingNodesScript(types, subgraphIds)),
    );
    guard();
    if (!missing) throw new ComfyImportError('TARGET_LOAD_UNSUPPORTED');
    return missing;
  }

  private signal(): AbortSignal {
    return (this.controller as AbortController).signal;
  }

  private liveEndpoint(): ComfyEndpoint {
    const endpoint = this.deps.connection.endpoint;
    if (!endpoint) throw new ComfyImportError('TARGET_CHANGED');
    return endpoint;
  }

  private async run(
    kind: ComfyImportKind,
    work: (
      guard: () => void,
      step: (step: ComfyImportStep) => void,
    ) => Promise<ComfyImportUnitResult[]>,
  ): Promise<ComfyImportOutcome> {
    if (this.busy) return summarizeComfyImport(kind, [], { code: 'IMPORT_BUSY' });
    const view = this.deps.connection.view();
    const endpoint = this.deps.connection.endpoint;
    if (
      view.status !== 'CONNECTED' ||
      !view.frontendReady ||
      !endpoint ||
      !isComfyOriginUrl(endpoint, this.deps.mirrorUrl())
    )
      return summarizeComfyImport(kind, [], { code: 'NOT_CONNECTED' });
    const revision = view.revision;
    const controller = new AbortController();
    this.controller = controller;
    this.busy = true;
    this.deps.onBusyChange(true);
    const guard = (): void => {
      if (controller.signal.aborted) throw new ComfyImportError('CANCELLED');
      const current = this.deps.connection.view();
      if (
        current.revision !== revision ||
        current.status !== 'CONNECTED' ||
        this.deps.connection.endpoint?.origin !== endpoint.origin ||
        !isComfyOriginUrl(endpoint, this.deps.mirrorUrl())
      )
        throw new ComfyImportError('TARGET_CHANGED');
    };
    const steps = COMFY_IMPORT_STEPS[kind];
    const step = (current: ComfyImportStep): void => {
      this.deps.onProgress({
        kind,
        step: current,
        stepNumber: steps.indexOf(current) + 1,
        stepCount: steps.length,
      });
    };
    try {
      const units = await work(guard, step);
      return summarizeComfyImport(kind, units);
    } catch (error) {
      if (error instanceof ComfyImportError)
        return summarizeComfyImport(kind, [], {
          code: error.code,
          detail: error.detail ?? undefined,
        });
      console.error('[ComfyUI] 导入失败', error instanceof Error ? error.name : 'unknown');
      return summarizeComfyImport(kind, [], { code: 'TARGET_LOAD_FAILED' });
    } finally {
      this.controller = null;
      this.busy = false;
      this.deps.onBusyChange(false);
    }
  }
}
