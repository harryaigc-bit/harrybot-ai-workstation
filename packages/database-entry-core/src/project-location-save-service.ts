/**
 * Project Location → Global Scene Template Service (M08-A27)
 *
 * "Save as Template" — copies a Project Location to a Global Scene Template.
 *
 * A27 Key Rules:
 * - COPY ONCE: each save operation produces an independent Global template.
 *   The same Project Location can be saved multiple times. Each save gets
 *   new UUIDs and is fully independent.
 * - Independent after save: no automatic sync between Project and Global
 * - New UUIDs for all entities (Entry, Template, Anchors, Presets, children)
 * - Provenance stored in GlobalSceneTemplate.metadata (NOT in t_asset_link)
 * - A26 provenance NOT propagated (§30): if source Location was created by
 *   A26 from a Global Template, that provenance is stripped from the new
 *   Global Template. The new template is a fresh independent entity.
 * - No Project ownership in Global payload (§29)
 * - No SceneEnvironmentState (§16)
 * - No Shot/Segment (§26)
 * - No StoryScene refs (§27)
 * - No ScriptReference (§28)
 * - No Character IDs in blocking (§20): only generic participant slots
 * - Atomic transaction: all Global DB writes succeed or all fail
 * - No IPC, no UI, no World Map, no M10 Shot
 *
 * Transaction Boundary (§44):
 * - PROJECT DB = READ SOURCE (snapshot read, no transaction needed)
 * - GLOBAL DB = WRITE DESTINATION (atomic transaction)
 * - No cross-DB transaction
 *
 * Source Truth (§3):
 * - Uses LocationRepository, SpatialAnchorRepository, BlockingPresetRepository
 *   from @hairuibo/database (Project scope)
 * - Does NOT create a second Location reader
 *
 * Destination Truth (§4):
 * - Uses DatabaseEntryRepository, GlobalSceneTemplateRepository,
 *   TemplateSpatialAnchorRepository, TemplateBlockingPresetRepository,
 *   and 7 child repos from database-entry-core (Global scope)
 * - Does NOT bypass DatabaseEntry
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  ProjectLocationSaveProvenance,
  ProjectLocationSaveInput,
  ProjectLocationSaveResult,
} from '@hairuibo/shared-types';
import { DatabaseEntryTagRepository } from './database-entry-tag-repository';
import { DatabaseEntryAssetRefRepository } from './database-entry-asset-ref-repository';
import { TemplateSpatialAnchorRepository } from './template-spatial-anchor-repository';
import { TemplateBlockingPresetRepository } from './template-blocking-preset-repository';
import { TemplateParticipantSlotRepository } from './template-participant-slot-repository';
import { TemplateActorMarkRepository } from './template-actor-mark-repository';
import { TemplateMovementPathRepository } from './template-movement-path-repository';
import { TemplateActionAxisRepository } from './template-action-axis-repository';
import { TemplateCameraSetupRepository } from './template-camera-setup-repository';
import { TemplateInteractionPointRepository } from './template-interaction-point-repository';
import { TemplateImpactPointRepository } from './template-impact-point-repository';

// ---- Source Snapshot Types (read from Project DB) ----

/** Read from t_location in Project DB */
interface LocationSnapshot {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly type: string;
  readonly indoorOutdoor: string;
  readonly description: string | null;
  readonly architectureSummary: string | null;
  readonly dimensionsJson: string | null;
  readonly scaleMetadataJson: string | null;
  readonly visualTraitsJson: string | null;
  readonly baseEnvironmentJson: string | null;
  readonly metadata: string | null;
  readonly archiveStatus: string;
  readonly sortOrder: number;
}

/** Read from t_spatial_anchor in Project DB */
interface AnchorSnapshot {
  readonly id: string;
  readonly locationId: string;
  readonly type: string;
  readonly name: string;
  readonly positionX: number | null;
  readonly positionY: number | null;
  readonly positionZ: number | null;
  readonly facingYaw: number | null;
  readonly facingPitch: number | null;
  readonly facingRoll: number | null;
  readonly dimensionsWidth: number | null;
  readonly dimensionsHeight: number | null;
  readonly dimensionsDepth: number | null;
  readonly fixed: number;
  readonly assetRef: string | null;
  readonly description: string | null;
  readonly sortOrder: number;
}

/** Read from t_blocking_preset in Project DB */
interface PresetSnapshot {
  readonly id: string;
  readonly locationId: string;
  readonly name: string;
  readonly description: string | null;
  readonly isDefault: number;
  readonly sortOrder: number;
}

/** Read from t_blocking_participant_slot in Project DB */
interface SlotSnapshot {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly label: string;
  readonly role: string | null;
  readonly sortOrder: number;
}

