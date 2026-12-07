import type {
  GalaxyConnectTwoPath,
  GalaxyConnectTwoStep,
  GalaxyLink,
  GalaxyNode,
  GalaxyPaletteDefinition,
  GalaxyPaletteId,
  GalaxyPresetDefinition,
  GalaxyPresetId,
  GalaxySettings,
} from './types';

export const GALAXY_PALETTES: Readonly<Record<GalaxyPaletteId, GalaxyPaletteDefinition>> = {
  hubble: {
    id: 'hubble',
    name: '哈勃深空 (Hubble)',
    backgroundHex: '#030614',
    starColorHex: '#c8ddff',
    nebulaInnerHex: '#4f7fff',
    nebulaOuterHex: '#231955',
    sunBaseHex: '#ff9e38',
    sunAccentHex: '#ffe394',
    nodeSwatches: [
      { base: '#2c6ee8', accent: '#75bfff' },
      { base: '#814ae0', accent: '#d2a8ff' },
      { base: '#d97236', accent: '#ffba73' },
      { base: '#1a9685', accent: '#70f3d7' },
      { base: '#c4467c', accent: '#ff96c6' },
      { base: '#2b8fc2', accent: '#8ee6ff' },
    ],
  },
  neon: {
    id: 'neon',
    name: '霓虹暗夜 (Neon)',
    backgroundHex: '#050412',
    starColorHex: '#d5f3ff',
    nebulaInnerHex: '#a855f7',
    nebulaOuterHex: '#1b1047',
    sunBaseHex: '#ff3ea5',
    sunAccentHex: '#ffbaec',
    nodeSwatches: [
      { base: '#0ea5e9', accent: '#67e8f9' },
      { base: '#a855f7', accent: '#f0abfc' },
      { base: '#ec4899', accent: '#fbcfe8' },
      { base: '#10b981', accent: '#6ee7b7' },
      { base: '#f59e0b', accent: '#fde68a' },
      { base: '#6366f1', accent: '#a5b4fc' },
    ],
  },
  sunset: {
    id: 'sunset',
    name: '落日胶片 (Sunset)',
    backgroundHex: '#100712',
    starColorHex: '#ffe2c2',
    nebulaInnerHex: '#f97316',
    nebulaOuterHex: '#4a1236',
    sunBaseHex: '#ff7828',
    sunAccentHex: '#ffe38e',
    nodeSwatches: [
      { base: '#e65b3d', accent: '#ffb17a' },
      { base: '#b9386b', accent: '#ff8fb8' },
      { base: '#d98a26', accent: '#ffe18d' },
      { base: '#6a489e', accent: '#c9a8ff' },
      { base: '#2c7894', accent: '#7ed1eb' },
      { base: '#c24e42', accent: '#ffa696' },
    ],
  },
  cyberpunk: {
    id: 'cyberpunk',
    name: '赛博朋克 (Cyber)',
    backgroundHex: '#040812',
    starColorHex: '#9af5ff',
    nebulaInnerHex: '#06b6d4',
    nebulaOuterHex: '#4b0b4a',
    sunBaseHex: '#ffe600',
    sunAccentHex: '#fff59d',
    nodeSwatches: [
      { base: '#0891b2', accent: '#22d3ee' },
      { base: '#db2777', accent: '#ff4ecd' },
      { base: '#ca8a04', accent: '#fde047' },
      { base: '#4f46e5', accent: '#818cf8' },
      { base: '#059669', accent: '#34d399' },
      { base: '#9333ea', accent: '#e879f9' },
    ],
  },
  matrix: {
    id: 'matrix',
    name: '黑客矩阵 (Matrix)',
    backgroundHex: '#020b08',
    starColorHex: '#a7f3d0',
    nebulaInnerHex: '#10b981',
    nebulaOuterHex: '#052e20',
    sunBaseHex: '#34d399',
    sunAccentHex: '#d1fae5',
    nodeSwatches: [
      { base: '#059669', accent: '#6ee7b7' },
      { base: '#0d9488', accent: '#5eead4' },
      { base: '#15803d', accent: '#86efac' },
      { base: '#047857', accent: '#a7f3d0' },
      { base: '#16a34a', accent: '#bef264' },
      { base: '#0f766e', accent: '#99f6e4' },
    ],
  },
  aurora: {
    id: 'aurora',
    name: '极光幻境 (Aurora)',
    backgroundHex: '#030b14',
    starColorHex: '#c7f9ea',
    nebulaInnerHex: '#2dd4bf',
    nebulaOuterHex: '#311a6e',
    sunBaseHex: '#38bdf8',
    sunAccentHex: '#e0f2fe',
    nodeSwatches: [
      { base: '#0d9488', accent: '#5eead4' },
      { base: '#0284c7', accent: '#7dd3fc' },
      { base: '#7c3aed', accent: '#c4b5fd' },
      { base: '#16a34a', accent: '#86efac' },
      { base: '#2563eb', accent: '#93c5fd' },
      { base: '#c026d3', accent: '#f5d0fe' },
    ],
  },
  faction: {
    id: 'faction',
    name: '阵营原色',
    backgroundHex: '#040714',
    starColorHex: '#d0e2ff',
    nebulaInnerHex: '#4f7fff',
    nebulaOuterHex: '#1b1d4e',
    sunBaseHex: '#ffaa44',
    sunAccentHex: '#ffe59f',
    nodeSwatches: [
      { base: '#3b6fe8', accent: '#95bfff' },
      { base: '#7a52d8', accent: '#cdb2ff' },
      { base: '#d97a36', accent: '#ffc285' },
      { base: '#1f9d76', accent: '#78e8c2' },
      { base: '#c94c82', accent: '#ff9ec7' },
      { base: '#2b93b8', accent: '#88e0fa' },
    ],
  },
};

