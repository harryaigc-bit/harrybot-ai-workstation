/**
 * Project AI Settings Service
 *
 * Runtime resolution service for ProjectAISettings.
 * Provides logical resolution of model profile references against
 * the M02 AIProviderProfile / AIModelProfile / CredentialReference
 * repositories in AppRegistry.
 *
 * M03 scope:
 * - get(projectId) — read AI settings with resolved status
 * - update(projectId, patch) — partial update of AI settings
 * - clearModel(projectId, category) — clear a specific model profile ref
 * - validateModelReferences(projectId) — check all model refs are valid
 * - resolveProjectDefaults(projectId) — resolve default model profiles
 *
 * Dynamic resolution states:
 * - RESOLVED: model profile exists, provider enabled, credential configured
 * - MISSING: model profile UUID not found in AppRegistry
 * - DISABLED: model profile exists but is disabled
 * - PROVIDER_UNAVAILABLE: provider not found, disabled, or no verified credential
 * - NOT_CONFIGURED: no model profile set for this category
 *
 * Key rules:
 * - missing/disabled/provider unavailable does NOT block Project Open
 * - No auto model switching
 * - No fallback
 * - AUTO_RESERVED does not execute
 * - Does not implement M09 ProviderRegistry
 * - Does not read credential secrets
 * - Project A/B default models are isolated
 */

import type Database from 'better-sqlite3';
import {
  AIProviderProfileRepository,
  AIModelProfileRepository,
  CredentialReferenceRepository,
} from '@hairuibo/database';

import {
  ProjectAISettingsRepository,
  type ProjectAISettings,
  type UpdateProjectAISettingsInput,
} from './project-ai-settings-repository';

// ---- Dynamic Resolution States ----

/** Resolution state for a model profile reference */
export type ModelResolutionState =
  'RESOLVED' | 'MISSING' | 'DISABLED' | 'PROVIDER_UNAVAILABLE' | 'NOT_CONFIGURED';

/** Resolved model profile info */
export interface ResolvedModelProfile {
  /** The model profile category (text, image, video, vision, audio) */
  readonly category: ModelCategory;
  /** The model profile UUID (null if NOT_CONFIGURED) */
  readonly modelProfileId: string | null;
  /** Resolution state */
  readonly state: ModelResolutionState;
  /** Model profile display name (if RESOLVED or DISABLED) */
  readonly modelName?: string;
  /** Provider display name (if provider found) */
  readonly providerName?: string;
  /** Reason detail for non-RESOLVED states */
  readonly reason?: string;
}

/** Valid model categories */
export type ModelCategory = 'text' | 'image' | 'video' | 'vision' | 'audio';

/** All model categories */
export const MODEL_CATEGORIES: readonly ModelCategory[] = [
  'text',
  'image',
  'video',
  'vision',
  'audio',
] as const;

/** Mapping from category to ProjectAISettings field */
const CATEGORY_TO_FIELD: Record<
  ModelCategory,
  keyof Pick<
    ProjectAISettings,
    | 'defaultTextModelProfileId'
    | 'defaultImageModelProfileId'
    | 'defaultVideoModelProfileId'
    | 'defaultVisionModelProfileId'
    | 'defaultAudioModelProfileId'
  >
> = {
  text: 'defaultTextModelProfileId',
  image: 'defaultImageModelProfileId',
  video: 'defaultVideoModelProfileId',
  vision: 'defaultVisionModelProfileId',
  audio: 'defaultAudioModelProfileId',
};

/** Full AI settings with resolution states */
export interface ProjectAISettingsWithResolution {
  /** Raw AI settings from project.db */
  readonly settings: ProjectAISettings;
  /** Resolved model profiles per category */
  readonly resolvedModels: ReadonlyArray<ResolvedModelProfile>;
  /** Whether all configured models are RESOLVED */
  readonly allResolved: boolean;
  /** Categories that need attention (non-RESOLVED and not NOT_CONFIGURED) */
  readonly attentionCategories: ReadonlyArray<ModelCategory>;
}

