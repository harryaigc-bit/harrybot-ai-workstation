import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';

export type SegmentFrameSlot = 'first' | 'last';
export interface SegmentFrameRef {
  readonly assetId: string;
  readonly assetVersionId?: string;
  readonly label: string;
  readonly updatedAt: string;
}
export interface SegmentFramePair {
  readonly first?: SegmentFrameRef;
  readonly last?: SegmentFrameRef;
}
export type SceneSegmentFramesMap = Readonly<Record<string, SegmentFramePair>>;
const storageKey = (projectId: string, divisionId: string): string =>
  `hairuibo.portfolio.segmentFrames.v1.${projectId}.${divisionId}`;
export function shotFrameKey(segmentId: string, shotId?: string | null): string {
  return shotId ? `${segmentId}::${shotId}` : segmentId;
}
function isValidFrameRef(value: unknown): value is SegmentFrameRef {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (typeof rec['assetId'] !== 'string' || !rec['assetId'].trim()) return false;
  if (typeof rec['label'] !== 'string') return false;
  if (typeof rec['updatedAt'] !== 'string') return false;
  if (rec['assetVersionId'] !== undefined && typeof rec['assetVersionId'] !== 'string') {
    return false;
  }
  return true;
}
function sanitizeFrameRef(raw: SegmentFrameRef): SegmentFrameRef {
  return {
    assetId: raw.assetId,
    label: raw.label,
    updatedAt: raw.updatedAt,
    ...(raw.assetVersionId !== undefined ? { assetVersionId: raw.assetVersionId } : {}),
  };
}
function normalizePair(value: unknown): SegmentFramePair | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const rec = value as Record<string, unknown>;
  const first = isValidFrameRef(rec['first']) ? sanitizeFrameRef(rec['first']) : undefined;
  const last = isValidFrameRef(rec['last']) ? sanitizeFrameRef(rec['last']) : undefined;
  if (!first && !last) return null;
  return {
    ...(first ? { first } : {}),
    ...(last ? { last } : {}),
  };
}
function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}
export function loadSceneSegmentFrames(
  projectId: string,
  divisionId: string,
): Record<string, SegmentFramePair> {
  if (!projectId || !divisionId || !hasLocalStorage()) return {};
  try {
    const raw = window.localStorage.getItem(storageKey(projectId, divisionId));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, SegmentFramePair> = {};
    for (const [segId, pairVal] of Object.entries(parsed as Record<string, unknown>)) {
      if (!segId.trim()) continue;
      const pair = normalizePair(pairVal);
      if (pair) out[segId] = pair;
    }
    return out;
  } catch {
    return {};
  }
}
export function readLegacySceneSegmentFrames(
  projectId: string,
  divisionId: string,
): Record<string, SegmentFramePair> {
  return loadSceneSegmentFrames(projectId, divisionId);
}
export function clearLegacySceneSegmentFrames(projectId: string, divisionId: string): void {
  if (!projectId || !divisionId || !hasLocalStorage()) return;
  try {
    window.localStorage.removeItem(storageKey(projectId, divisionId));
  } catch {
    /* ignore storage cleanup errors */
  }
}
export interface FrameAssetSourceMeta {
  readonly id: string;
  readonly label?: string;
  readonly name?: string;
  readonly versionId?: string | null;
  readonly versionIds?: readonly string[];
}
export function buildSceneSegmentFramesMap(
  production: PortfolioProductionState | null | undefined,
  divisionId: string,
  assets?: readonly FrameAssetSourceMeta[],
  projectId?: string,
): Record<string, SegmentFramePair> {
  if (!production || !divisionId) {
    return !production && projectId && divisionId ? readLegacySceneSegmentFrames(projectId, divisionId) : {};
  }
  const out: Record<string, SegmentFramePair> = {};
  const assetById = new Map((assets ?? []).map((item) => [item.id, item]));
  const buildRef = (
    assetId: string | undefined,
    versionId: string | undefined,
    fallbackLabel: string,
    updatedAt: string,
  ): SegmentFrameRef | undefined => {
    if (!assetId) return undefined;
    const meta = assetById.get(assetId);
    const resolvedVersionId = versionId ?? meta?.versionId ?? meta?.versionIds?.at(-1) ?? undefined;
    return {
      assetId,
      ...(resolvedVersionId ? { assetVersionId: resolvedVersionId } : {}),
      label: meta?.label || meta?.name || fallbackLabel,
      updatedAt,
    };
  };
  const segs = production.segments.filter(
    (s) => s.actOrEpisodeId === divisionId && s.state === 'ACTIVE',
  );
  for (const seg of segs) {
    const first = buildRef(seg.firstFrameAssetId, seg.firstFrameVersionId, '首帧', '');
    const last = buildRef(seg.lastFrameAssetId, seg.lastFrameVersionId, '尾帧', '');
    if (first || last) {
      out[seg.id] = {
        ...(first ? { first } : {}),
        ...(last ? { last } : {}),
      };
    }
  }
  const activeSegIds = new Set(segs.map((s) => s.id));
  for (const shot of production.shots) {
    if (shot.state !== 'ACTIVE' || !activeSegIds.has(shot.segmentId)) continue;
    const first = buildRef(
      shot.firstFrameAssetId,
      shot.firstFrameVersionId,
      '首帧',
      shot.provenance.createdAt,
    );
    const last = buildRef(
      shot.lastFrameAssetId,
      shot.lastFrameVersionId,
      '尾帧',
      shot.provenance.createdAt,
    );
    if (first || last) {
      out[shotFrameKey(shot.segmentId, shot.shotId)] = {
        ...(first ? { first } : {}),
        ...(last ? { last } : {}),
      };
    }
  }
  return out;
}
export function saveSceneSegmentFrames(
  projectId: string,
  divisionId: string,
  map: SceneSegmentFramesMap,
): void {
  if (!projectId || !divisionId || !hasLocalStorage()) return;
  try {
    window.localStorage.setItem(storageKey(projectId, divisionId), JSON.stringify(map));
  } catch {
    /* Persistence in localStorage is best-effort. */
  }
}
export function setSegmentFrame(
  projectId: string,
  divisionId: string,
  segmentId: string,
  slot: SegmentFrameSlot,
  ref: SegmentFrameRef | null,
): Record<string, SegmentFramePair> {
  const current = loadSceneSegmentFrames(projectId, divisionId);
  if (!segmentId) return current;
  const existing = current[segmentId] ?? {};
  const nextFirst = slot === 'first' ? (ref ? sanitizeFrameRef(ref) : undefined) : existing.first;
  const nextLast = slot === 'last' ? (ref ? sanitizeFrameRef(ref) : undefined) : existing.last;
  const nextMap: Record<string, SegmentFramePair> = { ...current };
  if (!nextFirst && !nextLast) {
    delete nextMap[segmentId];
  } else {
    nextMap[segmentId] = {
      ...(nextFirst ? { first: nextFirst } : {}),
      ...(nextLast ? { last: nextLast } : {}),
    };
  }
  saveSceneSegmentFrames(projectId, divisionId, nextMap);
  return nextMap;
}
export function swapSegmentFrames(
  projectId: string,
  divisionId: string,
  segmentId: string,
): Record<string, SegmentFramePair> {
  const current = loadSceneSegmentFrames(projectId, divisionId);
  if (!segmentId) return current;
  const existing = current[segmentId];
  if (!existing || (!existing.first && !existing.last)) return current;
  const nextMap: Record<string, SegmentFramePair> = { ...current };
  nextMap[segmentId] = {
    ...(existing.last ? { first: sanitizeFrameRef(existing.last) } : {}),
    ...(existing.first ? { last: sanitizeFrameRef(existing.first) } : {}),
  };
  saveSceneSegmentFrames(projectId, divisionId, nextMap);
  return nextMap;
}
export type FrameAspectPresetId = '21:9' | '16:9' | '9:16';
export const FRAME_ASPECT_PRESETS: readonly FrameAspectPresetId[] = ['21:9', '16:9', '9:16'];
export interface WorkFrameAspectSetting {
  readonly preset: FrameAspectPresetId;
}
export interface AspectRatioSpec {
  readonly cssRatio: string;
  readonly numeric: number;
  readonly label: FrameAspectPresetId;
}
export interface ResolvedFrameAspect extends AspectRatioSpec {
  readonly mode: 'fixed';
  readonly orientation: 'landscape' | 'portrait';
}
const VALID_PRESETS = new Set<FrameAspectPresetId>(FRAME_ASPECT_PRESETS);
const PRESET_SPECS: Readonly<Record<FrameAspectPresetId, AspectRatioSpec>> = {
  '21:9': { cssRatio: '21 / 9', numeric: 21 / 9, label: '21:9' },
  '16:9': { cssRatio: '16 / 9', numeric: 16 / 9, label: '16:9' },
  '9:16': { cssRatio: '9 / 16', numeric: 9 / 16, label: '9:16' },
};
const aspectStorageKey = (projectId: string, scopeKey: string): string =>
  `hairuibo.portfolio.frameAspect.v1.${projectId}.${scopeKey}`;
