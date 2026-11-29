/**
 * Map 3D Import Adapter Contract — M08-B06
 *
 * One adapter per source format family. Every adapter produces the same
 * Map3DNormalizedSourceDescriptor, so there are no per-format business paths.
 *
 * Adapters are pure: they receive bytes that the service layer resolved
 * through the Asset Engine (by stable assetId) and never touch the file system.
 */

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

// ---- Inputs ----

/** Asset facts + content resolved by the service layer from a stable assetId */
export interface Map3DSourceInput {
  readonly assetId: string;
  /** t_asset.type (media category) — used only for conflict checks */
  readonly assetType: string;
  readonly mimeType: string;
  /** t_asset.name — used ONLY as an extension hint, never as identity */
  readonly nameHint: string | null;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  /** t_asset.width/height if the Asset Engine recorded them */
  readonly declaredWidth: number | null;
  readonly declaredHeight: number | null;
  readonly bytes: Uint8Array;
}

/** Declared metadata used for adapter claims (canHandle) */
export interface Map3DSourceMetadata {
  readonly mimeType: string;
  readonly extension: string | null;
}

// ---- Outputs ----

/** Facts read from the source by an adapter */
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
  /** Claim based on declared MIME type / extension only */
  canHandle(metadata: Map3DSourceMetadata): boolean;
  /** Cheap content-signature check (magic bytes / leading text) */
  detect(bytes: Uint8Array): boolean;
  /** Full structural validation; never throws */
  validate(input: Map3DSourceInput): Map3DAdapterValidation;
  /** Read facts; throws HairuiboError when the source is invalid */
  inspect(input: Map3DSourceInput): Map3DInspection;
  /** Produce the normalized descriptor; throws when invalid */
  adapt(
    input: Map3DSourceInput,
    dispatchWarnings?: readonly Map3DValidationWarning[],
  ): Map3DNormalizedSourceDescriptor;
}

// ---- Shared constants ----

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

// ---- Base adapter ----

/**
 * Unique brand symbol for Map3D import adapters.
 *
 * Real adapter instances carry this symbol as an own property, allowing
 * `instanceof` to identify them reliably even when Vite/Vitest module
 * duplication produces different constructor function objects for the
 * same source class.
 *
 * Using a global Symbol.for ensures cross-module identity: both the
 * registry (which creates adapters) and the test import (which checks
 * instanceof) reference the same symbol, regardless of how Vite
 * transforms barrel re-exports.
 */
const ADAPTER_BRAND = Symbol.for('hairuibo.world-map.adapter');

/**
 * Base adapter: subclasses implement detect() and inspect().
 * canHandle/validate/adapt are shared so every format follows one path.
 */
export abstract class BaseMap3DImportAdapter implements Map3DImportAdapter {
  abstract readonly adapterId: Map3DAdapterId;
  abstract readonly sourceType: Map3DSourceType;

  abstract detect(bytes: Uint8Array): boolean;
  abstract inspect(input: Map3DSourceInput): Map3DInspection;

  constructor() {
    // Brand the instance so Symbol.hasInstance can identify it even when
    // Vite/Vitest module duplication produces a different constructor.
    Object.defineProperty(this, ADAPTER_BRAND, { value: true });
  }

  /**
   * Override Node.js / Chai custom inspection to prevent name collision
   * with the business {@link inspect} method.  Without this, Chai@5's
   * `inspectCustom` falls through to the plain `inspect` property and
   * calls `adapter.inspect(depth, options)` — wrong signature — which
   * crashes with `Cannot read properties of undefined (reading 'buffer')`.
   *
   * Root cause: Node's custom inspect Symbol (`Symbol.for('nodejs.util.inspect.custom')`)
   * was absent, so Chai@5's loupe fell through to the plain string "inspect"
   * property, which collided with the business `inspect(Map3DSourceInput)` method.
   * Adding this Symbol takes precedence over the string property.
   */
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `${this.constructor.name} { adapterId: '${this.adapterId}', sourceType: '${this.sourceType}' }`;
  }

  /**
   * Custom `instanceof` check that survives vitest/Vite module
   * duplication.  When Vite transforms barrel re-exports (e.g.
   * `export { GlbMap3DImportAdapter } from './gltf-adapters'`), the
   * class constructor loaded via the barrel may be a *different
   * function object* than the one used inside the registry to create
   * adapter instances.  Standard `instanceof` checks the prototype
   * chain against `Ctor.prototype`, which fails when the constructors
   * diverge.
   *
   * This Symbol.hasInstance provides a two-tier check:
   * 1. Standard prototype chain (fast path, works when no duplication)
   * 2. Brand symbol + constructor name (survives module duplication)
   *
   * The brand symbol `ADAPTER_BRAND` is set as an own property on every
   * real adapter instance in the constructor. Only genuine adapter
   * instances created by a `BaseMap3DImportAdapter` subclass carry this
   * brand — plain objects, fake classes, and proxies cannot produce it
   * unless they explicitly set `Symbol.for('hairuibo.world-map.adapter')`,
   * which would require knowledge of this internal implementation detail.
   *
   * The constructor name check ensures sibling subtypes (e.g.
   * GltfMap3DImportAdapter) do not pass `instanceof GlbMap3DImportAdapter`.
   */
  static [Symbol.hasInstance](instance: unknown): boolean {
    if (typeof instance !== 'object' || instance === null) return false;
    // Fast path: standard prototype chain check
    let proto = Object.getPrototypeOf(instance) as object | null;
    while (proto !== null) {
      if (proto === this.prototype) return true;
      proto = Object.getPrototypeOf(proto) as object | null;
    }
    // Fallback: brand + constructor name (survives module duplication)
    // Brand confirms genuine adapter; name confirms same specific class.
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

/** Metadata with keys in sorted order (deterministic serialization) */
function sortMetadata(
  metadata: Readonly<Record<string, Map3DMetadataValue>>,
): Readonly<Record<string, Map3DMetadataValue>> {
  const sorted: Record<string, Map3DMetadataValue> = {};
  for (const key of Object.keys(metadata).sort()) {
    sorted[key] = metadata[key] ?? null;
  }
  return sorted;
}

/** Bound a free-text metadata value (generator names etc.) */
export function boundedText(value: unknown, max = 256): string | null {
  if (typeof value !== 'string') return null;
  // Strip control characters; metadata is display-only
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned.length === 0) return null;
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
}

/**
 * Extract a lower-case extension (".glb") from an Asset name hint.
 * Returns null when there is no plausible extension.
 */
export function extensionFromNameHint(nameHint: string | null): string | null {
  if (nameHint === null) return null;
  const base = nameHint.split(/[/\\]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return null;
  const ext = base.slice(dot).toLowerCase();
  return /^\.[a-z0-9]{1,10}$/.test(ext) ? ext : null;
}
