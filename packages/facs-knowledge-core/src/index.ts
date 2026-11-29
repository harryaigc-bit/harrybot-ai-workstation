/**
 * @hairuibo/facs-knowledge-core
 *
 * FACS Knowledge Infrastructure — IMPLEMENT-A (Pack Loader & Validation).
 * Main-process only. No repository, services, resolver, IPC or preload here.
 */

export { KnowledgePackLoader } from './knowledge-pack-loader';
export type { KnowledgePackLoaderOptions } from './knowledge-pack-loader';
export { buildRuntimeBundle } from './runtime-bundle-builder';
export type { BuildRuntimeBundleInput, BuiltRuntimeBundle } from './runtime-bundle-builder';
export { createMemoryPackSource, assertSafeBundlePath } from './pack-file-source';
export type { PackFileSource } from './pack-file-source';
export { createDirectoryPackSource } from './directory-pack-source';
export { MODULE_DEFINITIONS, CONTRACT_SCHEMA_IDS } from './module-definitions';
export type { ModuleDefinition, ContractSchemaId } from './module-definitions';
export { ALLOWED_SAFE_KNOWLEDGE_STATUSES } from './policy-checks';
export {
  RUNTIME_BUNDLE_MANIFEST_FILE,
  RUNTIME_BUNDLE_TYPE,
  SUPPORTED_FORMAT_VERSIONS,
  SUPPORTED_SCHEMA_VERSIONS,
  SUPPORTED_CONTENT_MAJOR,
  MIN_CONTENT_VERSION,
  TRUSTED_SEALED_SOURCE_PACKS,
} from './facs-knowledge.constants';
export type * from './runtime-bundle.types';
export type * from './loader.types';

// IMPLEMENT-B: knowledge repository (in-memory read model)
export {
  FACSKnowledgeRepository,
  createRepositoryFromLoadedPack,
  createRepositoryFromLoader,
} from './repository/knowledge-repository';
export { AU_CODE_PATTERN } from './repository/au-code';
export { SEARCH_DEFAULT_LIMIT, SEARCH_MAX_LIMIT } from './repository/knowledge-search-index';
export type * from './repository/knowledge-repository.types';

// IMPLEMENT-C: expression & performance knowledge services
export { ExpressionKnowledgeService } from './services/expression-knowledge-service';
export type { ExpressionKnowledgeServiceDeps } from './services/expression-knowledge-service';
export { EXPRESSION_SCOPES } from './services/expression-knowledge.types';
export type * from './services/expression-knowledge.types';
export {
  PerformanceKnowledgeService,
  EXPRESSION_PHASE_ORDER,
} from './services/performance-knowledge-service';
export type {
  PerformanceEvidenceView,
  PerformanceProfileView,
  PerformanceResearchStatus,
  TemporalModelView,
  PerformanceEvidenceQuery,
} from './services/performance-knowledge-service';

// IMPLEMENT-D: facial performance resolver (package/service level only; no IPC)
export { FacialPerformanceResolver } from './services/facial-performance-resolver';
export type { FacialPerformanceResolverDeps } from './services/facial-performance-resolver';
export { RESOLUTION_MERGE_PRIORITY } from './services/facial-performance-resolver.types';
export type * from './services/facial-performance-resolver.types';
