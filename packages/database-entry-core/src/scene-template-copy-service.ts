/**
 * Scene Template Copy Service (M08-A26)
 *
 * Copies a GlobalSceneTemplate from the Global DB to a Project DB as a Location
 * with associated SpatialAnchors and BlockingPresets.
 *
 * A26 Key Rules:
 * - COPY ONCE: each copy operation produces an independent Project snapshot.
 *   The same GlobalSceneTemplate can be copied multiple times to the same
 *   or different Projects. Each copy gets new UUIDs and is fully independent.
 * - Independent after copy: no automatic sync with Global
 * - New UUIDs for all entities (Location, Anchors, Presets and every blocking child)
 * - Provenance stored in Location metadata (NOT in t_asset_link)
 * - No cross-DB FK: sourceTemplateId is provenance only
 * - No SceneEnvironmentState creation
 * - Atomic transaction: all writes succeed or all fail
 * - No IPC, no UI, no World Map, no M10 Shot
 *
 * Provenance Design (P0 Architecture Fix):
 * - Provenance is stored in t_location.metadata as typed JSON
 * - t_asset_link is NOT used for Location provenance
 * - Location is NOT a t_asset row; using t_asset_link with local_asset_id=NULL
 *   to track provenance would abuse AssetLink semantics
 * - M04 AssetLink continues to serve only formal Asset / external asset semantics
 *
 * DATA FIDELITY (M08 B11-B18 Source Final):
 * The A25 template model is the CANONICAL source: `architecture`, `spatialStructureJson`
 * (dimensions + scale), `baseEnvironmentJson`, `visualTraitsJson`, the location classification
 * in `locationHint` (`TYPE:INDOOR_OUTDOOR`, the shape A27 writes), and the template-owned child
 * tables (spatial anchors, blocking presets with their seven child tables) plus the entry's
 * reusable asset references. The deprecated `sceneStructureJson` is only a per-section FALLBACK
 * for templates that predate A25. Project rows are written in the CANONICAL A22/A23 shape
 * (structured anchor columns, blocking child tables) so that the canonical readers — and A27
 * saving the copy again — see everything.
 *
 *   KEEP   architecture, dimensions, scale, visual traits, base environment, type / indoor-outdoor,
 *          anchors (type, position, orientation, dimensions, fixed, description, order), generic
 *          blocking (slots, marks, paths, axes, cameras, interaction + impact points), and the
 *          template's reusable reference assets that the Project already has LINKED
 *   STRIP  Global-scope references (anchor asset refs, Global asset entry ids, template ids except
 *          as provenance), time of day, the template's own metadata
 *   NO MAPPING  template tags (a Project Location has no tag slot)
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { BlockingPresetRepository, generateUuid, nowIso } from '@hairuibo/database';
import type {
  BlockingActionAxis,
  BlockingActorMark,
  BlockingCameraSetup,
  BlockingImpactPoint,
  BlockingInteractionPoint,
  BlockingMovementPath,
  BlockingParticipantSlot,
  GlobalSceneTemplate,
  SceneTemplateCopyProvenance,
  SceneTemplateCopyResult,
  SpatialOrientation,
  SpatialPosition,
  TemplateSpatialAnchor,
} from '@hairuibo/shared-types';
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

// ---- Scene Structure JSON Types (deprecated recipe, fallback only) ----

/**
 * Parsed content of GlobalSceneTemplate.sceneStructureJson.
 *
 * @deprecated A25 moved this data into canonical columns and child tables; this recipe is read
 * only for templates that predate A25.
 */
interface SceneStructureData {
  readonly anchors?: readonly SceneStructureAnchor[];
  readonly blockingPresets?: readonly SceneStructureBlockingPreset[];
  readonly dimensions?: { width: number; height: number; depth: number } | null;
  readonly scaleMetadata?: {
    approximateArea?: number;
    capacity?: number;
    floors?: number;
  } | null;
  readonly visualTraits?: readonly { category: string; value: string; priority?: number }[];
  readonly baseEnvironment?: Record<string, unknown> | null;
  readonly architectureSummary?: string | null;
}

/** Anchor within sceneStructureJson */
interface SceneStructureAnchor {
  readonly id?: string;
  readonly name: string;
  readonly anchorType: string;
  readonly positionJson?: string | null;
  readonly description?: string | null;
  readonly sortOrder?: number;
}

