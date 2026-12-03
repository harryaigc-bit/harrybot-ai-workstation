/**
 * Delete Guard Service (M08-A33)
 *
 * Unified delete guard checks for the Global Database domain.
 * Implements formal Reference Graph / Delete Guard semantics with
 * clear distinction between OWNED_CHILD and EXTERNAL_CONSUMER references.
 *
 * Key principles:
 * - OWNED_CHILD: Part of the same aggregate, auto-cascaded, does NOT block deletion.
 * - EXTERNAL_CONSUMER: Cross-aggregate reference, MUST block deletion.
 * - Do NOT treat all child/relations as external references.
 *
 * This service replaces the scattered inline delete guard logic
 * (A07 DatabaseEntryAssetService.deleteGuard, A10 FACSExtensionService.deleteGuard,
 * A11 ExpressionService.delete guard, A13 ActionService EXTENSION POINT)
 * with a unified, formal approach.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { DatabaseEntry } from '@hairuibo/shared-types';
import type {
  DeleteGuardResult,
  DeleteGuardReference,
  DeleteGuardTargetType,
  EntityReferenceGraph,
} from './delete-guard-types';
import { DatabaseEntryRepository } from './database-entry-repository';
import { DatabaseEntryVersionRepository } from './database-entry-version-repository';
import { DatabaseEntryTagRepository } from './database-entry-tag-repository';
import { DatabaseEntryAssetRefRepository } from './database-entry-asset-ref-repository';
import { ExpressionRepository } from './expression-repository';
import { ExpressionAURepository } from './expression-au-repository';
import { ExpressionPhaseRepository } from './expression-phase-repository';
import { ExpressionAssetReferenceRepository } from './expression-asset-reference-repository';
import { CharacterExpressionReferenceRepository } from './character-expression-reference-repository';
import { ActionRepository } from './action-repository';
import { ActionAssetReferenceRepository } from './action-asset-reference-repository';
import { ActionSequenceRepository } from './action-sequence-repository';
import { ExpressionActionRepository } from './expression-action-repository';
import { FACSExtensionSetRepository } from './facs-extension-set-repository';
import { FACSExtensionItemRepository } from './facs-extension-item-repository';
import { DialogueCaseRepository } from './dialogue-case-repository';
import { DialogueTurnRepository } from './dialogue-turn-repository';
import { DialogueParticipantSlotRepository } from './dialogue-participant-slot-repository';
import { GlobalSceneTemplateRepository } from './global-scene-template-repository';
import { TemplateSpatialAnchorRepository } from './template-spatial-anchor-repository';
import { TemplateBlockingPresetRepository } from './template-blocking-preset-repository';
import type { DatabaseEntryBindingRepository } from './database-entry-binding-repository';

// ---- Reference Graph Definitions ----

/**
 * Static reference graph for DATABASE_ENTRY.
 *
 * Owned children: Tags, AssetRefs, Versions, domain entities (by entryType).
 * External consumers: WorkScope Bindings (Project DB, non-DISCONNECTED).
 */
const DATABASE_ENTRY_GRAPH: EntityReferenceGraph = {
  targetType: 'DATABASE_ENTRY',
  ownedChildren: [
    {
      childType: 'DATABASE_ENTRY_TAG',
      description: 'Tags attached to this entry',
      canAutoCleanup: true,
    },
    {
      childType: 'DATABASE_ENTRY_ASSET_REF',
      description: 'Asset references attached to this entry',
      canAutoCleanup: true,
    },
    {
      childType: 'DATABASE_ENTRY_VERSION',
      description: 'Version history of this entry',
      canAutoCleanup: true,
    },
    {
      childType: 'EXPRESSION',
      description: 'Expression domain child (if EXPRESSION entry)',
      canAutoCleanup: true,
    },
    {
      childType: 'ACTION',
      description: 'Action domain child (if ACTION entry)',
      canAutoCleanup: true,
    },
    {
      childType: 'DIALOGUE_CASE',
      description: 'Dialogue Case domain child (if DIALOGUE entry)',
      canAutoCleanup: true,
    },
    {
      childType: 'GLOBAL_SCENE_TEMPLATE',
      description: 'Scene Template domain child (if SCENE_TEMPLATE entry)',
      canAutoCleanup: true,
    },
    {
      childType: 'EXPRESSION_ACTION',
      description: 'Expression-Action library entry (if EXPRESSION_ACTION entry)',
      canAutoCleanup: true,
    },
  ],
  externalConsumers: [
    {
      consumerType: 'WORKSCOPE_BINDING',
      description: 'WorkScope binding from Project',
      checkMethod: 'checkEntryBindings',
    },
  ],
};

