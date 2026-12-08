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
interface SceneStructureAnchor {
  readonly id?: string;
  readonly name: string;
  readonly anchorType: string;
  readonly positionJson?: string | null;
  readonly description?: string | null;
  readonly sortOrder?: number;
}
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
const DIMENSION_KEYS = ['width', 'height', 'depth'] as const;
const SCALE_KEYS = ['approximateArea', 'capacity', 'floors'] as const;
const LOCATION_REFERENCE_ROLE = 'LOCATION_REFERENCE';
export interface SceneTemplateCopyServiceDeps {
  readonly globalDb: Database.Database;
  readonly projectDb: Database.Database;
}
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
  copyToProject(templateId: string, projectId: string): SceneTemplateCopyResult {
    const template = this.templateRepo.findById(templateId);
    if (!template) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.SCENE_TEMPLATE_COPY_SOURCE_NOT_FOUND,
        `GlobalSceneTemplate not found: ${templateId}`,
      );
    }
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
    const locationIdMap: Record<string, string> = {};
    const anchorIdMap: Record<string, string> = {};
    const presetIdMap: Record<string, string> = {};
    let locationId = '';
    let anchorCount = 0;
    let presetCount = 0;
    let referenceAssetCount = 0;
    let unresolvedReferenceAssetCount = 0;
    const transaction = this.projectDb.transaction(() => {
      const newLocationId = this.insertLocation(template, resolved, projectId, provenance);
      locationIdMap[templateId] = newLocationId;
      locationId = newLocationId;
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
  private resolveLocationFields(
    template: GlobalSceneTemplate,
    structure: SceneStructureData,
  ): ResolvedLocationFields {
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
  private insertLocation(
    template: GlobalSceneTemplate,
    fields: ResolvedLocationFields,
    projectId: string,
    provenance: SceneTemplateCopyProvenance,
  ): string {
    const id = generateUuid();
    const now = nowIso();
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
  private inferLocationType(locationHint: string | null): string {
    if (!locationHint) return 'UNDEFINED';
    const hint = locationHint.toUpperCase();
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
  private inferIndoorOutdoor(locationHint: string | null): string {
    if (!locationHint) return 'UNDEFINED';
    const hint = locationHint.toUpperCase();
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
interface ResolvedLocationFields {
  readonly architectureSummary: string | null;
  readonly dimensionsJson: string | null;
  readonly scaleMetadataJson: string | null;
  readonly visualTraitsJson: string | null;
  readonly baseEnvironmentJson: string | null;
  readonly type: string;
  readonly indoorOutdoor: string;
}
