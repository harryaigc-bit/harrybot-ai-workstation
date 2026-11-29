import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type {
  WorkflowExportPlan,
  WorkflowPackageManifest,
  WorkflowPackageFile,
} from '@hairuibo/workflow-domain';
import type { ResolvedWorkflowSource } from './source-resolver';
import { workflowAssetPath } from './comfyui-serializer';
export const sha256 = (bytes: string | Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');
export const jsonBytes = (value: unknown): Buffer =>
  Buffer.from(JSON.stringify(value, null, 2) + '\n');
export function packageFiles(
  plan: WorkflowExportPlan,
  source: ResolvedWorkflowSource,
): Map<string, Buffer> {
  if (
    !plan.readiness.canExport ||
    plan.readiness.issues.some((issue) => issue.severity === 'BLOCKING') ||
    !plan.units.length ||
    plan.snapshot.id !== source.snapshot.id
  )
    throw new WorkflowContractError('EXPORT_BLOCKED', '导出检查未通过，请先处理阻止项。');
  const files = new Map<string, Buffer>();
  const put = (path: string, bytes: Buffer): void => {
    if (files.has(path)) throw new WorkflowContractError('PACKAGE_INTEGRITY', '导出文件标识重复。');
    files.set(path, bytes);
  };
  const manifest: WorkflowPackageManifest = {
    schemaVersion: 'hairuibo-workflow-package/1',
    exportId: plan.id,
    createdAt: new Date().toISOString(),
    snapshot: plan.snapshot,
    units: plan.units.map(({ graph: _graph, ...metadata }) => metadata),
    materials: plan.snapshot.segments.flatMap((segment) =>
      segment.units.flatMap((unit) =>
        unit.assets.map((asset) => ({
          generationSegmentId: unit.generationSegmentId,
          assetId: asset.assetId,
          assetVersionId: asset.assetVersionId,
          role: asset.role,
          order: asset.order,
          hashSha256: asset.hashSha256,
          path: `inputs/${workflowAssetPath(asset)}`,
          comfyUIInput: `hairuibo/${plan.id}/${workflowAssetPath(asset)}`,
        })),
      ),
    ),
    liveTargetLoad: 'NOT_TESTED',
    cloudExecutionImplemented: false,
  };
  put('manifest.json', jsonBytes(manifest));
  put(
    'README.txt',
    Buffer.from(
      `哈睿波特工作流导出包\n\n本包仅准备本地工作流，不安装依赖、不发送云端请求、不生成视频。\n在 ComfyUI 中打开 workflows 下对应生成单元的 workflow.json（原始界面格式）。没有生成 API 格式的替代图。\n使用图片等输入前，将 inputs 文件夹内的 images、videos、audio 子目录复制到 ComfyUI/input/hairuibo/${plan.id}/ 下，保持名称和目录一致。\n请按 dependencies.json 检查模型文件与节点依赖，版本未知时需自行确认。本包未验证目标加载或执行。\n业务段和内部生成单元的顺序、实际采纳版本、素材角色与未完成段跳过原因见 manifest.json 和 segments.json。\n原始时长与帧对齐后的时长分别记录在 parameters 中；分辨率选择来自模板，不推断未声明的有效尺寸。\n校验信息见 checksums.json。复制后须复核所有文件的 SHA-256。\n`,
    ),
  );
  put(
    'dependencies.json',
    jsonBytes(
      plan.units.map((unit) => ({
        generationSegmentId: unit.generationSegmentId,
        dependencies: unit.dependencies,
      })),
    ),
  );
  put(
    'node-mapping.json',
    jsonBytes(
      plan.units.map((unit) => ({
        generationSegmentId: unit.generationSegmentId,
        templateId: unit.templateId,
        templateVersion: unit.templateVersion,
        bindings: unit.bindings,
        adapterVersion: unit.adapterVersion,
        adapterPolicy: {
          duration:
            'PrimitiveFloat → audited ComfyMathExpression (Python round, 24fps, 17k+5) → H3 length',
          explicitSeedControl:
            unit.parameterProvenance['seed'] === 'EXECUTION_PACKAGE' ? 'fixed' : 'TEMPLATE',
        },
      })),
    ),
  );
  put(
    'segments.json',
    jsonBytes({ included: plan.snapshot.segments, skipped: plan.snapshot.skipped }),
  );
  put(
    'validation.json',
    jsonBytes({
      readiness: plan.readiness,
      jsonValidated: true,
      recognizedGraphValidated: true,
      liveTargetLoad: 'NOT_TESTED',
      dependenciesInstalled: 'UNKNOWN',
    }),
  );
  const expected = plan.snapshot.segments.flatMap((segment) => segment.units);
  if (expected.length !== plan.units.length)
    throw new WorkflowContractError('PACKAGE_INTEGRITY', '导出单元与采纳源数量不一致。');
  for (const unit of plan.units) {
    const captured = expected.find((item) => item.generationSegmentId === unit.generationSegmentId);
    if (!captured || captured.segmentId !== unit.segmentId)
      throw new WorkflowContractError('PACKAGE_INTEGRITY', '导出单元源身份不一致。');
    put(`workflows/${unit.generationSegmentId}/workflow.json`, jsonBytes(unit.graph));
    if (unit.format === 'COMFYUI_API')
      put(`workflows/${unit.generationSegmentId}/workflow_api.json`, jsonBytes(unit.graph));
    put(`prompts/${unit.generationSegmentId}/prompt.txt`, Buffer.from(captured.prompt));
    if (captured.negativePrompt !== undefined)
      put(
        `prompts/${unit.generationSegmentId}/negative_prompt.txt`,
        Buffer.from(captured.negativePrompt),
      );
    put(
      `parameters/${unit.generationSegmentId}.json`,
      jsonBytes({ values: unit.parameters, provenance: unit.parameterProvenance }),
    );
    for (const asset of captured.assets) {
      const bytes = source.media.get(asset.assetVersionId);
      if (!bytes || bytes.length !== asset.sizeBytes || sha256(bytes) !== asset.hashSha256)
        throw new WorkflowContractError(
          'MEDIA_INTEGRITY',
          '素材缺失或内容已变化，无法写入导出包。',
        );
      const path = `inputs/${workflowAssetPath(asset)}`;
      if (!files.has(path)) put(path, Buffer.from(bytes));
    }
  }
  if (
    files.size > 20000 ||
    [...files.values()].reduce((total, bytes) => total + bytes.length, 0) > 1024 * 1024 * 1024
  )
    throw new WorkflowContractError('PACKAGE_SIZE', '导出包超过本地安全大小限制。');
  const checksums: WorkflowPackageFile[] = [...files].map(([path, bytes]) => ({
    path,
    sizeBytes: bytes.length,
    hashSha256: sha256(bytes),
  }));
  put(
    'checksums.json',
    jsonBytes({ schemaVersion: 'hairuibo-workflow-checksums/1', files: checksums }),
  );
  return files;
}