/**
 * Static reference graph for EXPRESSION.
 *
 * Owned children: AU composition, Phases, Phase AUs, Asset References.
 * External consumers: CharacterExpressionReference (Project DB), ExpressionAction (Global DB).
 */
const EXPRESSION_GRAPH: EntityReferenceGraph = {
  targetType: 'EXPRESSION',
  ownedChildren: [
    {
      childType: 'EXPRESSION_AU',
      description: 'AU composition of this expression',
      canAutoCleanup: true,
    },
    {
      childType: 'EXPRESSION_PHASE',
      description: 'Phases of this expression',
      canAutoCleanup: true,
    },
    {
      childType: 'EXPRESSION_PHASE_AU',
      description: 'Phase AU mappings of this expression',
      canAutoCleanup: true,
    },
    {
      childType: 'EXPRESSION_ASSET_REFERENCE',
      description: 'Asset references of this expression',
      canAutoCleanup: true,
    },
  ],
  externalConsumers: [
    {
      consumerType: 'CHARACTER_EXPRESSION_REFERENCE',
      description: 'Character references this expression',
      checkMethod: 'checkExpressionCharacterRefs',
    },
    {
      consumerType: 'EXPRESSION_ACTION',
      description: 'Expression-Action relation references this expression',
      checkMethod: 'checkExpressionActionRefs',
    },
  ],
};

/**
 * Static reference graph for ACTION.
 *
 * Owned children: ActionAssetReference, ActionBodyPart, ActionSequence + sub-tables.
 * External consumers: ExpressionAction (Global DB cross-domain).
 */
const ACTION_GRAPH: EntityReferenceGraph = {
  targetType: 'ACTION',
  ownedChildren: [
    {
      childType: 'ACTION_ASSET_REFERENCE',
      description: 'Asset references of this action',
      canAutoCleanup: true,
    },
    {
      childType: 'ACTION_BODY_PART',
      description: 'Body parts of this action',
      canAutoCleanup: true,
    },
    {
      childType: 'ACTION_SEQUENCE',
      description: 'Action sequence data of this action',
      canAutoCleanup: true,
    },
  ],
  externalConsumers: [
    {
      consumerType: 'EXPRESSION_ACTION',
      description: 'Expression-Action relation references this action',
      checkMethod: 'checkActionExpressionActionRefs',
    },
  ],
};

/**
 * Static reference graph for FACS_EXTENSION_SET.
 *
 * Owned children: FACSExtensionItem.
 * External consumers: Expression references (via extensionSetId).
 */
const FACS_EXTENSION_SET_GRAPH: EntityReferenceGraph = {
  targetType: 'FACS_EXTENSION_SET',
  ownedChildren: [
    {
      childType: 'FACS_EXTENSION_ITEM',
      description: 'Items in this extension set',
      canAutoCleanup: true,
    },
  ],
  externalConsumers: [
    {
      consumerType: 'EXPRESSION',
      description: 'Expression uses this extension set',
      checkMethod: 'checkExtensionSetExpressionRefs',
    },
  ],
};

/**
 * Static reference graph for DIALOGUE_CASE.
 *
 * Owned children: DialogueTurn, DialogueParticipantSlot.
 * External consumers: None currently.
 */
const DIALOGUE_CASE_GRAPH: EntityReferenceGraph = {
  targetType: 'DIALOGUE_CASE',
  ownedChildren: [
    {
      childType: 'DIALOGUE_TURN',
      description: 'Turns in this dialogue case',
      canAutoCleanup: true,
    },
    {
      childType: 'DIALOGUE_PARTICIPANT_SLOT',
      description: 'Participant slots in this dialogue case',
      canAutoCleanup: true,
    },
  ],
  externalConsumers: [],
};

/**
 * Static reference graph for GLOBAL_SCENE_TEMPLATE.
 *
 * Owned children: TemplateSpatialAnchor, TemplateBlockingPreset + sub-tables.
 * External consumers: None currently (Location references are in Project DB).
 */
