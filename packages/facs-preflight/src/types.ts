/**
 * FACS Head Asset Preflight Validator — shared types.
 *
 * Dev/acceptance tool only: validates GLB/GLTF structure and Morph Manifest
 * schema, and cross-checks the two. Never validates AU semantics — AU
 * meaning belongs to the Canonical FACS data layer, out of scope here.
 */

export type CheckStatus = 'PASS' | 'FAIL' | 'WARN';

export interface CheckResult {
  readonly id: string;
  readonly status: CheckStatus;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

// ---- GLB / glTF structural model ----

export interface ParsedMeshMorphInfo {
  readonly meshIndex: number;
  readonly meshName: string | null;
  readonly primitiveCount: number;
  /** Morph target names declared via mesh.extras.targetNames, in target order. */
  readonly morphNames: readonly string[];
}

export interface NodeTransformInfo {
  readonly nodeIndex: number;
  readonly nodeName: string | null;
  /** [x, y, z] when well-formed, null otherwise. */
  readonly scale: readonly number[] | null;
  /** [x, y, z, w] when well-formed, null otherwise. */
  readonly rotation: readonly number[] | null;
  readonly hasMatrix: boolean;
}

export interface ParsedGlbDocument {
  readonly format: 'GLB' | 'GLTF';
  readonly assetVersion: string;
  readonly fileSizeBytes: number;
  readonly sceneCount: number;
  readonly defaultSceneIndex: number | null;
  readonly meshCount: number;
  readonly meshes: readonly ParsedMeshMorphInfo[];
  /** Flattened morph target names across every mesh, duplicates preserved. */
  readonly morphTargetNames: readonly string[];
  readonly materialCount: number;
  readonly textureCount: number;
  readonly imageCount: number;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly nodeTransforms: readonly NodeTransformInfo[];
}

export interface GlbCheckReport {
  readonly checks: readonly CheckResult[];
  readonly document: ParsedGlbDocument | null;
}

// ---- Morph Manifest model ----
//
// side/status are structural manifest fields (lifecycle + body-side enums),
// not Canonical FACS AU data. They are provisional defaults the validator
// accepts; callers may override them to match Codex's finalized manifest
// schema without touching AU semantics.

export const DEFAULT_MORPH_SIDES = ['CENTER', 'LEFT', 'RIGHT', 'BILATERAL'] as const;
export type DefaultMorphSide = (typeof DEFAULT_MORPH_SIDES)[number];

export const DEFAULT_MORPH_STATUSES = ['DRAFT', 'IN_REVIEW', 'APPROVED', 'DEPRECATED'] as const;
export type DefaultMorphStatus = (typeof DEFAULT_MORPH_STATUSES)[number];

export interface MorphManifestEntry {
  readonly morphName: string;
  /** Present but never semantically validated — Canonical FACS owns AU meaning. */
  readonly canonicalAU: unknown;
  readonly side: unknown;
  readonly description: unknown;
  readonly supportedIntensityRange: unknown;
  readonly status: unknown;
  readonly assetVersion: unknown;
}

export interface MorphManifestDocument {
  readonly assetVersion: string | null;
  readonly morphs: readonly MorphManifestEntry[];
}

export interface ManifestCheckOptions {
  readonly allowedSides?: readonly string[];
  readonly allowedStatuses?: readonly string[];
}

export interface ManifestCheckReport {
  readonly checks: readonly CheckResult[];
  readonly document: MorphManifestDocument | null;
}

// ---- Cross-check model ----

export type CrossCheckStatus =
  'MATCHED' | 'MISSING_IN_GLB' | 'MISSING_IN_MANIFEST' | 'DUPLICATE' | 'INVALID';

export interface CrossCheckEntry {
  readonly morphName: string;
  readonly status: CrossCheckStatus;
  readonly note?: string;
}

export interface CrossCheckReport {
  readonly checks: readonly CheckResult[];
  readonly entries: readonly CrossCheckEntry[];
}

// ---- Aggregate report ----

export type GateStatus = 'PASS' | 'FAIL';

export interface PreflightSummary {
  readonly FACS_HEAD_PREFLIGHT: GateStatus;
  readonly GLB_PARSE: GateStatus;
  readonly MORPH_NAMES: GateStatus;
  readonly MANIFEST_SCHEMA: GateStatus;
  readonly GLB_MANIFEST_MATCH: GateStatus;
}

export interface PreflightReport {
  readonly generatedAt: string;
  readonly input: {
    readonly glbPath: string;
    readonly manifestPath: string;
  };
  readonly summary: PreflightSummary;
  readonly glb: GlbCheckReport;
  readonly manifest: ManifestCheckReport;
  readonly crossCheck: CrossCheckReport;
  readonly failures: readonly CheckResult[];
}