/** BlockingPreset within sceneStructureJson */
interface SceneStructureBlockingPreset {
  readonly id?: string;
  readonly name: string;
  readonly description?: string | null;
  readonly participantsJson?: string | null;
  readonly marksJson?: string | null;
  readonly pathsJson?: string | null;
  readonly camerasJson?: string | null;
  readonly interactionsJson?: string | null;
  readonly isDefault?: number;
  readonly sortOrder?: number;
}

// ---- Canonical template content (read from the Global DB) ----

interface CanonicalPreset {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly isDefault: number;
  readonly sortOrder: number;
  readonly slots: readonly BlockingParticipantSlot[];
  readonly marks: readonly BlockingActorMark[];
  readonly paths: readonly BlockingMovementPath[];
  readonly axes: readonly BlockingActionAxis[];
  readonly cameras: readonly BlockingCameraSetup[];
  readonly interactions: readonly BlockingInteractionPoint[];
  readonly impacts: readonly BlockingImpactPoint[];
}

/** Keys of A27's flat `spatialStructureJson` (Location dimensions + scale metadata, A18). */
const DIMENSION_KEYS = ['width', 'height', 'depth'] as const;
const SCALE_KEYS = ['approximateArea', 'capacity', 'floors'] as const;

/** The built-in role of a Project asset attached to a Location from a template reference. */
const LOCATION_REFERENCE_ROLE = 'LOCATION_REFERENCE';

// ---- Dependencies ----

/**
 * Dependencies for SceneTemplateCopyService.
 *
 * Requires both Global DB (read template) and Project DB (write copies).
 * This cross-database access is provided via dependency injection
 * since the service lives in database-entry-core (Global scope package).
 */
export interface SceneTemplateCopyServiceDeps {
  /** Global DB connection (read-only for template data) */
  readonly globalDb: Database.Database;
  /** Project DB connection (read-write for creating copies) */
  readonly projectDb: Database.Database;
}

// ---- Service ----

export class SceneTemplateCopyService {
  private readonly globalDb: Database.Database;
  private readonly projectDb: Database.Database;
  private readonly templateRepo: GlobalSceneTemplateRepository;
  private readonly presetRepo: BlockingPresetRepository;

  constructor(deps: SceneTemplateCopyServiceDeps) {
    this.globalDb = deps.globalDb;
    this.projectDb = deps.projectDb;
    this.templateRepo = new GlobalSceneTemplateRepository(deps.globalDb);
    this.presetRepo = new BlockingPresetRepository(deps.projectDb);
  }

