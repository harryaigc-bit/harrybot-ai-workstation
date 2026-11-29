/**
 * Undo / redo (one session history), manual Save (immutable revisions, never automatic), the saved-history
 * browser and restoring saved content into the current draft.
 */
import {
  previewSelectiveRestore,
  restoreTerrain,
  type SelectiveRestoreSelection,
} from '@hairuibo/world-map-core';
import type { TerrainSnapshot, WorldMapSavedRevision, WorldMapScene } from '@hairuibo/shared-types';
import { restoreHistoricalWorld } from '../../world-map-v2/unified-operations';
import type { WorldEditor } from './WorldEditor';
import { getWorldMapV2Api } from './host';
import { explain, messageOf } from './explain';
import { LAYER_CATEGORY, type LayerKey } from './types';
import { makeThumbnailPng } from './thumbnail';

export async function undoOp(ed: WorldEditor): Promise<boolean> {
  return history(ed, true);
}
export async function redoOp(ed: WorldEditor): Promise<boolean> {
  return history(ed, false);
}

async function history(ed: WorldEditor, undo: boolean): Promise<boolean> {
  const s = ed.session.state();
  if (ed.readOnly || (undo ? s.undoDepth : s.redoDepth) === 0) return false;
  return ed.execute(undo ? '撤销' : '重做', async () => {
    const result = await ed.session.history(undo);
    if (!result.ok) return { ok: false, message: result.error.message };
    if (result.value) ed.changed(result.value);
    return undefined;
  });
}

/** Manual Save: a new immutable revision. A failed Save keeps every change and the exact retry payload. */
export async function saveOp(ed: WorldEditor): Promise<boolean> {
  if (ed.readOnly || ed.ui.saving) return false;
  const s = ed.session.state();
  if (!s.dirty && !s.retryPending && s.savedRevision > 0) return true;
  ed.ui.saving = true;
  ed.ui.saveError = null;
  ed.ui.saveConflict = false;
  ed.setStatus('applying', '正在保存…');
  try {
    const revision = await ed.run(() => ed.session.save());
    ed.ui.historicalDraft = false;
    await recordSaved(ed, revision);
    ed.setStatus('completed', '已保存');
    ed.onSaved?.(revision);
    return true;
  } catch (error) {
    const text = messageOf(error);
    if (/REVISION_CONFLICT/.test(text)) {
      ed.ui.saveConflict = true;
      ed.setStatus('rejected', '保存冲突：这张地图在你之前已被保存了新的版本');
    } else {
      ed.ui.saveError = explain(error, '保存失败');
      ed.setStatus('rejected', `保存失败：${ed.ui.saveError}。更改仍未保存`);
    }
    return false;
  } finally {
    ed.ui.saving = false;
    ed.notify();
  }
}

/** Card facts for the entry page after a verified Save. Failing here never fails the Save itself. */
async function recordSaved(ed: WorldEditor, revision: number): Promise<void> {
  try {
    const scene = ed.scene();
    const world = ed.getState().world;
    await getWorldMapV2Api().catalogSaved({
      projectId: ed.projectId,
      worldMapId: ed.info.worldMapId,
      revision,
      meta: {
        widthMeters: world.widthMeters,
        heightMeters: world.heightMeters,
        objectCount: scene?.objects.length ?? 0,
      },
      thumbnailPng: await makeThumbnailPng(ed),
    });
  } catch {
    /* the card shows a placeholder until the next Save */
  }
}

// ---- saved history -----------------------------------------------------------------------------------

export interface RevisionRow extends WorldMapSavedRevision {
  readonly label: string;
}

export async function listRevisions(ed: WorldEditor): Promise<RevisionRow[]> {
  const token = ed.session.token();
  await ed.host.connect(token);
  const list = (await ed.host.request({
    kind: 'LIST',
    sessionEpoch: token.sessionEpoch,
  })) as WorldMapSavedRevision[];
  return list
    .map((r) => ({
      ...r,
      label: `版本 ${r.revision}${r.revision === list.length ? '（最新）' : ''}`,
    }))
    .reverse();
}

export function loadRevision(ed: WorldEditor, revision: number): Promise<TerrainSnapshot> {
  return ed.session.loadSaved(revision);
}

export type RestoreScope = 'whole' | 'object' | 'layer' | 'region';

export interface RestorePlan {
  readonly ok: boolean;
  readonly text: string;
  readonly selection: SelectiveRestoreSelection | null;
}

function regionBounds(ed: WorldEditor) {
  const region = ed.exportSelection.selection();
  if (!region?.length) return null;
  const c = ed.document.describe().coordinates;
  const xs = region.map((p) => (p.east - c.originEast) / c.spacingEast);
  const ys = region.map((p) => (p.north - c.originNorth) / c.spacingNorth);
  return {
    minX: Math.floor(Math.min(...xs)),
    maxX: Math.ceil(Math.max(...xs)),
    minY: Math.floor(Math.min(...ys)),
    maxY: Math.ceil(Math.max(...ys)),
  };
}

function diffScenes(a: WorldMapScene | undefined, b: WorldMapScene | undefined) {
  const cur = new Map((a?.objects ?? []).map((o) => [o.id, JSON.stringify(o)]));
  const old = new Map((b?.objects ?? []).map((o) => [o.id, JSON.stringify(o)]));
  let restored = 0,
    reverted = 0,
    removed = 0;
  for (const [id, json] of old) {
    if (!cur.has(id)) restored++;
    else if (cur.get(id) !== json) reverted++;
  }
  for (const id of cur.keys()) if (!old.has(id)) removed++;
  return { restored, reverted, removed };
}

