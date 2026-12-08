import { HairuiboError } from '@hairuibo/error-codes';
import {
  MAP_3D_DESCRIPTOR_SCHEMA_VERSION,
  MAP_3D_EXTENSIONS,
  MAP_3D_HANDOFF_STATUS_PENDING,
  MAP_3D_HANDOFF_TARGET,
  MAP_3D_SPECIFIC_MIME_TYPES,
  type Map3DAdapterId,
  type Map3DHeightmapSummary,
  type Map3DMetadataValue,
  type Map3DModelSummary,
  type Map3DNormalizedSourceDescriptor,
  type Map3DSourceAxis,
  type Map3DSourceBounds,
  type Map3DSourceFormat,
  type Map3DSourceType,
  type Map3DSourceUnit,
  type Map3DValidationWarning,
} from '../schema/map-3d-import-schema';
export interface Map3DSourceInput {
  readonly assetId: string;
  readonly assetType: string;
  readonly mimeType: string;
  readonly nameHint: string | null;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly declaredWidth: number | null;
  readonly declaredHeight: number | null;
  readonly bytes: Uint8Array;
}
export interface Map3DSourceMetadata {
  readonly mimeType: string;
  readonly extension: string | null;
}
export interface Map3DInspection {
  readonly sourceFormat: Map3DSourceFormat;
  readonly unit: Map3DSourceUnit;
  readonly axis: Map3DSourceAxis;
  readonly bounds: Map3DSourceBounds | null;
  readonly model: Map3DModelSummary | null;
  readonly heightmap: Map3DHeightmapSummary | null;
  readonly metadata: Readonly<Record<string, Map3DMetadataValue>>;
  readonly warnings: readonly Map3DValidationWarning[];
}
export type Map3DAdapterValidation =
  | { readonly valid: true; readonly warnings: readonly Map3DValidationWarning[] }
  | { readonly valid: false; readonly errorCode: string; readonly message: string };
export interface Map3DImportAdapter {
  readonly adapterId: Map3DAdapterId;
  readonly sourceType: Map3DSourceType;
  canHandle(metadata: Map3DSourceMetadata): boolean;
  detect(bytes: Uint8Array): boolean;
  validate(input: Map3DSourceInput): Map3DAdapterValidation;
  inspect(input: Map3DSourceInput): Map3DInspection;
  adapt(
    input: Map3DSourceInput,
    dispatchWarnings?: readonly Map3DValidationWarning[],
  ): Map3DNormalizedSourceDescriptor;
}
export const UNIT_UNSPECIFIED: Map3DSourceUnit = {
  name: 'UNSPECIFIED',
  metersPerSourceUnit: null,
  basis: 'UNSPECIFIED',
};
export const AXIS_UNSPECIFIED: Map3DSourceAxis = {
  upAxis: null,
  upAxisSign: null,
  basis: 'UNSPECIFIED',
};
const ADAPTER_BRAND = Symbol.for('hairuibo.world-map.adapter');
export abstract class BaseMap3DImportAdapter implements Map3DImportAdapter {
  abstract readonly adapterId: Map3DAdapterId;
  abstract readonly sourceType: Map3DSourceType;
  abstract detect(bytes: Uint8Array): boolean;
  abstract inspect(input: Map3DSourceInput): Map3DInspection;
  constructor() {
    Object.defineProperty(this, ADAPTER_BRAND, { value: true });
  }
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `${this.constructor.name} { adapterId: '${this.adapterId}', sourceType: '${this.sourceType}' }`;
  }
  static [Symbol.hasInstance](instance: unknown): boolean {
    if (typeof instance !== 'object' || instance === null) return false;
    let proto = Object.getPrototypeOf(instance) as object | null;
    while (proto !== null) {
      if (proto === this.prototype) return true;
      proto = Object.getPrototypeOf(proto) as object | null;
    }
    if (ADAPTER_BRAND in instance) {
      const instanceName = (instance as Record<string, unknown>).constructor.name;
      if (typeof instanceName === 'string' && instanceName === this.name) {
        return true;
      }
    }
    return false;
  }
  canHandle(metadata: Map3DSourceMetadata): boolean {
    const mime = metadata.mimeType.toLowerCase();
    if (MAP_3D_SPECIFIC_MIME_TYPES[this.adapterId].includes(mime)) return true;
    return (
      metadata.extension !== null && MAP_3D_EXTENSIONS[this.adapterId].includes(metadata.extension)
    );
  }
  validate(input: Map3DSourceInput): Map3DAdapterValidation {
    try {
      const inspection = this.inspect(input);
      return { valid: true, warnings: inspection.warnings };
    } catch (error: unknown) {
      if (error instanceof HairuiboError) {
        return { valid: false, errorCode: error.code, message: error.message };
      }
      throw error;
    }
  }
  adapt(
    input: Map3DSourceInput,
    dispatchWarnings: readonly Map3DValidationWarning[] = [],
  ): Map3DNormalizedSourceDescriptor {
    const inspection = this.inspect(input);
    const warnings = [...dispatchWarnings, ...inspection.warnings];
    return {
      schemaVersion: MAP_3D_DESCRIPTOR_SCHEMA_VERSION,
      sourceAssetId: input.assetId,
      sourceFormat: inspection.sourceFormat,
      sourceType: this.sourceType,
      adapterId: this.adapterId,
      provenance: {
        origin: 'ORIGINAL_SOURCE',
        immutable: true,
        sourceHashSha256: input.hashSha256.toLowerCase(),
        sourceSizeBytes: input.sizeBytes,
        sourceMimeType: input.mimeType.toLowerCase(),
      },
      unit: inspection.unit,
      axis: inspection.axis,
      bounds: inspection.bounds,
      model: inspection.model,
      heightmap: inspection.heightmap,
      validation: {
        status: warnings.length === 0 ? 'VALID' : 'VALID_WITH_WARNINGS',
        warnings,
      },
      metadata: sortMetadata(inspection.metadata),
      handoff: {
        target: MAP_3D_HANDOFF_TARGET,
        status: MAP_3D_HANDOFF_STATUS_PENDING,
        terrainId: null,
      },
    };
  }
}
function sortMetadata(
  metadata: Readonly<Record<string, Map3DMetadataValue>>,
): Readonly<Record<string, Map3DMetadataValue>> {
  const sorted: Record<string, Map3DMetadataValue> = {};
  for (const key of Object.keys(metadata).sort()) {
    sorted[key] = metadata[key] ?? null;
  }
  return sorted;
}
export function boundedText(value: unknown, max = 256): string | null {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned.length === 0) return null;
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
}
export function extensionFromNameHint(nameHint: string | null): string | null {
  if (nameHint === null) return null;
  const base = nameHint.split(/[/\\]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return null;
  const ext = base.slice(dot).toLowerCase();
  return /^\.[a-z0-9]{1,10}$/.test(ext) ? ext : null;
}
