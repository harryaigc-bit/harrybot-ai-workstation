import type { HairuiboErrorCode } from '@hairuibo/error-codes';
import type { KnowledgeModuleId, RuntimeBundleManifest } from './runtime-bundle.types';
export type KnowledgePackLoaderState = 'NOT_LOADED' | 'VALIDATING' | 'READY' | 'DEGRADED' | 'ERROR';
export interface KnowledgePackLoadError {
  readonly code: HairuiboErrorCode;
  readonly message: string;
  readonly context?: Record<string, unknown>;
}
export interface DegradedModule {
  readonly moduleId: KnowledgeModuleId;
  readonly reason: string;
  readonly errorCode?: HairuiboErrorCode;
}
export interface ActiveBundleInfo {
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly contentVersion: string;
  readonly sourcePackId: string;
  readonly loadedAt: string;
  readonly loadDurationMs: number;
}
export interface LoadAttemptInfo {
  readonly ok: boolean;
  readonly at: string;
  readonly error?: KnowledgePackLoadError;
}
export interface KnowledgePackLoaderStatus {
  readonly state: KnowledgePackLoaderState;
  readonly active: ActiveBundleInfo | null;
  readonly degradedModules: readonly DegradedModule[];
  readonly lastAttempt: LoadAttemptInfo | null;
  readonly servingLastKnownGood: boolean;
}
export type LoadedModuleFiles = Readonly<Record<string, unknown>>;
export interface LoadedKnowledgePack {
  readonly manifest: RuntimeBundleManifest;
  readonly modules: Readonly<Partial<Record<KnowledgeModuleId, LoadedModuleFiles>>>;
  readonly degradedModules: readonly DegradedModule[];
}
export type KnowledgePackLoadResult =
  | {
      readonly ok: true;
      readonly state: 'READY' | 'DEGRADED';
      readonly degradedModules: readonly DegradedModule[];
    }
  | {
      readonly ok: false;
      readonly state: KnowledgePackLoaderState;
      readonly error: KnowledgePackLoadError;
      readonly servingLastKnownGood: boolean;
    };
export type KnowledgePackValidationReport =
  | {
      readonly ok: true;
      readonly degradedModules: readonly DegradedModule[];
      readonly contentVersion: string;
    }
  | { readonly ok: false; readonly error: KnowledgePackLoadError };
