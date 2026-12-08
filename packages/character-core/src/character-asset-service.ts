import type Database from 'better-sqlite3';
import { HairuiboError, CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import type { AssetReferenceInfo } from '@hairuibo/asset-core';
import type { ResolvedCharacterAsset } from './types';
import { CharacterStateRepository } from './character-state-repository';
import { assertDefined } from '@hairuibo/shared-types';
export const CHARACTER_ASSET_ROLES = {
  FACE_CLOSEUP: 'FACE_CLOSEUP',
  PORTRAIT: 'PORTRAIT',
  HALF_BODY: 'HALF_BODY',
  FULL_BODY: 'FULL_BODY',
  BACK_VIEW: 'BACK_VIEW',
  OUTFIT_DETAIL: 'OUTFIT_DETAIL',
  EXPRESSION_SHEET: 'EXPRESSION_SHEET',
  TURNAROUND: 'TURNAROUND',
  ACCESSORY: 'ACCESSORY',
  PROP: 'PROP',
  BACKGROUND: 'BACKGROUND',
  VOICE_SAMPLE: 'VOICE_SAMPLE',
  SPEECH_SAMPLE: 'SPEECH_SAMPLE',
  EMOTION_SAMPLE: 'EMOTION_SAMPLE',
  OTHER: 'OTHER',
} as const;
export type CharacterAssetRole = (typeof CHARACTER_ASSET_ROLES)[keyof typeof CHARACTER_ASSET_ROLES];
export const CHARACTER_ASSET_ROLE_VALUES: readonly string[] = Object.values(CHARACTER_ASSET_ROLES);
export const CHARACTER_ASSET_EXTENDED_ROLES = ['SIDE_VIEW', 'VIDEO_REFERENCE', 'VOICEPRINT'] as const;
export const CHARACTER_ASSET_BINDABLE_ROLE_VALUES: readonly string[] = [
  ...CHARACTER_ASSET_ROLE_VALUES,
  ...CHARACTER_ASSET_EXTENDED_ROLES,
];
export const PORTRAIT_ROLES: readonly CharacterAssetRole[] = [
  CHARACTER_ASSET_ROLES.FACE_CLOSEUP,
  CHARACTER_ASSET_ROLES.PORTRAIT,
  CHARACTER_ASSET_ROLES.HALF_BODY,
  CHARACTER_ASSET_ROLES.FULL_BODY,
  CHARACTER_ASSET_ROLES.BACK_VIEW,
  CHARACTER_ASSET_ROLES.OUTFIT_DETAIL,
  CHARACTER_ASSET_ROLES.EXPRESSION_SHEET,
  CHARACTER_ASSET_ROLES.TURNAROUND,
] as const;
export const VOICE_ROLES: readonly CharacterAssetRole[] = [
  CHARACTER_ASSET_ROLES.VOICE_SAMPLE,
  CHARACTER_ASSET_ROLES.SPEECH_SAMPLE,
  CHARACTER_ASSET_ROLES.EMOTION_SAMPLE,
] as const;
export const CHARACTER_DOMAIN_TYPE = 'CHARACTER' as const;
export const CHARACTER_STATE_TARGET_TYPE = 'CHARACTER_STATE' as const;
export class CharacterAssetService {
  private readonly stateRepo: CharacterStateRepository;
  private readonly assetReferenceService: {
    list: (
      projectId: string,
      assetId?: string,
      targetType?: string,
      targetId?: string,
      role?: string,
    ) => { references: AssetReferenceInfo[]; total: number };
    attach: (
      projectId: string,
      assetId: string,
      domainType: string,
      targetType: string,
      targetId: string,
      role: string,
      context?: Record<string, unknown>,
    ) => AssetReferenceInfo;
    detach: (projectId: string, referenceId: string) => boolean;
  };
  constructor(
    db: Database.Database,
    assetReferenceService: {
      list: (
        projectId: string,
        assetId?: string,
        targetType?: string,
        targetId?: string,
        role?: string,
      ) => { references: AssetReferenceInfo[]; total: number };
      attach: (
        projectId: string,
        assetId: string,
        domainType: string,
        targetType: string,
        targetId: string,
        role: string,
        context?: Record<string, unknown>,
      ) => AssetReferenceInfo;
      detach: (projectId: string, referenceId: string) => boolean;
    },
  ) {
    this.stateRepo = new CharacterStateRepository(db);
    this.assetReferenceService = assetReferenceService;
  }
  bindAssetToState(
    projectId: string,
    assetId: string,
    stateId: string,
    role: string,
    context?: Record<string, unknown>,
  ): AssetReferenceInfo {
    if (!CHARACTER_ASSET_BINDABLE_ROLE_VALUES.includes(role)) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_ASSET_BIND_FAILED,
        `Invalid character asset role: ${role}. Must be one of: ${CHARACTER_ASSET_BINDABLE_ROLE_VALUES.join(', ')}`,
      );
    }
    const state = this.stateRepo.findById(stateId);
    if (!state || state.projectId !== projectId) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_NOT_FOUND,
        `Character state not found: ${stateId} in project ${projectId}`,
      );
    }
    return this.assetReferenceService.attach(
      projectId,
      assetId,
      CHARACTER_DOMAIN_TYPE,
      CHARACTER_STATE_TARGET_TYPE,
      stateId,
      role,
      context,
    );
  }
  unbindAssetFromState(projectId: string, referenceId: string): boolean {
    return this.assetReferenceService.detach(projectId, referenceId);
  }
  listStateReferences(
    projectId: string,
    stateId: string,
    role?: string,
  ): { references: AssetReferenceInfo[]; total: number } {
    return this.assetReferenceService.list(
      projectId,
      undefined,
      CHARACTER_STATE_TARGET_TYPE,
      stateId,
      role,
    );
  }
  listCharacterReferences(
    projectId: string,
    characterId: string,
    role?: string,
  ): { references: AssetReferenceInfo[]; total: number } {
    const states = this.stateRepo.findByCharacterId(characterId);
    const allRefs: AssetReferenceInfo[] = [];
    for (const state of states) {
      const result = this.assetReferenceService.list(
        projectId,
        undefined,
        CHARACTER_STATE_TARGET_TYPE,
        state.id,
        role,
      );
      allRefs.push(...result.references);
    }
    return { references: allRefs, total: allRefs.length };
  }
  resolvePortrait(projectId: string, stateId: string): ResolvedCharacterAsset | null {
    const priorityRoles: CharacterAssetRole[] = [
      CHARACTER_ASSET_ROLES.FACE_CLOSEUP,
      CHARACTER_ASSET_ROLES.PORTRAIT,
      CHARACTER_ASSET_ROLES.HALF_BODY,
      CHARACTER_ASSET_ROLES.FULL_BODY,
    ];
    return this.resolveByPriority(projectId, stateId, priorityRoles);
  }
  resolveFaceCloseup(projectId: string, stateId: string): ResolvedCharacterAsset | null {
    return this.resolveByPriority(projectId, stateId, [CHARACTER_ASSET_ROLES.FACE_CLOSEUP]);
  }
  resolveVoice(projectId: string, stateId: string): ResolvedCharacterAsset | null {
    const priorityRoles: CharacterAssetRole[] = [
      CHARACTER_ASSET_ROLES.VOICE_SAMPLE,
      CHARACTER_ASSET_ROLES.SPEECH_SAMPLE,
      CHARACTER_ASSET_ROLES.EMOTION_SAMPLE,
    ];
    return this.resolveByPriority(projectId, stateId, priorityRoles);
  }
  resolveFullBody(projectId: string, stateId: string): ResolvedCharacterAsset | null {
    const priorityRoles: CharacterAssetRole[] = [
      CHARACTER_ASSET_ROLES.FULL_BODY,
      CHARACTER_ASSET_ROLES.HALF_BODY,
      CHARACTER_ASSET_ROLES.PORTRAIT,
    ];
    return this.resolveByPriority(projectId, stateId, priorityRoles);
  }
  private resolveByPriority(
    projectId: string,
    stateId: string,
    priorityRoles: readonly CharacterAssetRole[],
  ): ResolvedCharacterAsset | null {
    for (const role of priorityRoles) {
      const result = this.assetReferenceService.list(
        projectId,
        undefined,
        CHARACTER_STATE_TARGET_TYPE,
        stateId,
        role,
      );
      if (result.references.length > 0) {
        const ref = assertDefined(
          result.references[0],
          'Expected defined value (result.references[0]) in character-asset-service.ts',
        );
        return {
          assetId: ref.assetId,
          referenceId: ref.referenceId,
          role: ref.role,
          stateId,
        };
      }
    }
    return null;
  }
}