/** Result of validateModelReferences */
export interface ValidationResult {
  /** Whether all configured references are valid */
  readonly valid: boolean;
  /** Details per category */
  readonly details: ReadonlyArray<ResolvedModelProfile>;
  /** Categories with issues */
  readonly invalidCategories: ReadonlyArray<ModelCategory>;
}

// ---- Project AI Settings Service ----

/**
 * Project AI Settings Service
 *
 * Provides runtime resolution of model profile references
 * against the AppRegistry AIProviderProfile/AIModelProfile/CredentialReference.
 */
export class ProjectAISettingsService {
  /**
   * Get AI settings for a project with resolved model states.
   *
   * @param projectDb - Project database connection
   * @param registryDb - AppRegistry database connection
   * @param projectId - Project UUID
   * @returns AI settings with resolution states, or null if not found
   */
  get(
    projectDb: Database.Database,
    registryDb: Database.Database,
    projectId: string,
  ): ProjectAISettingsWithResolution | null {
    const aiRepo = new ProjectAISettingsRepository(projectDb);
    const settings = aiRepo.getByProjectId(projectId);
    if (settings === null) {
      return null;
    }

    const resolvedModels = this.resolveAllModels(settings, registryDb);
    const attentionCategories = resolvedModels
      .filter((r) => r.state !== 'RESOLVED' && r.state !== 'NOT_CONFIGURED')
      .map((r) => r.category);
    const allResolved = attentionCategories.length === 0;

    return {
      settings,
      resolvedModels,
      allResolved,
      attentionCategories,
    };
  }

  /**
   * Update AI settings for a project.
   *
   * @param projectDb - Project database connection
   * @param projectId - Project UUID
   * @param patch - Partial update input
   * @returns Updated AI settings
   */
  update(
    projectDb: Database.Database,
    projectId: string,
    patch: UpdateProjectAISettingsInput,
  ): ProjectAISettings {
    const aiRepo = new ProjectAISettingsRepository(projectDb);
    return aiRepo.update(projectId, patch);
  }

  /**
   * Clear a specific model profile reference.
   *
   * @param projectDb - Project database connection
   * @param projectId - Project UUID
   * @param category - Model category to clear
   * @returns Updated AI settings
   */
  clearModel(
    projectDb: Database.Database,
    projectId: string,
    category: ModelCategory,
  ): ProjectAISettings {
    const aiRepo = new ProjectAISettingsRepository(projectDb);
    const field = CATEGORY_TO_FIELD[category];
    // Set the field to null
    const patch: UpdateProjectAISettingsInput = {
      [field]: null,
    };
    return aiRepo.update(projectId, patch);
  }

  /**
   * Validate all model profile references for a project.
   *
   * @param projectDb - Project database connection
   * @param registryDb - AppRegistry database connection
   * @param projectId - Project UUID
   * @returns Validation result with details
   */
  validateModelReferences(
    projectDb: Database.Database,
    registryDb: Database.Database,
    projectId: string,
  ): ValidationResult {
    const aiRepo = new ProjectAISettingsRepository(projectDb);
    const settings = aiRepo.getByProjectId(projectId);
    if (settings === null) {
      return {
        valid: false,
        details: [],
        invalidCategories: [],
      };
    }

    const details = this.resolveAllModels(settings, registryDb);
    const invalidCategories = details
      .filter((r) => r.state !== 'RESOLVED' && r.state !== 'NOT_CONFIGURED')
      .map((r) => r.category);

    return {
      valid: invalidCategories.length === 0,
      details,
      invalidCategories,
    };
  }

  /**
   * Resolve default model profiles for a project.
   *
   * Returns the resolved state for each model category.
   * Does NOT auto-assign or fallback — only reports current state.
   *
   * @param projectDb - Project database connection
   * @param registryDb - AppRegistry database connection
   * @param projectId - Project UUID
   * @returns Resolved model profiles per category
   */
  resolveProjectDefaults(
    projectDb: Database.Database,
    registryDb: Database.Database,
    projectId: string,
  ): ReadonlyArray<ResolvedModelProfile> {
    const aiRepo = new ProjectAISettingsRepository(projectDb);
    const settings = aiRepo.getByProjectId(projectId);
    if (settings === null) {
      // No settings → all categories are NOT_CONFIGURED
      return MODEL_CATEGORIES.map((category) => ({
        category,
        modelProfileId: null,
        state: 'NOT_CONFIGURED',
        reason: 'No AI settings found for project',
      }));
    }

    return this.resolveAllModels(settings, registryDb);
  }

