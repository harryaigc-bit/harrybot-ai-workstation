import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import type { CreateWorldMapInput, WorldMap, WorldMapWorkLink } from '@hairuibo/shared-types';
import type { PackageAssetPort } from './world-map-package-asset-port';
import { WorldMapService } from './world-map-service';
import { WorldMapIntegrationService } from './world-map-integration-service';
export interface WorldMapAppServiceOptions {
  readonly logger?: ILogger;
  readonly projectRoot?: string;
  readonly assetPort?: PackageAssetPort;
}
export interface WorldMapPackageCheck {
  readonly contentHash: string;
  readonly schemaVersion: string;
  readonly mapName: string;
  readonly fileNameHint: string;
}
export function exportFileNameHint(mapName: string): string {
  const cleaned = mapName
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${cleaned.length > 0 ? cleaned : 'world-map'}.hairuibo-map.json`;
}
export class WorldMapAppService {
  private readonly maps: WorldMapService;
  private readonly integration: WorldMapIntegrationService;
  constructor(db: Database.Database, options: WorldMapAppServiceOptions = {}) {
    this.maps = new WorldMapService(db);
    this.integration = new WorldMapIntegrationService(
      db,
      options.projectRoot !== undefined ? { projectRoot: options.projectRoot } : {},
    );
  }
  listWorldMaps(projectId: string): readonly WorldMap[] {
    return this.maps.listWorldMaps(projectId, { limit: 500 }).records;
  }
  getWorldMap(projectId: string, worldMapId: string): WorldMap {
    return this.maps.getWorldMap(worldMapId, projectId);
  }
  createWorldMap(input: CreateWorldMapInput): WorldMap {
    return this.maps.createWorldMap(input);
  }
  linkWorldMapToWork(projectId: string, worldMapId: string, workId: string): WorldMapWorkLink {
    return this.integration.linkWorldMapToWork(projectId, worldMapId, workId);
  }
  listWorldMapsByWork(projectId: string, workId: string): readonly WorldMap[] {
    return this.integration.listWorldMapsByWork(projectId, workId);
  }
  dispose(): void {}
}
