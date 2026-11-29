/**
 * Knowledge Pack Loader — status / result types.
 */

import type { HairuiboErrorCode } from '@hairuibo/error-codes';
import type { KnowledgeModuleId, RuntimeBundleManifest } from './runtime-bundle.types';

/** Loader lifecycle state. */
export type KnowledgePackLoaderState = 'NOT_LOADED' | 'VALIDATING' | 'READY' | 'DEGRADED' | 'ERROR';

/** Serializable error descriptor (never contains absolute paths). */
export interface KnowledgePackLoadError {
  readonly code: HairuiboErrorCode;
  readonly message: string;
  readonly context?: Record<string, unknown>;
}

/** A module that was skipped (optional only) and why. */
export interface DegradedModule {
  readonly moduleId: KnowledgeModuleId;
  readonly reason: string;
  readonly errorCode?: HairuiboErrorCode;
}

/** Versions of the active bundle. */
export interface ActiveBundleInfo {
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly contentVersion: string;
  readonly sourcePackId: string;
  readonly loadedAt: string;
  readonly loadDurationMs: number;
}

/** Outcome of the most recent load attempt. */
export interface LoadAttemptInfo {
  readonly ok: boolean;
  readonly at: string;
  readonly error?: KnowledgePackLoadError;
}

/** Snapshot returned by getStatus(). */
export interface KnowledgePackLoaderStatus {
  readonly state: KnowledgePackLoaderState;
  readonly active: ActiveBundleInfo | null;
  readonly degradedModules: readonly DegradedModule[];
  readonly lastAttempt: LoadAttemptInfo | null;
  /** True when a failed attempt left a previously validated bundle active. */
  readonly servingLastKnownGood: boolean;
}

/** Parsed, validated, frozen content of one module: relative path → JSON. */
export type LoadedModuleFiles = Readonly<Record<string, unknown>>;

/**
 * Committed, immutable knowledge pack. Reserved for the future
 * FACSKnowledgeRepository (IMPLEMENT-B); no query API is provided here.
 */
export interface LoadedKnowledgePack {
  readonly manifest: RuntimeBundleManifest;
  readonly modules: Readonly<Partial<Record<KnowledgeModuleId, LoadedModuleFiles>>>;
  readonly degradedModules: readonly DegradedModule[];
}

/** Result of load() / reload(). */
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

/** Result of validate() (never commits). */
export type KnowledgePackValidationReport =
  | {
      readonly ok: true;
      readonly degradedModules: readonly DegradedModule[];
      readonly contentVersion: string;
    }
  | { readonly ok: false; readonly error: KnowledgePackLoadError };
