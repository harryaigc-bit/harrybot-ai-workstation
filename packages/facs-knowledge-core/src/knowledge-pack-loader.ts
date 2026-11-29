/**
 * KnowledgePackLoader (ARCH-v001 §04, IMPLEMENT-A).
 *
 * Main-process only. Reads a Runtime Integration Bundle through a
 * PackFileSource, validates it completely in a staging context, and commits
 * the result in one assignment. A failed attempt never touches the committed
 * state: a previously validated bundle (Last Known Good) stays active; with
 * no previous bundle the loader reports ERROR and serves nothing.
 *
 * It never falls back to research files, third-party sources, the network or
 * any file not declared in the runtime manifest.
 */

import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import { deepFreeze, parseJsonBytes } from './bundle.utils';
import {
  RUNTIME_BUNDLE_MANIFEST_FILE,
  TRUSTED_SEALED_SOURCE_PACKS,
} from './facs-knowledge.constants';
import { JsonSchemaValidator } from './json-schema-validator';
import type {
  DegradedModule,
  KnowledgePackLoadError,
  KnowledgePackLoaderState,
  KnowledgePackLoaderStatus,
  KnowledgePackLoadResult,
  KnowledgePackValidationReport,
  LoadAttemptInfo,
  LoadedKnowledgePack,
} from './loader.types';
import { MODULE_DEFINITIONS } from './module-definitions';
import { validateModule } from './module-validator';
import type { PackFileSource } from './pack-file-source';
import type {
  KnowledgeModuleId,
  RuntimeBundleManifest,
  TrustedSourcePack,
} from './runtime-bundle.types';
import { checkModuleDeclarations, validateRuntimeManifest } from './runtime-manifest-validator';
import { verifySourceIdentity } from './source-identity';

export interface KnowledgePackLoaderOptions {
  /** Pinned sealed packs. Defaults to TRUSTED_SEALED_SOURCE_PACKS (tests may inject fixtures). */
  readonly trustedSourcePacks?: readonly TrustedSourcePack[];
  /** Clock (tests). */
  readonly now?: () => Date;
}

interface CommittedBundle {
  readonly pack: LoadedKnowledgePack;
  readonly loadedAt: string;
  readonly loadDurationMs: number;
}

function toLoadError(error: unknown): KnowledgePackLoadError {
  if (error instanceof HairuiboError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.context ? { context: error.context } : {}),
    };
  }
  return {
    code: FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_MANIFEST_INVALID,
    message: 'Unexpected validation failure',
  };
}

export class KnowledgePackLoader {
  private readonly trustedSourcePacks: readonly TrustedSourcePack[];
  private readonly now: () => Date;
  private committed: CommittedBundle | null = null;
  private validating = false;
  private lastAttempt: LoadAttemptInfo | null = null;

  constructor(options: KnowledgePackLoaderOptions = {}) {
    this.trustedSourcePacks = options.trustedSourcePacks ?? TRUSTED_SEALED_SOURCE_PACKS;
    this.now = options.now ?? ((): Date => new Date());
  }

  /** Validate and atomically commit a bundle. Never throws. */
  load(source: PackFileSource): KnowledgePackLoadResult {
    const started = Date.now();
    this.validating = true;
    try {
      const staged = this.stage(source);
      const at = this.now().toISOString();
      this.committed = { pack: staged, loadedAt: at, loadDurationMs: Date.now() - started };
      this.lastAttempt = { ok: true, at };
      const state = staged.degradedModules.length > 0 ? 'DEGRADED' : 'READY';
      return { ok: true, state, degradedModules: staged.degradedModules };
    } catch (error) {
      const loadError = toLoadError(error);
      this.validating = false;
      this.lastAttempt = { ok: false, at: this.now().toISOString(), error: loadError };
      return {
        ok: false,
        state: this.currentState(),
        error: loadError,
        servingLastKnownGood: this.committed !== null,
      };
    } finally {
      this.validating = false;
    }
  }

