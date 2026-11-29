/**
 * Read an M11 workflow DIRECTORY package for ComfyUI import (M12).
 *
 * Integrity is delegated to M11's public `verifyWorkflowPackage` (membership, sizes, SHA256,
 * checksums/manifest, symlink/junction and traversal). Every file used afterwards is read once and
 * re-hashed against that verified listing, so the bytes that are uploaded or opened are exactly the
 * verified bytes. Scope is limited to the M11 `hairuibo-h3-ui/1` ComfyUI UI-format adapter
 * (MiniMax H3 t2v/i2v); anything else is refused. No ZIP handling exists.
 */
import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute, join, posix } from 'node:path';
import { verifyWorkflowPackage, analyzeWorkflowJson } from '@hairuibo/workflow-production';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type { JsonValue, WorkflowPackageFile } from '@hairuibo/workflow-domain';
import { ComfyImportError, collectSubgraphIds, graphNodeSummary } from './comfy-graph';

export const SUPPORTED_ADAPTER = 'hairuibo-h3-ui/1';
const H3_NODE = 'MiniMaxH3ImageToVideo';
const NON_MATERIAL_ROLES = new Set(['positive_prompt', 'negative_prompt', 'parameter']);

export interface PackageMaterial {
  path: string;
  hashSha256: string;
  /** Staging reference written by M11, e.g. `hairuibo/<exportId>/images/<file>`. */
  comfyUIInput: string;
  subfolder: string;
  filename: string;
  bytes: Buffer;
}
export interface PackageUnit {
  order: number;
  generationSegmentId: string;
  label: string;
  graph: Record<string, JsonValue>;
  nodeIds: string[];
  nodeTypes: string[];
  subgraphIds: string[];
  /** Graph paths holding a material reference, with the reference they must hold. */
  materialBindings: { path: (string | number)[]; comfyUIInput: string }[];
}
export interface PreparedPackage {
  exportId: string;
  mode: 't2v' | 'i2v';
  units: PackageUnit[];
  materials: PackageMaterial[];
}

const integrity = (detail?: string): never => {
  throw new ComfyImportError('PACKAGE_INTEGRITY', detail ?? null);
};
const unsupported = (detail?: string): never => {
  throw new ComfyImportError('PACKAGE_UNSUPPORTED', detail ?? null);
};
const isRecord = (value: unknown): value is Record<string, JsonValue> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function getAt(root: JsonValue, path: readonly (string | number)[]): JsonValue | undefined {
  let current: JsonValue | undefined = root;
  for (const key of path) {
    if (Array.isArray(current) && typeof key === 'number') current = current[key];
    else if (isRecord(current) && typeof key === 'string') current = current[key];
    else return undefined;
  }
  return current;
}

export function setAt(root: JsonValue, path: readonly (string | number)[], value: string): void {
  const parent = getAt(root, path.slice(0, -1));
  const key = path.at(-1);
  if (Array.isArray(parent) && typeof key === 'number' && key >= 0 && key < parent.length)
    parent[key] = value;
  else if (isRecord(parent) && typeof key === 'string' && key in parent) parent[key] = value;
  else integrity();
}