const GLOBAL_SCENE_TEMPLATE_GRAPH: EntityReferenceGraph = {
  targetType: 'GLOBAL_SCENE_TEMPLATE',
  ownedChildren: [
    {
      childType: 'TEMPLATE_SPATIAL_ANCHOR',
      description: 'Spatial anchors of this template',
      canAutoCleanup: true,
    },
    {
      childType: 'TEMPLATE_BLOCKING_PRESET',
      description: 'Blocking presets of this template',
      canAutoCleanup: true,
    },
    {
      childType: 'TEMPLATE_PARTICIPANT_SLOT',
      description: 'Participant slots in presets',
      canAutoCleanup: true,
    },
    {
      childType: 'TEMPLATE_ACTOR_MARK',
      description: 'Actor marks in presets',
      canAutoCleanup: true,
    },
    {
      childType: 'TEMPLATE_MOVEMENT_PATH',
      description: 'Movement paths in presets',
      canAutoCleanup: true,
    },
    {
      childType: 'TEMPLATE_ACTION_AXIS',
      description: 'Action axes in presets',
      canAutoCleanup: true,
    },
    {
      childType: 'TEMPLATE_CAMERA_SETUP',
      description: 'Camera setups in presets',
      canAutoCleanup: true,
    },
    {
      childType: 'TEMPLATE_INTERACTION_POINT',
      description: 'Interaction points in presets',
      canAutoCleanup: true,
    },
    {
      childType: 'TEMPLATE_IMPACT_POINT',
      description: 'Impact points in presets',
      canAutoCleanup: true,
    },
  ],
  externalConsumers: [],
};

// ---- Reference Graph Registry ----

const REFERENCE_GRAPHS: Record<DeleteGuardTargetType, EntityReferenceGraph> = {
  DATABASE_ENTRY: DATABASE_ENTRY_GRAPH,
  EXPRESSION: EXPRESSION_GRAPH,
  ACTION: ACTION_GRAPH,
  FACS_EXTENSION_SET: FACS_EXTENSION_SET_GRAPH,
  DIALOGUE_CASE: DIALOGUE_CASE_GRAPH,
  GLOBAL_SCENE_TEMPLATE: GLOBAL_SCENE_TEMPLATE_GRAPH,
};

// ---- Delete Guard Service ----

/**
 * Unified Delete Guard Service for the Global Database domain.
 *
 * Provides formal delete guard checks with clear distinction between:
 * - OWNED_CHILD references (cascade info, not blocking)
 * - EXTERNAL_CONSUMER references (blocking, must be resolved before delete)
 *
 * Usage:
 *   const result = service.checkEntryDeleteGuard(entryId);
 *   if (!result.canDelete) {
 *     // Show result.externalConsumers to user
 *     // User must resolve external consumers before deleting
 *   }
 *   // result.ownedChildren shows what will be cascade-deleted
 */
export class DeleteGuardService {
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly versionRepo: DatabaseEntryVersionRepository;
  private readonly tagRepo: DatabaseEntryTagRepository;
  private readonly assetRefRepo: DatabaseEntryAssetRefRepository;
  private readonly expressionRepo: ExpressionRepository;
  private readonly expressionAuRepo: ExpressionAURepository;
  private readonly expressionPhaseRepo: ExpressionPhaseRepository;
  private readonly expressionAssetRefRepo: ExpressionAssetReferenceRepository;
  private readonly charExprRefRepo: CharacterExpressionReferenceRepository;
  private readonly actionRepo: ActionRepository;
  private readonly actionAssetRefRepo: ActionAssetReferenceRepository;
  private readonly actionSequenceRepo: ActionSequenceRepository;
  private readonly expressionActionRepo: ExpressionActionRepository;
  private readonly facsExtSetRepo: FACSExtensionSetRepository;
  private readonly facsExtItemRepo: FACSExtensionItemRepository;
  private readonly dialogueCaseRepo: DialogueCaseRepository;
  private readonly dialogueTurnRepo: DialogueTurnRepository;
  private readonly dialogueParticipantSlotRepo: DialogueParticipantSlotRepository;
  private readonly sceneTemplateRepo: GlobalSceneTemplateRepository;
  private readonly templateAnchorRepo: TemplateSpatialAnchorRepository;
  private readonly templateBlockingPresetRepo: TemplateBlockingPresetRepository;
  private readonly bindingRepo: DatabaseEntryBindingRepository | null;