export const BASE_GALAXY_SETTINGS: GalaxySettings = {
  presetId: 'galaxy',
  repulsion: 185,
  linkDistance: 68,
  linkStrength: 0.42,
  centerPull: 0.032,
  flatten: 0.35,
  orbitStrength: 0.12,
  planetScale: 1.0,
  labelDensity: 0.65,
  linkCurvature: 0.32,
  nebulaOpacity: 0.34,
  fieldStarsOpacity: 0.85,
  clusterMistOpacity: 0.12,
  bloomStrength: 0.72,
  bloomThreshold: 0.56,
  autoOrbit: true,
  idleDrift: true,
  renderMode: 'planet',
  themeMode: 'deep-space',
  paletteId: 'hubble',
  showOrphans: true,
};

export const GALAXY_PRESETS: readonly GalaxyPresetDefinition[] = [
  {
    id: 'galaxy',
    name: 'Galaxy',
    subtitle: '经典星系 · 默认平衡',
    settings: { ...BASE_GALAXY_SETTINGS, presetId: 'galaxy' },
  },
  {
    id: 'spiral',
    name: 'Spiral',
    subtitle: '银河旋臂银盘',
    settings: {
      ...BASE_GALAXY_SETTINGS,
      presetId: 'spiral',
      flatten: 0.88,
      orbitStrength: 0.28,
      linkCurvature: 0.55,
      nebulaOpacity: 0.44,
      bloomStrength: 0.8,
      repulsion: 210,
    },
  },
  {
    id: 'orbits',
    name: 'Orbits',
    subtitle: '同心星轨星图仪',
    settings: {
      ...BASE_GALAXY_SETTINGS,
      presetId: 'orbits',
      flatten: 0.92,
      orbitStrength: 0.88,
      linkCurvature: 0.28,
      nebulaOpacity: 0.22,
      bloomStrength: 0.66,
      centerPull: 0.024,
    },
  },
  {
    id: 'deep-field',
    name: 'Deep Field',
    subtitle: '哈勃深空微星场',
    settings: {
      ...BASE_GALAXY_SETTINGS,
      presetId: 'deep-field',
      flatten: 0.22,
      orbitStrength: 0,
      planetScale: 0.78,
      linkCurvature: 0.12,
      nebulaOpacity: 0.18,
      clusterMistOpacity: 0.06,
      bloomStrength: 0.9,
      repulsion: 225,
    },
  },
  {
    id: 'nebula',
    name: 'Nebula',
    subtitle: '阵营星云团雾',
    settings: {
      ...BASE_GALAXY_SETTINGS,
      presetId: 'nebula',
      flatten: 0.4,
      orbitStrength: 0.1,
      linkCurvature: 0.38,
      nebulaOpacity: 0.5,
      clusterMistOpacity: 0.22,
      bloomStrength: 0.94,
    },
  },
  {
    id: 'minimal',
    name: 'Minimal',
    subtitle: '极简精密星图',
    settings: {
      ...BASE_GALAXY_SETTINGS,
      presetId: 'minimal',
      flatten: 0.45,
      orbitStrength: 0.18,
      linkCurvature: 0,
      nebulaOpacity: 0,
      clusterMistOpacity: 0,
      fieldStarsOpacity: 0.35,
      bloomStrength: 0.24,
      labelDensity: 1.0,
    },
  },
  {
    id: 'fireworks',
    name: 'Fireworks',
    subtitle: '球形焰火绽放',
    settings: {
      ...BASE_GALAXY_SETTINGS,
      presetId: 'fireworks',
      repulsion: 320,
      flatten: 0,
      orbitStrength: 0,
      linkCurvature: 0.65,
      bloomStrength: 1.0,
      paletteId: 'neon',
    },
  },
  {
    id: 'supernova',
    name: 'Supernova',
    subtitle: '超新星强引核心',
    settings: {
      ...BASE_GALAXY_SETTINGS,
      presetId: 'supernova',
      centerPull: 0.095,
      repulsion: 150,
      flatten: 0.28,
      orbitStrength: 0.3,
      linkCurvature: 0.42,
      bloomStrength: 1.15,
      planetScale: 1.12,
      paletteId: 'sunset',
    },
  },
];

