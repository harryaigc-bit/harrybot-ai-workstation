import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  MAP_3D_EXTENSIONS,
  MAP_3D_GENERIC_MIME_TYPES,
  MAP_3D_SPECIFIC_MIME_TYPES,
  type Map3DNormalizedSourceDescriptor,
  type Map3DValidationWarning,
} from '../schema/map-3d-import-schema';
import { SUPPORTED_2D_IMAGE_EXTENSIONS } from '../schema/map-2d-import-schema';
import {
  extensionFromNameHint,
  type Map3DImportAdapter,
  type Map3DSourceInput,
} from './map-3d-import-adapter';
import { GlbMap3DImportAdapter, GltfMap3DImportAdapter } from './gltf-adapters';
import { ObjMap3DImportAdapter } from './obj-adapter';
import { FbxMap3DImportAdapter } from './fbx-adapter';
import { StlMap3DImportAdapter } from './stl-adapter';
import { HeightmapMap3DImportAdapter } from './heightmap-adapter';
const KNOWN_FORMAT_EXTENSIONS: ReadonlySet<string> = new Set([
  ...Object.values(MAP_3D_EXTENSIONS).flat(),
  ...SUPPORTED_2D_IMAGE_EXTENSIONS,
]);
const INCOMPATIBLE_ASSET_TYPES: ReadonlySet<string> = new Set(['AUDIO', 'VIDEO']);
export interface Map3DAdapterResolution {
  readonly adapter: Map3DImportAdapter;
  readonly warnings: readonly Map3DValidationWarning[];
}
export class Map3DImportAdapterRegistry {
  private readonly adapters: Map3DImportAdapter[] = [];
  register(adapter: Map3DImportAdapter): this {
    if (this.adapters.some((a) => a.adapterId === adapter.adapterId)) {
      throw new Error(`Map3D adapter already registered: ${adapter.adapterId}`);
    }
    this.adapters.push(adapter);
    return this;
  }
  list(): readonly Map3DImportAdapter[] {
    return [...this.adapters];
  }
  get(adapterId: string): Map3DImportAdapter {
    const adapter = this.adapters.find((a) => a.adapterId === adapterId);
    if (!adapter) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ADAPTER_NOT_FOUND,
        `No Map3D import adapter registered for: ${adapterId}`,
        { adapterId },
      );
    }
    return adapter;
  }
  resolve(input: Map3DSourceInput): Map3DAdapterResolution {
    const mime = input.mimeType.trim().toLowerCase();
    const extension = extensionFromNameHint(input.nameHint);
    const claimed = this.adapters.filter((a) => a.canHandle({ mimeType: mime, extension }));
    const adapter = this.adapters.find((a) => a.detect(input.bytes));
    if (!adapter) {
      if (claimed.length === 0) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_UNSUPPORTED,
          `Unsupported 3D/heightmap source (MIME "${mime}"): content matches no supported format`,
          { assetId: input.assetId, mimeType: mime, extension },
        );
      }
      const claimedIds = claimed.map((a) => a.adapterId);
      throw new HairuiboError(
        claimed.every((a) => a.sourceType === 'HEIGHTMAP')
          ? WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_HEIGHTMAP_INVALID
          : WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_INVALID,
        `Source declared as ${claimedIds.join('/')} but its content signature does not match`,
        { assetId: input.assetId, claimed: claimedIds, mimeType: mime, extension },
      );
    }
    const conflict = (reason: string): never => {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_VALIDATION_FAILED,
        `Source metadata conflicts with detected ${adapter.adapterId} content: ${reason}`,
        { assetId: input.assetId, detected: adapter.adapterId, mimeType: mime, extension },
      );
    };
    const warnings: Map3DValidationWarning[] = [];
    if (MAP_3D_SPECIFIC_MIME_TYPES[adapter.adapterId].includes(mime)) {
      // exact agreement
    } else if (MAP_3D_GENERIC_MIME_TYPES[adapter.adapterId].includes(mime)) {
      warnings.push({
        code: 'MIME_GENERIC',
        message: `generic MIME "${mime}"; format identified by content signature`,
      });
    } else {
      conflict(`MIME "${mime}"`);
    }
    if (extension === null) {
      warnings.push({ code: 'EXTENSION_MISSING', message: 'Asset name has no file extension' });
    } else if (!MAP_3D_EXTENSIONS[adapter.adapterId].includes(extension)) {
      if (KNOWN_FORMAT_EXTENSIONS.has(extension)) conflict(`extension "${extension}"`);
      warnings.push({
        code: 'EXTENSION_UNRECOGNIZED',
        message: `extension "${extension}" not recognized; format identified by content signature`,
      });
    }
    const assetType = input.assetType.trim().toUpperCase();
    if (
      INCOMPATIBLE_ASSET_TYPES.has(assetType) ||
      (adapter.sourceType === 'MODEL' && assetType === 'IMAGE')
    ) {
      conflict(`Asset type "${assetType}"`);
    }
    return { adapter, warnings };
  }
  adapt(input: Map3DSourceInput): Map3DNormalizedSourceDescriptor {
    const { adapter, warnings } = this.resolve(input);
    return adapter.adapt(input, warnings);
  }
}
export function createDefaultMap3DImportAdapterRegistry(): Map3DImportAdapterRegistry {
  return new Map3DImportAdapterRegistry()
    .register(new GlbMap3DImportAdapter())
    .register(new FbxMap3DImportAdapter())
    .register(new HeightmapMap3DImportAdapter())
    .register(new StlMap3DImportAdapter())
    .register(new GltfMap3DImportAdapter())
    .register(new ObjMap3DImportAdapter());
}