  constructor(
    globalDb: Database.Database,
    bindingRepo: DatabaseEntryBindingRepository | null = null,
  ) {
    this.entryRepo = new DatabaseEntryRepository(globalDb);
    this.versionRepo = new DatabaseEntryVersionRepository(globalDb);
    this.tagRepo = new DatabaseEntryTagRepository(globalDb);
    this.assetRefRepo = new DatabaseEntryAssetRefRepository(globalDb);
    this.expressionRepo = new ExpressionRepository(globalDb);
    this.expressionAuRepo = new ExpressionAURepository(globalDb);
    this.expressionPhaseRepo = new ExpressionPhaseRepository(globalDb);
    this.expressionAssetRefRepo = new ExpressionAssetReferenceRepository(globalDb);
    this.charExprRefRepo = new CharacterExpressionReferenceRepository(globalDb);
    this.actionRepo = new ActionRepository(globalDb);
    this.actionAssetRefRepo = new ActionAssetReferenceRepository(globalDb);
    this.actionSequenceRepo = new ActionSequenceRepository(globalDb);
    this.expressionActionRepo = new ExpressionActionRepository(globalDb);
    this.facsExtSetRepo = new FACSExtensionSetRepository(globalDb);
    this.facsExtItemRepo = new FACSExtensionItemRepository(globalDb);
    this.dialogueCaseRepo = new DialogueCaseRepository(globalDb);
    this.dialogueTurnRepo = new DialogueTurnRepository(globalDb);
    this.dialogueParticipantSlotRepo = new DialogueParticipantSlotRepository(globalDb);
    this.sceneTemplateRepo = new GlobalSceneTemplateRepository(globalDb);
    this.templateAnchorRepo = new TemplateSpatialAnchorRepository(globalDb);
    this.templateBlockingPresetRepo = new TemplateBlockingPresetRepository(globalDb);
    this.bindingRepo = bindingRepo;
  }

  // ================================================================
  // Public API: Get Reference Graph
  // ================================================================

  /**
   * Get the reference graph definition for an entity type.
   * Useful for UI to display what relationships exist.
   */
  getReferenceGraph(targetType: DeleteGuardTargetType): EntityReferenceGraph {
    return REFERENCE_GRAPHS[targetType];
  }

  // ================================================================
  // Public API: Delete Guard Checks
  // ================================================================