export const GALAXY_PRESET_MAP: Readonly<Record<GalaxyPresetId, GalaxyPresetDefinition>> =
  Object.fromEntries(GALAXY_PRESETS.map((p) => [p.id, p])) as Record<
    GalaxyPresetId,
    GalaxyPresetDefinition
  >;

export function loadGalaxySettings(storageKey: string): GalaxySettings {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return BASE_GALAXY_SETTINGS;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return BASE_GALAXY_SETTINGS;
    }
    const rec = parsed as Partial<GalaxySettings>;
    const presetBase =
      rec.presetId && Object.prototype.hasOwnProperty.call(GALAXY_PRESET_MAP, rec.presetId)
        ? GALAXY_PRESET_MAP[rec.presetId].settings
        : BASE_GALAXY_SETTINGS;
    return {
      ...presetBase,
      ...rec,
      presetId:
        rec.presetId && Object.prototype.hasOwnProperty.call(GALAXY_PRESET_MAP, rec.presetId)
          ? rec.presetId
          : presetBase.presetId,
      paletteId:
        rec.paletteId && Object.prototype.hasOwnProperty.call(GALAXY_PALETTES, rec.paletteId)
          ? rec.paletteId
          : presetBase.paletteId,
      renderMode: rec.renderMode === 'portrait' ? 'portrait' : 'planet',
      themeMode: rec.themeMode === 'ink-paper' ? 'ink-paper' : 'deep-space',
    };
  } catch {
    return BASE_GALAXY_SETTINGS;
  }
}

export function saveGalaxySettings(storageKey: string, settings: GalaxySettings): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // Convenience persistence only.
  }
}

/**
 * BFS shortest path between two characters for the Connect Two cinematic tour.
 */
export function computeShortestCharacterPath(
  nodes: readonly GalaxyNode[],
  links: readonly GalaxyLink[],
  fromId: string,
  toId: string,
): GalaxyConnectTwoPath | null {
  if (!fromId || !toId || fromId === toId) return null;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  if (!nodeById.has(fromId) || !nodeById.has(toId)) return null;

  const adj = new Map<string, { neighborId: string; link: GalaxyLink }[]>();
  for (const link of links) {
    if (!nodeById.has(link.source) || !nodeById.has(link.target)) continue;
    const fList = adj.get(link.source) ?? [];
    fList.push({ neighborId: link.target, link });
    adj.set(link.source, fList);

    const rList = adj.get(link.target) ?? [];
    rList.push({ neighborId: link.source, link });
    adj.set(link.target, rList);
  }

  const visited = new Set<string>([fromId]);
  const parent = new Map<string, { prevId: string; link: GalaxyLink }>();
  const queue: string[] = [fromId];
  let found = false;

  while (queue.length > 0 && !found) {
    const cur = queue.shift()!;
    const neighbors = adj.get(cur) ?? [];
    for (const { neighborId, link } of neighbors) {
      if (visited.has(neighborId)) continue;
      visited.add(neighborId);
      parent.set(neighborId, { prevId: cur, link });
      if (neighborId === toId) {
        found = true;
        break;
      }
      queue.push(neighborId);
    }
  }

  if (!found) return null;

  const nodeIds: string[] = [toId];
  const stepsReversed: GalaxyConnectTwoStep[] = [];
  let cursor = toId;
  while (cursor !== fromId) {
    const hop = parent.get(cursor);
    if (!hop) break;
    const fromName = nodeById.get(hop.prevId)?.name ?? hop.prevId;
    const toName = nodeById.get(cursor)?.name ?? cursor;
    const label =
      hop.link.source === hop.prevId
        ? hop.link.label
        : (hop.link.reciprocalLabel ?? hop.link.label);
    stepsReversed.push({
      fromId: hop.prevId,
      fromName,
      toId: cursor,
      toName,
      label,
      tone: hop.link.tone,
    });
    nodeIds.push(hop.prevId);
    cursor = hop.prevId;
  }

  nodeIds.reverse();
  stepsReversed.reverse();
  return { nodeIds, steps: stepsReversed };
}
