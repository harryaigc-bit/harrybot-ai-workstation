/**
 * Scene generation. Only the engine's deterministic OFFLINE generator exists; the live provider route is
 * NOT_CONFIGURED and is shown disabled with that reason. A generation is a PREVIEW (a validated plan) until
 * the user accepts it, and accepting is one undoable draft operation — never a Save.
 */
import { validateGenerateSceneRequest, validateScenePlan } from '@hairuibo/world-map-core';
import type {
  GenerateSceneElement,
  GenerateSceneRequest,
  SceneObjectKind,
  ScenePlan,
  TerrainIndexBounds,
  TerrainSnapshot,
} from '@hairuibo/shared-types';
import { offlineSceneWorkerExecutor } from '../../world-map-v2/scene-generation-controller';
import type { WorldEditor } from './WorldEditor';
import { explain, messageOf } from './explain';
import { KIND_NAME } from './types';

/** The generation categories offered by the design, mapped onto engine object kinds. */
export const GENERATION_CATEGORIES: readonly {
  readonly key: string;
  readonly name: string;
  readonly elements: readonly GenerateSceneElement[];
}[] = [
  { key: 'terrain', name: '地形', elements: ['TERRAIN'] },
  { key: 'roads', name: '道路', elements: ['ROAD'] },
  { key: 'water', name: '湖泊', elements: ['LAKE'] },
  { key: 'buildings', name: '建筑', elements: ['BUILDING', 'FLOOR', 'ROOM'] },
  { key: 'veg', name: '植被', elements: ['TREE'] },
  { key: 'obstacles', name: '障碍物与围栏', elements: ['OBSTACLE', 'FENCE'] },
  { key: 'furn', name: '家具', elements: ['FURNITURE'] },
];

/** What the engine cannot do, shown disabled by the dialog with these reasons. */
export const GENERATION_UNAVAILABLE = {
  live: '在线生成（模型服务）尚未配置，目前只能使用离线的确定性生成。',
  rivers: '“河流”暂不能单独生成：河流需要沿地形走向，当前离线生成器只提供湖泊。',
  naturalLanguage:
    '自然语言描述暂不会被理解：离线生成器只按类别与种子生成，描述仅记录在来源信息里。',
} as const;

export const MAX_GENERATION_CELLS = 127;

/** The offline generator names its objects in English ("Offline building 1"); the map shows Chinese names. */
export function localizedName(kind: SceneObjectKind, name: string): string {
  const n = /(\d+)\s*$/.exec(name)?.[1];
  if (!n) return name;
  if (kind === 'FLOOR') return `第 ${n} 层`;
  if (kind === 'ROOM') return `房间 ${n}`;
  return `${KIND_NAME[kind]} ${n}`;
}

export interface GenerationSpec {
  readonly categories: readonly string[];
  readonly seed: string;
  readonly prompt: string;
  readonly mode: 'ADD' | 'REPLACE_REGION' | 'NEW_MAP';
  readonly replaceConfirmed: boolean;
  /** Index bounds of the area to generate in; null = the largest centred window the engine allows. */
  readonly region: TerrainIndexBounds | null;
}

export interface GenerationPreview {
  readonly plan: ScenePlan;
  readonly request: GenerateSceneRequest;
  readonly counts: readonly { readonly name: string; readonly count: number }[];
  readonly replaced: number;
  readonly total: number;
}

export function defaultRegion(ed: WorldEditor): TerrainIndexBounds {
  const b = ed.document.describe().bounds;
  const cx = Math.round((b.minX + b.maxX) / 2),
    cy = Math.round((b.minY + b.maxY) / 2);
  const half = Math.floor(MAX_GENERATION_CELLS / 2);
  return {
    minX: Math.max(b.minX, cx - half),
    maxX: Math.min(b.maxX, cx + half),
    minY: Math.max(b.minY, cy - half),
    maxY: Math.min(b.maxY, cy + half),
  };
}

export class GenerationJob {
  private abort: AbortController | null = null;
  private preview: GenerationPreview | null = null;
  private disposed = false;

  constructor(private readonly ed: WorldEditor) {}

  current(): GenerationPreview | null {
    return this.preview;
  }

  cancel(): void {
    this.abort?.abort();
    this.abort = null;
  }

  discard(): void {
    this.cancel();
    this.preview = null;
  }

  dispose(): void {
    this.disposed = true;
    this.discard();
  }

