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
