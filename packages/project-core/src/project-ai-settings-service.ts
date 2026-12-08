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
export type ModelResolutionState =
  'RESOLVED' | 'MISSING' | 'DISABLED' | 'PROVIDER_UNAVAILABLE' | 'NOT_CONFIGURED';
export interface ResolvedModelProfile {
  readonly category: ModelCategory;
  readonly modelProfileId: string | null;
  readonly state: ModelResolutionState;
  readonly modelName?: string;
  readonly providerName?: string;
  readonly reason?: string;
}
export type ModelCategory = 'text' | 'image' | 'video' | 'vision' | 'audio';
export const MODEL_CATEGORIES: readonly ModelCategory[] = [
  'text',
  'image',
  'video',
  'vision',
  'audio',
] as const;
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
export interface ProjectAISettingsWithResolution {
  readonly settings: ProjectAISettings;
  readonly resolvedModels: ReadonlyArray<ResolvedModelProfile>;
  readonly allResolved: boolean;
  readonly attentionCategories: ReadonlyArray<ModelCategory>;
}
export interface ValidationResult {
  readonly valid: boolean;
  readonly details: ReadonlyArray<ResolvedModelProfile>;
  readonly invalidCategories: ReadonlyArray<ModelCategory>;
}
export class ProjectAISettingsService {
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
  update(
    projectDb: Database.Database,
    projectId: string,
    patch: UpdateProjectAISettingsInput,
  ): ProjectAISettings {
    const aiRepo = new ProjectAISettingsRepository(projectDb);
    return aiRepo.update(projectId, patch);
  }
  clearModel(
    projectDb: Database.Database,
    projectId: string,
    category: ModelCategory,
  ): ProjectAISettings {
    const aiRepo = new ProjectAISettingsRepository(projectDb);
    const field = CATEGORY_TO_FIELD[category];
    const patch: UpdateProjectAISettingsInput = {
      [field]: null,
    };
    return aiRepo.update(projectId, patch);
  }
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
  resolveProjectDefaults(
    projectDb: Database.Database,
    registryDb: Database.Database,
    projectId: string,
  ): ReadonlyArray<ResolvedModelProfile> {
    const aiRepo = new ProjectAISettingsRepository(projectDb);
    const settings = aiRepo.getByProjectId(projectId);
    if (settings === null) {
      return MODEL_CATEGORIES.map((category) => ({
        category,
        modelProfileId: null,
        state: 'NOT_CONFIGURED',
        reason: 'No AI settings found for project',
      }));
    }
    return this.resolveAllModels(settings, registryDb);
  }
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
  private resolveSingleModel(
    category: ModelCategory,
    modelProfileId: string,
    modelRepo: AIModelProfileRepository,
    providerRepo: AIProviderProfileRepository,
    credentialRepo: CredentialReferenceRepository,
  ): ResolvedModelProfile {
    const modelProfile = modelRepo.findById(modelProfileId);
    if (modelProfile === null) {
      return {
        category,
        modelProfileId,
        state: 'MISSING',
        reason: `Model profile ${modelProfileId} not found in AppRegistry`,
      };
    }
    if (modelProfile.enabled === false) {
      return {
        category,
        modelProfileId,
        state: 'DISABLED',
        modelName: modelProfile.displayName,
        reason: `Model profile "${modelProfile.displayName}" is disabled`,
      };
    }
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
    return {
      category,
      modelProfileId,
      state: 'RESOLVED',
      modelName: modelProfile.displayName,
      providerName: provider.displayName,
    };
  }
}
