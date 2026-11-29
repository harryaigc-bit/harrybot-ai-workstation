/**
 * What the 工作流 page shows, derived from the real workflow views (catalog, source, check, records,
 * template inspection). Nothing here is invented: every label is either fixed text of the frozen design
 * or computed from a field the main process returned.
 */
import type {
  WorkflowCheckView,
  WorkflowRecordView,
  WorkflowSourceView,
  WorkflowTemplateInspection,
} from '@hairuibo/ipc-contracts';
import type { WorkflowSourceCatalog } from '@hairuibo/workflow-domain';

export type WorkflowViewId =
  | 'assistant'
  | 'tasks'
  | 'colab'
  | 'assistant-settings'
  | 'export'
  | 'tpl'
  | 'rec';

export const VIEW_ROWS: readonly {
  readonly id: WorkflowViewId;
  readonly label: string;
  readonly icon: 'chat' | 'workflow' | 'cube' | 'sliders' | 'download' | 'layers' | 'clock';
  readonly odId: string;
  readonly group: 'workbench' | 'comfy-workflow';
}[] = [
  { id: 'assistant', label: 'AI 助手', icon: 'chat', odId: 'wf-nav-assistant', group: 'workbench' },
  { id: 'tasks', label: '任务中心', icon: 'workflow', odId: 'wf-nav-tasks', group: 'workbench' },
  { id: 'colab', label: 'Colab 算力', icon: 'cube', odId: 'wf-nav-colab', group: 'workbench' },
  {
    id: 'assistant-settings',
    label: '助手设置',
    icon: 'sliders',
    odId: 'wf-nav-assistant-settings',
    group: 'workbench',
  },
  {
    id: 'export',
    label: '工作流导出',
    icon: 'download',
    odId: 'wf-nav-export',
    group: 'comfy-workflow',
  },
  { id: 'tpl', label: '工作流模板', icon: 'layers', odId: 'wf-nav-tpl', group: 'comfy-workflow' },
  { id: 'rec', label: '导出记录', icon: 'clock', odId: 'wf-nav-rec', group: 'comfy-workflow' },
];

export const MODE_NAMES: Readonly<Record<string, string>> = {
  t2v: '文生视频',
  i2v: '图生视频',
  fl2v: '首尾帧',
  r2v: '主体参考',
  v2v: '视频转视频',
  rv2v: '综合参考',
};

/** The video models of the 工作流 design (the frozen 提示词 list without Seedance 2.0). */
export const EXPORT_MODELS: readonly { readonly id: string; readonly label: string }[] = [
  { id: 'minimax_h3', label: 'MiniMax H3' },
  { id: 'seedance_2_5', label: 'Seedance 2.5' },
  { id: 'kling_3_0', label: 'Kling 3.0' },
  { id: 'veo_3_1', label: 'Veo 3.1' },
];

/** 适配支持范围, as the frozen design shows it (from the M11 completion report's support matrix). */
export const SUPPORT_MATRIX: readonly {
  readonly model: string;
  readonly mode: string;
  readonly target: string;
  readonly ok: boolean;
  readonly note: string;
}[] = [
  {
    model: 'MiniMax H3 / h3',
    mode: 't2v',
    target: 'ComfyUI · UI 格式',
    ok: true,
    note: '可导出本地工作流包（需通过来源与能力检查）',
  },
  {
    model: 'MiniMax H3 / h3',
    mode: 'i2v',
    target: 'ComfyUI · UI 格式',
    ok: true,
    note: '可导出本地工作流包（需通过检查，且有实际图片素材）',
  },
  {
    model: 'MiniMax H3 / h3',
    mode: 'fl2v · r2v · v2v · rv2v',
    target: 'ComfyUI · UI 格式',
    ok: false,
    note: '待适配审计，暂不可导出',
  },
  {
    model: 'MiniMax H3 / h3',
    mode: '全部',
    target: 'ComfyUI · 接口格式（API）',
    ok: false,
    note: '导入时可识别，不能导出',
  },
  {
    model: 'MiniMax H3 / h3',
    mode: '全部',
    target: '已修改 / 重新格式化 / 加速的图',
    ok: false,
    note: '待单独审计，暂不可导出',
  },
  {
    model: 'Seedance、Kling、Veo 等其他模型',
    mode: '全部',
    target: 'ComfyUI',
    ok: false,
    note: '没有已验证的适配器，不做强制转换',
  },
  {
    model: '任意模型',
    mode: '全部',
    target: '其他执行目标',
    ok: false,
    note: '没有可用的适配器',
  },
];

