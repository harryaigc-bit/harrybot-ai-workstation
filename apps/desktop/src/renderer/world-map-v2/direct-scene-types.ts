import type {
  SceneObject,
  ScenePoint,
  TerrainEditReceipt,
  TerrainV2Result,
} from '@hairuibo/shared-types';

export interface DirectPointerInput {
  type: 'DOWN' | 'MOVE' | 'UP' | 'CANCEL';
  pointerId: number;
  point: ScenePoint;
  objectId?: string;
  vertexIndex?: number;
}
export interface DirectSceneState {
  mode: 'IDLE' | 'CREATE' | 'VERTEX' | 'MOVE';
  objectId: string | null;
  selectedVertex: number | null;
  points: readonly ScenePoint[];
  handles: readonly ScenePoint[];
  cursor: ScenePoint | null;
  previewObject: SceneObject | null;
  pathLength: number;
  error: string | null;
}
export type DirectResult = TerrainV2Result<TerrainEditReceipt | null>;
export type DirectProperties = Partial<
  Pick<SceneObject['geometry'], 'width' | 'depth' | 'height' | 'curved'>
> &
  Partial<Pick<SceneObject['transform'], 'rotation' | 'scale' | 'up'>>;
export type DirectCreationKind = 'ROAD' | 'RIVER' | 'LAKE' | 'BUILDING' | 'ROOM' | 'FURNITURE';