  /**
   * Copy a GlobalSceneTemplate to a Project as a Location.
   *
   * A26 Rules:
   * - COPY ONCE: each copy operation produces an independent snapshot.
   *   The same template CAN be copied multiple times (same/different project).
   * - Atomic: all inserts wrapped in a transaction
   * - New UUIDs: all entities get fresh UUIDs
   * - Provenance: stored in Location metadata for traceability
   * - No SceneEnvironmentState: not created during copy
   * - No t_asset_link: provenance is NOT stored in AssetLink
   *
   * @param templateId - GlobalSceneTemplate ID in Global DB
   * @param projectId - Target Project ID
   * @returns SceneTemplateCopyResult with new IDs and provenance
   */
  copyToProject(templateId: string, projectId: string): SceneTemplateCopyResult {
    // 1. Validate source template exists
    const template = this.templateRepo.findById(templateId);
    if (!template) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SCENE_TEMPLATE_COPY_SOURCE_NOT_FOUND,
        `GlobalSceneTemplate not found: ${templateId}`,
      );
    }

    // 2. Read the template: canonical columns + child tables first, deprecated recipe as fallback
    const structure = this.parseSceneStructure(template);
    const canonicalAnchors = new TemplateSpatialAnchorRepository(this.globalDb).findByTemplateId(
      templateId,
    );
    const canonicalPresets = this.readCanonicalPresets(templateId);
    const assetRefs =
      template.entryId !== null
        ? new DatabaseEntryAssetRefRepository(this.globalDb).findByEntryId(template.entryId)
        : [];
    const resolved = this.resolveLocationFields(template, structure);

    // 3. Build provenance metadata
    const copiedAt = nowIso();
    const provenance: SceneTemplateCopyProvenance = {
      sourceScope: 'GLOBAL',
      sourceEntryId: templateId,
      sourceTemplateId: templateId,
      sourceVersion: null,
      sourceFingerprint: null,
      copiedAt,
      copyMode: 'COPY_ONCE',
    };

    // 4. Execute copy in atomic transaction
    const locationIdMap: Record<string, string> = {};
    const anchorIdMap: Record<string, string> = {};
    const presetIdMap: Record<string, string> = {};

    let locationId = '';

    let anchorCount = 0;
    let presetCount = 0;
    let referenceAssetCount = 0;
    let unresolvedReferenceAssetCount = 0;

    const transaction = this.projectDb.transaction(() => {
      // 4a. Create Location with provenance in metadata
      const newLocationId = this.insertLocation(template, resolved, projectId, provenance);
      locationIdMap[templateId] = newLocationId;
      locationId = newLocationId;

      // 4b. Create SpatialAnchors (canonical rows win; the legacy recipe only fills in when
      //     the template has no canonical anchors)
      if (canonicalAnchors.length > 0) {
        for (const anchor of canonicalAnchors) {
          anchorIdMap[anchor.id] = this.insertCanonicalAnchor(anchor, locationId, projectId);
          anchorCount++;
        }
      } else if (structure.anchors) {
        for (const anchor of structure.anchors) {
          const sourceId = anchor.id ?? generateUuid();
          anchorIdMap[sourceId] = this.insertLegacyAnchor(anchor, locationId, projectId);
          anchorCount++;
        }
      }

      // 4c. Create BlockingPresets
      if (canonicalPresets.length > 0) {
        for (const preset of canonicalPresets) {
          presetIdMap[preset.id] = this.insertCanonicalPreset(preset, locationId, projectId);
          presetCount++;
        }
      } else if (structure.blockingPresets) {
        for (const preset of structure.blockingPresets) {
          const sourceId = preset.id ?? generateUuid();
          presetIdMap[sourceId] = this.insertLegacyBlockingPreset(preset, locationId, projectId);
          presetCount++;
        }
      }

      // 4d. Reusable reference assets: only assets the Project ALREADY has linked to the same
      //     Global asset entry. No asset is created or copied, and no Global id is written.
      const attached = this.attachReferenceAssets(assetRefs, locationId, projectId);
      referenceAssetCount = attached.carried;
      unresolvedReferenceAssetCount = attached.unresolved;

      // NOTE: No t_asset_link insertion for provenance.
      // Provenance is stored in t_location.metadata, not in AssetLink.
      // Location is NOT a t_asset row; using t_asset_link for Location
      // provenance would abuse M04 Asset Engine semantics.
    });

    try {
      transaction();
    } catch (error) {
      if (error instanceof HairuiboError) throw error;
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SCENE_TEMPLATE_COPY_TRANSACTION_FAILED,
        `Copy transaction failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return {
      locationId: locationId,
      provenance,
      idMap: {
        locationIdMap,
        anchorIdMap,
        presetIdMap,
      },
      anchorCount,
      presetCount,
      referenceAssetCount,
      unresolvedReferenceAssetCount,
    };
  }

  // ================================================================
  // Private: Parse sceneStructureJson / canonical JSON columns
  // ================================================================

  private parseSceneStructure(template: GlobalSceneTemplate): SceneStructureData {
    if (!template.sceneStructureJson) {
      return {};
    }

    try {
      const parsed = JSON.parse(template.sceneStructureJson) as SceneStructureData;
      return parsed;
    } catch {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SCENE_TEMPLATE_COPY_VALIDATION_FAILED,
        `Invalid sceneStructureJson in template ${template.id}`,
      );
    }
  }

  /** Parse an optional canonical JSON column; invalid JSON is rejected, never copied blindly. */
  private parseColumn<T>(text: string | null, column: string, templateId: string): T | null {
    if (text === null || text === '') return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SCENE_TEMPLATE_COPY_VALIDATION_FAILED,
        `Invalid ${column} in template ${templateId}`,
      );
    }
  }

  private parseJsonText<T>(text: string | null, what: string): T | null {
    if (text === null || text === '') return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SCENE_TEMPLATE_COPY_VALIDATION_FAILED,
        `Invalid JSON in template ${what}`,
      );
    }
  }

  // ================================================================
  // Private: Resolve the Location fields (canonical first, legacy fallback)
  // ================================================================

  private resolveLocationFields(
    template: GlobalSceneTemplate,
    structure: SceneStructureData,
  ): ResolvedLocationFields {
    // A27 stores Location dimensions and scale metadata merged into one flat object
    const spatial = this.parseColumn<Record<string, unknown>>(
      template.spatialStructureJson,
      'spatialStructureJson',
      template.id,
    );
    const pick = (keys: readonly string[]): Record<string, unknown> | null => {
      if (spatial === null) return null;
      const out: Record<string, unknown> = {};
      for (const key of keys) if (spatial[key] !== undefined) out[key] = spatial[key];
      return Object.keys(out).length > 0 ? out : null;
    };
    const dimensions = pick(DIMENSION_KEYS) ?? structure.dimensions ?? null;
    const scale = pick(SCALE_KEYS) ?? structure.scaleMetadata ?? null;

    // validate (but do not rewrite) the canonical JSON columns
    this.parseColumn(template.visualTraitsJson, 'visualTraitsJson', template.id);
    this.parseColumn(template.baseEnvironmentJson, 'baseEnvironmentJson', template.id);

    const visualTraitsJson =
      template.visualTraitsJson ??
      (structure.visualTraits && structure.visualTraits.length > 0
        ? JSON.stringify(structure.visualTraits)
        : null);
    const baseEnvironmentJson =
      template.baseEnvironmentJson ??
      (structure.baseEnvironment ? JSON.stringify(structure.baseEnvironment) : null);

    const classification = this.classify(template.locationHint);

    return {
      architectureSummary: template.architecture ?? structure.architectureSummary ?? null,
      dimensionsJson: dimensions ? JSON.stringify(dimensions) : null,
      scaleMetadataJson: scale ? JSON.stringify(scale) : null,
      visualTraitsJson,
      baseEnvironmentJson,
      type: classification.type,
      indoorOutdoor: classification.indoorOutdoor,
    };
  }

  /**
   * Location classification. A27 writes `TYPE:INDOOR_OUTDOOR` (§12) — that exact shape is read
   * back exactly, so custom types survive. Anything else is an older free-text hint and keeps
   * the original heuristics.
   */
  private classify(locationHint: string | null): { type: string; indoorOutdoor: string } {
    if (locationHint) {
      const exact = /^(.+):([A-Z][A-Z0-9_]*)$/.exec(locationHint);
      if (exact !== null) {
        return { type: exact[1] as string, indoorOutdoor: exact[2] as string };
      }
    }
    return {
      type: this.inferLocationType(locationHint),
      indoorOutdoor: this.inferIndoorOutdoor(locationHint),
    };
  }

  // ================================================================
  // Private: Read the canonical blocking presets of a template
  // ================================================================

  private readCanonicalPresets(templateId: string): CanonicalPreset[] {
    const presets = new TemplateBlockingPresetRepository(this.globalDb).findByTemplateId(
      templateId,
    );
    const position = (
      x: number | null,
      y: number | null,
      z: number | null,
    ): SpatialPosition | null =>
      x === null || y === null ? null : { x, y, ...(z !== null ? { z } : {}) };
    const orientation = (
      yaw: number | null,
      pitch: number | null,
      roll: number | null,
    ): SpatialOrientation | null =>
      yaw === null
        ? null
        : { yaw, ...(pitch !== null ? { pitch } : {}), ...(roll !== null ? { roll } : {}) };
    const required = (x: number, y: number, z: number | null): SpatialPosition => ({
      x,
      y,
      ...(z !== null ? { z } : {}),
    });

    return presets.map((p): CanonicalPreset => {
      const where = `blocking preset ${p.id}`;
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        isDefault: p.isDefault,
        sortOrder: p.sortOrder,
        slots: new TemplateParticipantSlotRepository(this.globalDb)
          .findByPresetId(p.id)
          .map((s) => ({ slotId: s.slotId, label: s.label, role: s.role, sortOrder: s.sortOrder })),
        marks: new TemplateActorMarkRepository(this.globalDb).findByPresetId(p.id).map((m) => ({
          id: generateUuid(),
          presetId: '',
          slotId: m.slotId,
          kind: m.kind as BlockingActorMark['kind'],
          position: position(m.positionX, m.positionY, m.positionZ),
          facing: orientation(m.facingYaw, m.facingPitch, m.facingRoll),
          hold: m.hold,
          time: m.time,
          notes: m.notes,
          sortOrder: m.sortOrder,
        })),
        paths: new TemplateMovementPathRepository(this.globalDb).findByPresetId(p.id).map((m) => ({
          id: generateUuid(),
          presetId: '',
          slotId: m.slotId,
          orderedPoints:
            this.parseJsonText<SpatialPosition[]>(m.orderedPointsJson, `${where} path`) ?? [],
          direction: m.direction,
          startTime: m.startTime,
          endTime: m.endTime,
          speed: m.speed,
          notes: m.notes,
          sortOrder: m.sortOrder,
        })),
        axes: new TemplateActionAxisRepository(this.globalDb).findByPresetId(p.id).map((a) => ({
          id: generateUuid(),
          presetId: '',
          start: required(a.startX, a.startY, a.startZ),
          end: required(a.endX, a.endY, a.endZ),
          notes: a.notes,
          sortOrder: a.sortOrder,
        })),
        cameras: new TemplateCameraSetupRepository(this.globalDb).findByPresetId(p.id).map((c) => ({
          id: generateUuid(),
          presetId: '',
          cameraSlot: c.cameraSlot,
          position: position(c.positionX, c.positionY, c.positionZ),
          facing: orientation(c.facingYaw, c.facingPitch, c.facingRoll),
          targetPosition: this.parseJsonText<SpatialPosition>(
            c.targetPositionJson,
            `${where} camera target`,
          ),
          shotSize: c.shotSize,
          lensRef: c.lensRef,
          movement: c.movement,
          notes: c.notes,
          sortOrder: c.sortOrder,
        })),
        interactions: new TemplateInteractionPointRepository(this.globalDb)
          .findByPresetId(p.id)
          .map((i) => ({
            id: generateUuid(),
            presetId: '',
            position: position(i.positionX, i.positionY, i.positionZ),
            participantSlotIds:
              this.parseJsonText<string[]>(i.participantSlotIdsJson, `${where} interaction`) ?? [],
            type: i.type,
            notes: i.notes,
            sortOrder: i.sortOrder,
          })),
        impacts: new TemplateImpactPointRepository(this.globalDb).findByPresetId(p.id).map((i) => ({
          id: generateUuid(),
          presetId: '',
          position: position(i.positionX, i.positionY, i.positionZ),
          participantSlotIds:
            this.parseJsonText<string[]>(i.participantSlotIdsJson, `${where} impact`) ?? [],
          type: i.type,
          notes: i.notes,
          sortOrder: i.sortOrder,
        })),
      };
    });
  }

  // ================================================================
  // Private: Insert Location
  // ================================================================

  private insertLocation(
    template: GlobalSceneTemplate,
    fields: ResolvedLocationFields,
    projectId: string,
    provenance: SceneTemplateCopyProvenance,
  ): string {
    const id = generateUuid();
    const now = nowIso();

    // Store provenance in t_location.metadata as typed JSON
    // This is the canonical provenance storage for SceneTemplate→Location copy.
    // t_asset_link is NOT used for Location provenance (P0 Architecture Fix).
    const metadataJson = JSON.stringify({ sceneTemplateCopyProvenance: provenance });

    this.projectDb
      .prepare(
        `INSERT INTO t_location (
          id, project_id, name, type, indoor_outdoor, description,
          architecture_summary, base_environment_json,
          dimensions_json, scale_metadata_json, visual_traits_json,
          cover_asset_ref_json, archive_status, sort_order, metadata,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        projectId,
        template.name,
        fields.type,
        fields.indoorOutdoor,
        template.description ?? null,
        fields.architectureSummary,
        fields.baseEnvironmentJson,
        fields.dimensionsJson,
        fields.scaleMetadataJson,
        fields.visualTraitsJson,
        null, // cover_asset_ref_json — no cover from template
        'ACTIVE',
        template.sortOrder,
        metadataJson, // metadata — provenance stored here
        now,
        now,
      );

    return id;
  }

  // ================================================================
  // Private: Insert SpatialAnchor
  // ================================================================

  /**
   * A canonical template anchor → a canonical (A22) Project anchor row. The legacy
   * `anchor_type` column is NOT NULL in the production schema, so it carries the type too.
   * A Global asset reference is never copied (it is not a Project asset id).
   */
  private insertCanonicalAnchor(
    anchor: TemplateSpatialAnchor,
    locationId: string,
    projectId: string,
  ): string {
    const id = generateUuid();
    const now = nowIso();
    this.projectDb
      .prepare(
        `INSERT INTO t_spatial_anchor (
          id, project_id, location_id, name, anchor_type, type,
          position_x, position_y, position_z,
          orientation_yaw, orientation_pitch, orientation_roll,
          dimensions_width, dimensions_height, dimensions_depth,
          fixed, asset_ref, description, sort_order, metadata,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        projectId,
        locationId,
        anchor.name,
        anchor.type,
        anchor.type,
        anchor.positionX,
        anchor.positionY,
        anchor.positionZ,
        anchor.facingYaw,
        anchor.facingPitch,
        anchor.facingRoll,
        anchor.dimensionsWidth,
        anchor.dimensionsHeight,
        anchor.dimensionsDepth,
        anchor.fixed ? 1 : 0,
        null, // asset_ref: a Global reference must not become a Project asset id
        anchor.description,
        anchor.sortOrder,
        null,
        now,
        now,
      );
    return id;
  }

  /** A pre-A25 recipe anchor: the legacy columns as before, plus the canonical type/position. */
  private insertLegacyAnchor(
    anchor: SceneStructureAnchor,
    locationId: string,
    projectId: string,
  ): string {
    const id = generateUuid();
    const now = nowIso();
    const position = this.legacyPosition(anchor.positionJson ?? null);

    this.projectDb
      .prepare(
        `INSERT INTO t_spatial_anchor (
          id, project_id, location_id, name, anchor_type, type,
          position_json, position_x, position_y, position_z,
          description, sort_order, metadata,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        projectId,
        locationId,
        anchor.name,
        anchor.anchorType,
        anchor.anchorType,
        anchor.positionJson ?? null,
        position?.x ?? null,
        position?.y ?? null,
        position?.z ?? null,
        anchor.description ?? null,
        anchor.sortOrder ?? 0,
        null, // metadata
        now,
        now,
      );

    return id;
  }

  private legacyPosition(positionJson: string | null): SpatialPosition | null {
    if (positionJson === null || positionJson === '') return null;
    try {
      const p = JSON.parse(positionJson) as Partial<SpatialPosition> | null;
      if (p !== null && typeof p === 'object' && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        return {
          x: p.x as number,
          y: p.y as number,
          ...(Number.isFinite(p.z) ? { z: p.z as number } : {}),
        };
      }
    } catch {
      /* an unparseable legacy position stays in position_json only */
    }
    return null;
  }

  // ================================================================
  // Private: Insert BlockingPreset
  // ================================================================

  /**
   * A canonical template preset → a canonical (A23) Project preset with its seven child
   * tables, through the existing BlockingPresetRepository (no second blocking writer). All
   * rows get new ids; slot ids are generic semantic labels and are kept as they are.
   */
  private insertCanonicalPreset(
    preset: CanonicalPreset,
    locationId: string,
    projectId: string,
  ): string {
    const created = this.presetRepo.create({
      projectId,
      locationId,
      name: preset.name,
      description: preset.description,
      isDefault: preset.isDefault === 1,
      sortOrder: preset.sortOrder,
    });
    const presetId = created.id;
    if (preset.slots.length > 0) this.presetRepo.insertParticipantSlots(presetId, preset.slots);
    if (preset.marks.length > 0) this.presetRepo.insertActorMarks(presetId, preset.marks);
    if (preset.paths.length > 0) this.presetRepo.insertMovementPaths(presetId, preset.paths);
    if (preset.axes.length > 0) this.presetRepo.insertActionAxes(presetId, preset.axes);
    if (preset.cameras.length > 0) this.presetRepo.insertCameraSetups(presetId, preset.cameras);
    if (preset.interactions.length > 0)
      this.presetRepo.insertInteractionPoints(presetId, preset.interactions);
    if (preset.impacts.length > 0) this.presetRepo.insertImpactPoints(presetId, preset.impacts);
    return presetId;
  }

  /** A pre-A25 recipe preset: written to the legacy JSON columns exactly as before. */
  private insertLegacyBlockingPreset(
    preset: SceneStructureBlockingPreset,
    locationId: string,
    projectId: string,
  ): string {
    const id = generateUuid();
    const now = nowIso();

    this.projectDb
      .prepare(
        `INSERT INTO t_blocking_preset (
          id, project_id, location_id, name, description,
          participants_json, marks_json, paths_json, cameras_json,
          interactions_json, is_default, sort_order, metadata,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        projectId,
        locationId,
        preset.name,
        preset.description ?? null,
        preset.participantsJson ?? null,
        preset.marksJson ?? null,
        preset.pathsJson ?? null,
        preset.camerasJson ?? null,
        preset.interactionsJson ?? null,
        preset.isDefault ?? 0,
        preset.sortOrder ?? 0,
        null, // metadata
        now,
        now,
      );

    return id;
  }

  // ================================================================
  // Private: Reusable reference assets
  // ================================================================

  /**
   * Attach the template's reusable reference assets to the new Location — but only those the
   * Project already holds: an ACTIVE Project asset that is LINKED (GLOBAL_DATABASE) to the same
   * Global asset entry (the inverse of A27's selectedAssets rule). Nothing is created, copied or
   * synchronised, and the Global entry id is never written into a Project asset table.
   */
  private attachReferenceAssets(
    refs: ReadonlyArray<{ readonly assetEntryId: string; readonly label: string | null }>,
    locationId: string,
    projectId: string,
  ): { carried: number; unresolved: number } {
    let carried = 0;
    let unresolved = 0;
    const attached = new Set<string>();
    for (const ref of refs) {
      const row = this.projectDb
        .prepare(
          `SELECT a.id AS asset_id
             FROM t_asset_link l
             JOIN t_asset a ON a.id = l.local_asset_id
            WHERE l.project_id = ? AND a.project_id = ?
              AND l.external_scope = 'GLOBAL_DATABASE'
              AND l.external_entity_id = ?
              AND l.link_state = 'LINKED'
              AND a.lifecycle_state = 'ACTIVE'
            LIMIT 1`,
        )
        .get(projectId, projectId, ref.assetEntryId) as { asset_id: string } | undefined;
      if (row === undefined) {
        unresolved++;
        continue;
      }
      if (attached.has(row.asset_id)) continue;
      attached.add(row.asset_id);
      const now = nowIso();
      this.projectDb
        .prepare(
          `INSERT INTO t_asset_reference (
            id, project_id, asset_id, domain_type, target_type, target_id, role, context,
            created_at, updated_at
          ) VALUES (?, ?, ?, 'LOCATION', 'LOCATION', ?, ?, ?, ?, ?)`,
        )
        .run(
          generateUuid(),
          projectId,
          row.asset_id,
          locationId,
          LOCATION_REFERENCE_ROLE,
          ref.label,
          now,
          now,
        );
      carried++;
    }
    return { carried, unresolved };
  }

  // ================================================================
  // Private: Helpers
  // ================================================================

  /**
   * Infer LocationType from template's locationHint.
   * locationHint is a free-text hint, not a strict enum.
   * We use simple heuristics to map to built-in types.
   */
  private inferLocationType(locationHint: string | null): string {
    if (!locationHint) return 'UNDEFINED';
    const hint = locationHint.toUpperCase();
    // Check MIXED first — if both indoor and outdoor, it's mixed
    if (hint.includes('MIXED') || hint.includes('混合')) {
      return 'MIXED';
    }
    if (hint.includes('INTERIOR') || hint.includes('INDOOR') || hint.includes('室内')) {
      return 'INTERIOR';
    }
    if (hint.includes('EXTERIOR') || hint.includes('OUTDOOR') || hint.includes('室外')) {
      return 'EXTERIOR';
    }
    return 'UNDEFINED';
  }

  /**
   * Infer IndoorOutdoorType from template's locationHint.
   */
  private inferIndoorOutdoor(locationHint: string | null): string {
    if (!locationHint) return 'UNDEFINED';
    const hint = locationHint.toUpperCase();
    // Check BOTH first — if both indoor and outdoor, it's both
    if (hint.includes('BOTH') || hint.includes('混合') || hint.includes('MIXED')) {
      return 'BOTH';
    }
    if (hint.includes('INDOOR') || hint.includes('室内') || hint.includes('INTERIOR')) {
      return 'INDOOR';
    }
    if (hint.includes('OUTDOOR') || hint.includes('室外') || hint.includes('EXTERIOR')) {
      return 'OUTDOOR';
    }
    return 'UNDEFINED';
  }
}

/** The Location fields after the canonical / legacy resolution. */
interface ResolvedLocationFields {
  readonly architectureSummary: string | null;
  readonly dimensionsJson: string | null;
  readonly scaleMetadataJson: string | null;
  readonly visualTraitsJson: string | null;
  readonly baseEnvironmentJson: string | null;
  readonly type: string;
  readonly indoorOutdoor: string;
}