export const PACKAGE_PARTS: readonly (readonly [string, string])[] = [
  ['工作流文件', 'workflows/<生成单元>/workflow.json'],
  ['Prompt 与 Negative Prompt', 'prompts/<生成单元>/'],
  ['实际参考素材', 'inputs/images/'],
  ['生成参数', 'parameters/<生成单元>.json'],
  ['素材顺序与用途', 'node-mapping.json · segments.json'],
  ['依赖', 'dependencies.json'],
  ['版本与来源', 'manifest.json'],
  ['完整性校验', 'checksums.json（SHA256）'],
];

/** The folder layout the exporter writes (packages/workflow-production/src/package-files.ts). */
export const PACKAGE_TREE = `工作流-<导出编号>/
├─ manifest.json        来源快照、版本、适配器、跳过的段
├─ README.txt           中文使用说明（素材放置、依赖、校验）
├─ workflows/           <生成单元>/workflow.json（每个生成单元一份）
├─ prompts/             <生成单元>/prompt.txt
│                       含 negative_prompt.txt（仅在存在时）
├─ inputs/              实际参考素材（images、videos、audio）
├─ parameters/          <生成单元>.json
├─ dependencies.json    节点与模型依赖（安装情况：未知）
├─ node-mapping.json    模板版本与已保存的映射
├─ segments.json        包含的段与生成单元、跳过的段及原因
├─ validation.json      检查结果（目标加载：未测试）
└─ checksums.json       全部文件的大小与 SHA256`;

export type CatalogWork = WorkflowSourceCatalog['works'][number];
export type CatalogDivision = CatalogWork['divisions'][number];

export const kindLabel = (kind: CatalogWork['kind']): string =>
  kind === 'MOVIE' ? '电影' : '短剧';
export const divisionWord = (kind: CatalogWork['kind']): string => (kind === 'MOVIE' ? '幕' : '集');

export function divisionTitle(work: CatalogWork, division: CatalogDivision): string {
  if (division.title !== null && division.title.trim() !== '') return division.title;
  const index = work.divisions.findIndex((item) => item.id === division.id);
  return `第 ${index + 1} ${divisionWord(work.kind)}`;
}

export interface SourceLabels {
  readonly work: CatalogWork | null;
  readonly division: CatalogDivision | null;
  readonly workTitle: string;
  readonly divisionTitle: string;
  readonly word: string;
  readonly kind: CatalogWork['kind'];
}

export function sourceLabels(
  catalog: WorkflowSourceCatalog | null,
  selection: { readonly workId: string; readonly actOrEpisodeId: string },
  kind: CatalogWork['kind'],
): SourceLabels {
  const work = catalog?.works.find((item) => item.id === selection.workId) ?? null;
  const division = work?.divisions.find((item) => item.id === selection.actOrEpisodeId) ?? null;
  return {
    work,
    division,
    workTitle: work?.title ?? '所选作品',
    divisionTitle: work && division ? divisionTitle(work, division) : `所选${divisionWord(kind)}`,
    word: divisionWord(kind),
    kind,
  };
}

/** `第 N 段` of a segment id, from the catalog's timeline order (the id when the catalog lost it). */
export function segmentName(division: CatalogDivision | null, segmentId: string): string {
  const found = division?.segments.find((item) => item.id === segmentId);
  return found ? `第 ${found.order + 1} 段` : '所选段';
}