/** Read from t_blocking_actor_mark in Project DB */
interface MarkSnapshot {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly kind: string;
  readonly positionX: number | null;
  readonly positionY: number | null;
  readonly positionZ: number | null;
  readonly facingYaw: number | null;
  readonly facingPitch: number | null;
  readonly facingRoll: number | null;
  readonly hold: string | null;
  readonly time: number | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Read from t_blocking_movement_path in Project DB */
interface PathSnapshot {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly orderedPointsJson: string;
  readonly direction: string | null;
  readonly startTime: number | null;
  readonly endTime: number | null;
  readonly speed: number | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Read from t_blocking_action_axis in Project DB */
interface AxisSnapshot {
  readonly id: string;
  readonly presetId: string;
  readonly startX: number;
  readonly startY: number;
  readonly startZ: number | null;
  readonly endX: number;
  readonly endY: number;
  readonly endZ: number | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Read from t_blocking_camera_setup in Project DB */
interface CameraSnapshot {
  readonly id: string;
  readonly presetId: string;
  readonly cameraSlot: string;
  readonly positionX: number | null;
  readonly positionY: number | null;
  readonly positionZ: number | null;
  readonly facingYaw: number | null;
  readonly facingPitch: number | null;
  readonly facingRoll: number | null;
  readonly targetPositionJson: string | null;
  readonly shotSize: string | null;
  readonly lensRef: string | null;
  readonly movement: string | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Read from t_blocking_interaction_point in Project DB */
interface InteractionSnapshot {
  readonly id: string;
  readonly presetId: string;
  readonly positionX: number | null;
  readonly positionY: number | null;
  readonly positionZ: number | null;
  readonly participantSlotIdsJson: string;
  readonly type: string | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Read from t_blocking_impact_point in Project DB */
interface ImpactSnapshot {
  readonly id: string;
  readonly presetId: string;
  readonly positionX: number | null;
  readonly positionY: number | null;
  readonly positionZ: number | null;
  readonly participantSlotIdsJson: string;
  readonly type: string | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Full aggregate snapshot of a Project Location */
interface LocationAggregateSnapshot {
  readonly location: LocationSnapshot;
  readonly anchors: readonly AnchorSnapshot[];
  readonly presets: readonly PresetSnapshot[];
  readonly slots: Readonly<Record<string, readonly SlotSnapshot[]>>;
  readonly marks: Readonly<Record<string, readonly MarkSnapshot[]>>;
  readonly paths: Readonly<Record<string, readonly PathSnapshot[]>>;
  readonly axes: Readonly<Record<string, readonly AxisSnapshot[]>>;
  readonly cameras: Readonly<Record<string, readonly CameraSnapshot[]>>;
  readonly interactions: Readonly<Record<string, readonly InteractionSnapshot[]>>;
  readonly impacts: Readonly<Record<string, readonly ImpactSnapshot[]>>;
}

// ---- Metadata whitelist for reusable fields (§31) ----

/** Keys allowed in Global template metadata from Location metadata */
const METADATA_WHITELIST: ReadonlySet<string> = new Set([
  // No project ownership, no sceneTemplateCopyProvenance, no scene refs
  // Add specific reusable keys here as needed in future
]);

/** Base-environment keys that describe the STABLE baseline of a Location (A18 + A27 baseline). */
const GENERIC_BASE_ENVIRONMENT_KEYS: ReadonlySet<string> = new Set([
  // A18 LocationBaseEnvironment
  'architecturalStyle',
  'permanentFixtures',
  'structuralMaterials',
  'defaultAmbientLevel',
  'permanentAtmosphere',
  'customProperties',
  // A27 baseline keys
  'ambientLightLevel',
  'ambientSoundLevel',
  'lightingType',
  'environmentType',
  'terrainType',
]);

/** Scene-specific state that belongs to SceneEnvironmentState, never to a template (§14). */
const TRANSIENT_ENVIRONMENT_KEYS: ReadonlySet<string> = new Set([
  'weather',
  'timeofday',
  'season',
  'rain',
  'snow',
  'fog',
  'smoke',
  'damage',
  'temporarydressing',
  'fire',
  'flood',
  'crowddensity',
]);

// ---- Dependencies ----

/**
 * Dependencies for ProjectLocationSaveService.
 *
 * Requires both Project DB (read source Location) and Global DB (write template).
 * This cross-database access is provided via dependency injection.
 */
export interface ProjectLocationSaveServiceDeps {
  /** Project DB connection (read-only for Location data) */
  readonly projectDb: Database.Database;
  /** Global DB connection (read-write for creating template) */
  readonly globalDb: Database.Database;
}

// ---- Service ----

export class ProjectLocationSaveService {
  private readonly projectDb: Database.Database;
  private readonly globalDb: Database.Database;

  // Global repos (write destination)
  private readonly tagRepo: DatabaseEntryTagRepository;
  private readonly assetRefRepo: DatabaseEntryAssetRefRepository;
  private readonly anchorRepo: TemplateSpatialAnchorRepository;
  private readonly presetRepo: TemplateBlockingPresetRepository;
  private readonly slotRepo: TemplateParticipantSlotRepository;
  private readonly markRepo: TemplateActorMarkRepository;
  private readonly pathRepo: TemplateMovementPathRepository;
  private readonly axisRepo: TemplateActionAxisRepository;
  private readonly cameraRepo: TemplateCameraSetupRepository;
  private readonly interactionRepo: TemplateInteractionPointRepository;
  private readonly impactRepo: TemplateImpactPointRepository;

