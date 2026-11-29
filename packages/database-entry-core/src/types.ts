/**
 * Global Database Entry Entity Types (M08-A02)
 *
 * Domain types for the Global Database Entry Engine.
 * These types represent the core entities stored in database.db (GLOBAL scope).
 *
 * database-entry-core is the sole business entry point for:
 * - DatabaseEntry CRUD and catalog
 * - DatabaseEntryTag management
 * - FACS Unit and FACS Extension
 * - Expression (facial expression composition)
 * - Action and ActionSequence
 * - DialogueCase and DialogueTurn
 * - GlobalSceneTemplate
 * - Category/Tag search
 * - Version/Source/Compare
 * - ExternalAssetLink binding (via asset-core)
 */

import type {
  DatabaseEntry,
  DatabaseEntrySourceIdentity,
  DatabaseEntryVersion,
  WorkScopeRef,
  BindingStatus,
  DatabaseEntryBinding,
  DatabaseEntryBindingSnapshot,
} from '@hairuibo/shared-types';

// Re-export shared types for consumers
export type {
  DatabaseEntry,
  DatabaseEntryTag,
  FACSUnit,
  FACSExtension,
  Expression,
  Action,
  ActionSequence,
  DialogueCase,
  DialogueTurn,
  GlobalSceneTemplate,
  // M08-A25: Template sub-table types
  TemplateSpatialAnchor,
  TemplateBlockingPreset,
  TemplateParticipantSlot,
  TemplateActorMark,
  TemplateMovementPath,
  TemplateActionAxis,
  TemplateCameraSetup,
  TemplateInteractionPoint,
  TemplateImpactPoint,
  SceneTemplateSummary,
  SceneTemplateDetail,
  DatabaseEntrySourceIdentity,
  DatabaseEntryUpdateState,
  DatabaseEntryVersion,
  // M08-A13: Action Core types
  ActionMode,
  ActionBodyPart,
  ActionAssetRole,
  ActionAssetReference,
  // M08-A14: Action Sequence Domain types
  ActionTimelineUnit,
  ActionParticipantRole,
  ActionPhaseType,
  ActionParticipantSlot,
  ActionParticipantTrack,
  ActionPhase,
  ActionTrackPhase,
  ActionPhaseAssetRange,
  TwoParticipantSequenceDTO,
  SequenceTimelineDTO,
  // M08-A15: Action Interaction types
  ActionInteractionType,
  ActionInteractionPoint,
  ACTION_INTERACTION_TYPES,
  // M08-A16: Dialogue Case/Turn types
  DialogueSourceType,
  DIALOGUE_SOURCE_TYPES,
  DialogueParticipantSlot,
  DialogueTimelineDTO,
  // M08-A26: Scene Template Copy types
  SceneTemplateCopyProvenance,
  SceneTemplateCopyIdMap,
  SceneTemplateCopyResult,
  // M08-A27: Project Location → Global Template types
  ProjectLocationSaveProvenance,
  ProjectLocationSaveIdMap,
  ProjectLocationSaveInput,
  ProjectLocationSaveResult,
  ProjectLocationSaveSelectedAsset,
  // M08-A27 Blocker Fix: Database Entry Asset Reference
  DatabaseEntryAssetRef,
  DatabaseEntryBindingSnapshot,
} from '@hairuibo/shared-types';

// ---- DatabaseEntry Input Types ----