export function parseAspectRatioValue(raw: string): {
  readonly cssRatio: string;
  readonly numeric: number;
  readonly label: string;
} | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(\d+(?:\.\d+)?)\s*[:：/]\s*(\d+(?:\.\d+)?)$/u.exec(trimmed);
  if (!match) return null;
  const w = Number(match[1]);
  const h = Number(match[2]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const numeric = w / h;
  if (!Number.isFinite(numeric) || numeric < 0.25 || numeric > 4.5) return null;
  return {
    cssRatio: `${w} / ${h}`,
    numeric,
    label: `${w}:${h}`,
  };
}
export function resolveWorkDefaultAspectRatio(
  workKind: 'MOVIE' | 'SHORT_DRAMA' | undefined,
  promptAspectRatio?: string,
): AspectRatioSpec {
  const fromPrompt = promptAspectRatio ? parseAspectRatioValue(promptAspectRatio) : null;
  if (fromPrompt) {
    if (fromPrompt.numeric < 1) return PRESET_SPECS['9:16'];
    return fromPrompt.numeric >= 2.0 ? PRESET_SPECS['21:9'] : PRESET_SPECS['16:9'];
  }
  if (workKind === 'SHORT_DRAMA') {
    return PRESET_SPECS['9:16'];
  }
  return PRESET_SPECS['21:9'];
}
export function resolveEffectiveFrameAspect(
  setting: WorkFrameAspectSetting,
  defaultRatio?: AspectRatioSpec,
): ResolvedFrameAspect {
  const spec = Object.hasOwn(PRESET_SPECS, setting.preset)
    ? PRESET_SPECS[setting.preset]
    : (defaultRatio ?? PRESET_SPECS['21:9']);
  return {
    mode: 'fixed',
    ...spec,
    orientation: spec.numeric < 1 ? 'portrait' : 'landscape',
  };
}
export function loadWorkFrameAspect(
  projectId: string,
  scopeKey: string,
  fallbackPreset: FrameAspectPresetId = '21:9',
): WorkFrameAspectSetting {
  if (!projectId || !scopeKey || !hasLocalStorage()) return { preset: fallbackPreset };
  try {
    const raw = window.localStorage.getItem(aspectStorageKey(projectId, scopeKey));
    if (!raw) return { preset: fallbackPreset };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { preset: fallbackPreset };
    }
    const rec = parsed as Record<string, unknown>;
    const preset = rec['preset'];
    if (typeof preset === 'string' && VALID_PRESETS.has(preset as FrameAspectPresetId)) {
      return { preset: preset as FrameAspectPresetId };
    }
    if (preset === '2.39:1') return { preset: '21:9' };
    return { preset: fallbackPreset };
  } catch {
    return { preset: fallbackPreset };
  }
}
export function saveWorkFrameAspect(
  projectId: string,
  scopeKey: string,
  setting: WorkFrameAspectSetting,
): void {
  if (!projectId || !scopeKey || !hasLocalStorage()) return;
  try {
    window.localStorage.setItem(
      aspectStorageKey(projectId, scopeKey),
      JSON.stringify({ preset: setting.preset }),
    );
  } catch {
    /* Persistence in localStorage is best-effort. */
  }
}