export async function preparePackage(location: string): Promise<PreparedPackage> {
  if (typeof location !== 'string' || !isAbsolute(location))
    throw new ComfyImportError('FILE_UNREADABLE');
  const root = await lstat(location).catch(() => null);
  if (!root?.isDirectory()) throw new ComfyImportError('FILE_UNREADABLE');
  const manifestStat = await lstat(join(location, 'manifest.json')).catch(() => null);
  if (!manifestStat?.isFile()) throw new ComfyImportError('MANIFEST_MISSING');

  let files: WorkflowPackageFile[];
  try {
    files = (await verifyWorkflowPackage(location)).files;
  } catch (error) {
    throw new ComfyImportError(
      'PACKAGE_INTEGRITY',
      error instanceof WorkflowContractError ? error.message : null,
    );
  }
  const listed = new Map(files.map((file) => [file.path, file]));
  const readVerified = async (path: string): Promise<Buffer> => {
    const entry = listed.get(path);
    if (!entry) return integrity(`缺少文件：${path}`);
    const bytes = await readFile(join(location, ...path.split('/'))).catch(() => integrity());
    if (
      bytes.length !== entry.sizeBytes ||
      createHash('sha256').update(bytes).digest('hex') !== entry.hashSha256
    )
      integrity(`文件已变化：${path}`);
    return bytes;
  };
  const readJson = async (path: string): Promise<JsonValue> => {
    try {
      return JSON.parse((await readVerified(path)).toString('utf8')) as JsonValue;
    } catch (error) {
      if (error instanceof ComfyImportError) throw error;
      return integrity(`文件不是有效的 JSON：${path}`);
    }
  };

  const manifest = await readJson('manifest.json');
  if (!isRecord(manifest) || manifest['schemaVersion'] !== 'hairuibo-workflow-package/1')
    unsupported();
  const exportId = (manifest as Record<string, JsonValue>)['exportId'];
  if (typeof exportId !== 'string' || !/^[0-9a-f-]{36}$/u.test(exportId)) return integrity();
  const manifestUnits = (manifest as Record<string, JsonValue>)['units'];
  const manifestMaterials = (manifest as Record<string, JsonValue>)['materials'];
  if (!Array.isArray(manifestUnits) || !manifestUnits.length || !Array.isArray(manifestMaterials))
    return integrity();

  const segments = await readJson('segments.json');
  const included = isRecord(segments) ? segments['included'] : undefined;
  if (!Array.isArray(included)) return integrity();
  const ordered: { segmentOrder: number; unitOrder: number; generationSegmentId: string }[] = [];
  for (const segment of included) {
    if (
      !isRecord(segment) ||
      typeof segment['order'] !== 'number' ||
      !Array.isArray(segment['units'])
    )
      return integrity();
    for (const unit of segment['units']) {
      if (
        !isRecord(unit) ||
        typeof unit['generationSegmentId'] !== 'string' ||
        typeof unit['order'] !== 'number'
      )
        return integrity();
      ordered.push({
        segmentOrder: segment['order'],
        unitOrder: unit['order'],
        generationSegmentId: unit['generationSegmentId'],
      });
    }
  }
  ordered.sort((a, b) => a.segmentOrder - b.segmentOrder || a.unitOrder - b.unitOrder);
  const unitIds = ordered.map((item) => item.generationSegmentId);
  if (new Set(unitIds).size !== unitIds.length || unitIds.length !== manifestUnits.length)
    return integrity('生成单元与清单不一致。');

  const materials = new Map<string, PackageMaterial>();
  const units: PackageUnit[] = [];
  for (const [index, generationSegmentId] of unitIds.entries()) {
    if (!/^[0-9a-f-]{36}$/u.test(generationSegmentId)) return integrity();
    const unit = manifestUnits.find(
      (item) => isRecord(item) && item['generationSegmentId'] === generationSegmentId,
    );
    if (!isRecord(unit)) return integrity('生成单元与清单不一致。');
    if (
      unit['target'] !== 'COMFYUI' ||
      unit['format'] !== 'COMFYUI_UI' ||
      unit['adapterVersion'] !== SUPPORTED_ADAPTER
    )
      unsupported();
    const workflowPath = `workflows/${generationSegmentId}/workflow.json`;
    const text = (await readVerified(workflowPath)).toString('utf8');
    let format: string;
    try {
      format = analyzeWorkflowJson(text, 'workflow.json').format;
    } catch (error) {
      throw new ComfyImportError(
        'PACKAGE_INTEGRITY',
        error instanceof WorkflowContractError ? error.message : null,
      );
    }
    if (format !== 'COMFYUI_UI') unsupported();
    const graph = JSON.parse(text) as Record<string, JsonValue>;
    const summary = graphNodeSummary(graph);
    if (!summary.types.includes(H3_NODE)) unsupported();

    // Prompt Version content must be exactly what the graph carries; nothing is substituted.
    const promptPath = `prompts/${generationSegmentId}/prompt.txt`;
    const negativePath = `prompts/${generationSegmentId}/negative_prompt.txt`;
    const prompt = (await readVerified(promptPath)).toString('utf8');
    const negative = listed.has(negativePath)
      ? (await readVerified(negativePath)).toString('utf8')
      : null;
    const bindings = Array.isArray(unit['bindings']) ? unit['bindings'] : [];
    let positiveBound = false;
    const materialBindings: PackageUnit['materialBindings'] = [];
    for (const binding of bindings) {
      if (!isRecord(binding) || !isRecord(binding['mapping']) || !Array.isArray(binding['path']))
        return integrity();
      const role = binding['mapping']['role'];
      const path = binding['path'].filter(
        (key): key is string | number => typeof key === 'string' || typeof key === 'number',
      );
      if (path.length !== binding['path'].length || typeof role !== 'string') return integrity();
      const value = getAt(graph, path);
      if (role === 'positive_prompt') {
        if (value !== prompt) integrity('工作流中的提示词与包内提示词不一致。');
        positiveBound = true;
      } else if (role === 'negative_prompt') {
        if (negative === null || value !== negative)
          integrity('工作流中的反向提示词与包内文件不一致。');
      } else if (!NON_MATERIAL_ROLES.has(role)) {
        if (typeof value !== 'string') return integrity();
        materialBindings.push({ path, comfyUIInput: value });
      }
    }
    if (!positiveBound) integrity('工作流缺少提示词绑定。');

    const unitMaterials = manifestMaterials.filter(
      (item) => isRecord(item) && item['generationSegmentId'] === generationSegmentId,
    );
    for (const raw of unitMaterials) {
      if (!isRecord(raw)) return integrity();
      const path = raw['path'];
      const input = raw['comfyUIInput'];
      const hash = raw['hashSha256'];
      if (typeof path !== 'string' || typeof input !== 'string' || typeof hash !== 'string')
        return integrity();
      const match = /^inputs\/(images|videos|audio)\/([^/]+)$/u.exec(path);
      if (!match) return integrity();
      if (match[1] !== 'images') unsupported('当前仅支持图片参考素材。');
      const filename = match[2] as string;
      const subfolder = `hairuibo/${exportId}/images`;
      if (input !== `${subfolder}/${filename}` || listed.get(path)?.hashSha256 !== hash)
        return integrity();
      if (!materialBindings.some((binding) => binding.comfyUIInput === input))
        throw new ComfyImportError('MEDIA_MISSING', '工作流没有引用清单中的参考素材。');
      if (!materials.has(input))
        materials.set(input, {
          path,
          hashSha256: hash,
          comfyUIInput: input,
          subfolder: posix.dirname(input),
          filename,
          bytes: await readVerified(path),
        });
    }
    for (const binding of materialBindings)
      if (
        !unitMaterials.some(
          (item) => isRecord(item) && item['comfyUIInput'] === binding.comfyUIInput,
        )
      )
        throw new ComfyImportError('MEDIA_MISSING', '工作流引用的参考素材不在工作流包中。');

    units.push({
      order: index,
      generationSegmentId,
      label: `第 ${index + 1} 个工作流`,
      graph,
      nodeIds: summary.ids,
      nodeTypes: summary.types,
      subgraphIds: collectSubgraphIds(graph),
      materialBindings,
    });
  }
  return {
    exportId,
    mode: materials.size ? 'i2v' : 't2v',
    units,
    materials: [...materials.values()],
  };
}
