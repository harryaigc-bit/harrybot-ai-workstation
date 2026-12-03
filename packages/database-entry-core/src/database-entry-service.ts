/**
 * Database Entry Service
 *
 * Business logic layer for the Global Database Entry domain.
 * Orchestrates repositories, enforces invariants, handles search/version/compare.
 * This is the sole business entry point for the Global Database domain (database.db, GLOBAL scope).
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type {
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
  SceneTemplateSummary,
  SceneTemplateDetail,
  TemplateParticipantSlot,
  TemplateActorMark,
  TemplateMovementPath,
  TemplateActionAxis,
  TemplateCameraSetup,
  TemplateInteractionPoint,
  TemplateImpactPoint,
} from '@hairuibo/shared-types';
import type {
  CreateDatabaseEntryInput,
  UpdateDatabaseEntryInput,
  DatabaseEntryListFilter,
  DatabaseEntrySearchQuery,
  DatabaseEntrySearchResult,
  DatabaseEntryVersionInfo,
  CreateDatabaseEntryTagInput,
  CreateFACSUnitInput,
  UpdateFACSUnitInput,
  CreateFACSExtensionInput,
  UpdateFACSExtensionInput,
  CreateExpressionInput,
  UpdateExpressionInput,
  CreateActionInput,
  UpdateActionInput,
  CreateActionSequenceInput,
  UpdateActionSequenceInput,
  CreateDialogueCaseInput,
  UpdateDialogueCaseInput,
  CreateDialogueTurnInput,
  UpdateDialogueTurnInput,
  CreateGlobalSceneTemplateInput,
  UpdateGlobalSceneTemplateInput,
  CreateSceneTemplateFullInput,
  CreateSceneTemplateWithEntryInput,
} from './types';
import { DatabaseEntryRepository } from './database-entry-repository';
import { DatabaseEntryTagRepository } from './database-entry-tag-repository';
import { FACSUnitRepository } from './facs-unit-repository';
import { FACSStandardService } from './facs-standard-service';
import { FACSExtensionRepository } from './facs-extension-repository';
import { ExpressionRepository } from './expression-repository';
import { ActionRepository } from './action-repository';
import { ActionSequenceRepository } from './action-sequence-repository';
import { DialogueCaseRepository } from './dialogue-case-repository';
import { DialogueTurnRepository } from './dialogue-turn-repository';
import { GlobalSceneTemplateRepository } from './global-scene-template-repository';
import { TemplateSpatialAnchorRepository } from './template-spatial-anchor-repository';
import { TemplateBlockingPresetRepository } from './template-blocking-preset-repository';
import { TemplateParticipantSlotRepository } from './template-participant-slot-repository';
import { TemplateActorMarkRepository } from './template-actor-mark-repository';
import { TemplateMovementPathRepository } from './template-movement-path-repository';
import { TemplateActionAxisRepository } from './template-action-axis-repository';
import { TemplateCameraSetupRepository } from './template-camera-setup-repository';
import { TemplateInteractionPointRepository } from './template-interaction-point-repository';
import { TemplateImpactPointRepository } from './template-impact-point-repository';
import { DatabaseEntryAssetRefRepository } from './database-entry-asset-ref-repository';
import {
  assertExpressionMutable,
  assertExpressionDeletable,
  assertNoBuiltInEscalation,
} from './expression-builtin-guard';

function assertUserEditable(value: { isBuiltIn?: number; sourceIdentity?: string | null }): void {
  if (value.isBuiltIn || value.sourceIdentity === 'OFFICIAL') {
    throw new HairuiboError(DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED,
      '内置和官方条目由系统维护，无法通过普通编辑操作修改。');
  }
}

export class DatabaseEntryService {
  private readonly entryRepo: DatabaseEntryRepository;
  private readonly tagRepo: DatabaseEntryTagRepository;
  private readonly facsUnitRepo: FACSUnitRepository;
  private readonly facsStandard: FACSStandardService;
  private readonly facsExtRepo: FACSExtensionRepository;
  private readonly expressionRepo: ExpressionRepository;
  private readonly actionRepo: ActionRepository;
  private readonly actionSeqRepo: ActionSequenceRepository;
  private readonly dialogueCaseRepo: DialogueCaseRepository;
  private readonly dialogueTurnRepo: DialogueTurnRepository;
  private readonly sceneTemplateRepo: GlobalSceneTemplateRepository;
  private readonly templateAnchorRepo: TemplateSpatialAnchorRepository;
  private readonly templateBlockingPresetRepo: TemplateBlockingPresetRepository;
  private readonly templateParticipantSlotRepo: TemplateParticipantSlotRepository;
  private readonly templateActorMarkRepo: TemplateActorMarkRepository;
  private readonly templateMovementPathRepo: TemplateMovementPathRepository;
  private readonly templateActionAxisRepo: TemplateActionAxisRepository;
  private readonly templateCameraSetupRepo: TemplateCameraSetupRepository;
  private readonly templateInteractionPointRepo: TemplateInteractionPointRepository;
  private readonly templateImpactPointRepo: TemplateImpactPointRepository;
  private readonly assetRefRepo: DatabaseEntryAssetRefRepository;
  private readonly db: Database.Database;
  private readonly logger?: ILogger;

  constructor(db: Database.Database, logger?: ILogger) {
    this.entryRepo = new DatabaseEntryRepository(db);
    this.tagRepo = new DatabaseEntryTagRepository(db);
    this.facsUnitRepo = new FACSUnitRepository(db);
    this.facsStandard = new FACSStandardService(db);
    this.facsExtRepo = new FACSExtensionRepository(db);
    this.expressionRepo = new ExpressionRepository(db);
    this.actionRepo = new ActionRepository(db);
    this.actionSeqRepo = new ActionSequenceRepository(db);
    this.dialogueCaseRepo = new DialogueCaseRepository(db);
    this.dialogueTurnRepo = new DialogueTurnRepository(db);
    this.sceneTemplateRepo = new GlobalSceneTemplateRepository(db);
    this.templateAnchorRepo = new TemplateSpatialAnchorRepository(db);
    this.templateBlockingPresetRepo = new TemplateBlockingPresetRepository(db);
    this.templateParticipantSlotRepo = new TemplateParticipantSlotRepository(db);
    this.templateActorMarkRepo = new TemplateActorMarkRepository(db);
    this.templateMovementPathRepo = new TemplateMovementPathRepository(db);
    this.templateActionAxisRepo = new TemplateActionAxisRepository(db);
    this.templateCameraSetupRepo = new TemplateCameraSetupRepository(db);
    this.templateInteractionPointRepo = new TemplateInteractionPointRepository(db);
    this.templateImpactPointRepo = new TemplateImpactPointRepository(db);
    this.assetRefRepo = new DatabaseEntryAssetRefRepository(db);
    this.db = db;
    this.logger = logger;
  }

  // ================================================================
  // DatabaseEntry CRUD + Search + Version
  // ================================================================

  listEntries(filter: DatabaseEntryListFilter): { entries: DatabaseEntry[]; total: number } {
    return this.entryRepo.list(filter);
  }

  getEntry(id: string): DatabaseEntry {
    const entry = this.entryRepo.findById(id);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${id}`,
      );
    }
    return entry;
  }

  getEntryByName(name: string): DatabaseEntry | null {
    return this.entryRepo.findByName(name);
  }

  createEntry(input: CreateDatabaseEntryInput): DatabaseEntry {
    this.logger?.info(
      `[DatabaseEntryService] Creating entry: ${input.name} (category: ${input.category})`,
    );
    return this.entryRepo.create(input);
  }

  updateEntry(id: string, input: UpdateDatabaseEntryInput): DatabaseEntry {
    assertUserEditable(this.getEntry(id));
    assertUserEditable(input);
    this.logger?.info(`[DatabaseEntryService] Updating entry: ${id}`);
    return this.entryRepo.update(id, input);
  }

  softDeleteEntry(id: string): void {
    assertUserEditable(this.getEntry(id));
    this.logger?.info(`[DatabaseEntryService] Soft-deleting entry: ${id}`);
    this.entryRepo.softDelete(id);
  }

  hardDeleteEntry(id: string): void {
    const entry = this.entryRepo.findById(id, true);
    if (entry) assertUserEditable(entry);
    this.logger?.info(`[DatabaseEntryService] Hard-deleting entry: ${id}`);
    this.entryRepo.hardDelete(id);
  }

  // ---- Search ----

  searchEntries(query: DatabaseEntrySearchQuery): DatabaseEntrySearchResult {
    return this.entryRepo.search(query);
  }

  // ---- Version Info ----

  getEntryVersionInfo(id: string): DatabaseEntryVersionInfo {
    const info = this.entryRepo.getVersionInfo(id);
    if (!info) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${id}`,
      );
    }
    return info;
  }

  // ================================================================
  // DatabaseEntryTag
  // ================================================================

  getTagsForEntry(entryId: string): DatabaseEntryTag[] {
    this.ensureEntryExists(entryId);
    return this.tagRepo.findByEntryId(entryId);
  }

  addTag(input: CreateDatabaseEntryTagInput): DatabaseEntryTag {
    this.ensureEntryExists(input.entryId);
    this.logger?.info(`[DatabaseEntryService] Adding tag "${input.tag}" to entry ${input.entryId}`);
    return this.tagRepo.create(input);
  }

  removeTag(entryId: string, tag: string, namespace?: string): void {
    this.logger?.info(`[DatabaseEntryService] Removing tag "${tag}" from entry ${entryId}`);
    this.tagRepo.deleteByEntryIdAndTag(entryId, tag, namespace);
  }

  replaceTagsForEntry(
    entryId: string,
    tags: readonly Omit<CreateDatabaseEntryTagInput, 'entryId'>[],
  ): DatabaseEntryTag[] {
    this.ensureEntryExists(entryId);
    this.logger?.info(
      `[DatabaseEntryService] Replacing tags for entry ${entryId} (${tags.length} tags)`,
    );
    return this.tagRepo.replaceTagsForEntry(entryId, tags);
  }

  // ================================================================
  // FACS Unit
  // ================================================================

  listFACSUnits(): FACSUnit[] {
    return this.facsUnitRepo.findAll();
  }

  getFACSUnit(id: string): FACSUnit {
    const unit = this.facsUnitRepo.findById(id);
    if (!unit) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_NOT_FOUND,
        `FACS Unit not found: ${id}`,
      );
    }
    return unit;
  }

  getFACSUnitByAuNumber(auNumber: string): FACSUnit | null {
    return this.facsUnitRepo.findByAuNumber(auNumber);
  }

  getFACSUnitsByMuscleGroup(muscleGroup: string): FACSUnit[] {
    return this.facsUnitRepo.findByMuscleGroup(muscleGroup);
  }

  /** Always creates a custom (is_built_in=0) unit; canonical rows come only from the seed engine. */
  createFACSUnit(input: CreateFACSUnitInput): FACSUnit {
    this.logger?.info(
      `[DatabaseEntryService] Creating FACS Unit: AU${input.auNumber} (${input.name})`,
    );
    return this.facsStandard.create(input);
  }

  /** Rejects canonical rows and promotion to canonical (FACSStandardService guard). */
  updateFACSUnit(id: string, input: UpdateFACSUnitInput): FACSUnit {
    this.logger?.info(`[DatabaseEntryService] Updating FACS Unit: ${id}`);
    return this.facsStandard.update(id, input);
  }

  /** Rejects canonical rows (FACSStandardService guard). */
  softDeleteFACSUnit(id: string): void {
    this.logger?.info(`[DatabaseEntryService] Soft-deleting FACS Unit: ${id}`);
    this.facsStandard.softDelete(id);
  }

  // ================================================================
  // FACS Extension
  // ================================================================

  listFACSExtensions(): FACSExtension[] {
    return this.facsExtRepo.findAll();
  }

  getFACSExtension(id: string): FACSExtension {
    const ext = this.facsExtRepo.findById(id);
    if (!ext) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_NOT_FOUND,
        `FACS Extension not found: ${id}`,
      );
    }
    return ext;
  }

  getFACSExtensionsByBaseAu(baseAuNumber: string): FACSExtension[] {
    return this.facsExtRepo.findByBaseAuNumber(baseAuNumber);
  }

  createFACSExtension(input: CreateFACSExtensionInput): FACSExtension {
    assertUserEditable(input);
    this.logger?.info(
      `[DatabaseEntryService] Creating FACS Extension: ${input.name} (base AU: ${input.baseAuNumber})`,
    );
    return this.facsExtRepo.create(input);
  }

  updateFACSExtension(id: string, input: UpdateFACSExtensionInput): FACSExtension {
    assertUserEditable(this.getFACSExtension(id));
    assertUserEditable(input);
    this.logger?.info(`[DatabaseEntryService] Updating FACS Extension: ${id}`);
    return this.facsExtRepo.update(id, input);
  }

  softDeleteFACSExtension(id: string): void {
    assertUserEditable(this.getFACSExtension(id));
    this.logger?.info(`[DatabaseEntryService] Soft-deleting FACS Extension: ${id}`);
    this.facsExtRepo.softDelete(id);
  }

  // ================================================================
  // Expression
  // ================================================================

  listExpressions(): Expression[] {
    return this.expressionRepo.findAll();
  }

  getExpression(id: string): Expression {
    const expr = this.expressionRepo.findById(id);
    if (!expr) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${id}`,
      );
    }
    return expr;
  }

  getExpressionsByCategory(category: string): Expression[] {
    return this.expressionRepo.findByCategory(category);
  }

  createExpression(input: CreateExpressionInput): Expression {
    this.logger?.info(`[DatabaseEntryService] Creating Expression: ${input.name}`);
    assertNoBuiltInEscalation(input.isBuiltIn);
    return this.expressionRepo.create(input);
  }

  updateExpression(id: string, input: UpdateExpressionInput): Expression {
    this.logger?.info(`[DatabaseEntryService] Updating Expression: ${id}`);
    const existing = this.expressionRepo.findById(id);
    if (existing) assertExpressionMutable(existing);
    assertNoBuiltInEscalation(input.isBuiltIn);
    return this.expressionRepo.update(id, input);
  }

  softDeleteExpression(id: string): void {
    this.logger?.info(`[DatabaseEntryService] Soft-deleting Expression: ${id}`);
    const existing = this.expressionRepo.findById(id);
    if (existing) assertExpressionDeletable(existing);
    this.expressionRepo.softDelete(id);
  }

  // ================================================================
  // Action
  // ================================================================

  listActions(): Action[] {
    return this.actionRepo.findAll();
  }

  getAction(id: string): Action {
    const action = this.actionRepo.findById(id);
    if (!action) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_NOT_FOUND,
        `Action not found: ${id}`,
      );
    }
    return action;
  }

  getActionsByCategory(category: string): Action[] {
    return this.actionRepo.findByCategory(category);
  }

  getActionsByBodyRegion(bodyRegion: string): Action[] {
    return this.actionRepo.findByBodyRegion(bodyRegion);
  }

  createAction(input: CreateActionInput): Action {
    assertUserEditable(input);
    this.logger?.info(`[DatabaseEntryService] Creating Action: ${input.name}`);
    return this.actionRepo.create(input);
  }

  updateAction(id: string, input: UpdateActionInput): Action {
    assertUserEditable(this.getAction(id));
    assertUserEditable(input);
    this.logger?.info(`[DatabaseEntryService] Updating Action: ${id}`);
    return this.actionRepo.update(id, input);
  }

  softDeleteAction(id: string): void {
    assertUserEditable(this.getAction(id));
    this.logger?.info(`[DatabaseEntryService] Soft-deleting Action: ${id}`);
    this.actionRepo.softDelete(id);
  }

  // ================================================================
  // Action Sequence
  // ================================================================

  listActionSequences(): ActionSequence[] {
    return this.actionSeqRepo.findAll();
  }

  getActionSequence(id: string): ActionSequence {
    const seq = this.actionSeqRepo.findById(id);
    if (!seq) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_SEQUENCE_NOT_FOUND,
        `Action Sequence not found: ${id}`,
      );
    }
    return seq;
  }

  createActionSequence(input: CreateActionSequenceInput): ActionSequence {
    this.logger?.info(`[DatabaseEntryService] Creating Action Sequence: ${input.actionId}`);
    return this.actionSeqRepo.create(input);
  }

  updateActionSequence(id: string, input: UpdateActionSequenceInput): ActionSequence {
    this.logger?.info(`[DatabaseEntryService] Updating Action Sequence: ${id}`);
    return this.actionSeqRepo.update(id, input);
  }

  softDeleteActionSequence(id: string): void {
    this.logger?.info(`[DatabaseEntryService] Soft-deleting Action Sequence: ${id}`);
    this.actionSeqRepo.softDelete(id);
  }

  // ================================================================
  // Dialogue Case + Turns (M08-A16: delegated to DialogueCaseService)
  // ================================================================

  listDialogueCases(): DialogueCase[] {
    return this.dialogueCaseRepo.findAll();
  }

  getDialogueCase(id: string): DialogueCase {
    const dc = this.dialogueCaseRepo.findById(id);
    if (!dc) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `Dialogue Case not found: ${id}`,
      );
    }
    return dc;
  }

  createDialogueCase(input: CreateDialogueCaseInput): DialogueCase {
    this.logger?.info(`[DatabaseEntryService] Creating Dialogue Case`);
    return this.dialogueCaseRepo.create(input);
  }

  updateDialogueCase(id: string, input: UpdateDialogueCaseInput): DialogueCase {
    this.logger?.info(`[DatabaseEntryService] Updating Dialogue Case: ${id}`);
    const result = this.dialogueCaseRepo.update(id, input);
    if (!result) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `Dialogue Case not found: ${id}`,
      );
    }
    return result;
  }

  deleteDialogueCase(id: string): void {
    this.logger?.info(`[DatabaseEntryService] Deleting Dialogue Case (cascade): ${id}`);
    // A16 cascade: turns → slots → case
    this.dialogueTurnRepo.deleteByCaseId(id);
    this.dialogueCaseRepo.delete(id);
  }

  // ---- Dialogue Turns ----

  getDialogueTurns(caseId: string): DialogueTurn[] {
    this.ensureDialogueCaseExists(caseId);
    return this.dialogueTurnRepo.findByCaseId(caseId);
  }

  createDialogueTurn(input: CreateDialogueTurnInput): DialogueTurn {
    this.ensureDialogueCaseExists(input.dialogueCaseId);
    this.logger?.info(
      `[DatabaseEntryService] Creating Dialogue Turn for case ${input.dialogueCaseId}`,
    );
    return this.dialogueTurnRepo.create(input);
  }

  updateDialogueTurn(id: string, input: UpdateDialogueTurnInput): DialogueTurn {
    this.logger?.info(`[DatabaseEntryService] Updating Dialogue Turn: ${id}`);
    const result = this.dialogueTurnRepo.update(id, input);
    if (!result) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_TURN_NOT_FOUND,
        `Dialogue Turn not found: ${id}`,
      );
    }
    return result;
  }

  deleteDialogueTurn(id: string): void {
    this.logger?.info(`[DatabaseEntryService] Deleting Dialogue Turn: ${id}`);
    this.dialogueTurnRepo.delete(id);
  }

  // ================================================================
  // Global Scene Template (M08-A25 upgraded)
  // ================================================================

  listSceneTemplates(): GlobalSceneTemplate[] {
    return this.sceneTemplateRepo.findAll();
  }

  getSceneTemplate(id: string): GlobalSceneTemplate {
    const tmpl = this.sceneTemplateRepo.findById(id);
    if (!tmpl) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.GLOBAL_SCENE_TEMPLATE_NOT_FOUND,
        `Global Scene Template not found: ${id}`,
      );
    }
    return tmpl;
  }

  getSceneTemplateByEntryId(entryId: string): GlobalSceneTemplate | null {
    return this.sceneTemplateRepo.findByEntryId(entryId);
  }

  getSceneTemplatesByArchitecture(architecture: string): GlobalSceneTemplate[] {
    return this.sceneTemplateRepo.findByArchitecture(architecture);
  }

  getSceneTemplatesByLocation(locationHint: string): GlobalSceneTemplate[] {
    return this.sceneTemplateRepo.findByLocationHint(locationHint);
  }

  getSceneTemplateSummary(id: string): SceneTemplateSummary {
    const tmpl = this.getSceneTemplate(id);
    const anchors = this.templateAnchorRepo.findByTemplateId(id);
    const blockingPresets = this.templateBlockingPresetRepo.findByTemplateId(id);
    return {
      id: tmpl.id,
      entryId: tmpl.entryId,
      name: tmpl.name,
      description: tmpl.description,
      architecture: tmpl.architecture,
      anchorCount: anchors.length,
      blockingPresetCount: blockingPresets.length,
      isBuiltIn: tmpl.isBuiltIn,
      sortOrder: tmpl.sortOrder,
      createdAt: tmpl.createdAt,
      updatedAt: tmpl.updatedAt,
    };
  }

  getSceneTemplateDetail(id: string): SceneTemplateDetail {
    const templateId = this.sceneTemplateRepo.findById(id)?.id ?? this.sceneTemplateRepo.findByEntryId(id)?.id ?? id;
    const tmpl = this.getSceneTemplate(templateId);
    const anchors = this.templateAnchorRepo
      .findByTemplateId(templateId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
    const blockingPresets = this.templateBlockingPresetRepo
      .findByTemplateId(templateId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
    // Collect all child collections across all presets (flat, sorted)
    const allParticipantSlots: TemplateParticipantSlot[] = [];
    const allActorMarks: TemplateActorMark[] = [];
    const allMovementPaths: TemplateMovementPath[] = [];
    const allActionAxes: TemplateActionAxis[] = [];
    const allCameraSetups: TemplateCameraSetup[] = [];
    const allInteractionPoints: TemplateInteractionPoint[] = [];
    const allImpactPoints: TemplateImpactPoint[] = [];
    for (const preset of blockingPresets) {
      allParticipantSlots.push(...this.templateParticipantSlotRepo.findByPresetId(preset.id));
      allActorMarks.push(...this.templateActorMarkRepo.findByPresetId(preset.id));
      allMovementPaths.push(...this.templateMovementPathRepo.findByPresetId(preset.id));
      allActionAxes.push(...this.templateActionAxisRepo.findByPresetId(preset.id));
      allCameraSetups.push(...this.templateCameraSetupRepo.findByPresetId(preset.id));
      allInteractionPoints.push(...this.templateInteractionPointRepo.findByPresetId(preset.id));
      allImpactPoints.push(...this.templateImpactPointRepo.findByPresetId(preset.id));
    }
    return {
      template: tmpl,
      anchors,
      blockingPresets,
      participantSlots: allParticipantSlots.sort(
        (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
      ),
      actorMarks: allActorMarks.sort(
        (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
      ),
      movementPaths: allMovementPaths.sort(
        (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
      ),
      actionAxes: allActionAxes.sort(
        (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
      ),
      cameraSetups: allCameraSetups.sort(
        (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
      ),
      interactionPoints: allInteractionPoints.sort(
        (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
      ),
      impactPoints: allImpactPoints.sort(
        (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
      ),
      // A31: Stable lightweight asset references from t_database_entry_asset_ref (Global DB)
      assetRefs: tmpl.entryId ? this.assetRefRepo.findByEntryId(tmpl.entryId) : [],
    };
  }

  // S4: Aggregate Root atomic creation (Entry + Template + Children in one transaction)
  createSceneTemplateWithEntry(input: CreateSceneTemplateWithEntryInput): SceneTemplateDetail {
    assertUserEditable(input.entry);
    this.logger?.info(
      `[DatabaseEntryService] Creating Scene Template with entry: ${input.entry.name}`,
    );

    const createTxn = this.db.transaction(() => {
      // 1. Create DatabaseEntry with entryType forced to SCENE_TEMPLATE
      const entry = this.entryRepo.create({
        ...input.entry,
        entryType: 'SCENE_TEMPLATE',
        category: input.entry.category,
      });

      // 2. Create template with entryId linking to the new entry
      const template = this.sceneTemplateRepo.create({
        ...input.template,
        entryId: entry.id,
      });

      // 3. Create anchors (template-level)
      const anchors = (input.anchors ?? [])
        .map((a) => this.templateAnchorRepo.create({ ...a, templateId: template.id }))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

      // 4. Create blocking presets with children (preset-level)
      const allParticipantSlots: TemplateParticipantSlot[] = [];
      const allActorMarks: TemplateActorMark[] = [];
      const allMovementPaths: TemplateMovementPath[] = [];
      const allActionAxes: TemplateActionAxis[] = [];
      const allCameraSetups: TemplateCameraSetup[] = [];
      const allInteractionPoints: TemplateInteractionPoint[] = [];
      const allImpactPoints: TemplateImpactPoint[] = [];

      const blockingPresets = (input.blockingPresets ?? [])
        .map((bpInput) => {
          const preset = this.templateBlockingPresetRepo.create({
            ...bpInput.preset,
            templateId: template.id,
          });
          allParticipantSlots.push(
            ...(bpInput.participantSlots ?? []).map((s) =>
              this.templateParticipantSlotRepo.create({ ...s, presetId: preset.id }),
            ),
          );
          allActorMarks.push(
            ...(bpInput.actorMarks ?? []).map((m) =>
              this.templateActorMarkRepo.create({ ...m, presetId: preset.id }),
            ),
          );
          allMovementPaths.push(
            ...(bpInput.movementPaths ?? []).map((p) =>
              this.templateMovementPathRepo.create({ ...p, presetId: preset.id }),
            ),
          );
          allActionAxes.push(
            ...(bpInput.actionAxes ?? []).map((ax) =>
              this.templateActionAxisRepo.create({ ...ax, presetId: preset.id }),
            ),
          );
          allCameraSetups.push(
            ...(bpInput.cameraSetups ?? []).map((cs) =>
              this.templateCameraSetupRepo.create({ ...cs, presetId: preset.id }),
            ),
          );
          allInteractionPoints.push(
            ...(bpInput.interactionPoints ?? []).map((ip) =>
              this.templateInteractionPointRepo.create({ ...ip, presetId: preset.id }),
            ),
          );
          allImpactPoints.push(
            ...(bpInput.impactPoints ?? []).map((ip) =>
              this.templateImpactPointRepo.create({ ...ip, presetId: preset.id }),
            ),
          );
          return preset;
        })
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

      const sortByOrderAndId = <T extends { sortOrder: number; id: string }>(arr: T[]): T[] =>
        arr.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

      return {
        template,
        anchors,
        blockingPresets,
        participantSlots: sortByOrderAndId(allParticipantSlots),
        actorMarks: sortByOrderAndId(allActorMarks),
        movementPaths: sortByOrderAndId(allMovementPaths),
        actionAxes: sortByOrderAndId(allActionAxes),
        cameraSetups: sortByOrderAndId(allCameraSetups),
        interactionPoints: sortByOrderAndId(allInteractionPoints),
        impactPoints: sortByOrderAndId(allImpactPoints),
        // A31: Stable lightweight asset references from t_database_entry_asset_ref (Global DB)
        assetRefs: template.entryId ? this.assetRefRepo.findByEntryId(template.entryId) : [],
      };
    });

    return createTxn();
  }

  // S6: Transaction-based full creation (template + children)
  createSceneTemplateWithChildren(input: CreateSceneTemplateFullInput): SceneTemplateDetail {
    this.logger?.info(
      `[DatabaseEntryService] Creating Scene Template with children: ${input.template.name}`,
    );
    // Validate entryId if provided
    if (input.template.entryId) {
      this.validateSceneTemplateEntry(input.template.entryId);
    }

    const createTxn = this.db.transaction(() => {
      // 1. Create template
      const template = this.sceneTemplateRepo.create(input.template);

      // 2. Create anchors (template-level)
      const anchors = (input.anchors ?? [])
        .map((a) => this.templateAnchorRepo.create({ ...a, templateId: template.id }))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

      // 3. Create blocking presets with children (preset-level)
      const allParticipantSlots: TemplateParticipantSlot[] = [];
      const allActorMarks: TemplateActorMark[] = [];
      const allMovementPaths: TemplateMovementPath[] = [];
      const allActionAxes: TemplateActionAxis[] = [];
      const allCameraSetups: TemplateCameraSetup[] = [];
      const allInteractionPoints: TemplateInteractionPoint[] = [];
      const allImpactPoints: TemplateImpactPoint[] = [];

      const blockingPresets = (input.blockingPresets ?? [])
        .map((bpInput) => {
          const preset = this.templateBlockingPresetRepo.create({
            ...bpInput.preset,
            templateId: template.id,
          });
          allParticipantSlots.push(
            ...(bpInput.participantSlots ?? []).map((s) =>
              this.templateParticipantSlotRepo.create({ ...s, presetId: preset.id }),
            ),
          );
          allActorMarks.push(
            ...(bpInput.actorMarks ?? []).map((m) =>
              this.templateActorMarkRepo.create({ ...m, presetId: preset.id }),
            ),
          );
          allMovementPaths.push(
            ...(bpInput.movementPaths ?? []).map((p) =>
              this.templateMovementPathRepo.create({ ...p, presetId: preset.id }),
            ),
          );
          allActionAxes.push(
            ...(bpInput.actionAxes ?? []).map((ax) =>
              this.templateActionAxisRepo.create({ ...ax, presetId: preset.id }),
            ),
          );
          allCameraSetups.push(
            ...(bpInput.cameraSetups ?? []).map((cs) =>
              this.templateCameraSetupRepo.create({ ...cs, presetId: preset.id }),
            ),
          );
          allInteractionPoints.push(
            ...(bpInput.interactionPoints ?? []).map((ip) =>
              this.templateInteractionPointRepo.create({ ...ip, presetId: preset.id }),
            ),
          );
          allImpactPoints.push(
            ...(bpInput.impactPoints ?? []).map((ip) =>
              this.templateImpactPointRepo.create({ ...ip, presetId: preset.id }),
            ),
          );
          return preset;
        })
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

      const sortByOrderAndId = <T extends { sortOrder: number; id: string }>(arr: T[]): T[] =>
        arr.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

      return {
        template,
        anchors,
        blockingPresets,
        participantSlots: sortByOrderAndId(allParticipantSlots),
        actorMarks: sortByOrderAndId(allActorMarks),
        movementPaths: sortByOrderAndId(allMovementPaths),
        actionAxes: sortByOrderAndId(allActionAxes),
        cameraSetups: sortByOrderAndId(allCameraSetups),
        interactionPoints: sortByOrderAndId(allInteractionPoints),
        impactPoints: sortByOrderAndId(allImpactPoints),
        // A31: Stable lightweight asset references from t_database_entry_asset_ref (Global DB)
        assetRefs: template.entryId ? this.assetRefRepo.findByEntryId(template.entryId) : [],
      };
    });

    return createTxn();
  }

  createSceneTemplate(input: CreateGlobalSceneTemplateInput): GlobalSceneTemplate {
    this.logger?.info(`[DatabaseEntryService] Creating Scene Template: ${input.name}`);
    // §3: Validate entryId if provided
    if (input.entryId) {
      this.validateSceneTemplateEntry(input.entryId);
    }
    return this.sceneTemplateRepo.create(input);
  }

  updateSceneTemplate(id: string, input: UpdateGlobalSceneTemplateInput): GlobalSceneTemplate {
    this.logger?.info(`[DatabaseEntryService] Updating Scene Template: ${id}`);
    // §3: Validate entryId if changing
    if (input.entryId !== undefined && input.entryId !== null) {
      this.validateSceneTemplateEntry(input.entryId);
    }
    return this.sceneTemplateRepo.update(id, input);
  }

  softDeleteSceneTemplate(id: string): void {
    this.logger?.info(`[DatabaseEntryService] Soft-deleting Scene Template: ${id}`);
    this.sceneTemplateRepo.softDelete(id);
  }

  archiveSceneTemplate(id: string): void {
    this.softDeleteSceneTemplate(id);
  }

  restoreSceneTemplate(id: string): GlobalSceneTemplate {
    // Soft-restore: clear deleted_at by re-updating
    this.logger?.info(`[DatabaseEntryService] Restoring Scene Template: ${id}`);
    // Note: restore semantics follow DatabaseEntry lifecycle
    return this.sceneTemplateRepo.update(id, {});
  }

  private validateSceneTemplateEntry(entryId: string): void {
    const entry = this.entryRepo.findById(entryId);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.GLOBAL_SCENE_TEMPLATE_ENTRY_REQUIRED,
        `DatabaseEntry not found for entryId: ${entryId}`,
      );
    }
    // Scope is implicit: entries in GLOBAL DB are GLOBAL scope (no scope field on DatabaseEntry)
    if (entry.entryType !== 'SCENE_TEMPLATE') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.GLOBAL_SCENE_TEMPLATE_ENTRY_REQUIRED,
        `Scene Template entryId must reference a SCENE_TEMPLATE category entry, got: ${entry.category}`,
      );
    }
  }

  // ================================================================
  // Private Helpers
  // ================================================================

  private ensureEntryExists(id: string): void {
    const entry = this.entryRepo.findById(id);
    if (!entry) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `Database Entry not found: ${id}`,
      );
    }
  }

  private ensureDialogueCaseExists(id: string): void {
    const dc = this.dialogueCaseRepo.findById(id);
    if (!dc) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DIALOGUE_CASE_NOT_FOUND,
        `Dialogue Case not found: ${id}`,
      );
    }
  }
}