  /**
   * Check delete guard for a DatabaseEntry (aggregate root).
   *
   * Checks:
   * - OFFICIAL entries: cannot delete (canArchive only)
   * - BUILTIN entries: cannot delete or archive
   * - Owned children: tags, versions, domain children (informational)
   * - External consumers: WorkScope bindings (blocking)
   */
  checkEntryDeleteGuard(entryId: string): DeleteGuardResult {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${entryId}`,
      );
    }

    const ownedChildren: DeleteGuardReference[] = [];
    const externalConsumers: DeleteGuardReference[] = [];
    const reasons: string[] = [];
    let canDelete = true;
    let canArchive = true;

    // BUILTIN entries cannot be deleted or archived
    if (entry.isBuiltIn) {
      canDelete = false;
      canArchive = false;
      reasons.push('Built-in entries cannot be deleted or archived');
    }

    // OFFICIAL entries cannot be deleted (only archived)
    if (entry.sourceIdentity === 'OFFICIAL') {
      canDelete = false;
      reasons.push('OFFICIAL entries cannot be deleted; use archive instead');
    }

    // Check owned children (informational)
    const tagCount = this.tagRepo.findByEntryId(entryId).length;
    if (tagCount > 0) {
      ownedChildren.push(this.makeOwnedRef('DATABASE_ENTRY_TAG', entryId, `${tagCount} tag(s)`));
    }

    const assetRefCount = this.assetRefRepo.findByEntryId(entryId).length;
    if (assetRefCount > 0) {
      ownedChildren.push(
        this.makeOwnedRef(
          'DATABASE_ENTRY_ASSET_REF',
          entryId,
          `${assetRefCount} asset reference(s)`,
        ),
      );
    }

    const versionCount = this.versionRepo.getVersionCount(entryId);
    if (versionCount > 0) {
      ownedChildren.push(
        this.makeOwnedRef('DATABASE_ENTRY_VERSION', entryId, `${versionCount} version(s)`),
      );
    }

    // Check domain children based on entryType
    this.checkEntryDomainChildren(entry, ownedChildren);

    // Check external consumers: WorkScope bindings
    if (this.bindingRepo) {
      const activeBindings = this.bindingRepo.findBySourceEntry(entryId);
      // Filter out DISCONNECTED bindings — they don't block
      const activeRecords = activeBindings.records.filter((b) => b.bindingState !== 'DISCONNECTED' && b.bindingState !== 'FORKED');
      if (activeRecords.length > 0) {
        for (const binding of activeRecords) {
          externalConsumers.push({
            sourceType: 'WORKSCOPE_BINDING',
            sourceId: binding.id,
            description: `Bound to project ${binding.projectId} (state: ${binding.bindingState})`,
            category: 'EXTERNAL_CONSUMER',
            canAutoCleanup: false,
          });
        }
        canDelete = false;
        canArchive = false;
        reasons.push(
          `Entry is bound to ${activeRecords.length} project(s); unbind before delete/archive`,
        );
      }
    }

    return {
      targetId: entryId,
      targetType: 'DATABASE_ENTRY',
      canDelete,
      canArchive,
      ownedChildren,
      externalConsumers,
      reasons,
    };
  }

  /**
   * Check delete guard for an Expression.
   *
   * Checks:
   * - Owned children: AU composition, phases, asset references (informational)
   * - External consumers: CharacterExpressionReference, ExpressionAction (blocking)
   */
  checkExpressionDeleteGuard(expressionId: string): DeleteGuardResult {
    const expression = this.expressionRepo.findById(expressionId);
    if (!expression) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${expressionId}`,
      );
    }

    const ownedChildren: DeleteGuardReference[] = [];
    const externalConsumers: DeleteGuardReference[] = [];
    const reasons: string[] = [];

    // Check owned children
    const auCount = this.expressionAuRepo.countByExpressionId(expressionId);
    if (auCount > 0) {
      ownedChildren.push(this.makeOwnedRef('EXPRESSION_AU', expressionId, `${auCount} AU(s)`));
    }

    const phaseCount = this.expressionPhaseRepo.countByExpressionId(expressionId);
    if (phaseCount > 0) {
      ownedChildren.push(
        this.makeOwnedRef('EXPRESSION_PHASE', expressionId, `${phaseCount} phase(s)`),
      );
    }

    const assetRefCount = this.expressionAssetRefRepo.findByExpressionId(expressionId).length;
    if (assetRefCount > 0) {
      ownedChildren.push(
        this.makeOwnedRef(
          'EXPRESSION_ASSET_REFERENCE',
          expressionId,
          `${assetRefCount} asset reference(s)`,
        ),
      );
    }

    // Check external consumers: CharacterExpressionReference
    const charRefCount = this.charExprRefRepo.countByExpressionId(expressionId);
    if (charRefCount > 0) {
      externalConsumers.push({
        sourceType: 'CHARACTER_EXPRESSION_REFERENCE',
        sourceId: expressionId,
        description: `Referenced by ${charRefCount} Character expression reference(s)`,
        category: 'EXTERNAL_CONSUMER',
        canAutoCleanup: false,
      });
      reasons.push(
        `Expression is referenced by ${charRefCount} Character(s); remove references first`,
      );
    }

    // Check external consumers: ExpressionAction
    const eaRefCount = this.expressionActionRepo.existsByExpressionId(expressionId);
    if (eaRefCount) {
      externalConsumers.push({
        sourceType: 'EXPRESSION_ACTION',
        sourceId: expressionId,
        description: 'Referenced by Expression-Action relation(s)',
        category: 'EXTERNAL_CONSUMER',
        canAutoCleanup: false,
      });
      reasons.push(
        'Expression is referenced by Expression-Action relation(s); remove relations first',
      );
    }

    return {
      targetId: expressionId,
      targetType: 'EXPRESSION',
      canDelete: externalConsumers.length === 0,
      canArchive: true,
      ownedChildren,
      externalConsumers,
      reasons,
    };
  }

  /**
   * Check delete guard for an Action.
   *
   * Checks:
   * - Owned children: ActionAssetReference, ActionSequence (informational)
   * - External consumers: ExpressionAction (blocking)
   */
  checkActionDeleteGuard(actionId: string): DeleteGuardResult {
    const action = this.actionRepo.findById(actionId);
    if (!action) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_NOT_FOUND,
        `Action not found: ${actionId}`,
      );
    }

    const ownedChildren: DeleteGuardReference[] = [];
    const externalConsumers: DeleteGuardReference[] = [];
    const reasons: string[] = [];

    // Check owned children
    const assetRefCount = this.actionAssetRefRepo.findByActionId(actionId).length;
    if (assetRefCount > 0) {
      ownedChildren.push(
        this.makeOwnedRef(
          'ACTION_ASSET_REFERENCE',
          actionId,
          `${assetRefCount} asset reference(s)`,
        ),
      );
    }

    const sequence = this.actionSequenceRepo.findByActionId(actionId);
    if (sequence) {
      ownedChildren.push(this.makeOwnedRef('ACTION_SEQUENCE', sequence.id, 'Action sequence data'));
    }

    // Check external consumers: ExpressionAction
    const eaRefCount = this.expressionActionRepo.existsByActionId(actionId);
    if (eaRefCount) {
      externalConsumers.push({
        sourceType: 'EXPRESSION_ACTION',
        sourceId: actionId,
        description: 'Referenced by Expression-Action relation(s)',
        category: 'EXTERNAL_CONSUMER',
        canAutoCleanup: false,
      });
      reasons.push('Action is referenced by Expression-Action relation(s); remove relations first');
    }

    return {
      targetId: actionId,
      targetType: 'ACTION',
      canDelete: externalConsumers.length === 0,
      canArchive: true,
      ownedChildren,
      externalConsumers,
      reasons,
    };
  }

  /**
   * Check delete guard for a FACS Extension Set.
   *
   * Checks:
   * - Owned children: FACSExtensionItem (informational)
   * - External consumers: Expression references via extensionSetId (blocking)
   */
  checkFACSExtensionSetDeleteGuard(extensionSetId: string): DeleteGuardResult {
    const extSet = this.facsExtSetRepo.findById(extensionSetId);
    if (!extSet) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_NOT_FOUND,
        `FACS Extension Set not found: ${extensionSetId}`,
      );
    }

    const ownedChildren: DeleteGuardReference[] = [];
    const externalConsumers: DeleteGuardReference[] = [];
    const reasons: string[] = [];

    // Check owned children
    const itemCount = this.facsExtItemRepo.countByExtensionSetId(extensionSetId);
    if (itemCount > 0) {
      ownedChildren.push(
        this.makeOwnedRef('FACS_EXTENSION_ITEM', extensionSetId, `${itemCount} item(s)`),
      );
    }

    // Check external consumers: Expression references
    const exprRefCount = this.expressionRepo.countByExtensionSetId(extensionSetId);
    if (exprRefCount > 0) {
      externalConsumers.push({
        sourceType: 'EXPRESSION',
        sourceId: extensionSetId,
        description: `Referenced by ${exprRefCount} expression(s)`,
        category: 'EXTERNAL_CONSUMER',
        canAutoCleanup: false,
      });
      reasons.push(
        `Extension Set is referenced by ${exprRefCount} expression(s); use archive instead`,
      );
    }

    return {
      targetId: extensionSetId,
      targetType: 'FACS_EXTENSION_SET',
      canDelete: externalConsumers.length === 0,
      canArchive: true,
      ownedChildren,
      externalConsumers,
      reasons,
    };
  }

  /**
   * Check delete guard for a DialogueCase.
   *
   * Checks:
   * - Owned children: DialogueTurn, DialogueParticipantSlot (informational)
   * - External consumers: None currently
   */
  checkDialogueCaseDeleteGuard(caseId: string): DeleteGuardResult {
    const dc = this.dialogueCaseRepo.findById(caseId);
    if (!dc) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `Dialogue Case not found: ${caseId}`,
      );
    }

    const ownedChildren: DeleteGuardReference[] = [];

    // Check owned children
    const turnCount = this.dialogueTurnRepo.countByCaseId(caseId);
    if (turnCount > 0) {
      ownedChildren.push(this.makeOwnedRef('DIALOGUE_TURN', caseId, `${turnCount} turn(s)`));
    }

    const slotCount = this.dialogueParticipantSlotRepo.countByCaseId(caseId);
    if (slotCount > 0) {
      ownedChildren.push(
        this.makeOwnedRef('DIALOGUE_PARTICIPANT_SLOT', caseId, `${slotCount} participant slot(s)`),
      );
    }

    return {
      targetId: caseId,
      targetType: 'DIALOGUE_CASE',
      canDelete: true,
      canArchive: true,
      ownedChildren,
      externalConsumers: [],
      reasons: [],
    };
  }

  /**
   * Check delete guard for a GlobalSceneTemplate.
   *
   * Checks:
   * - Owned children: Anchors, BlockingPresets + sub-tables (informational)
   * - External consumers: None currently (Location references in Project DB)
   */
  checkSceneTemplateDeleteGuard(templateId: string): DeleteGuardResult {
    const tmpl = this.sceneTemplateRepo.findById(templateId);
    if (!tmpl) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.GLOBAL_SCENE_TEMPLATE_NOT_FOUND,
        `Global Scene Template not found: ${templateId}`,
      );
    }

    const ownedChildren: DeleteGuardReference[] = [];

    // Check owned children
    const anchorCount = this.templateAnchorRepo.findByTemplateId(templateId).length;
    if (anchorCount > 0) {
      ownedChildren.push(
        this.makeOwnedRef('TEMPLATE_SPATIAL_ANCHOR', templateId, `${anchorCount} anchor(s)`),
      );
    }

    const presetCount = this.templateBlockingPresetRepo.findByTemplateId(templateId).length;
    if (presetCount > 0) {
      ownedChildren.push(
        this.makeOwnedRef(
          'TEMPLATE_BLOCKING_PRESET',
          templateId,
          `${presetCount} blocking preset(s)`,
        ),
      );
    }

    return {
      targetId: templateId,
      targetType: 'GLOBAL_SCENE_TEMPLATE',
      canDelete: true,
      canArchive: true,
      ownedChildren,
      externalConsumers: [],
      reasons: [],
    };
  }

  // ================================================================
  // Private Helpers
  // ================================================================

  private makeOwnedRef(
    childType: string,
    parentId: string,
    description: string,
  ): DeleteGuardReference {
    return {
      sourceType: childType,
      sourceId: parentId,
      description,
      category: 'OWNED_CHILD',
      canAutoCleanup: true,
    };
  }

  /**
   * Check domain children of a DatabaseEntry based on its entryType.
   * These are owned children (informational, not blocking).
   */
  private checkEntryDomainChildren(
    entry: DatabaseEntry,
    ownedChildren: DeleteGuardReference[],
  ): void {
    const entryType = entry.entryType;

    if (entryType === 'EXPRESSION') {
      const expressions = this.expressionRepo.findByEntryId(entry.id);
      for (const expression of expressions) {
        ownedChildren.push(
          this.makeOwnedRef(
            'EXPRESSION',
            expression.id,
            `Expression domain child: ${expression.name}`,
          ),
        );
      }
    }

    if (entryType === 'ACTION') {
      const action = this.actionRepo.findByEntryId(entry.id);
      if (action) {
        ownedChildren.push(
          this.makeOwnedRef('ACTION', action.id, `Action domain child: ${action.name}`),
        );
      }
    }

    if (entryType === 'DIALOGUE') {
      const dc = this.dialogueCaseRepo.findByEntryId(entry.id);
      if (dc) {
        ownedChildren.push(
          this.makeOwnedRef(
            'DIALOGUE_CASE',
            dc.id,
            `Dialogue Case domain child: ${dc.sourceType || dc.id}`,
          ),
        );
      }
    }

    if (entryType === 'SCENE_TEMPLATE') {
      const tmpl = this.sceneTemplateRepo.findByEntryId(entry.id);
      if (tmpl) {
        ownedChildren.push(
          this.makeOwnedRef(
            'GLOBAL_SCENE_TEMPLATE',
            tmpl.id,
            `Scene Template domain child: ${tmpl.name}`,
          ),
        );
      }
    }

    if (entryType === 'EXPRESSION_ACTION') {
      const ea = this.expressionActionRepo.findByEntryId(entry.id);
      if (ea) {
        ownedChildren.push(
          this.makeOwnedRef('EXPRESSION_ACTION', ea.id, `Expression-Action domain child`),
        );
      }
    }
  }
}