  constructor(deps: ProjectLocationSaveServiceDeps) {
    this.projectDb = deps.projectDb;
    this.globalDb = deps.globalDb;

    this.tagRepo = new DatabaseEntryTagRepository(this.globalDb);
    this.assetRefRepo = new DatabaseEntryAssetRefRepository(this.globalDb);
    this.anchorRepo = new TemplateSpatialAnchorRepository(this.globalDb);
    this.presetRepo = new TemplateBlockingPresetRepository(this.globalDb);
    this.slotRepo = new TemplateParticipantSlotRepository(this.globalDb);
    this.markRepo = new TemplateActorMarkRepository(this.globalDb);
    this.pathRepo = new TemplateMovementPathRepository(this.globalDb);
    this.axisRepo = new TemplateActionAxisRepository(this.globalDb);
    this.cameraRepo = new TemplateCameraSetupRepository(this.globalDb);
    this.interactionRepo = new TemplateInteractionPointRepository(this.globalDb);
    this.impactRepo = new TemplateImpactPointRepository(this.globalDb);
  }

  // ================================================================
  // Public API
  // ================================================================

  /**
   * Save a Project Location as a Global Scene Template.
   *
   * A27 Rules:
   * - COPY ONCE: each save produces an independent Global template.
   *   Same Location can be saved multiple times (§40).
   * - Atomic: all Global DB writes wrapped in a transaction
   * - New UUIDs: all entities get fresh UUIDs
   * - Provenance: stored in GlobalSceneTemplate.metadata
   * - A26 provenance NOT propagated (§30)
   * - No Project ownership in Global payload (§29)
   * - No SceneEnvironmentState (§16)
   * - No Shot/Segment (§26)
   * - No StoryScene refs (§27)
   * - No ScriptReference (§28)
   * - No Character IDs (§20)
   *
   * @param input - Save operation parameters
   * @returns ProjectLocationSaveResult with new IDs and provenance
   */
  saveAsTemplate(input: ProjectLocationSaveInput): ProjectLocationSaveResult {
    // 1. Validate source Location exists and belongs to project (§7)
    const location = this.readLocation(input.locationId, input.projectId);
    if (!location) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_SOURCE_NOT_FOUND,
        `Location not found: ${input.locationId} in project ${input.projectId}`,
      );
    }

    // 1b. Reject archived source by default (§7)
    if (location.archiveStatus === 'ARCHIVED') {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_VALIDATION_FAILED,
        `Cannot save archived Location as template: ${input.locationId}`,
      );
    }

    // 2. Read stable source snapshot from Project DB (§8)
    const snapshot = this.readSnapshot(location);

    // 3. Sanitize metadata (§30, §31): strip A26 provenance and project ownership
    this.sanitizeMetadata(location.metadata);

    // 4. Build provenance
    const savedAt = nowIso();
    const provenance: ProjectLocationSaveProvenance = {
      sourceScope: 'PROJECT',
      sourceProjectId: input.projectId,
      sourceLocationId: input.locationId,
      sourceLocationName: location.name,
      savedAt,
      saveMode: 'COPY_ONCE',
    };

    // 4b. Validate selectedAssets BEFORE transaction (§34-35)
    // Validation must happen outside the transaction to preserve specific error codes (E_1503/E_1504).
    // If thrown inside the transaction, they would be caught and re-thrown as E_1505.
    const validatedAssets: Array<{ assetRef: string; label?: string; assetEntryId: string }> = [];
    if (input.selectedAssets && input.selectedAssets.length > 0) {
      for (const selectedAsset of input.selectedAssets) {
        // Validate: asset must exist in project t_asset table (§34)
        const assetRow = this.projectDb
          .prepare('SELECT id, lifecycle_state FROM t_asset WHERE id = ? AND project_id = ?')
          .get(selectedAsset.assetRef, input.projectId) as Record<string, unknown> | undefined;
        if (!assetRow) {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_ASSET_NOT_FOUND,
            'Selected asset not found: ' +
              selectedAsset.assetRef +
              ' in project ' +
              input.projectId,
          );
        }

        // Validate: asset must have an existing GLOBAL_DATABASE link (§35)
        // Also capture external_entity_id (= Global DatabaseEntry ID for the asset)
        // which is needed to write t_database_entry_asset_ref in Global DB
        const existingLink = this.projectDb
          .prepare(
            'SELECT id, external_entity_id FROM t_asset_link WHERE local_asset_id = ? AND project_id = ? AND external_scope = ? AND link_state = ?',
          )
          .get(selectedAsset.assetRef, input.projectId, 'GLOBAL_DATABASE', 'LINKED') as
          Record<string, unknown> | undefined;
        if (!existingLink) {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_ASSET_NOT_GLOBALLY_LINKED,
            'Selected asset not globally linked: ' +
              selectedAsset.assetRef +
              ' (no GLOBAL_DATABASE/LINKED entry in t_asset_link)',
          );
        }

        validatedAssets.push({
          assetRef: selectedAsset.assetRef,
          label: selectedAsset.label,
          assetEntryId: existingLink['external_entity_id'] as string,
        });
      }
    }

    // 5. Allocate new IDs and execute in Global DB transaction
    const anchorIdMap: Record<string, string> = {};
    const presetIdMap: Record<string, string> = {};
    let entryId = '';
    let templateId = '';
    let anchorCount = 0;
    let presetCount = 0;
    let tagCount = 0;
    let assetCount = 0;

