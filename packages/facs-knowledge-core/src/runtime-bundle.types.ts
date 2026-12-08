export type KnowledgeModuleId =
  | 'facs-knowledge'
  | 'anatomy'
  | 'observation'
  | 'performance'
  | 'expression'
  | 'provenance'
  | 'contracts'
  | 'runtime-reference'
  | 'f02-reference'
  | 'director-hooks';
export interface RuntimeBundleSourcePack {
  readonly id: string;
  readonly manifestPath: string;
  readonly manifestSha256: string;
  readonly checksumsPath: string;
  readonly sourcePackSha256: string;
}
export interface RuntimeBundleBuildInfo {
  readonly generatedAt: string;
  readonly generator: string;
}
export interface RuntimeBundleModule {
  readonly id: KnowledgeModuleId;
  readonly required: boolean;
  readonly files: readonly string[];
}
export interface RuntimeBundleSchemaRef {
  readonly id: string;
  readonly path: string;
}
export interface RuntimeBundleIntegrityEntry {
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
}
export interface RuntimeBundleManifest {
  readonly bundleType: string;
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly contentVersion: string;
  readonly sourcePack: RuntimeBundleSourcePack;
  readonly build: RuntimeBundleBuildInfo;
  readonly modules: readonly RuntimeBundleModule[];
  readonly schemas: readonly RuntimeBundleSchemaRef[];
  readonly integrity: readonly RuntimeBundleIntegrityEntry[];
}
export interface TrustedSourcePack {
  readonly id: string;
  readonly manifestSha256: string;
  readonly sourcePackSha256: string;
}