  /** Runs the offline generator in a worker and validates the plan. Nothing is applied. */
  async generate(spec: GenerationSpec): Promise<{ ok: true } | { ok: false; message: string }> {
    const ed = this.ed;
    this.discard();
    if (ed.readOnly) return { ok: false, message: '这张地图是只读的，不能生成' };
    const elements = GENERATION_CATEGORIES.filter((c) => spec.categories.includes(c.key)).flatMap(
      (c) => [...c.elements],
    );
    if (!elements.length) return { ok: false, message: '请至少选择一个要生成的类别' };
    const region = spec.region ?? defaultRegion(ed);
    if (
      region.maxX - region.minX > MAX_GENERATION_CELLS ||
      region.maxY - region.minY > MAX_GENERATION_CELLS
    )
      return {
        ok: false,
        message: `生成范围最多 ${MAX_GENERATION_CELLS} × ${MAX_GENERATION_CELLS} 个网格，请缩小范围`,
      };
    const abort = new AbortController();
    this.abort = abort;
    try {
      const outcome = await ed.run(async () => {
        const token = ed.session.token();
        const snapshot = await ed.session.snapshot();
        const request: GenerateSceneRequest = {
          schemaVersion: '2.5.0',
          requestId: crypto.randomUUID(),
          prompt: spec.prompt.slice(0, 2000),
          scope: token,
          targetRegion: region,
          unit: 'METER',
          allowedElements: elements,
          mode: spec.mode,
          replaceConfirmed: spec.replaceConfirmed,
          seed: spec.seed.trim() || 'wm',
          budgets: {
            maxObjects: 128,
            maxLayers: 16,
            maxTerrainSamples: 16384,
            maxPlanBytes: 64 * 1024 * 1024,
          },
        };
        const valid = validateGenerateSceneRequest(request, token, snapshot);
        if (!valid.ok) throw new Error(valid.error.message);
        const execute = offlineSceneWorkerExecutor(
          () =>
            new Worker(new URL('../../world-map-v2/scene-generation.worker.ts', import.meta.url), {
              type: 'module',
            }),
        );
        const timer = setTimeout(() => abort.abort(), 30000);
        try {
          const raw = await execute(snapshot, valid.value, abort.signal);
          if (abort.signal.aborted) throw new Error('GENERATION_CANCELLED');
          if (JSON.stringify(ed.session.token()) !== JSON.stringify(token))
            throw new Error('STALE_GENERATION: 地图在生成期间被修改');
          const plan = validateScenePlan(raw, valid.value, token, snapshot);
          if (!plan.ok) throw new Error(plan.error.message);
          return { plan: plan.value, request: valid.value, snapshot: plan.value.snapshot };
        } finally {
          clearTimeout(timer);
        }
      });
      if (this.disposed || this.abort !== abort) return { ok: false, message: '已取消' };
      const objects = outcome.snapshot.scene?.objects ?? [];
      const generated = new Set(outcome.plan.generatedObjectIds);
      const byKind = new Map<string, number>();
      for (const o of objects)
        if (generated.has(o.id))
          byKind.set(KIND_NAME[o.kind], (byKind.get(KIND_NAME[o.kind]) ?? 0) + 1);
      this.preview = {
        plan: outcome.plan,
        request: outcome.request,
        counts: [...byKind].map(([name, count]) => ({ name, count })),
        replaced: outcome.plan.replacedObjectIds.length,
        total: generated.size,
      };
      return { ok: true };
    } catch (error) {
      const text = messageOf(error);
      if (/CANCELLED/.test(text)) return { ok: false, message: '已取消' };
      if (/TIMEOUT/.test(text) || abort.signal.aborted)
        return { ok: false, message: '生成超时，已停止' };
      return { ok: false, message: explain(error, '生成失败') };
    } finally {
      if (this.abort === abort) this.abort = null;
    }
  }

  /** Accept: the plan becomes the draft in one undo entry, with its provenance recorded in the scene. */
  async accept(): Promise<boolean> {
    const preview = this.preview;
    if (!preview) return false;
    const ed = this.ed;
    const ok = await ed.execute('接受生成结果', async () => {
      const token = ed.session.token();
      if (JSON.stringify(token) !== JSON.stringify(preview.plan.scope))
        return { ok: false, message: '地图在预览之后已被修改，请重新生成' };
      const current = await ed.session.snapshot();
      const valid = validateScenePlan(preview.plan, preview.request, token, current);
      if (!valid.ok) return { ok: false, message: valid.error.message };
      const source: TerrainSnapshot = valid.value.snapshot;
      const scene = source.scene;
      if (!scene) return { ok: false, message: '生成结果缺少场景内容' };
      const generated = new Set(preview.plan.generatedObjectIds);
      const result = await ed.session.restore(preview.plan.scope, {
        ...source,
        scene: {
          ...scene,
          objects: scene.objects.map((o) =>
            generated.has(o.id) ? { ...o, name: localizedName(o.kind, o.name) } : o,
          ),
          generation: [
            ...(scene.generation ?? []),
            {
              schemaVersion: '2.5.0',
              requestId: preview.request.requestId,
              ...preview.plan.provenance,
            },
          ],
        },
      });
      if (!result.ok) return { ok: false, message: result.error.message };
      ed.changed(result.value);
      return undefined;
    });
    if (ok) this.preview = null;
    return ok;
  }
}