/** What restoring the chosen scope would change, computed by the engine's own preview (nothing is applied). */
export async function planRestore(
  ed: WorldEditor,
  revision: number,
  scope: RestoreScope,
): Promise<RestorePlan> {
  try {
    const historical = await loadRevision(ed, revision);
    const current = await ed.session.snapshot();
    const diff = diffScenes(current.scene, historical.scene);
    if (scope === 'whole')
      return {
        ok: true,
        selection: null,
        text: `地形：整张地形会换成该版本的内容；对象：恢复 ${diff.restored} 个已被删除的、撤回 ${diff.reverted} 个被修改的、移除 ${diff.removed} 个新增的。`,
      };
    let selection: SelectiveRestoreSelection | null = null;
    if (scope === 'object') {
      const id = ed.ui.selection.kind === 'object' ? ed.ui.selection.id : null;
      if (!id) return { ok: false, selection: null, text: '需要先在地图上选中一个对象。' };
      if (!historical.scene?.objects.some((o) => o.id === id))
        return { ok: false, selection: null, text: '这个对象在该版本里不存在，无法恢复。' };
      selection = { kind: 'OBJECT', id };
    } else if (scope === 'layer') {
      const key: LayerKey | null =
        ed.ui.activeLayer && ed.ui.activeLayer !== 'terrain' ? ed.ui.activeLayer : null;
      const layer = key
        ? historical.scene?.layers.find((l) => l.category === LAYER_CATEGORY[key])
        : undefined;
      if (!layer)
        return { ok: false, selection: null, text: '需要先在图层面板里选一个非地形的图层。' };
      selection = { kind: 'LAYER', id: layer.id };
    } else {
      const region = regionBounds(ed);
      if (!region)
        return { ok: false, selection: null, text: '需要先用左侧“框选”在地图上画出一个区域。' };
      selection = { kind: 'TERRAIN_REGION', region };
    }
    const proposal = previewSelectiveRestore(current, historical, selection);
    if (!proposal.ok)
      return { ok: false, selection: null, text: explain(proposal.error.message, '无法恢复') };
    const dependencies = proposal.value.dependencies;
    return {
      ok: true,
      selection,
      text: `只恢复所选范围。依赖：${JSON.stringify(dependencies)}`,
    };
  } catch (error) {
    return { ok: false, selection: null, text: explain(error, '读取历史版本失败') };
  }
}

/** The saved content becomes the CURRENT DRAFT (one undo entry); saved history itself never changes. */
export async function restoreRevision(
  ed: WorldEditor,
  revision: number,
  selection: SelectiveRestoreSelection | null,
): Promise<boolean> {
  const ok = await ed.execute('恢复历史版本', async () => {
    const result = await restoreHistoricalWorld(ed.session, revision, selection ?? undefined);
    if (!result.ok) return { ok: false, message: result.error.message };
    ed.changed(result.value);
    return undefined;
  });
  if (ok) ed.ui.historicalDraft = true;
  ed.notify();
  return ok;
}

/** DRAFT-DISCARD: the draft goes back to the latest saved content. */
export async function discardToSaved(ed: WorldEditor): Promise<boolean> {
  const ok = await ed.execute('放弃草稿', async () => {
    const saved = await ed.session.loadSaved();
    const result = await ed.session.restore(ed.session.token(), saved);
    if (!result.ok) return { ok: false, message: result.error.message };
    ed.changed(result.value);
    return undefined;
  });
  if (ok) ed.ui.historicalDraft = false;
  ed.notify();
  return ok;
}

/** Renders a saved revision into a small canvas as a hypsometric hillshade (no state is touched). */
export function paintRevisionPreview(snapshot: TerrainSnapshot, canvas: HTMLCanvasElement): void {
  const restored = restoreTerrain(snapshot);
  const g = canvas.getContext('2d');
  if (!restored.ok || !g) return;
  const reader = restored.value;
  const d = reader.describe();
  const w = d.bounds.maxX - d.bounds.minX,
    h = d.bounds.maxY - d.bounds.minY;
  const cols = 120,
    rows = Math.max(8, Math.round((120 * h) / w));
  const heights: number[] = [];
  let lo = Infinity,
    hi = -Infinity;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = d.bounds.minX + (i / (cols - 1)) * w;
      const y = d.bounds.maxY - (j / (rows - 1)) * h;
      const s = reader.readSample(Math.round(x), Math.round(y));
      const v = s.status === 'VALID' ? s.elevation : NaN;
      heights.push(v);
      if (Number.isFinite(v)) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
  const img = g.createImageData(cols, rows);
  const range = Math.max(1, hi - lo);
  for (let k = 0; k < heights.length; k++) {
    const v = heights[k] ?? NaN;
    const t = Number.isFinite(v) ? (v - lo) / range : 0;
    const left = heights[k - 1] ?? v,
      up = heights[k - cols] ?? v;
    const shade = Number.isFinite(v)
      ? 0.85 + Math.max(-0.25, Math.min(0.25, (v - left + (v - up)) / (range * 0.08)))
      : 1;
    const o = k * 4;
    img.data[o] = Math.max(0, Math.min(255, (120 + t * 110) * shade));
    img.data[o + 1] = Math.max(0, Math.min(255, (160 + t * 60) * shade));
    img.data[o + 2] = Math.max(0, Math.min(255, (110 + t * 90) * shade));
    img.data[o + 3] = 255;
  }
  const tmp = document.createElement('canvas');
  tmp.width = cols;
  tmp.height = rows;
  tmp.getContext('2d')?.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  g.fillStyle = '#e8eaee';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const k = Math.min(canvas.width / cols, canvas.height / rows);
  g.drawImage(
    tmp,
    (canvas.width - cols * k) / 2,
    (canvas.height - rows * k) / 2,
    cols * k,
    rows * k,
  );
}
