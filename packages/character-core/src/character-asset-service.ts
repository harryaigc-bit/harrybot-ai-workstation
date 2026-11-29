/**
 * Character Asset Service (M05-09, M05-10)
 *
 * Integrates Character Engine with M04 AssetReferenceService.
 * Manages asset bindings for Character States using the 15 CHARACTER_ASSET_ROLES.
 * Provides Portrait/Face/Voice resolvers.
 *
 * Key concepts:
 * - domainType = 'CHARACTER'
 * - targetType = 'CHARACTER_STATE'
 * - role = one of CHARACTER_ASSET_ROLES
 * - M04 AssetReferenceService handles the actual reference CRUD
 */

import type Database from 'better-sqlite3';
import { HairuiboError, CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import type { AssetReferenceInfo } from '@hairuibo/asset-core';
import type { ResolvedCharacterAsset } from './types';
import { CharacterStateRepository } from './character-state-repository';
import { assertDefined } from '@hairuibo/shared-types';

// ---- Character Asset Roles (M05-09 Invariant) ----

/**
 * 15 asset roles for Character State asset binding.
 * Each role describes the visual/audio purpose of the bound asset.
 */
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

/** All valid role values for validation */
export const CHARACTER_ASSET_ROLE_VALUES: readonly string[] = Object.values(CHARACTER_ASSET_ROLES);

/**
 * M14 C-1: the two slots of the approved 角色资产 page that the sealed 15 roles do not name (侧面,
 * 视频参考). They are accepted beside the 15; the 15 themselves are unchanged.
 */
export const CHARACTER_ASSET_EXTENDED_ROLES = ['SIDE_VIEW', 'VIDEO_REFERENCE', 'VOICEPRINT'] as const;

/** Every role a state asset may be bound with (the sealed 15 plus the M14 additions). */
export const CHARACTER_ASSET_BINDABLE_ROLE_VALUES: readonly string[] = [
  ...CHARACTER_ASSET_ROLE_VALUES,
  ...CHARACTER_ASSET_EXTENDED_ROLES,
];

/** Portrait-type roles (visual representation of character) */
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

/** Voice-type roles (audio representation of character) */
export const VOICE_ROLES: readonly CharacterAssetRole[] = [
  CHARACTER_ASSET_ROLES.VOICE_SAMPLE,
  CHARACTER_ASSET_ROLES.SPEECH_SAMPLE,
  CHARACTER_ASSET_ROLES.EMOTION_SAMPLE,
] as const;

// ---- Domain/Target type constants ----

export const CHARACTER_DOMAIN_TYPE = 'CHARACTER' as const;
export const CHARACTER_STATE_TARGET_TYPE = 'CHARACTER_STATE' as const;

// ---- Character Asset Service ----

/**
 * Service for managing asset bindings on Character States.
 *
 * This service wraps the M04 AssetReferenceService, providing
 * Character-specific convenience methods and validation.
 *
 * The actual AssetReferenceService is injected via constructor
 * to avoid tight coupling with asset-core package at the DB level.
 */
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

  // ---- Bind / Unbind ----

  /**
   * Bind an asset to a character state with a specific role.
   * Validates that the state exists and the role is valid.
   */
  bindAssetToState(
    projectId: string,
    assetId: string,
    stateId: string,
    role: string,
    context?: Record<string, unknown>,
  ): AssetReferenceInfo {
    // Validate role
    if (!CHARACTER_ASSET_BINDABLE_ROLE_VALUES.includes(role)) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_ASSET_BIND_FAILED,
        `Invalid character asset role: ${role}. Must be one of: ${CHARACTER_ASSET_BINDABLE_ROLE_VALUES.join(', ')}`,
      );
    }

    // Validate state exists and belongs to project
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

  /**
   * Unbind an asset reference from a character state.
   */
  unbindAssetFromState(projectId: string, referenceId: string): boolean {
    return this.assetReferenceService.detach(projectId, referenceId);
  }

  // ---- Query ----

  /**
   * List all asset references for a specific character state.
   */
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

  /**
   * List all asset references for all states of a character.
   */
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

  // ---- Portrait / Face / Voice Resolvers (M05-10) ----

  /**
   * Resolve the best portrait asset for a character state.
   * Priority: FACE_CLOSEUP > PORTRAIT > HALF_BODY > FULL_BODY
   */
  resolvePortrait(projectId: string, stateId: string): ResolvedCharacterAsset | null {
    const priorityRoles: CharacterAssetRole[] = [
      CHARACTER_ASSET_ROLES.FACE_CLOSEUP,
      CHARACTER_ASSET_ROLES.PORTRAIT,
      CHARACTER_ASSET_ROLES.HALF_BODY,
      CHARACTER_ASSET_ROLES.FULL_BODY,
    ];

    return this.resolveByPriority(projectId, stateId, priorityRoles);
  }

  /**
   * Resolve the face closeup asset for a character state.
   * Returns the first FACE_CLOSEUP reference, or null.
   */
  resolveFaceCloseup(projectId: string, stateId: string): ResolvedCharacterAsset | null {
    return this.resolveByPriority(projectId, stateId, [CHARACTER_ASSET_ROLES.FACE_CLOSEUP]);
  }

  /**
   * Resolve the voice asset for a character state.
   * Priority: VOICE_SAMPLE > SPEECH_SAMPLE > EMOTION_SAMPLE
   */
  resolveVoice(projectId: string, stateId: string): ResolvedCharacterAsset | null {
    const priorityRoles: CharacterAssetRole[] = [
      CHARACTER_ASSET_ROLES.VOICE_SAMPLE,
      CHARACTER_ASSET_ROLES.SPEECH_SAMPLE,
      CHARACTER_ASSET_ROLES.EMOTION_SAMPLE,
    ];

    return this.resolveByPriority(projectId, stateId, priorityRoles);
  }

  /**
   * Resolve a full-body visual asset for a character state.
   * Priority: FULL_BODY > HALF_BODY > PORTRAIT
   */
  resolveFullBody(projectId: string, stateId: string): ResolvedCharacterAsset | null {
    const priorityRoles: CharacterAssetRole[] = [
      CHARACTER_ASSET_ROLES.FULL_BODY,
      CHARACTER_ASSET_ROLES.HALF_BODY,
      CHARACTER_ASSET_ROLES.PORTRAIT,
    ];

    return this.resolveByPriority(projectId, stateId, priorityRoles);
  }

  // ---- Internal Helpers ----

  /**
   * Resolve the first available asset reference from a priority-ordered list of roles.
   */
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