  /** Load a (possibly new) bundle; on failure the current bundle stays active. */
  reload(source: PackFileSource): KnowledgePackLoadResult {
    return this.load(source);
  }

  /** Full validation without committing anything. Never throws. */
  validate(source: PackFileSource): KnowledgePackValidationReport {
    try {
      const staged = this.stage(source);
      return {
        ok: true,
        degradedModules: staged.degradedModules,
        contentVersion: staged.manifest.contentVersion,
      };
    } catch (error) {
      return { ok: false, error: toLoadError(error) };
    }
  }

  /** Runtime manifest of the active bundle, or null. */
  getManifest(): RuntimeBundleManifest | null {
    return this.committed?.pack.manifest ?? null;
  }

  /** Committed pack for the future repository layer (IMPLEMENT-B), or null. */
  getLoadedPack(): LoadedKnowledgePack | null {
    return this.committed?.pack ?? null;
  }

  getStatus(): KnowledgePackLoaderStatus {
    const committed = this.committed;
    const manifest = committed?.pack.manifest;
    return {
      state: this.currentState(),
      active:
        committed && manifest
          ? {
              formatVersion: manifest.formatVersion,
              schemaVersion: manifest.schemaVersion,
              contentVersion: manifest.contentVersion,
              sourcePackId: manifest.sourcePack.id,
              loadedAt: committed.loadedAt,
              loadDurationMs: committed.loadDurationMs,
            }
          : null,
      degradedModules: committed?.pack.degradedModules ?? [],
      lastAttempt: this.lastAttempt,
      servingLastKnownGood: committed !== null && this.lastAttempt !== null && !this.lastAttempt.ok,
    };
  }

  private currentState(): KnowledgePackLoaderState {
    if (this.validating && !this.committed) return 'VALIDATING';
    if (this.committed)
      return this.committed.pack.degradedModules.length > 0 ? 'DEGRADED' : 'READY';
    return this.lastAttempt && !this.lastAttempt.ok ? 'ERROR' : 'NOT_LOADED';
  }

  /** Build a complete staged pack or throw. Touches no instance state. */
  private stage(source: PackFileSource): LoadedKnowledgePack {
    if (!source.exists(RUNTIME_BUNDLE_MANIFEST_FILE)) {
      throw new HairuiboError(
        FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_NOT_FOUND,
        'Runtime bundle manifest not found',
      );
    }
    const manifestValue = parseJsonBytes(
      source.readBytes(RUNTIME_BUNDLE_MANIFEST_FILE),
      RUNTIME_BUNDLE_MANIFEST_FILE,
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_MANIFEST_INVALID,
    );
    const manifest = validateRuntimeManifest(manifestValue);
    const undeclaredOptional = checkModuleDeclarations(manifest);
    const sealedHashes = verifySourceIdentity(manifest, source, this.trustedSourcePacks);

    const degraded: DegradedModule[] = undeclaredOptional.map((id) => ({
      moduleId: id as KnowledgeModuleId,
      reason: 'optional module not present in bundle',
    }));
    const modules: Partial<Record<KnowledgeModuleId, Readonly<Record<string, unknown>>>> = {};
    const schemas = new JsonSchemaValidator();
    const context = { manifest, source, sealedHashes, schemas };
    const declaredIds = new Set(manifest.modules.map((module) => module.id));

    // Contracts first: other modules validate their items against them.
    const ordered = [...MODULE_DEFINITIONS].sort(
      (left, right) => Number(right.id === 'contracts') - Number(left.id === 'contracts'),
    );
    for (const definition of ordered) {
      if (!declaredIds.has(definition.id)) continue;
      try {
        modules[definition.id] = Object.freeze(validateModule(definition, context));
      } catch (error) {
        if (definition.required) throw error;
        const code = error instanceof HairuiboError ? error.code : undefined;
        degraded.push({
          moduleId: definition.id,
          reason: 'optional module failed validation',
          ...(code ? { errorCode: code } : {}),
        });
      }
    }
    return deepFreeze({ manifest: manifest, modules, degradedModules: degraded });
  }
}
