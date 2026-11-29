/**
 * CR-04 B14 — the Asset Engine side of the portable World Map package.
 *
 * Implements the seam the package services (database package) use:
 *  - `reader`: the bytes of ONE exact AssetVersion through the secure exact-version content service
 *    (authorized against the project, project-root bounded, size and hash verified);
 *  - `importer`: assets that travel inside a package become project assets through the same verified
 *    pipeline as a user import (staging inside the project, SHA-256 and signature checks, a fresh
 *    object path). The import is split so the asset rows join the package import TRANSACTION:
 *    `prepare` (files only) → `register` (rows, synchronous, inside the transaction) → on failure
 *    `discard` removes the files. No unrestricted filesystem access is introduced: every path is
 *    created and contained by the existing ingest helpers.
 */

import type Database from 'better-sqlite3';
import type { PackageAssetPort } from '@hairuibo/database';
import { AssetImportService, type StagedAssetFile } from './asset-import-service';
import { AssetVersionContentService } from './asset-version-content-service';

interface PreparedHandle {
  readonly staged: StagedAssetFile;
  readonly storagePath: string;
  readonly name: string;
}

export interface AssetPackagePortOptions {
  /** Test seam: override every media type's size limit. */
  readonly maxBytesOverride?: number;
}

export function createAssetPackagePort(
  db: Database.Database,
  projectRoot: string,
  options: AssetPackagePortOptions = {},
): PackageAssetPort {
  const content = new AssetVersionContentService(db, { projectRoot });
  const imports = new AssetImportService(db, {
    projectRoot,
    ...(options.maxBytesOverride !== undefined
      ? { maxBytesOverride: options.maxBytesOverride }
      : {}),
  });
  return {
    reader: {
      readVersionBytes: async (request) => (await content.readExactVersion(request)).bytes,
    },
    importer: {
      prepare: async (_projectId, item) => {
        const staged = await imports.stageBytes(item.bytes, item.name, {
          sha256: item.sha256,
          sizeBytes: item.sizeBytes,
        });
        let storagePath: string;
        try {
          storagePath = await imports.placeStagedFile(staged);
        } catch (error) {
          await imports.discardStaged(staged);
          throw error;
        }
        const handle: PreparedHandle = { staged, storagePath, name: item.name };
        return { sha256: item.sha256, handle };
      },
      register: (_db, projectId, prepared) => {
        const handle = prepared.handle as PreparedHandle;
        return imports.registerPlacedFile(projectId, handle.staged, handle.storagePath, {
          name: handle.name,
        });
      },
      discard: async (prepared) => {
        await imports.removePlacedFile((prepared.handle as PreparedHandle).storagePath);
      },
    },
  };
}