export interface CreateDatabaseEntryInput {
  readonly entryType?: string;
  readonly category: string;
  readonly name: string;
  readonly description?: string;
  readonly contentJson?: string;
  readonly sourceIdentity?: DatabaseEntrySourceIdentity;
  readonly sourceType?: string;
  readonly sourceVersion?: string;
  readonly sourceFingerprint?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface UpdateDatabaseEntryInput {
  readonly category?: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly contentJson?: string | null;
  readonly sourceIdentity?: DatabaseEntrySourceIdentity;
  readonly sourceType?: string | null;
  readonly sourceVersion?: string | null;
  readonly sourceFingerprint?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

export interface DatabaseEntryListFilter {
  readonly entryType?: string;
  readonly category?: string;
  readonly nameContains?: string;
  readonly isBuiltIn?: number;
  readonly includeDeleted?: boolean;
  readonly limit?: number;
  readonly offset?: number;
}

// ---- DatabaseEntryTag Input Types ----

export interface CreateDatabaseEntryTagInput {
  readonly entryId: string;
  readonly tag: string;
  readonly namespace?: string;
}

// ---- DatabaseEntryAssetRef Input Types (M08-A27 Blocker Fix) ----

export interface CreateDatabaseEntryAssetRefInput {
  readonly entryId: string;
  readonly assetEntryId: string;
  readonly relationshipType?: string;
  readonly label?: string;
}

// ---- FACS Unit Input Types ----

export interface CreateFACSUnitInput {
  readonly auNumber: string;
  readonly name: string;
  readonly description?: string;
  readonly muscleGroup?: string;
  readonly laterality?: string;
  readonly facialRegion?: string;
  readonly intensityDefinition?: string;
  readonly combinationRule?: string;
  readonly conflictIncompatibility?: string;
  readonly notes?: string;
  readonly sourceMetadata?: string;
  readonly contentJson?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface UpdateFACSUnitInput {
  readonly auNumber?: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly muscleGroup?: string | null;
  readonly laterality?: string | null;
  readonly facialRegion?: string | null;
  readonly intensityDefinition?: string | null;
  readonly combinationRule?: string | null;
  readonly conflictIncompatibility?: string | null;
  readonly notes?: string | null;
  readonly sourceMetadata?: string | null;
  readonly contentJson?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

// ---- FACS Extension Input Types ----

export interface CreateFACSExtensionInput {
  readonly baseAuNumber?: string;
  readonly name: string;
  readonly description?: string;
  readonly contentJson?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface UpdateFACSExtensionInput {
  readonly baseAuNumber?: string | null;
  readonly name?: string;
  readonly description?: string | null;
  readonly contentJson?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

// ---- FACS Extension Set Input Types (M08-A10) ----

export interface CreateFACSExtensionSetInput {
  readonly name: string;
  readonly description?: string;
  readonly isDefault?: number;
  readonly metadata?: string;
}

export interface UpdateFACSExtensionSetInput {
  readonly name?: string;
  readonly description?: string | null;
  readonly isDefault?: number;
  readonly metadata?: string | null;
}

// ---- FACS Extension Item Input Types (M08-A10) ----

export interface CreateFACSExtensionItemInput {
  readonly extensionSetId: string;
  readonly mode: 'OVERRIDE' | 'CUSTOM';
  readonly baseAuNumber?: string;
  readonly customAuNumber?: string;
  readonly name?: string;
  readonly laterality?: string;
  readonly facialRegion?: string;
  readonly intensityDefinition?: string;
  readonly muscleDescription?: string;
  readonly visibleDescription?: string;
  readonly combinationRule?: string;
  readonly conflictIncompatibility?: string;
  readonly notes?: string;
  readonly sourceMetadata?: string;
}

export interface UpdateFACSExtensionItemInput {
  readonly mode?: 'OVERRIDE' | 'CUSTOM';
  readonly baseAuNumber?: string | null;
  readonly customAuNumber?: string | null;
  readonly name?: string | null;
  readonly laterality?: string | null;
  readonly facialRegion?: string | null;
  readonly intensityDefinition?: string | null;
  readonly muscleDescription?: string | null;
  readonly visibleDescription?: string | null;
  readonly combinationRule?: string | null;
  readonly conflictIncompatibility?: string | null;
  readonly notes?: string | null;
  readonly sourceMetadata?: string | null;
}

// ---- Expression Input Types ----

export interface CreateExpressionInput {
  readonly name: string;
  readonly description?: string;
  readonly category?: string;
  readonly facsCompositionJson?: string;
  readonly contentJson?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
  // M08-A11 fields
  readonly entryId?: string;
  readonly mode?: 'STATIC' | 'DYNAMIC';
  readonly extensionSetId?: string;
  readonly facialRegion?: string;
  readonly gazeDirection?: string;
  readonly gazeIntensity?: number;
  readonly gazeNotes?: string;
  readonly blinkMode?: string;
  readonly blinkRate?: number;
  readonly blinkNotes?: string;
  readonly lipsState?: string;
  readonly lipsIntensity?: number;
  readonly lipsNotes?: string;
  readonly jawState?: string;
  readonly jawIntensity?: number;
  readonly jawNotes?: string;
  readonly emotionContext?: string;
  readonly narrativeContext?: string;
  readonly performanceDescription?: string;
  readonly promptDescription?: string;
}

export interface UpdateExpressionInput {
  readonly name?: string;
  readonly description?: string | null;
  readonly category?: string | null;
  readonly facsCompositionJson?: string | null;
  readonly contentJson?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
  // M08-A11 fields
  readonly mode?: 'STATIC' | 'DYNAMIC';
  readonly extensionSetId?: string | null;
  readonly facialRegion?: string | null;
  readonly gazeDirection?: string | null;
  readonly gazeIntensity?: number | null;
  readonly gazeNotes?: string | null;
  readonly blinkMode?: string | null;
  readonly blinkRate?: number | null;
  readonly blinkNotes?: string | null;
  readonly lipsState?: string | null;
  readonly lipsIntensity?: number | null;
  readonly lipsNotes?: string | null;
  readonly jawState?: string | null;
  readonly jawIntensity?: number | null;
  readonly jawNotes?: string | null;
  readonly emotionContext?: string | null;
  readonly narrativeContext?: string | null;
  readonly performanceDescription?: string | null;
  readonly promptDescription?: string | null;
}

// ---- Expression AU Composition Input Types (M08-A11) ----

export interface CreateExpressionAUInput {
  /** Both set: independent L/R; absent: legacy intensity/laterality mode. */
  readonly leftValue?: number;
  readonly rightValue?: number;
  readonly expressionId: string;
  readonly auNumber: string;
  readonly intensity: number;
  readonly lateralityOverride?: string;
  readonly weight?: number;
  readonly notes?: string;
}

export interface UpdateExpressionAUInput {
  /** Both set: independent L/R; absent: legacy intensity/laterality mode. */
  readonly leftValue?: number;
  readonly rightValue?: number;
  readonly intensity?: number;
  readonly lateralityOverride?: string | null;
  readonly weight?: number | null;
  readonly notes?: string | null;
}

// ---- Expression Phase Input Types (M08-A11) ----

export interface CreateExpressionPhaseInput {
  readonly expressionId: string;
  readonly phaseType: 'ONSET' | 'PEAK' | 'HOLD' | 'RECOVERY';
  readonly orderIndex: number;
  readonly duration?: number;
  readonly gazeDirectionOverride?: string;
  readonly gazeIntensityOverride?: number;
  readonly blinkModeOverride?: string;
  readonly blinkRateOverride?: number;
  readonly lipsStateOverride?: string;
  readonly lipsIntensityOverride?: number;
  readonly jawStateOverride?: string;
  readonly jawIntensityOverride?: number;
  readonly performanceNote?: string;
  readonly metadata?: string;
}

export interface UpdateExpressionPhaseInput {
  readonly duration?: number | null;
  readonly gazeDirectionOverride?: string | null;
  readonly gazeIntensityOverride?: number | null;
  readonly blinkModeOverride?: string | null;
  readonly blinkRateOverride?: number | null;
  readonly lipsStateOverride?: string | null;
  readonly lipsIntensityOverride?: number | null;
  readonly jawStateOverride?: string | null;
  readonly jawIntensityOverride?: number | null;
  readonly performanceNote?: string | null;
  readonly metadata?: string | null;
}

// ---- Expression Phase AU Input Types (M08-A11) ----

export interface CreateExpressionPhaseAUInput {
  /** Both set: independent L/R; absent: legacy intensity/laterality mode. */
  readonly leftValue?: number;
  readonly rightValue?: number;
  readonly phaseId: string;
  readonly auNumber: string;
  readonly intensity: number;
  readonly lateralityOverride?: string;
  readonly weight?: number;
  readonly notes?: string;
}

export interface UpdateExpressionPhaseAUInput {
  /** Both set: independent L/R; absent: legacy intensity/laterality mode. */
  readonly leftValue?: number;
  readonly rightValue?: number;
  readonly intensity?: number;
  readonly lateralityOverride?: string | null;
  readonly weight?: number | null;
  readonly notes?: string | null;
}

// ---- Expression Asset Reference Input Types (M08-A11) ----

export interface CreateExpressionAssetReferenceInput {
  readonly expressionId: string;
  readonly assetId: string;
  readonly role: 'FACE_REFERENCE' | 'PERFORMANCE_VIDEO' | 'OTHER';
  readonly notes?: string;
}

export interface UpdateExpressionAssetReferenceInput {
  readonly role?: string;
  readonly notes?: string | null;
}

// ---- Character Expression Reference Input Types (M08-A12) ----

export interface CreateCharacterExpressionReferenceInput {
  readonly characterId: string;
  readonly expressionId: string;
  readonly referenceRole: 'DEFAULT' | 'EMOTION' | 'PERFORMANCE' | 'SCENE_CONTEXT' | 'CUSTOM';
  readonly isDefault?: number;
  readonly priority?: number;
  readonly notes?: string;
}

export interface UpdateCharacterExpressionReferenceInput {
  readonly referenceRole?: 'DEFAULT' | 'EMOTION' | 'PERFORMANCE' | 'SCENE_CONTEXT' | 'CUSTOM';
  readonly isDefault?: number;
  readonly priority?: number;
  readonly notes?: string | null;
}

// ---- Character Expression Snapshot Input Types (M08-A12 P0) ----

export interface CreateCharacterExpressionSnapshotInput {
  readonly referenceId: string;
  readonly characterId: string;
  readonly expressionId: string;
  readonly sourceVersionId?: string;
  readonly sourceChecksum: string;
  readonly snapshotChecksum: string;
  readonly snapshotPayload: string;
}

// ---- Action Input Types ----

export interface CreateActionInput {
  readonly name: string;
  readonly description?: string;
  readonly category?: string;
  readonly bodyRegion?: string;
  readonly contentJson?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
  // M08-A13 fields
  readonly entryId?: string;
  readonly mode?: 'SINGLE' | 'SEQUENCE';
  readonly bodyParts?: readonly string[]; // Array of ActionBodyPart values
  readonly emotionContext?: string;
  readonly promptDescription?: string;
}

export interface UpdateActionInput {
  readonly name?: string;
  readonly description?: string | null;
  readonly category?: string | null;
  readonly bodyRegion?: string | null;
  readonly contentJson?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
  // M08-A13 fields
  readonly mode?: 'SINGLE' | 'SEQUENCE';
  readonly bodyParts?: readonly string[]; // Replace entire bodyParts set
  readonly emotionContext?: string | null;
  readonly promptDescription?: string | null;
}

// ---- Action Asset Reference Input Types (M08-A13) ----

export interface CreateActionAssetReferenceInput {
  readonly actionId: string;
  readonly assetId: string;
  readonly role:
    'ACTION_REFERENCE' | 'POSE_REFERENCE' | 'PERFORMANCE_VIDEO' | 'MOTION_REFERENCE' | 'OTHER';
  readonly notes?: string;
}

export interface UpdateActionAssetReferenceInput {
  readonly role?: string;
  readonly notes?: string | null;
}

// ---- ActionSequence Input Types (M08-A14) ----

export interface CreateActionSequenceInput {
  readonly actionId: string;
  readonly duration?: number; // ms, default 0
  readonly description?: string;
  readonly metadata?: string;
}

export interface UpdateActionSequenceInput {
  readonly duration?: number;
  readonly description?: string | null;
  readonly metadata?: string | null;
}

// ---- ActionParticipantSlot Input Types (M08-A14) ----

export interface CreateActionParticipantSlotInput {
  readonly sequenceId: string;
  readonly slotId: string; // Stable identity (e.g., "A", "B")
  readonly label: string;
  readonly role: string; // ActionParticipantRole (extensible)
  readonly description?: string;
  readonly orderIndex?: number;
  readonly metadata?: string;
}

export interface UpdateActionParticipantSlotInput {
  readonly label?: string;
  readonly role?: string;
  readonly description?: string | null;
  readonly orderIndex?: number;
  readonly metadata?: string | null;
}

// ---- ActionParticipantTrack Input Types (M08-A14) ----

export interface CreateActionParticipantTrackInput {
  readonly sequenceId: string;
  readonly slotId: string; // FK to participant slot's slotId
  readonly name?: string;
  readonly description?: string;
  readonly orderIndex?: number;
  readonly metadata?: string;
}

export interface UpdateActionParticipantTrackInput {
  readonly name?: string | null;
  readonly description?: string | null;
  readonly orderIndex?: number;
  readonly metadata?: string | null;
}

// ---- ActionPhase Input Types (M08-A14) ----

export interface CreateActionPhaseInput {
  readonly sequenceId: string;
  readonly name: string;
  readonly description?: string;
  readonly orderIndex: number;
  readonly startTime: number; // ms from sequence start
  readonly endTime: number; // ms from sequence start
  readonly phaseType?: string;
  readonly metadata?: string;
}

export interface UpdateActionPhaseInput {
  readonly name?: string;
  readonly description?: string | null;
  readonly orderIndex?: number;
  readonly startTime?: number;
  readonly endTime?: number;
  readonly phaseType?: string | null;
  readonly metadata?: string | null;
}

// ---- ActionTrackPhase Input Types (M08-A14) ----

export interface CreateActionTrackPhaseInput {
  readonly trackId: string;
  readonly phaseId: string;
  readonly actionDescription?: string;
  readonly pose?: string;
  readonly movement?: string;
  readonly intensity?: number;
  readonly notes?: string;
  readonly metadata?: string;
}

export interface UpdateActionTrackPhaseInput {
  readonly actionDescription?: string | null;
  readonly pose?: string | null;
  readonly movement?: string | null;
  readonly intensity?: number | null;
  readonly notes?: string | null;
  readonly metadata?: string | null;
}

// ---- ActionPhaseAssetRange Input Types (M08-A14) ----

export interface CreateActionPhaseAssetRangeInput {
  readonly phaseId: string;
  readonly assetReferenceId: string; // FK to t_action_asset_reference
  readonly sourceStartTime: number; // ms in source video
  readonly sourceEndTime: number; // ms in source video
  readonly notes?: string;
}

export interface UpdateActionPhaseAssetRangeInput {
  readonly sourceStartTime?: number;
  readonly sourceEndTime?: number;
  readonly notes?: string | null;
}

// ---- ActionInteractionPoint Input Types (M08-A15) ----

export interface CreateActionInteractionPointInput {
  readonly sequenceId: string;
  readonly sourceSlotId: string; // FK to participant slot's slotId (initiator)
  readonly targetSlotId: string; // FK to participant slot's slotId (receiver)
  readonly interactionType: string; // ActionInteractionType
  readonly time: number; // ms from sequence start
  readonly targetBodyPart?: string | null; // ActionBodyPart or null
  readonly distance?: number | null; // cm (>= 0)
  readonly facing?: string | null; // Facing direction
  readonly relativePosition?: string | null; // Relative position
  readonly notes?: string | null;
  readonly metadata?: string | null;
}

export interface UpdateActionInteractionPointInput {
  readonly interactionType?: string;
  readonly time?: number;
  readonly targetBodyPart?: string | null;
  readonly distance?: number | null;
  readonly facing?: string | null;
  readonly relativePosition?: string | null;
  readonly notes?: string | null;
  readonly metadata?: string | null;
}

// ---- DialogueCase Input Types ----

// ---- Dialogue Participant Slot Input Types (M08-A16) ----

export interface CreateDialogueParticipantSlotInput {
  readonly dialogueCaseId: string;
  readonly slotId: string;
  readonly label: string;
  readonly role: string;
  readonly description?: string;
  readonly metadata?: string;
}

export interface UpdateDialogueParticipantSlotInput {
  readonly label?: string;
  readonly role?: string;
  readonly description?: string | null;
  readonly metadata?: string | null;
}

// ---- DialogueCase Input Types (M08-A16) ----

export interface CreateDialogueCaseInput {
  readonly entryId: string;
  readonly sourceType?: string;
  readonly sceneContext?: string;
  readonly dramaticGoal?: string;
  readonly conflict?: string;
  readonly overallRhythm?: string;
  readonly emotionalArc?: string;
  readonly dialogueStrategy?: string;
  readonly performanceAnalysis?: string;
  readonly promptAnalysis?: string;
  readonly metadata?: string;
}

export interface UpdateDialogueCaseInput {
  readonly sourceType?: string | null;
  readonly sceneContext?: string | null;
  readonly dramaticGoal?: string | null;
  readonly conflict?: string | null;
  readonly overallRhythm?: string | null;
  readonly emotionalArc?: string | null;
  readonly dialogueStrategy?: string | null;
  readonly performanceAnalysis?: string | null;
  readonly promptAnalysis?: string | null;
  readonly metadata?: string | null;
}

// ---- DialogueTurn Input Types (M08-A16) ----

export interface CreateDialogueTurnInput {
  readonly dialogueCaseId: string;
  readonly index: number;
  readonly speakerSlotId: string;
  readonly text: string;
  readonly speechSpeed?: number;
  readonly pause?: number;
  readonly emphasis?: string;
  readonly tone?: string;
  readonly subtext?: string;
  readonly intention?: string;
  readonly responseToTurnId?: string;
  readonly actionRef?: string;
  readonly expressionRef?: string;
  readonly gaze?: string;
  readonly breath?: string;
  readonly performanceNote?: string;
  readonly metadata?: string;
}

export interface UpdateDialogueTurnInput {
  readonly index?: number;
  readonly speakerSlotId?: string;
  readonly text?: string;
  readonly speechSpeed?: number | null;
  readonly pause?: number | null;
  readonly emphasis?: string | null;
  readonly tone?: string | null;
  readonly subtext?: string | null;
  readonly intention?: string | null;
  readonly responseToTurnId?: string | null;
  readonly actionRef?: string | null;
  readonly expressionRef?: string | null;
  readonly gaze?: string | null;
  readonly breath?: string | null;
  readonly performanceNote?: string | null;
  readonly metadata?: string | null;
}

// ---- GlobalSceneTemplate Input Types (M08-A25 upgraded) ----

export interface CreateGlobalSceneTemplateInput {
  readonly name: string;
  readonly description?: string;
  readonly entryId?: string;
  readonly architecture?: string;
  readonly spatialStructureJson?: string;
  readonly baseEnvironmentJson?: string;
  readonly visualTraitsJson?: string;
  /** @deprecated Use architecture + spatialStructureJson instead */
  readonly locationHint?: string;
  /** @deprecated Not saved in template per M08-A25 '19 */
  readonly timeOfDay?: string;
  /** @deprecated Use spatialStructureJson instead */
  readonly sceneStructureJson?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface UpdateGlobalSceneTemplateInput {
  readonly name?: string;
  readonly description?: string | null;
  readonly entryId?: string | null;
  readonly architecture?: string | null;
  readonly spatialStructureJson?: string | null;
  readonly baseEnvironmentJson?: string | null;
  readonly visualTraitsJson?: string | null;
  /** @deprecated */
  readonly locationHint?: string | null;
  /** @deprecated */
  readonly timeOfDay?: string | null;
  /** @deprecated */
  readonly sceneStructureJson?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}
// ---- Template Spatial Anchor Input Types (M08-A25) ----

export interface CreateTemplateSpatialAnchorInput {
  readonly templateId: string;
  readonly type: string;
  readonly name: string;
  readonly positionX?: number;
  readonly positionY?: number;
  readonly positionZ?: number;
  readonly facingYaw?: number;
  readonly facingPitch?: number;
  readonly facingRoll?: number;
  readonly dimensionsWidth?: number;
  readonly dimensionsHeight?: number;
  readonly dimensionsDepth?: number;
  readonly fixed?: number;
  readonly assetRef?: string;
  readonly description?: string;
  readonly sortOrder?: number;
}

export interface UpdateTemplateSpatialAnchorInput {
  readonly type?: string;
  readonly name?: string;
  readonly positionX?: number | null;
  readonly positionY?: number | null;
  readonly positionZ?: number | null;
  readonly facingYaw?: number | null;
  readonly facingPitch?: number | null;
  readonly facingRoll?: number | null;
  readonly dimensionsWidth?: number | null;
  readonly dimensionsHeight?: number | null;
  readonly dimensionsDepth?: number | null;
  readonly fixed?: number;
  readonly assetRef?: string | null;
  readonly description?: string | null;
  readonly sortOrder?: number;
}

// ---- Template Blocking Preset Input Types (M08-A25) ----

export interface CreateTemplateBlockingPresetInput {
  readonly templateId: string;
  readonly name: string;
  readonly description?: string;
  readonly isDefault?: number;
  readonly sortOrder?: number;
}

export interface UpdateTemplateBlockingPresetInput {
  readonly name?: string;
  readonly description?: string | null;
  readonly isDefault?: number;
  readonly sortOrder?: number;
}

// ---- Template Participant Slot Input Types (M08-A25) ----

export interface CreateTemplateParticipantSlotInput {
  readonly presetId: string;
  readonly slotId: string;
  readonly label: string;
  readonly role?: string;
  readonly sortOrder?: number;
}

export interface UpdateTemplateParticipantSlotInput {
  readonly label?: string;
  readonly role?: string | null;
  readonly sortOrder?: number;
}

// ---- Template Actor Mark Input Types (M08-A25) ----

export interface CreateTemplateActorMarkInput {
  readonly presetId: string;
  readonly slotId: string;
  readonly kind: string;
  readonly positionX?: number;
  readonly positionY?: number;
  readonly positionZ?: number;
  readonly facingYaw?: number;
  readonly facingPitch?: number;
  readonly facingRoll?: number;
  readonly hold?: string;
  readonly time?: number;
  readonly notes?: string;
  readonly sortOrder?: number;
}

export interface UpdateTemplateActorMarkInput {
  readonly kind?: string;
  readonly positionX?: number | null;
  readonly positionY?: number | null;
  readonly positionZ?: number | null;
  readonly facingYaw?: number | null;
  readonly facingPitch?: number | null;
  readonly facingRoll?: number | null;
  readonly hold?: string | null;
  readonly time?: number | null;
  readonly notes?: string | null;
  readonly sortOrder?: number;
}

// ---- Template Movement Path Input Types (M08-A25) ----

export interface CreateTemplateMovementPathInput {
  readonly presetId: string;
  readonly slotId: string;
  readonly orderedPointsJson: string;
  readonly direction?: string;
  readonly startTime?: number;
  readonly endTime?: number;
  readonly speed?: number;
  readonly notes?: string;
  readonly sortOrder?: number;
}

export interface UpdateTemplateMovementPathInput {
  readonly orderedPointsJson?: string;
  readonly direction?: string | null;
  readonly startTime?: number | null;
  readonly endTime?: number | null;
  readonly speed?: number | null;
  readonly notes?: string | null;
  readonly sortOrder?: number;
}

// ---- Template Action Axis Input Types (M08-A25) ----

export interface CreateTemplateActionAxisInput {
  readonly presetId: string;
  readonly startX: number;
  readonly startY: number;
  readonly startZ?: number;
  readonly endX: number;
  readonly endY: number;
  readonly endZ?: number;
  readonly notes?: string;
  readonly sortOrder?: number;
}

export interface UpdateTemplateActionAxisInput {
  readonly startX?: number;
  readonly startY?: number;
  readonly startZ?: number | null;
  readonly endX?: number;
  readonly endY?: number;
  readonly endZ?: number | null;
  readonly notes?: string | null;
  readonly sortOrder?: number;
}

// ---- Template Camera Setup Input Types (M08-A25) ----

export interface CreateTemplateCameraSetupInput {
  readonly presetId: string;
  readonly cameraSlot: string;
  readonly positionX?: number;
  readonly positionY?: number;
  readonly positionZ?: number;
  readonly facingYaw?: number;
  readonly facingPitch?: number;
  readonly facingRoll?: number;
  readonly targetPositionJson?: string;
  readonly shotSize?: string;
  readonly lensRef?: string;
  readonly movement?: string;
  readonly notes?: string;
  readonly sortOrder?: number;
}

export interface UpdateTemplateCameraSetupInput {
  readonly cameraSlot?: string;
  readonly positionX?: number | null;
  readonly positionY?: number | null;
  readonly positionZ?: number | null;
  readonly facingYaw?: number | null;
  readonly facingPitch?: number | null;
  readonly facingRoll?: number | null;
  readonly targetPositionJson?: string | null;
  readonly shotSize?: string | null;
  readonly lensRef?: string | null;
  readonly movement?: string | null;
  readonly notes?: string | null;
  readonly sortOrder?: number;
}

// ---- Template Interaction Point Input Types (M08-A25) ----

export interface CreateTemplateInteractionPointInput {
  readonly presetId: string;
  readonly positionX?: number;
  readonly positionY?: number;
  readonly positionZ?: number;
  readonly participantSlotIdsJson: string;
  readonly type?: string;
  readonly notes?: string;
  readonly sortOrder?: number;
}

export interface UpdateTemplateInteractionPointInput {
  readonly positionX?: number | null;
  readonly positionY?: number | null;
  readonly positionZ?: number | null;
  readonly participantSlotIdsJson?: string;
  readonly type?: string | null;
  readonly notes?: string | null;
  readonly sortOrder?: number;
}

// ---- Template Impact Point Input Types (M08-A25) ----

export interface CreateTemplateImpactPointInput {
  readonly presetId: string;
  readonly positionX?: number;
  readonly positionY?: number;
  readonly positionZ?: number;
  readonly participantSlotIdsJson: string;
  readonly type?: string;
  readonly notes?: string;
  readonly sortOrder?: number;
}

export interface UpdateTemplateImpactPointInput {
  readonly positionX?: number | null;
  readonly positionY?: number | null;
  readonly positionZ?: number | null;
  readonly participantSlotIdsJson?: string;
  readonly type?: string | null;
  readonly notes?: string | null;
  readonly sortOrder?: number;
}

// ---- Search Types ----

export interface DatabaseEntrySearchQuery {
  readonly text: string;
  readonly entryType?: string;
  readonly category?: string;
  readonly tags?: readonly string[];
  readonly limit?: number;
  readonly offset?: number;
}

export interface DatabaseEntrySearchResult {
  readonly entries: readonly DatabaseEntry[];
  readonly total: number;
}

// ---- Version/Source Types ----

export interface DatabaseEntryVersionInfo {
  readonly id: string;
  readonly sourceIdentity: DatabaseEntrySourceIdentity;
  readonly sourceType: string | null;
  readonly sourceVersion: string | null;
  readonly sourceFingerprint: string | null;
  readonly updatedAt: string;
}

// ---- Version Input Types ----

export interface CreateDatabaseEntryVersionInput {
  readonly entryId: string;
  readonly checksum: string;
  readonly sourceVersion?: string;
  readonly createdBy?: string;
  readonly source?: string;
  readonly metadata?: string;
}

// ---- Compare Types ----

export type DatabaseEntryFieldChangeType = 'ADDED' | 'REMOVED' | 'MODIFIED';

export interface DatabaseEntryCompareResult {
  readonly sourceEntry: DatabaseEntry;
  readonly targetEntry: DatabaseEntry;
  readonly isIdentical: boolean;
  readonly differences: readonly DatabaseEntryFieldDifference[];
  // M08-A25: Domain payload change detection (via Contributor Registry)
  readonly domainPayloadChanged?: boolean;
}

export interface DatabaseEntryFieldDifference {
  readonly field: string;
  readonly changeType: DatabaseEntryFieldChangeType;
  readonly sourceValue: unknown;
  readonly targetValue: unknown;
}

// ---- Fork Types ----

export interface DatabaseEntryForkInput {
  readonly entryId: string;
  readonly name?: string;
  readonly createdBy?: string;
}

export interface DatabaseEntryForkResult {
  readonly originalEntryId: string;
  readonly forkedEntry: DatabaseEntry;
  readonly forkedVersion: DatabaseEntryVersion;
}

// ---- Delete Guard Types ----

export interface DatabaseEntryDeleteGuardResult {
  readonly entryId: string;
  readonly canDelete: boolean;
  readonly canArchive: boolean;
  readonly reasons: readonly string[];
  readonly bindingCount: number;
  readonly versionCount: number;
}

// ---- Aggregate Root Creation Input (M08-A25 S4 transaction) ----

export interface CreateSceneTemplateWithEntryInput {
  readonly entry: Omit<CreateDatabaseEntryInput, 'entryType'>;
  readonly template: Omit<CreateGlobalSceneTemplateInput, 'entryId'>;
  readonly anchors?: readonly CreateTemplateSpatialAnchorInput[];
  readonly blockingPresets?: readonly CreateBlockingPresetWithChildrenInput[];
}
// ---- Scene Template Full Creation Input (M08-A25 S6 transaction) ----

export interface CreateBlockingPresetWithChildrenInput {
  readonly preset: CreateTemplateBlockingPresetInput;
  readonly participantSlots?: readonly CreateTemplateParticipantSlotInput[];
  readonly actorMarks?: readonly CreateTemplateActorMarkInput[];
  readonly movementPaths?: readonly CreateTemplateMovementPathInput[];
  readonly actionAxes?: readonly CreateTemplateActionAxisInput[];
  readonly cameraSetups?: readonly CreateTemplateCameraSetupInput[];
  readonly interactionPoints?: readonly CreateTemplateInteractionPointInput[];
  readonly impactPoints?: readonly CreateTemplateImpactPointInput[];
}

export interface CreateSceneTemplateFullInput {
  readonly template: CreateGlobalSceneTemplateInput;
  readonly anchors?: readonly CreateTemplateSpatialAnchorInput[];
  readonly blockingPresets?: readonly CreateBlockingPresetWithChildrenInput[];
}

// ---- WorkScope Binding Contract Types (M08-A31) ----

/**
 * WorkScope binding input: bind a Global DatabaseEntry to a WorkScope.
 *
 * V1: scopeType is always 'PROJECT', scopeId is Project.id.
 */
export interface WorkScopeBindInput {
  readonly sourceEntryId: string;
  readonly workScope: WorkScopeRef;
  readonly relationshipType?: 'REFERENCE' | 'COPY';
}

/**
 * WorkScope unbind input: disconnect a binding from a WorkScope.
 */
export interface WorkScopeUnbindInput {
  readonly sourceEntryId: string;
  readonly workScope: WorkScopeRef;
}

/**
 * WorkScope binding query: list bindings for a WorkScope.
 */
export interface WorkScopeBindingQuery {
  readonly workScope: WorkScopeRef;
  readonly status?: BindingStatus;
  readonly relationshipType?: 'REFERENCE' | 'COPY' | 'FORK';
  readonly limit?: number;
  readonly offset?: number;
}

/**
 * WorkScope binding result: a single WorkScope-aware binding.
 *
 * Combines the internal DatabaseEntryBinding with WorkScopeRef and
 * the consumer-facing BindingStatus.
 */
export interface WorkScopeBindingResult {
  readonly binding: DatabaseEntryBinding;
  readonly workScope: WorkScopeRef;
  readonly status: BindingStatus;
  readonly snapshot: DatabaseEntryBindingSnapshot | null;
}

// ---- Expression-Action Library Types (M08-Supplement) ----

/**
 * Create input for ExpressionAction relation.
 *
 * entryId links to a DatabaseEntry(EXPRESSION_ACTION).
 * expressionId links to a DatabaseEntry(EXPRESSION) → t_expression.id.
 * actionId links to a DatabaseEntry(ACTION) → t_action.id.
 */
export interface CreateExpressionActionInput {
  readonly entryId: string;
  readonly expressionId: string;
  readonly actionId: string;
  readonly relationType: string;
  readonly intensity?: number;
  readonly phaseAlignment?: string;
  readonly phaseOffsetMs?: number | null;
  readonly emotionContext?: string | null;
  readonly performanceNotes?: string | null;
  readonly promptDescription?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

/**
 * Update input for ExpressionAction relation.
 *
 * All fields are optional — only provided fields are updated.
 * expressionId and actionId are NOT updatable (create a new relation instead).
 */
export interface UpdateExpressionActionInput {
  readonly relationType?: string;
  readonly intensity?: number;
  readonly phaseAlignment?: string;
  readonly phaseOffsetMs?: number | null;
  readonly emotionContext?: string | null;
  readonly performanceNotes?: string | null;
  readonly promptDescription?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

/**
 * Aggregate root creation input: DatabaseEntry + ExpressionAction in one transaction.
 */
export interface CreateExpressionActionWithEntryInput {
  readonly entry: Omit<CreateDatabaseEntryInput, 'entryType' | 'category'>;
  readonly expressionAction: Omit<CreateExpressionActionInput, 'entryId'>;
}

/**
 * WorkScope binding list result: paginated list of WorkScope bindings.
 */
export interface WorkScopeBindingListResult {
  readonly records: readonly WorkScopeBindingResult[];
  readonly total: number;
}

/**
 * A27 read aggregation: DatabaseEntry with its asset references.
 *
 * Aggregates a DatabaseEntry with all its DatabaseEntryAssetRef records
 * from the Global DB, providing a complete view for consumers.
 */
export interface DatabaseEntryWithAssetRefs {
  readonly entry: DatabaseEntry;
  readonly assetRefs: readonly import('@hairuibo/shared-types').DatabaseEntryAssetRef[];
}

/**
 * A27 read aggregation: binding with source entry and asset references.
 *
 * Combines a WorkScope binding with the source entry's data and
 * its asset references from the Global DB.
 */
export interface WorkScopeBindingWithSource {
  readonly binding: DatabaseEntryBinding;
  readonly workScope: WorkScopeRef;
  readonly status: BindingStatus;
  readonly sourceEntry: DatabaseEntry | null;
  readonly assetRefs: readonly import('@hairuibo/shared-types').DatabaseEntryAssetRef[];
  readonly snapshot: DatabaseEntryBindingSnapshot | null;
}

// ---- Explicit Sync Decision Types (M08-A32 PART-1) ----

/**
 * Sync decision types for explicit user actions.
 *
 * A32 directive: No automatic sync. Every sync operation requires
 * an explicit user decision.
 *
 * - UPDATE: Accept source update → project snapshot updated from Global
 * - KEEP_CURRENT: Reject source update → project snapshot unchanged
 * - FORK: Fork binding → project snapshot becomes independent
 * - DISCONNECT: Disconnect binding → project snapshot preserved, binding severed
 */
export type SyncDecision = 'UPDATE' | 'KEEP_CURRENT' | 'FORK' | 'DISCONNECT';

/**
 * Input for making an explicit sync decision.
 *
 * The user must explicitly choose one of the four sync decisions.
 * No automatic sync is permitted.
 */
export interface SyncDecisionInput {
  readonly sourceEntryId: string;
  readonly workScope: WorkScopeRef;
  readonly decision: SyncDecision;
  /** Optional name for FORK decision (new snapshot name) */
  readonly forkName?: string;
}

/**
 * Result of an explicit sync decision.
 *
 * Returns the updated binding state after the decision is applied.
 */
export interface SyncDecisionResult {
  readonly binding: DatabaseEntryBinding;
  readonly workScope: WorkScopeRef;
  readonly status: BindingStatus;
  readonly snapshot: DatabaseEntryBindingSnapshot | null;
  readonly decision: SyncDecision;
}

/**
 * Source missing detection result.
 *
 * When the Global source entry no longer exists, the binding
 * transitions to SOURCE_MISSING status. The project snapshot
 * is preserved for fallback.
 */
export interface SourceMissingInfo {
  readonly sourceEntryId: string;
  readonly workScope: WorkScopeRef;
  readonly status: 'SOURCE_MISSING';
  readonly snapshot: DatabaseEntryBindingSnapshot | null;
  /** The entry data reconstructed from the snapshot (fallback) */
  readonly snapshotEntry: DatabaseEntry | null;
}

/**
 * Sync status info for a binding.
 *
 * Provides the current sync status and whether user action is needed.
 */
export interface SyncStatusInfo {
  readonly sourceEntryId: string;
  readonly workScope: WorkScopeRef;
  readonly status: BindingStatus;
  readonly needsDecision: boolean;
  readonly availableDecisions: readonly SyncDecision[];
}

// ---- Database Package Import/Update Types (M08-A32 PART-2) ----

/**
 * Database package format version.
 */
export const DATABASE_PACKAGE_FORMAT_VERSION = '1.0.0' as const;

/**
 * Database package manifest.
 *
 * Describes the contents of a database package for import/update.
 * Extends the M02 ArchiveManifest concept with database-specific metadata.
 */
export interface DatabasePackageManifest {
  /** Manifest format version */
  readonly formatVersion: string;
  /** Schema compatibility version (must match Global DB schema) */
  readonly schemaVersion: string;
  /** Application version that created the package */
  readonly appVersion: string;
  /** Timestamp when the package was created (ISO 8601) */
  readonly createdAt: string;
  /** Description of the package contents */
  readonly description: string;
  /** Entries in the package */
  readonly entries: readonly DatabasePackageEntry[];
  /** Total number of entries */
  readonly totalEntries: number;
  /** SHA-256 hash of the entire manifest (for integrity) */
  readonly manifestHash: string;
}

/**
 * A single entry in a database package.
 */
export interface DatabasePackageEntry {
  /** Stable UUID of the DatabaseEntry */
  readonly id: string;
  /** Entry type (ACTION, DIALOGUE, SCENE_TEMPLATE, EXPRESSION_ACTION, etc.) */
  readonly entryType: string;
  /** Entry category */
  readonly category: string;
  /** Entry name */
  readonly name: string;
  /** Entry version checksum (A07) */
  readonly versionChecksum: string;
  /** Version ID at export time */
  readonly versionId: string;
  /** Serialized entry data (JSON) */
  readonly entryData: string;
  /** Domain payload data (JSON, from DomainPayloadContributor) */
  readonly domainPayload: string | null;
  /** Asset references */
  readonly assetRefs: readonly DatabasePackageAssetRef[];
  /** Tags */
  readonly tags: readonly string[];
  /** SHA-256 hash of entryData for integrity verification */
  readonly entryHash: string;
}

/**
 * Asset reference in a database package.
 */
export interface DatabasePackageAssetRef {
  readonly assetEntryId: string;
  readonly relationshipType: string;
  readonly label?: string;
}

/**
 * Schema compatibility check result.
 */
export interface SchemaCompatibilityResult {
  readonly compatible: boolean;
  readonly packageSchemaVersion: string;
  readonly globalSchemaVersion: string;
  readonly requiredMigrations: readonly string[];
  readonly error?: string;
}

/**
 * Conflict type for database import.
 */
export type ConflictType =
  | 'SAME_VERSION' // same stable ID + same version (no conflict, skip)
  | 'NEWER_INCOMING' // same stable ID + newer incoming version
  | 'DIVERGENT_PAYLOAD' // same stable ID + divergent payload
  | 'MISSING_LOCAL' // entry doesn't exist locally (no conflict, add)
  | 'INCOMING_DELETED' // incoming entry is marked deleted/archived
  | 'DOMAIN_TYPE_MISMATCH'; // same ID but different entryType

/**
 * Conflict resolution strategy.
 */
export type ConflictResolution = 'REPLACE' | 'KEEP' | 'FORK_IMPORT_AS_NEW' | 'SKIP';

/**
 * A single conflict entry in the conflict plan.
 */
export interface ConflictEntry {
  readonly entryId: string;
  readonly entryType: string;
  readonly entryName: string;
  readonly conflictType: ConflictType;
  readonly localVersion: string | null;
  readonly incomingVersion: string;
  readonly localChecksum: string | null;
  readonly incomingChecksum: string;
  /** Default resolution based on conflict type */
  readonly defaultResolution: ConflictResolution;
  /** User-chosen resolution (null until decided) */
  readonly resolution: ConflictResolution | null;
}

/**
 * Conflict plan for a database import/update operation.
 *
 * Generated before any mutation. All conflicts must be resolved
 * before the import/update can proceed.
 */
export interface ConflictPlan {
  readonly totalEntries: number;
  readonly conflicts: readonly ConflictEntry[];
  readonly additions: readonly DatabasePackageEntry[];
  readonly unchanged: readonly string[];
  readonly hasUnresolvedConflicts: boolean;
}

/**
 * Options for database package import.
 */
export interface DatabaseImportOptions {
  /** Whether to validate schema compatibility (default: true) */
  readonly validateSchema?: boolean;
  /** Whether to verify integrity hashes (default: true) */
  readonly verifyIntegrity?: boolean;
  /** Whether to verify signature (default: false, requires public key) */
  readonly verifySignature?: boolean;
  /** Public key for signature verification (if verifySignature is true) */
  readonly signaturePublicKey?: string;
  /** Whether to create pre-update backup (default: true) */
  readonly createBackup?: boolean;
  /** Backup directory (defaults to standard backup location) */
  readonly backupDir?: string;
  /** Conflict resolutions (must resolve all conflicts) */
  readonly conflictResolutions?: ReadonlyMap<string, ConflictResolution>;
  /** Logger instance */
  readonly logger?: import('@hairuibo/logger').ILogger;
}

/**
 * Result of a database package import.
 */
export interface DatabaseImportResult {
  readonly success: boolean;
  readonly totalProcessed: number;
  readonly added: number;
  readonly updated: number;
  readonly skipped: number;
  readonly forked: number;
  readonly durationMs: number;
  readonly backupPath: string | null;
  readonly error?: string;
}

/**
 * Input for selective database update.
 *
 * Allows updating specific entries rather than the whole package.
 */
export interface SelectiveUpdateInput {
  /** Package source (archive path or staging directory) */
  readonly source: string;
  /** Entry IDs to update (if empty, updates all entries) */
  readonly entryIds?: readonly string[];
  /** WorkScope for binding updates (optional, for binding-aware updates) */
  readonly workScope?: WorkScopeRef;
  /** Import options */
  readonly options?: DatabaseImportOptions;
}

/**
 * Result of a selective update.
 */
export interface SelectiveUpdateResult {
  readonly success: boolean;
  readonly updated: readonly string[];
  readonly skipped: readonly string[];
  readonly failed: readonly string[];
  readonly durationMs: number;
  readonly error?: string;
}