  // ---- Private Helpers ----

  /**
   * Resolve all model profile references for a project's AI settings.
   */
  private resolveAllModels(
    settings: ProjectAISettings,
    registryDb: Database.Database,
  ): ResolvedModelProfile[] {
    const modelRepo = new AIModelProfileRepository(registryDb);
    const providerRepo = new AIProviderProfileRepository(registryDb);
    const credentialRepo = new CredentialReferenceRepository(registryDb);

    return MODEL_CATEGORIES.map((category) => {
      const field = CATEGORY_TO_FIELD[category];
      const modelProfileId = settings[field];

      if (modelProfileId === null) {
        return {
          category,
          modelProfileId: null,
          state: 'NOT_CONFIGURED',
          reason: `No ${category} model profile configured`,
        };
      }

      return this.resolveSingleModel(
        category,
        modelProfileId,
        modelRepo,
        providerRepo,
        credentialRepo,
      );
    });
  }

  /**
   * Resolve a single model profile reference.
   *
   * Uses actual @hairuibo/database entity field names:
   * - AIModelProfile.enabled (not isEnabled)
   * - AIModelProfile.displayName (not name)
   * - AIProviderProfile.enabled (not mode === 'active')
   * - AIProviderProfile.providerMode (CLOUD/LOCAL/PRIVATE/PARTNER/CUSTOM)
   * - AIProviderProfile.displayName (not name for display)
   * - Credential check: hasVerifiedCredential(providerId) for non-LOCAL providers
   */
  private resolveSingleModel(
    category: ModelCategory,
    modelProfileId: string,
    modelRepo: AIModelProfileRepository,
    providerRepo: AIProviderProfileRepository,
    credentialRepo: CredentialReferenceRepository,
  ): ResolvedModelProfile {
    // 1. Check model profile exists
    const modelProfile = modelRepo.findById(modelProfileId);
    if (modelProfile === null) {
      return {
        category,
        modelProfileId,
        state: 'MISSING',
        reason: `Model profile ${modelProfileId} not found in AppRegistry`,
      };
    }

    // 2. Check if model is disabled
    if (modelProfile.enabled === false) {
      return {
        category,
        modelProfileId,
        state: 'DISABLED',
        modelName: modelProfile.displayName,
        reason: `Model profile "${modelProfile.displayName}" is disabled`,
      };
    }

    // 3. Check provider availability
    const provider = providerRepo.findById(modelProfile.providerId);
    if (provider === null) {
      return {
        category,
        modelProfileId,
        state: 'PROVIDER_UNAVAILABLE',
        modelName: modelProfile.displayName,
        reason: `Provider ${modelProfile.providerId} not found in AppRegistry`,
      };
    }

    if (provider.enabled === false) {
      return {
        category,
        modelProfileId,
        state: 'PROVIDER_UNAVAILABLE',
        modelName: modelProfile.displayName,
        providerName: provider.displayName,
        reason: `Provider "${provider.displayName}" is not enabled`,
      };
    }

    // 4. Check credential existence (without reading secrets)
    //    M03: Check if provider has at least one verified credential.
    //    LOCAL providers may not need credentials — skip check for LOCAL mode.
    //    Full credential management is M09 ProviderRegistry scope.
    if (provider.providerMode !== 'LOCAL') {
      if (!credentialRepo.hasVerifiedCredential(modelProfile.providerId)) {
        return {
          category,
          modelProfileId,
          state: 'PROVIDER_UNAVAILABLE',
          modelName: modelProfile.displayName,
          providerName: provider.displayName,
          reason: `No verified credential found for provider "${provider.displayName}"`,
        };
      }
    }

    // All checks pass → RESOLVED
    return {
      category,
      modelProfileId,
      state: 'RESOLVED',
      modelName: modelProfile.displayName,
      providerName: provider.displayName,
    };
  }
}
