/**
 * Export. Geometry (GLB / glTF / OBJ) is produced in memory by the engine exporter from the CURRENT DRAFT,
 * published by Main only after it verified every file, and then delivered to a folder the user picks in a
 * native dialog. The renderer never sees a path. A cancelled, failed or partial export leaves nothing behind
 * and never changes the map.
 */
import type { ScenePoint } from '@hairuibo/shared-types';
import { exportSceneGeometry, type GeometryExportOptions } from '../../world-map-v2/scene-export';
import type { WorldEditor } from './WorldEditor';
import { getWorldMapV2Api } from './host';
import { explain, messageOf } from './explain';

export interface ExportSpec {
  readonly format: 'GLB' | 'GLTF' | 'OBJ';
  readonly coordinates: 'GLOBAL' | 'LOCAL';
  /** One merged mesh (basic material) versus one mesh per object with the layer / parent hierarchy. */
  readonly merged: boolean;
  readonly geometryOnly: boolean;
  /** 'region' uses the polygon drawn with the region tool. */
  readonly range: 'world' | 'region';
}

export type ExportPhase =
  'idle' | 'building' | 'publishing' | 'delivering' | 'done' | 'failed' | 'cancelled';

export interface ExportView {
  readonly phase: ExportPhase;
  readonly progress: number;
  readonly warnings: readonly string[];
  readonly files: readonly string[];
  readonly folderName: string | null;
  readonly message: string | null;
}

const IDLE: ExportView = {
  phase: 'idle',
  progress: 0,
  warnings: [],
  files: [],
  folderName: null,
  message: null,
};

export function regionPolygon(ed: WorldEditor): readonly ScenePoint[] | null {
  const region = ed.exportSelection.selection();
  return region && region.length >= 3 ? region : null;
}

/** One export attempt. It never touches the document; every outcome is reported through `view()`. */
export class ExportJob {
  private state: ExportView = IDLE;
  private abort: AbortController | null = null;
  private artifactId: string | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly ed: WorldEditor) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  view = (): ExportView => this.state;

  private set(patch: Partial<ExportView>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  reset(): void {
    if (this.state.phase === 'building' || this.state.phase === 'publishing') return;
    this.state = IDLE;
    this.artifactId = null;
    for (const listener of [...this.listeners]) listener();
  }

  isRunning(): boolean {
    return this.state.phase === 'building' || this.state.phase === 'publishing';
  }

  cancel(): void {
    if (!this.isRunning()) return;
    this.abort?.abort();
    void getWorldMapV2Api()
      .portability({ kind: 'CANCEL', sessionEpoch: this.ed.session.token().sessionEpoch })
      .catch(() => undefined);
  }

  /** Builds and publishes the files. On success the phase is `done` and `deliver()` can be called. */
  async start(spec: ExportSpec): Promise<void> {
    if (this.isRunning()) return;
    const ed = this.ed;
    const region = spec.range === 'region' ? regionPolygon(ed) : null;
    if (spec.range === 'region' && !region) {
      this.set({ ...IDLE, phase: 'failed', message: '需要先用左侧“框选”在地图上画出导出范围' });
      return;
    }
    const abort = new AbortController();
    const cancelled = (): boolean => abort.signal.aborted;
    this.abort = abort;
    this.artifactId = null;
    this.set({ ...IDLE, phase: 'building' });
    try {
      const token = ed.session.token();
      const { result } = await ed.run(async () => {
        const snapshot = await ed.session.snapshot();
        const options: GeometryExportOptions = {
          format: spec.format,
          coordinates: spec.coordinates,
          merged: spec.merged,
          geometryOnly: spec.geometryOnly,
          selection: region,
          signal: abort.signal,
          onProgress: (p) => this.set({ progress: Math.max(0, Math.min(1, p)) }),
        };
        return { result: await exportSceneGeometry(snapshot, options) };
      });
      if (abort.signal.aborted) throw new Error('CANCELLED: export');
      this.set({ phase: 'publishing', progress: 1, warnings: [...result.warnings] });
      await ed.host.connect(token);
      const published = (await ed.host.portability({
        kind: 'PUBLISH',
        sessionEpoch: token.sessionEpoch,
        files: [...result.files].map(([name, bytes]) => ({ name, bytes })),
      })) as { id: string; files: readonly { name: string }[] };
      if (cancelled()) throw new Error('CANCELLED: export');
      this.artifactId = published.id;
      this.set({ phase: 'done', files: published.files.map((f) => f.name), message: null });
    } catch (error) {
      const text = messageOf(error);
      if (/CANCELLED/.test(text) || cancelled()) {
        this.set({ phase: 'cancelled', message: '已取消，没有产生任何文件' });
      } else {
        this.set({ phase: 'failed', message: explain(error, '导出失败') });
      }
    } finally {
      if (this.abort === abort) this.abort = null;
    }
  }

  /** Copies the verified files into a new folder the user chooses. Returns false if the user cancelled. */
  async deliver(): Promise<boolean> {
    const id = this.artifactId;
    if (!id || this.state.phase !== 'done') return false;
    this.set({ phase: 'delivering' });
    try {
      const result = await getWorldMapV2Api().deliver({
        projectId: this.ed.projectId,
        artifactId: id,
        label: this.ed.info.name,
      });
      if (result.status === 'CANCELLED') {
        this.set({ phase: 'done', message: null });
        return false;
      }
      this.set({
        phase: 'done',
        folderName: result.folderName,
        files: result.files,
        message: null,
      });
      return true;
    } catch (error) {
      this.set({ phase: 'done', message: `保存到文件夹失败：${explain(error, '保存失败')}` });
      return false;
    }
  }
}

/** Packages the SAVED map as a .wmv2 file (the draft is never packaged; save first). */
export async function exportPackage(
  ed: WorldEditor,
  currentOnly: boolean,
): Promise<{ id: string } | { error: string }> {
  try {
    if (ed.getState().savedRevision < 1)
      return { error: '这张地图还没有保存过，请先保存再导出整图包' };
    const token = ed.session.token();
    await ed.host.connect(token);
    const bytes = (await ed.host.portability({
      kind: 'PACKAGE_EXPORT',
      sessionEpoch: token.sessionEpoch,
      currentOnly,
    })) as Uint8Array;
    const published = (await ed.host.portability({
      kind: 'PUBLISH',
      sessionEpoch: token.sessionEpoch,
      files: [{ name: 'map.wmv2', bytes }],
    })) as { id: string };
    return { id: published.id };
  } catch (error) {
    return { error: explain(error, '导出整图包失败') };
  }
}

/** Stores the saved map as an independent global template (no link to this work remains). */
export async function saveAsTemplate(
  ed: WorldEditor,
  name: string,
  currentOnly: boolean,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    if (ed.getState().savedRevision < 1)
      return { ok: false, message: '这张地图还没有保存过，请先保存再存为模板' };
    const token = ed.session.token();
    await ed.host.connect(token);
    await ed.host.portability({
      kind: 'TEMPLATE_ADD',
      sessionEpoch: token.sessionEpoch,
      name,
      currentOnly,
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error, '保存模板失败') };
  }
}