export interface SourceFacts {
  readonly segments: number;
  readonly skipped: number;
  readonly units: number;
  readonly seconds: number;
  readonly promptVersions: number;
  readonly images: number;
  readonly videos: number;
  readonly audios: number;
  readonly models: readonly string[];
}

const IMAGE_ROLES = new Set(['input_image', 'first_frame', 'last_frame', 'reference_image']);
const VIDEO_ROLES = new Set(['reference_video', 'source_video']);

export function sourceFacts(
  source: WorkflowSourceView,
  modelName: (id: string) => string,
): SourceFacts {
  const units = source.segments.flatMap((segment) => segment.units);
  const assets = units.flatMap((unit) => unit.assets);
  const distinct = (role: (value: string) => boolean): number =>
    new Set(assets.filter((asset) => role(asset.role)).map((asset) => asset.assetId)).size;
  const models = [
    ...new Set(
      source.segments.flatMap((segment) =>
        segment.models.map((model) => `${modelName(model.id)} · ${model.mode}`),
      ),
    ),
  ];
  return {
    segments: source.segments.length,
    skipped: source.skipped.length,
    units: units.length,
    seconds: Number(units.reduce((total, unit) => total + unit.durationSeconds, 0).toFixed(1)),
    promptVersions: new Set(units.map((unit) => unit.promptVersionId)).size,
    images: distinct((role) => IMAGE_ROLES.has(role)),
    videos: distinct((role) => VIDEO_ROLES.has(role)),
    audios: distinct((role) => role === 'reference_audio'),
    models,
  };
}

export type CheckTone = 'ok' | 'warn' | 'bad';

export interface CheckSummary {
  readonly passed: number;
  readonly warnings: number;
  readonly blocking: number;
  readonly tone: CheckTone;
  readonly label: string;
}

export function summarizeCheck(check: WorkflowCheckView): CheckSummary {
  const issues = check.readiness.issues;
  const blocking = issues.filter((issue) => issue.severity === 'BLOCKING').length;
  const warnings = issues.length - blocking;
  const tone: CheckTone =
    blocking > 0 || !check.readiness.canExport ? 'bad' : warnings > 0 ? 'warn' : 'ok';
  return {
    passed: check.readiness.includedSegmentIds.length,
    warnings,
    blocking,
    tone,
    label: tone === 'bad' ? '导出被阻止' : tone === 'warn' ? '检查通过，有提醒' : '检查通过',
  };
}

/** The action the issue calls for, when the page can take the author there. */
export function issueAction(code: string, message: string): 'portfolio' | null {
  return code === 'ADAPTATION_REQUIRED' || message.includes('需要重新适配') ? 'portfolio' : null;
}

export type TemplateAudit = 'ok' | 'unaudited' | 'api' | 'unknown';

export const AUDIT_TEXT: Readonly<Record<TemplateAudit, string>> = {
  ok: '已审计 · 可用于导出',
  unaudited: '未通过适配审计 · 不能用于导出',
  api: '接口格式 · 可识别，不能导出',
  unknown: '正在读取导出可用性…',
};

export function auditOf(inspection: WorkflowTemplateInspection | null | undefined): TemplateAudit {
  if (!inspection) return 'unknown';
  if (inspection.capabilityVerified) return 'ok';
  return inspection.format === 'COMFYUI_API' ? 'api' : 'unaudited';
}

export const formatLabel = (format: WorkflowTemplateInspection['format']): string =>
  format === 'COMFYUI_UI' ? 'UI 格式' : 'API 格式';

const pad = (value: number): string => String(value).padStart(2, '0');

export function recordTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const LOCATION_TEXT: Readonly<Record<WorkflowRecordView['locationState'], string>> = {
  AVAILABLE: '已导出',
  MISSING: '文件夹缺失',
  HISTORICAL_ORIGIN: '来自原项目的历史记录',
  FAILED: '导出失败',
  UNSAFE: '文件位置不安全',
};