    const transaction = this.globalDb.transaction(() => {
      // 5a. Create DatabaseEntry (§9, §10)
      entryId = generateUuid();
      const now = nowIso();
      this.globalDb
        .prepare(
          `INSERT INTO t_database_entry (id, entry_type, category, name, description, source_identity, source_type, source_version, source_fingerprint, is_built_in, sort_order, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          entryId,
          'SCENE_TEMPLATE',
          input.category ?? 'SCENE_TEMPLATE',
          input.name ?? location.name,
          input.description ?? location.description ?? null,
          'USER_CREATED',
          'PROJECT_LOCATION_SAVE',
          null, // sourceVersion
          null, // sourceFingerprint
          0, // isBuiltIn
          0, // sortOrder
          JSON.stringify({ projectLocationSaveProvenance: provenance }), // metadata
          now,
          now,
        );

      // 5b. Create GlobalSceneTemplate (§11)
      templateId = generateUuid();
      const templateNow = nowIso();

      // Map Location fields → GlobalSceneTemplate (§11-15)
      const architecture = location.architectureSummary ?? null;
      const spatialStructureJson = this.buildSpatialStructureJson(snapshot);
      const baseEnvironmentJson = this.sanitizeBaseEnvironment(location.baseEnvironmentJson);
      const visualTraitsJson = location.visualTraitsJson ?? null;
      const locationHint = this.buildLocationHint(location.type, location.indoorOutdoor);

      this.globalDb
        .prepare(
          `INSERT INTO t_global_scene_template (id, name, description, entry_id, architecture, spatial_structure_json, base_environment_json, visual_traits_json, location_hint, time_of_day, scene_structure_json, is_built_in, sort_order, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          templateId,
          input.name ?? location.name,
          input.description ?? location.description ?? null,
          entryId,
          architecture,
          spatialStructureJson,
          baseEnvironmentJson,
          visualTraitsJson,
          locationHint,
          null, // timeOfDay: NOT saved per §14
          null, // sceneStructureJson: deprecated, use spatialStructureJson
          0, // isBuiltIn
          0, // sortOrder
          JSON.stringify({ projectLocationSaveProvenance: provenance }),
          templateNow,
          templateNow,
        );

      // 5c. Create TemplateSpatialAnchors (§17, §18)
      for (const anchor of snapshot.anchors) {
        // Sanitize: strip project-only assetRef (§18)
        const sanitizedAssetRef = this.sanitizeAnchorAssetRef(anchor.assetRef);
        const created = this.anchorRepo.create({
          templateId,
          type: anchor.type,
          name: anchor.name,
          positionX: anchor.positionX ?? undefined,
          positionY: anchor.positionY ?? undefined,
          positionZ: anchor.positionZ ?? undefined,
          facingYaw: anchor.facingYaw ?? undefined,
          facingPitch: anchor.facingPitch ?? undefined,
          facingRoll: anchor.facingRoll ?? undefined,
          dimensionsWidth: anchor.dimensionsWidth ?? undefined,
          dimensionsHeight: anchor.dimensionsHeight ?? undefined,
          dimensionsDepth: anchor.dimensionsDepth ?? undefined,
          fixed: anchor.fixed,
          assetRef: sanitizedAssetRef ?? undefined,
          description: anchor.description ?? undefined,
          sortOrder: anchor.sortOrder,
        });
        anchorIdMap[anchor.id] = created.id;
        anchorCount++;
      }

      // 5d. Create TemplateBlockingPresets with children (§19-25)
      for (const preset of snapshot.presets) {
        const createdPreset = this.presetRepo.create({
          templateId,
          name: preset.name,
          description: preset.description ?? undefined,
          isDefault: preset.isDefault,
          sortOrder: preset.sortOrder,
        });
        const newPresetId = createdPreset.id;
        presetIdMap[preset.id] = newPresetId;
        presetCount++;

        // 5d-i. Participant Slots (§21): strip Character bindings, keep generic
        const slots = snapshot.slots[preset.id] ?? [];
        for (const slot of slots) {
          // §20: Character IDs must be cleared — slot only has generic label/role
          this.slotRepo.create({
            presetId: newPresetId,
            slotId: slot.slotId, // generic slot ID (e.g., "主角", "对手")
            label: slot.label,
            role: slot.role ?? undefined,
            sortOrder: slot.sortOrder,
          });
        }

        // 5d-ii. Actor Marks (§22): remap slotId, presetId
        const marks = snapshot.marks[preset.id] ?? [];
        for (const mark of marks) {
          const newSlotId = this.remapSlotId(mark.slotId, slots, anchorIdMap);
          this.markRepo.create({
            presetId: newPresetId,
            slotId: newSlotId,
            kind: mark.kind,
            positionX: mark.positionX ?? undefined,
            positionY: mark.positionY ?? undefined,
            positionZ: mark.positionZ ?? undefined,
            facingYaw: mark.facingYaw ?? undefined,
            facingPitch: mark.facingPitch ?? undefined,
            facingRoll: mark.facingRoll ?? undefined,
            hold: mark.hold ?? undefined,
            time: mark.time ?? undefined,
            notes: mark.notes ?? undefined,
            sortOrder: mark.sortOrder,
          });
        }

        // 5d-iii. Movement Paths (§23): remap slotId
        const paths = snapshot.paths[preset.id] ?? [];
        for (const path of paths) {
          const newSlotId = this.remapSlotId(path.slotId, slots, anchorIdMap);
          this.pathRepo.create({
            presetId: newPresetId,
            slotId: newSlotId,
            orderedPointsJson: path.orderedPointsJson,
            direction: path.direction ?? undefined,
            startTime: path.startTime ?? undefined,
            endTime: path.endTime ?? undefined,
            speed: path.speed ?? undefined,
            notes: path.notes ?? undefined,
            sortOrder: path.sortOrder,
          });
        }

        // 5d-iv. Action Axes (§24): no slot/preset remap needed (no slot ref)
        const axes = snapshot.axes[preset.id] ?? [];
        for (const axis of axes) {
          this.axisRepo.create({
            presetId: newPresetId,
            startX: axis.startX,
            startY: axis.startY,
            startZ: axis.startZ ?? undefined,
            endX: axis.endX,
            endY: axis.endY,
            endZ: axis.endZ ?? undefined,
            notes: axis.notes ?? undefined,
            sortOrder: axis.sortOrder,
          });
        }

        // 5d-v. Camera Setups (§25): keep K1/K2/K3 labels, no Shot.id
        const cameras = snapshot.cameras[preset.id] ?? [];
        for (const camera of cameras) {
          this.cameraRepo.create({
            presetId: newPresetId,
            cameraSlot: camera.cameraSlot,
            positionX: camera.positionX ?? undefined,
            positionY: camera.positionY ?? undefined,
            positionZ: camera.positionZ ?? undefined,
            facingYaw: camera.facingYaw ?? undefined,
            facingPitch: camera.facingPitch ?? undefined,
            facingRoll: camera.facingRoll ?? undefined,
            targetPositionJson: camera.targetPositionJson ?? undefined,
            shotSize: camera.shotSize ?? undefined,
            lensRef: camera.lensRef ?? undefined,
            movement: camera.movement ?? undefined,
            notes: camera.notes ?? undefined,
            sortOrder: camera.sortOrder,
          });
        }

        // 5d-vi. Interaction Points (§24): remap participant slot IDs
        const interactions = snapshot.interactions[preset.id] ?? [];
        for (const interaction of interactions) {
          const remappedSlotIdsJson = this.remapParticipantSlotIdsJson(
            interaction.participantSlotIdsJson,
            slots,
          );
          this.interactionRepo.create({
            presetId: newPresetId,
            positionX: interaction.positionX ?? undefined,
            positionY: interaction.positionY ?? undefined,
            positionZ: interaction.positionZ ?? undefined,
            participantSlotIdsJson: remappedSlotIdsJson,
            type: interaction.type ?? undefined,
            notes: interaction.notes ?? undefined,
            sortOrder: interaction.sortOrder,
          });
        }

        // 5d-vii. Impact Points (§24): remap participant slot IDs
        const impacts = snapshot.impacts[preset.id] ?? [];
        for (const impact of impacts) {
          const remappedSlotIdsJson = this.remapParticipantSlotIdsJson(
            impact.participantSlotIdsJson,
            slots,
          );
          this.impactRepo.create({
            presetId: newPresetId,
            positionX: impact.positionX ?? undefined,
            positionY: impact.positionY ?? undefined,
            positionZ: impact.positionZ ?? undefined,
            participantSlotIdsJson: remappedSlotIdsJson,
            type: impact.type ?? undefined,
            notes: impact.notes ?? undefined,
            sortOrder: impact.sortOrder,
          });
        }
      }

      // 5e. Attach tags (§32)
      if (input.selectedTags && input.selectedTags.length > 0) {
        for (const tag of input.selectedTags) {
          this.tagRepo.create({
            entryId,
            tag,
            namespace: 'default',
          });
          tagCount++;
        }
      }

      // 5f. Attach selected reusable assets via t_database_entry_asset_ref (§36-37)
      // A27 Blocker Fix: Write to Global DB t_database_entry_asset_ref instead of
      // Project DB t_asset_link. This eliminates the cross-DB write inside
      // globalDb.transaction() that violated "PROJECT DB = READ SOURCE" (§44).
      // Validation already performed before transaction (see 4b above)
      if (validatedAssets.length > 0) {
        for (const va of validatedAssets) {
          // Create asset reference: new global DatabaseEntry -> asset's Global DatabaseEntry (§36)
          // No physical copy, no DB BLOB, no second Asset truth (§37)
          this.assetRefRepo.create({
            entryId,
            assetEntryId: va.assetEntryId,
            relationshipType: 'REFERENCES',
            label: va.label,
          });
          assetCount++;
        }
      }
      // NOTE: No SceneEnvironmentState creation (§16)
      // NOTE: No Shot/Segment creation (§26)
      // NOTE: No StoryScene binding (§27)
      // NOTE: No ScriptReference (§28)
      // NOTE: No automatic sync (§39)
    });

    try {
      transaction();
    } catch (error) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_TRANSACTION_FAILED,
        `Save-as-template transaction failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return {
      entryId,
      templateId,
      provenance,
      idMap: {
        entryId,
        templateId,
        anchorIdMap,
        presetIdMap,
      },
      anchorCount,
      presetCount,
      tagCount,
      assetCount,
    };
  }

  // ================================================================
  // Private: Source Validation & Snapshot
  // ================================================================

  private readLocation(locationId: string, projectId: string): LocationSnapshot | null {
    const row = this.projectDb
      .prepare(
        `SELECT id, project_id, name, type, indoor_outdoor, description, architecture_summary, dimensions_json, scale_metadata_json, visual_traits_json, base_environment_json, metadata, archive_status, sort_order FROM t_location WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(locationId, projectId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      name: row['name'] as string,
      type: row['type'] as string,
      indoorOutdoor: row['indoor_outdoor'] as string,
      description: row['description'] as string | null,
      architectureSummary: row['architecture_summary'] as string | null,
      dimensionsJson: row['dimensions_json'] as string | null,
      scaleMetadataJson: row['scale_metadata_json'] as string | null,
      visualTraitsJson: row['visual_traits_json'] as string | null,
      baseEnvironmentJson: row['base_environment_json'] as string | null,
      metadata: row['metadata'] as string | null,
      archiveStatus: row['archive_status'] as string,
      sortOrder: (row['sort_order'] ?? 0) as number,
    };
  }

