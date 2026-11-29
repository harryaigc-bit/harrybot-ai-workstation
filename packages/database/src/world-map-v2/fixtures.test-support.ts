import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { captureTerrain, createBlankTerrain } from '@hairuibo/world-map-core';
import type {
  TerrainSnapshot,
  WorldMapSaveRequest,
  WorldMapStorageAuthority,
} from '@hairuibo/shared-types';
import { installWorldMapV2Schema } from './schema';
import { RevisionStore } from './revision-store';
import type { StorageOptions } from './contracts';

const id = (value: number): string => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
export const authority: WorldMapStorageAuthority = {
  projectId: id(1),
  worldMapId: id(2),
  documentId: id(3),
  sessionEpoch: id(5),
  writable: true,
  active: () => true,
};
export function snapshot(elevation = 0, max = 2): TerrainSnapshot {
  const document = createBlankTerrain({
    schemaVersion: '2.0.0',
    identity: {
      projectId: authority.projectId,
      worldMapId: authority.worldMapId,
      documentId: authority.documentId,
    },
    regionId: id(4),
    coordinates: {
      frame: 'EAST_NORTH_UP',
      unit: 'METER',
      originEast: 0,
      originNorth: 0,
      spacingEast: 1,
      spacingNorth: 1,
    },
    bounds: { minX: 0, minY: 0, maxX: max, maxY: max },
    baseElevation: elevation,
    noData: [{ x: 1, y: 1 }],
  });
  if (!document.ok) throw new Error(document.error.message);
  return captureTerrain(document.value);
}
export function request(elevation = 0, expectedHead = 0): WorldMapSaveRequest {
  return {
    operationId: randomUUID(),
    expectedHead,
    sessionEpoch: authority.sessionEpoch,
    snapshot: snapshot(elevation),
  };
}
export interface StorageFixture {
  db: Database.Database;
  root: string;
  directory: string;
  filename: string;
  store: RevisionStore;
  close: () => void;
}
export function fixture(options: StorageOptions = {}): StorageFixture {
  // Vitest package cwd is packages/database. All artifacts stay inside the worktree.
  const parent = path.resolve(process.cwd(), '../../.tmp/full/storage');
  fs.mkdirSync(parent, { recursive: true });
  const directory = fs.mkdtempSync(path.join(parent, 'native-'));
  const filename = path.join(directory, 'test.sqlite');
  const db = new Database(filename);
  installWorldMapV2Schema(db);
  const root = path.join(directory, 'resources');
  const store = new RevisionStore(db, root, options);
  return { db, root, directory, filename, store, close: () => db.close() };
}
