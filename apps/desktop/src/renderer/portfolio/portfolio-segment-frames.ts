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

/** Loads the per-segment first/last frame map for a division from localStorage. */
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

/** Persists the per-segment first/last frame map for a division to localStorage. */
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

/** Sets or clears a segment's first or last frame reference and persists the division map. */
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

/** Swaps the first and last frame references for a segment and persists the division map. */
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

export type FrameAspectPresetId = '21:9' | '16:9';

export const FRAME_ASPECT_PRESETS: readonly FrameAspectPresetId[] = ['21:9', '16:9'];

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
  readonly orientation: 'landscape';
}

const VALID_PRESETS = new Set<FrameAspectPresetId>(FRAME_ASPECT_PRESETS);

const PRESET_SPECS: Readonly<Record<FrameAspectPresetId, AspectRatioSpec>> = {
  '21:9': { cssRatio: '21 / 9', numeric: 21 / 9, label: '21:9' },
  '16:9': { cssRatio: '16 / 9', numeric: 16 / 9, label: '16:9' },
};

const aspectStorageKey = (projectId: string, scopeKey: string): string =>
  `hairuibo.portfolio.frameAspect.v1.${projectId}.${scopeKey}`;

/** Parses `W:H`, `W：H`, or `W/H` (decimals allowed) within `[0.25, 4.5]`. */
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

/** Resolves the work/platform default frame aspect ratio (restricted to `21:9` or `16:9`). */
export function resolveWorkDefaultAspectRatio(
  workKind: 'MOVIE' | 'SHORT_DRAMA' | undefined,
  promptAspectRatio?: string,
): AspectRatioSpec {
  const fromPrompt = promptAspectRatio ? parseAspectRatioValue(promptAspectRatio) : null;
  if (fromPrompt) {
    return fromPrompt.numeric >= 2.0 ? PRESET_SPECS['21:9'] : PRESET_SPECS['16:9'];
  }
  if (workKind === 'SHORT_DRAMA') {
    return PRESET_SPECS['16:9'];
  }
  return PRESET_SPECS['21:9'];
}

/** Resolves the active UI aspect ratio for the first/last frame section (`21:9` or `16:9`). */
export function resolveEffectiveFrameAspect(
  setting: WorkFrameAspectSetting,
  defaultRatio?: AspectRatioSpec,
): ResolvedFrameAspect {
  const spec = PRESET_SPECS[setting.preset] ?? defaultRatio ?? PRESET_SPECS['21:9'];
  return {
    mode: 'fixed',
    ...spec,
    orientation: 'landscape',
  };
}

/** Loads the per-work aspect-ratio preference (`21:9` | `16:9`) from localStorage, migrating legacy presets. */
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

/** Saves the per-work aspect-ratio preference (`21:9` | `16:9`) to localStorage. */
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