  private readSnapshot(location: LocationSnapshot): LocationAggregateSnapshot {
    // Read SpatialAnchors (§8)
    const anchorRows = this.projectDb
      .prepare(
        `SELECT id, location_id, type, anchor_type, name, position_x, position_y, position_z, position_json, orientation_yaw, orientation_pitch, orientation_roll, dimensions_width, dimensions_height, dimensions_depth, fixed, asset_ref, description, sort_order FROM t_spatial_anchor WHERE location_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC`,
      )
      .all(location.id) as Record<string, unknown>[];
    const anchors: AnchorSnapshot[] = anchorRows.map((r) => {
      const legacy = this.legacyPosition(r['position_json'] as string | null);
      const structured = r['position_x'] !== null && r['position_y'] !== null;
      return {
        id: r['id'] as string,
        locationId: r['location_id'] as string,
        type: (r['type'] ?? r['anchor_type'] ?? 'REFERENCE') as string,
        name: r['name'] as string,
        // structured columns win; the legacy position_json is the fallback (as in the canonical repository)
        positionX: (structured ? r['position_x'] : (legacy?.x ?? null)) as number | null,
        positionY: (structured ? r['position_y'] : (legacy?.y ?? null)) as number | null,
        positionZ: (structured ? r['position_z'] : (legacy?.z ?? null)) as number | null,
        facingYaw: (r['orientation_yaw'] ?? r['facing_yaw']) as number | null,
        facingPitch: (r['orientation_pitch'] ?? r['facing_pitch']) as number | null,
        facingRoll: (r['orientation_roll'] ?? r['facing_roll']) as number | null,
        dimensionsWidth: (r['dimensions_width'] ?? r['dimensions_w']) as number | null,
        dimensionsHeight: (r['dimensions_height'] ?? r['dimensions_h']) as number | null,
        dimensionsDepth: (r['dimensions_depth'] ?? r['dimensions_d']) as number | null,
        fixed: (r['fixed'] ?? 0) as number,
        assetRef: r['asset_ref'] as string | null,
        description: r['description'] as string | null,
        sortOrder: (r['sort_order'] ?? 0) as number,
      };
    });

    // Read BlockingPresets (§8)
    const presetRows = this.projectDb
      .prepare(
        `SELECT id, location_id, name, description, is_default, sort_order FROM t_blocking_preset WHERE location_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC`,
      )
      .all(location.id) as Record<string, unknown>[];
    const presets: PresetSnapshot[] = presetRows.map((r) => ({
      id: r['id'] as string,
      locationId: r['location_id'] as string,
      name: r['name'] as string,
      description: r['description'] as string | null,
      isDefault: (r['is_default'] ?? 0) as number,
      sortOrder: (r['sort_order'] ?? 0) as number,
    }));

    // Read children per preset
    const slots: Record<string, SlotSnapshot[]> = {};
    const marks: Record<string, MarkSnapshot[]> = {};
    const paths: Record<string, PathSnapshot[]> = {};
    const axes: Record<string, AxisSnapshot[]> = {};
    const cameras: Record<string, CameraSnapshot[]> = {};
    const interactions: Record<string, InteractionSnapshot[]> = {};
    const impacts: Record<string, ImpactSnapshot[]> = {};

    for (const preset of presets) {
      slots[preset.id] = this.readSlots(preset.id);
      marks[preset.id] = this.readMarks(preset.id);
      paths[preset.id] = this.readPaths(preset.id);
      axes[preset.id] = this.readAxes(preset.id);
      cameras[preset.id] = this.readCameras(preset.id);
      interactions[preset.id] = this.readInteractions(preset.id);
      impacts[preset.id] = this.readImpacts(preset.id);
    }

    return {
      location,
      anchors,
      presets,
      slots,
      marks,
      paths,
      axes,
      cameras,
      interactions,
      impacts,
    };
  }

