/**
 * @hairuibo/facs-preflight
 *
 * FACS Head Asset Preflight Validator — a dev/acceptance tool that checks a
 * candidate GLB/GLTF Head Asset and its Morph Manifest for structural
 * validity and mutual consistency, ahead of F02 AU-to-Morph mapping.
 *
 * Out of scope (by design): AU semantics, Canonical FACS data, AU->Morph
 * mapping, multi-AU/expression composition, dynamic expression playback.
 */

export { GlbParseError, parseGlbEnvelope } from './glb-parser';
export type { GlbEnvelope, GlbParseErrorKind, GlbParseStage } from './glb-parser';

export { runGlbChecks } from './glb-checks';
export { runManifestChecks } from './manifest-checks';
export { runCrossCheck } from './cross-check';
export {
  buildPreflightReport,
  renderPreflightReportJson,
  renderPreflightReportMarkdown,
} from './preflight-report';
export type { BuildPreflightReportInput } from './preflight-report';
export { runPreflight } from './run-preflight';
export type { RunPreflightOptions } from './run-preflight';

export type {
  CheckResult,
  CheckStatus,
  CrossCheckEntry,
  CrossCheckReport,
  CrossCheckStatus,
  DefaultMorphSide,
  DefaultMorphStatus,
  GateStatus,
  GlbCheckReport,
  ManifestCheckOptions,
  ManifestCheckReport,
  MorphManifestDocument,
  MorphManifestEntry,
  NodeTransformInfo,
  ParsedGlbDocument,
  ParsedMeshMorphInfo,
  PreflightReport,
  PreflightSummary,
} from './types';
export { DEFAULT_MORPH_SIDES, DEFAULT_MORPH_STATUSES } from './types';
