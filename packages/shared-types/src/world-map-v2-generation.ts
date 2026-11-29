import type { TerrainIndexBounds, TerrainSessionToken } from './world-map-v2';
import type { TerrainSnapshot } from './world-map-v2-storage';
import type { SceneObjectKind } from './world-map-v2-scene';
export type GenerateSceneElement = 'TERRAIN' | SceneObjectKind;
export interface SceneGenerationBudgets {
  readonly maxObjects: number;
  readonly maxLayers: number;
  readonly maxTerrainSamples: number;
  readonly maxPlanBytes: number;
}
export interface GenerateSceneRequest {
  readonly schemaVersion: '2.5.0';
  readonly requestId: string;
  readonly prompt: string;
  readonly scope: TerrainSessionToken;
  readonly targetRegion: TerrainIndexBounds;
  readonly unit: 'METER';
  readonly allowedElements: readonly GenerateSceneElement[];
  readonly mode: 'NEW_MAP' | 'ADD' | 'REPLACE_REGION';
  readonly replaceConfirmed: boolean;
  readonly seed: string;
  readonly budgets: SceneGenerationBudgets;
}
export interface SceneGenerationProvenance {
  readonly provider: 'OFFLINE_DETERMINISTIC';
  readonly model: 'offline-scene-v1';
  readonly seed: string;
  readonly prompt: string;
  readonly liveProviderStatus: 'NOT_CONFIGURED';
}
export interface ScenePlan {
  readonly schemaVersion: '2.5.0';
  readonly requestId: string;
  readonly scope: TerrainSessionToken;
  readonly targetRegion: TerrainIndexBounds;
  readonly unit: 'METER';
  readonly mode: GenerateSceneRequest['mode'];
  readonly snapshot: TerrainSnapshot;
  readonly generatedObjectIds: readonly string[];
  readonly replacedObjectIds: readonly string[];
  readonly provenance: SceneGenerationProvenance;
}
export interface SceneGenerationCapabilities {
  readonly offline: {
    readonly status: 'AVAILABLE';
    readonly model: 'offline-scene-v1';
    readonly description: string;
  };
  readonly live: { readonly status: 'NOT_CONFIGURED' };
}
