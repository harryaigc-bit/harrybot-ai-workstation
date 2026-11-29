import type {
  BlankTerrainInput,
  TerrainDescriptor,
  TerrainHeightResult,
} from '@hairuibo/shared-types';
import type { AsyncTerrainScope } from '@hairuibo/world-map-core';
import type { ProjectionTag } from './tile-projection';
import type { PagedDocumentSession } from './paged-session';
export interface PagedWorkbenchState {
  coverage: 'SELECTED_TILE_ONLY';
  target: ProjectionTag;
  two: ProjectionTag | null;
  three: ProjectionTag | null;
  current: boolean;
  pending: boolean;
  error: string | null;
  tile: string;
  session: ReturnType<PagedDocumentSession['state']>;
  terrain: TerrainDescriptor;
}
export interface PagedWorkbenchApi {
  state(): PagedWorkbenchState;
  session: PagedDocumentSession;
  numeric(east: number, north: number, elevation: number): Promise<void>;
  project(east: number, north: number, height: number): { x: number; y: number };
  loadTile(id: string): Promise<void>;
  sample(east: number, north: number): TerrainHeightResult;
  save(): Promise<number>;
  loadSaved(): ReturnType<PagedDocumentSession['loadSaved']>;
  flush(): Promise<void>;
  release(): Promise<void>;
  scope(): AsyncTerrainScope;
  input(): BlankTerrainInput;
}
export interface PagedWorkbenchHandle {
  api: PagedWorkbenchApi;
  dispose(): void;
  leave(): Promise<boolean>;
}