  private readSlots(presetId: string): SlotSnapshot[] {
    const rows = this.projectDb
      .prepare(
        `SELECT id, preset_id, slot_id, label, role, sort_order FROM t_blocking_participant_slot WHERE preset_id = ? ORDER BY sort_order ASC`,
      )
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r['id'] as string,
      presetId: r['preset_id'] as string,
      slotId: r['slot_id'] as string,
      label: r['label'] as string,
      role: r['role'] as string | null,
      sortOrder: (r['sort_order'] ?? 0) as number,
    }));
  }

  private readMarks(presetId: string): MarkSnapshot[] {
    const rows = this.projectDb
      .prepare(
        `SELECT id, preset_id, slot_id, kind, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, hold, time, notes, sort_order FROM t_blocking_actor_mark WHERE preset_id = ? ORDER BY sort_order ASC`,
      )
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r['id'] as string,
      presetId: r['preset_id'] as string,
      slotId: r['slot_id'] as string,
      kind: r['kind'] as string,
      positionX: r['position_x'] as number | null,
      positionY: r['position_y'] as number | null,
      positionZ: r['position_z'] as number | null,
      facingYaw: r['facing_yaw'] as number | null,
      facingPitch: r['facing_pitch'] as number | null,
      facingRoll: r['facing_roll'] as number | null,
      hold: r['hold'] as string | null,
      time: r['time'] as number | null,
      notes: r['notes'] as string | null,
      sortOrder: (r['sort_order'] ?? 0) as number,
    }));
  }

  private readPaths(presetId: string): PathSnapshot[] {
    const rows = this.projectDb
      .prepare(
        `SELECT id, preset_id, slot_id, ordered_points_json, direction, start_time, end_time, speed, notes, sort_order FROM t_blocking_movement_path WHERE preset_id = ? ORDER BY sort_order ASC`,
      )
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r['id'] as string,
      presetId: r['preset_id'] as string,
      slotId: r['slot_id'] as string,
      orderedPointsJson: r['ordered_points_json'] as string,
      direction: r['direction'] as string | null,
      startTime: r['start_time'] as number | null,
      endTime: r['end_time'] as number | null,
      speed: r['speed'] as number | null,
      notes: r['notes'] as string | null,
      sortOrder: (r['sort_order'] ?? 0) as number,
    }));
  }

  private readAxes(presetId: string): AxisSnapshot[] {
    const rows = this.projectDb
      .prepare(
        `SELECT id, preset_id, start_x, start_y, start_z, end_x, end_y, end_z, notes, sort_order FROM t_blocking_action_axis WHERE preset_id = ? ORDER BY sort_order ASC`,
      )
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r['id'] as string,
      presetId: r['preset_id'] as string,
      startX: r['start_x'] as number,
      startY: r['start_y'] as number,
      startZ: r['start_z'] as number | null,
      endX: r['end_x'] as number,
      endY: r['end_y'] as number,
      endZ: r['end_z'] as number | null,
      notes: r['notes'] as string | null,
      sortOrder: (r['sort_order'] ?? 0) as number,
    }));
  }

  private readCameras(presetId: string): CameraSnapshot[] {
    const rows = this.projectDb
      .prepare(
        `SELECT id, preset_id, camera_slot, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, target_position_json, shot_size, lens_ref, movement, notes, sort_order FROM t_blocking_camera_setup WHERE preset_id = ? ORDER BY sort_order ASC`,
      )
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r['id'] as string,
      presetId: r['preset_id'] as string,
      cameraSlot: r['camera_slot'] as string,
      positionX: r['position_x'] as number | null,
      positionY: r['position_y'] as number | null,
      positionZ: r['position_z'] as number | null,
      facingYaw: r['facing_yaw'] as number | null,
      facingPitch: r['facing_pitch'] as number | null,
      facingRoll: r['facing_roll'] as number | null,
      targetPositionJson: r['target_position_json'] as string | null,
      shotSize: r['shot_size'] as string | null,
      lensRef: r['lens_ref'] as string | null,
      movement: r['movement'] as string | null,
      notes: r['notes'] as string | null,
      sortOrder: (r['sort_order'] ?? 0) as number,
    }));
  }

  private readInteractions(presetId: string): InteractionSnapshot[] {
    const rows = this.projectDb
      .prepare(
        `SELECT id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, type, notes, sort_order FROM t_blocking_interaction_point WHERE preset_id = ? ORDER BY sort_order ASC`,
      )
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r['id'] as string,
      presetId: r['preset_id'] as string,
      positionX: r['position_x'] as number | null,
      positionY: r['position_y'] as number | null,
      positionZ: r['position_z'] as number | null,
      participantSlotIdsJson: r['participant_slot_ids_json'] as string,
      type: r['type'] as string | null,
      notes: r['notes'] as string | null,
      sortOrder: (r['sort_order'] ?? 0) as number,
    }));
  }

  private readImpacts(presetId: string): ImpactSnapshot[] {
    const rows = this.projectDb
      .prepare(
        `SELECT id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, type, notes, sort_order FROM t_blocking_impact_point WHERE preset_id = ? ORDER BY sort_order ASC`,
      )
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r['id'] as string,
      presetId: r['preset_id'] as string,
      positionX: r['position_x'] as number | null,
      positionY: r['position_y'] as number | null,
      positionZ: r['position_z'] as number | null,
      participantSlotIdsJson: r['participant_slot_ids_json'] as string,
      type: r['type'] as string | null,
      notes: r['notes'] as string | null,
      sortOrder: (r['sort_order'] ?? 0) as number,
    }));
  }

  // ================================================================
  // Private: Sanitization & Mapping
  // ================================================================

  /**
   * Sanitize Location metadata for Global template (§30, §31).
   * Strip A26 provenance, project ownership, scene refs, sync state.
   */
  private sanitizeMetadata(metadataJson: string | null): Record<string, unknown> {
    if (!metadataJson) return {};
    try {
      const parsed = JSON.parse(metadataJson) as Record<string, unknown>;
      const sanitized: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(parsed)) {
        // §30: Strip A26 provenance
        if (key === 'sceneTemplateCopyProvenance') continue;
        // §29: Strip project ownership
        if (key === 'projectId' || key === 'projectPath' || key === 'projectDbPath') continue;
        // Strip scene refs
        if (key === 'sceneId' || key === 'sceneRefs') continue;
        // Strip sync state
        if (key === 'syncState' || key === 'autoSync') continue;
        // Strip local runtime/editor state
        if (key === 'editorState' || key === 'runtimeState') continue;
        // Only keep whitelisted keys
        if (METADATA_WHITELIST.has(key)) {
          sanitized[key] = value;
        }
      }
      return sanitized;
    } catch {
      return {};
    }
  }

  /**
   * Sanitize base environment (§14): only keep generic baseline.
   * Strip scene-specific state (timeOfDay, weather, etc.)
   *
   * The generic baseline is the A18 LocationBaseEnvironment vocabulary (architecturalStyle,
   * permanentFixtures, structuralMaterials, defaultAmbientLevel, permanentAtmosphere,
   * customProperties) plus the baseline keys A27 always allowed. Transient keys are removed
   * wherever they hide — also inside customProperties.
   */
  private sanitizeBaseEnvironment(baseEnvJson: string | null): string | null {
    if (!baseEnvJson) return null;
    try {
      const parsed = JSON.parse(baseEnvJson) as Record<string, unknown>;
      // §14: Only keep generic baseline fields
      const generic: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(parsed)) {
        if (!GENERIC_BASE_ENVIRONMENT_KEYS.has(key)) continue;
        if (key === 'customProperties') {
          const custom = this.stripTransient(value);
          if (custom !== null) generic[key] = custom;
          continue;
        }
        generic[key] = value;
      }
      return Object.keys(generic).length > 0 ? JSON.stringify(generic) : null;
    } catch {
      return null;
    }
  }

  /** Remove transient (scene-specific) keys from a free-form property bag; null when nothing is left. */
  private stripTransient(value: unknown): Record<string, unknown> | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    const kept: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (TRANSIENT_ENVIRONMENT_KEYS.has(key.toLowerCase())) continue;
      kept[key] = v;
    }
    return Object.keys(kept).length > 0 ? kept : null;
  }

  /** position_json (pre-A22 rows) → x/y/z; null when absent or unusable. */
  private legacyPosition(
    positionJson: string | null,
  ): { x: number; y: number; z: number | null } | null {
    if (!positionJson) return null;
    try {
      const p = JSON.parse(positionJson) as { x?: unknown; y?: unknown; z?: unknown } | null;
      if (p !== null && typeof p === 'object' && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        return {
          x: p.x as number,
          y: p.y as number,
          z: Number.isFinite(p.z) ? (p.z as number) : null,
        };
      }
    } catch {
      /* unusable legacy position */
    }
    return null;
  }

  /**
   * Sanitize anchor assetRef (§18): only keep if it's a valid reusable reference.
   * Project-only asset IDs must not leak into Global.
   */
  private sanitizeAnchorAssetRef(_assetRef: string | null): string | null {
    // §18: assetRef must be a valid M04 reusable reference.
    // For now, strip all project-scoped asset refs.
    // A27 §34-37: only selected reusable assets are attached separately.
    // Anchors in templates should not carry project-only asset refs.
    void _assetRef;
    return null;
  }

  /**
   * Build spatialStructureJson from Location dimensions/scale (§13).
   */
  private buildSpatialStructureJson(snapshot: LocationAggregateSnapshot): string | null {
    const loc = snapshot.location;
    let spatial: Record<string, unknown> | null = null;

    if (loc.dimensionsJson) {
      try {
        spatial = JSON.parse(loc.dimensionsJson) as Record<string, unknown>;
      } catch {
        spatial = null;
      }
    }

    if (loc.scaleMetadataJson) {
      try {
        const scale = JSON.parse(loc.scaleMetadataJson) as Record<string, unknown>;
        spatial = { ...(spatial ?? {}), ...scale };
      } catch {
        // keep spatial without scale
      }
    }

    return spatial ? JSON.stringify(spatial) : null;
  }

  /**
   * Build locationHint from Location type/indoorOutdoor (§12).
   */
  private buildLocationHint(type: string, indoorOutdoor: string): string {
    return `${type}:${indoorOutdoor}`;
  }

  /**
   * Remap slotId from Project to Template (§22).
   * For generic slots (slotId is a semantic label like "主角"), keep as-is.
   * For UUID-based slots, they should map to the new template slot IDs.
   */
  private remapSlotId(
    slotId: string,
    _slots: readonly SlotSnapshot[],
    _anchorIdMap: Record<string, string>,
  ): string {
    void _slots;
    void _anchorIdMap;
    // In Project DB, slotId is typically a semantic label (e.g., "主角", "K1")
    // In Template DB, slotId is also a semantic label
    // So we keep it as-is — no remap needed for semantic slot IDs
    return slotId;
  }

  /**
   * Remap participant slot IDs in JSON arrays (§24).
   * For interaction/impact points, participantSlotIdsJson contains slot IDs.
   * Since slot IDs are semantic labels, they pass through unchanged.
   */
  private remapParticipantSlotIdsJson(
    slotIdsJson: string,
    _slots: readonly SlotSnapshot[],
  ): string {
    void _slots;
    // Slot IDs are semantic labels, not UUIDs — no remap needed
    return slotIdsJson;
  }
}
