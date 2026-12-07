import type { CharacterRelationDto } from '@hairuibo/ipc-contracts';

export type RelationTone = CharacterRelationDto['tone'];

export type GalaxyTier = 'CORE' | 'SUPPORT' | 'EXTRAS';

/**
 * 0 = luminous star / sun (primary hub)
 * 1 = banded gas giant (major characters / antagonists, supports planetary rings)
 * 2 = terrestrial ocean/continent world
 * 3 = rocky / ice satellite moon
 */
export type GalaxyPlanetKind = 0 | 1 | 2 | 3;

export type GalaxyPresetId =
  'galaxy' | 'spiral' | 'orbits' | 'deep-field' | 'nebula' | 'minimal' | 'fireworks' | 'supernova';

export type GalaxyPaletteId =
  'hubble' | 'neon' | 'sunset' | 'cyberpunk' | 'matrix' | 'aurora' | 'faction';

export type GalaxyRenderMode = 'planet' | 'portrait';

export type GalaxyThemeMode = 'deep-space' | 'ink-paper';

export interface GalaxyNode {
  readonly id: string;
  readonly name: string;
  readonly roleLabel: string | null;
  readonly degree: number;
  readonly tier: GalaxyTier;
  readonly planetKind: GalaxyPlanetKind;
  readonly radius: number;
  readonly hasRing: boolean;
  readonly seed: number;
  readonly axialTilt: number;
  readonly spinSpeed: number;
  readonly factionId: string | null;
  readonly factionName: string | null;
  readonly factionColor: string | null;
  readonly avatarUrl: string | null;
  readonly lookCount: number;
  readonly isolated: boolean;
}

export interface GalaxyLink {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly label: string;
  readonly tone: RelationTone;
  readonly reciprocalLabel?: string;
  readonly edgeIds: readonly string[];
  readonly lane: number;
  readonly lanes: number;
}

export interface GalaxyPhysicsParams {
  readonly repulsion: number;
  readonly linkDistance: number;
  readonly linkStrength: number;
  readonly centerPull: number;
  readonly flatten: number;
  readonly orbitStrength: number;
}

export interface GalaxyVisualParams {
  readonly planetScale: number;
  readonly labelDensity: number;
  readonly linkCurvature: number;
  readonly nebulaOpacity: number;
  readonly fieldStarsOpacity: number;
  readonly clusterMistOpacity: number;
  readonly bloomStrength: number;
  readonly bloomThreshold: number;
  readonly autoOrbit: boolean;
  readonly idleDrift: boolean;
  readonly renderMode: GalaxyRenderMode;
  readonly themeMode: GalaxyThemeMode;
  readonly paletteId: GalaxyPaletteId;
  readonly showOrphans: boolean;
}

export interface GalaxySettings extends GalaxyPhysicsParams, GalaxyVisualParams {
  readonly presetId: GalaxyPresetId;
}

export interface GalaxyPresetDefinition {
  readonly id: GalaxyPresetId;
  readonly name: string;
  readonly subtitle: string;
  readonly settings: GalaxySettings;
}

export interface GalaxyPaletteDefinition {
  readonly id: GalaxyPaletteId;
  readonly name: string;
  readonly backgroundHex: string;
  readonly starColorHex: string;
  readonly nebulaInnerHex: string;
  readonly nebulaOuterHex: string;
  readonly sunBaseHex: string;
  readonly sunAccentHex: string;
  readonly nodeSwatches: readonly {
    readonly base: string;
    readonly accent: string;
  }[];
}

export interface GalaxyConnectTwoStep {
  readonly fromId: string;
  readonly fromName: string;
  readonly toId: string;
  readonly toName: string;
  readonly label: string;
  readonly tone: RelationTone;
}

export interface GalaxyConnectTwoPath {
  readonly nodeIds: readonly string[];
  readonly steps: readonly GalaxyConnectTwoStep[];
}
