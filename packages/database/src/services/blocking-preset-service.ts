/**
 * BlockingPreset Service - M08-A23-4
 *
 * Business logic layer for BlockingPreset CRUD operations.
 * Wraps BlockingPresetRepository with project-scoped access control,
 * location validation, child cross-reference validation, and lifecycle rules.
 */

import {
  BlockingPresetRepository,
  type BlockingPresetRow,
  type BlockingPresetDetail,
} from '../repositories/blocking-preset-repository';
import { LocationRepository, type LocationRow } from '../repositories/location-repository';
import type {
  CreateBlockingPresetInput,
  UpdateBlockingPresetInput,
  BlockingParticipantSlot,
  BlockingActorMark,
  BlockingMovementPath,
  BlockingCameraSetup,
  BlockingInteractionPoint,
  BlockingImpactPoint,
} from '@hairuibo/shared-types';
import {
  validateBlockingPresetCreateInput,
  validateBlockingPresetUpdateInput,
} from '@hairuibo/shared-types';
import { HairuiboError, LOCATION_ERROR_CODES, type HairuiboErrorCode } from '@hairuibo/error-codes';
import { generateUuid } from '../repositories/uuid';

export interface BlockingPresetSummary {
  readonly id: string;
  readonly projectId: string;
  readonly locationId: string;
  readonly name: string;
  readonly description: string | null;
  readonly participantSlotCount: number;
  readonly cameraSetupCount: number;
  readonly actorMarkCount: number;
  readonly movementPathCount: number;
  readonly isDefault: boolean;
  readonly deletedAt: string | null;
}

export interface BlockingPresetServiceDeps {
  readonly repo: BlockingPresetRepository;
  readonly locationRepo: LocationRepository;
}

function fieldToErrorCode(field: string): HairuiboErrorCode {
  if (field.includes('slotId') || field.includes('slot_id'))
    return LOCATION_ERROR_CODES.BLOCKING_PRESET_SLOT_NOT_FOUND;
  if (field.includes('cameraSlot') || field.includes('camera_slot'))
    return LOCATION_ERROR_CODES.BLOCKING_PRESET_CAMERA_SLOT_DUPLICATE;
  return LOCATION_ERROR_CODES.BLOCKING_PRESET_INVALID_STRUCTURE;
}

export class BlockingPresetService {
  private readonly repo: BlockingPresetRepository;
  private readonly locationRepo: LocationRepository;

  constructor(deps: BlockingPresetServiceDeps) {
    this.repo = deps.repo;
    this.locationRepo = deps.locationRepo;
  }

  createBlockingPreset(input: CreateBlockingPresetInput): BlockingPresetDetail {
    const { projectId, locationId } = input;
    // Normalize first: generate UUIDs so shared validator sees non-empty presetId
    const ni = this.normalizeCreateInput(input);
    const vr = validateBlockingPresetCreateInput(ni);
    if (!vr.valid) {
      const fe = vr.errors[0];
      const ec: HairuiboErrorCode = fe
        ? fieldToErrorCode(fe.field)
        : LOCATION_ERROR_CODES.BLOCKING_PRESET_INVALID_STRUCTURE;
      const msgs = vr.errors.map((e) => e.field + ': ' + e.message).join('; ');
      throw new HairuiboError(ec, 'Invalid BlockingPreset input: ' + msgs, { errors: vr.errors });
    }
    this.validateLocationProject(locationId, projectId);
    this.validateChildCrossRefs(
      ni.participantSlots,
      ni.actorMarks,
      ni.movementPaths,
      ni.cameraSetups,
      ni.interactionPoints,
      ni.impactPoints,
    );
    this.validateCameraSlotUniqueness(ni.cameraSetups);
    return this.repo.createWithChildren(ni);
  }

  getBlockingPreset(id: string, projectId: string): BlockingPresetRow {
    const p = this.repo.findByIdAndProject(id, projectId);
    if (p === null)
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_NOT_FOUND,
        'BlockingPreset not found: ' + id,
        { id, projectId },
      );
    return p;
  }

  getBlockingPresetDetail(id: string, projectId: string): BlockingPresetDetail {
    const d = this.repo.getDetail(id, projectId);
    if (d === null)
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_NOT_FOUND,
        'BlockingPreset not found: ' + id,
        { id, projectId },
      );
    return d;
  }

  listByLocation(locationId: string, projectId: string): BlockingPresetRow[] {
    this.validateLocationProject(locationId, projectId);
    return this.repo.findByLocationId(locationId, projectId);
  }

  getBlockingPresetSummary(id: string, projectId: string): BlockingPresetSummary {
    const d = this.getBlockingPresetDetail(id, projectId);
    return this.buildSummary(d);
  }

  updateBlockingPreset(
    id: string,
    projectId: string,
    input: UpdateBlockingPresetInput,
  ): BlockingPresetDetail {
    const ed = this.repo.getDetail(id, projectId);
    if (ed === null)
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_NOT_FOUND,
        'BlockingPreset not found: ' + id,
        { id, projectId },
      );
    // Normalize first: generate UUIDs so shared validator sees non-empty presetId
    const ni = this.normalizeUpdateInput(input, ed);
    const vr = validateBlockingPresetUpdateInput(ni);
    if (!vr.valid) {
      const fe = vr.errors[0];
      const ec: HairuiboErrorCode = fe
        ? fieldToErrorCode(fe.field)
        : LOCATION_ERROR_CODES.BLOCKING_PRESET_INVALID_STRUCTURE;
      const msgs = vr.errors.map((e) => e.field + ': ' + e.message).join('; ');
      throw new HairuiboError(ec, 'Invalid BlockingPreset update: ' + msgs, { errors: vr.errors });
    }
    this.validateChildCrossRefsForUpdate(ni, ed);
    const ec = ni.cameraSetups ?? ed.cameraSetups;
    this.validateCameraSlotUniqueness(ec);
    return this.repo.updateWithChildren(id, projectId, ni);
  }

  deleteBlockingPreset(id: string, projectId: string): void {
    const e = this.repo.findByIdAndProject(id, projectId);
    if (e === null)
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_NOT_FOUND,
        'BlockingPreset not found: ' + id,
        { id, projectId },
      );
    if (e.deletedAt !== null)
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_ALREADY_DELETED,
        'BlockingPreset already deleted: ' + id,
        { id, projectId },
      );
    this.repo.softDelete(id);
  }

  restoreBlockingPreset(id: string, projectId: string): void {
    const e = this.repo.findById(id, true);
    if (e === null)
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_NOT_FOUND,
        'BlockingPreset not found: ' + id,
        { id, projectId },
      );
    if (e.projectId !== projectId)
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_PROJECT_MISMATCH,
        'BlockingPreset ' + id + ' does not belong to project ' + projectId,
        { id, expectedProjectId: projectId, actualProjectId: e.projectId },
      );
    if (e.deletedAt === null)
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_ALREADY_DELETED,
        'BlockingPreset is not deleted: ' + id,
        { id, projectId },
      );
    this.validateLocationProject(e.locationId, projectId);
    this.repo.restore(id);
  }

  private validateLocationProject(locationId: string, projectId: string): LocationRow {
    const loc = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (loc === null)
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_LOCATION_MISMATCH,
        'Location not found or does not belong to project: ' + locationId,
        { locationId, projectId },
      );
    if (loc.archiveStatus === 'ARCHIVED')
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_LOCATION_ARCHIVED,
        'Location is archived, cannot modify presets: ' + locationId,
        { locationId, projectId, archiveStatus: loc.archiveStatus },
      );
    return loc;
  }

  private validateChildCrossRefs(
    slots: readonly BlockingParticipantSlot[] | undefined,
    marks: readonly BlockingActorMark[] | undefined,
    paths: readonly BlockingMovementPath[] | undefined,
    _cameras: readonly BlockingCameraSetup[] | undefined,
    interactions: readonly BlockingInteractionPoint[] | undefined,
    impacts: readonly BlockingImpactPoint[] | undefined,
  ): void {
    const slotIds = new Set((slots ?? []).map((s) => s.slotId));
    for (const m of marks ?? []) {
      if (!slotIds.has(m.slotId))
        throw new HairuiboError(
          LOCATION_ERROR_CODES.BLOCKING_PRESET_SLOT_NOT_FOUND,
          'ActorMark references slotId not found: ' + m.slotId,
          { slotId: m.slotId, childType: 'actorMark', childId: m.id },
        );
    }
    for (const p of paths ?? []) {
      if (!slotIds.has(p.slotId))
        throw new HairuiboError(
          LOCATION_ERROR_CODES.BLOCKING_PRESET_SLOT_NOT_FOUND,
          'MovementPath references slotId not found: ' + p.slotId,
          { slotId: p.slotId, childType: 'movementPath', childId: p.id },
        );
    }
    for (const pt of interactions ?? []) {
      for (const sid of pt.participantSlotIds) {
        if (!slotIds.has(sid))
          throw new HairuiboError(
            LOCATION_ERROR_CODES.BLOCKING_PRESET_SLOT_NOT_FOUND,
            'InteractionPoint references slotId not found: ' + sid,
            { slotId: sid, childType: 'interactionPoint', childId: pt.id },
          );
      }
    }
    for (const pt of impacts ?? []) {
      for (const sid of pt.participantSlotIds) {
        if (!slotIds.has(sid))
          throw new HairuiboError(
            LOCATION_ERROR_CODES.BLOCKING_PRESET_SLOT_NOT_FOUND,
            'ImpactPoint references slotId not found: ' + sid,
            { slotId: sid, childType: 'impactPoint', childId: pt.id },
          );
      }
    }
  }

  private validateChildCrossRefsForUpdate(
    input: UpdateBlockingPresetInput,
    existing: BlockingPresetDetail,
  ): void {
    const effSlots = input.participantSlots ?? existing.participantSlots;
    const slotIds = new Set(effSlots.map((s) => s.slotId));
    const effMarks = input.actorMarks ?? existing.actorMarks;
    for (const m of effMarks) {
      if (!slotIds.has(m.slotId))
        throw new HairuiboError(
          LOCATION_ERROR_CODES.BLOCKING_PRESET_SLOT_NOT_FOUND,
          'ActorMark references slotId not found: ' + m.slotId,
          { slotId: m.slotId, childType: 'actorMark', childId: m.id },
        );
    }
    const effPaths = input.movementPaths ?? existing.movementPaths;
    for (const p of effPaths) {
      if (!slotIds.has(p.slotId))
        throw new HairuiboError(
          LOCATION_ERROR_CODES.BLOCKING_PRESET_SLOT_NOT_FOUND,
          'MovementPath references slotId not found: ' + p.slotId,
          { slotId: p.slotId, childType: 'movementPath', childId: p.id },
        );
    }
    const effInts = input.interactionPoints ?? existing.interactionPoints;
    for (const pt of effInts) {
      for (const sid of pt.participantSlotIds) {
        if (!slotIds.has(sid))
          throw new HairuiboError(
            LOCATION_ERROR_CODES.BLOCKING_PRESET_SLOT_NOT_FOUND,
            'InteractionPoint references slotId not found: ' + sid,
            { slotId: sid, childType: 'interactionPoint', childId: pt.id },
          );
      }
    }
    const effImps = input.impactPoints ?? existing.impactPoints;
    for (const pt of effImps) {
      for (const sid of pt.participantSlotIds) {
        if (!slotIds.has(sid))
          throw new HairuiboError(
            LOCATION_ERROR_CODES.BLOCKING_PRESET_SLOT_NOT_FOUND,
            'ImpactPoint references slotId not found: ' + sid,
            { slotId: sid, childType: 'impactPoint', childId: pt.id },
          );
      }
    }
  }

  private validateCameraSlotUniqueness(cameras: readonly BlockingCameraSetup[] | undefined): void {
    const seen = new Set<string>();
    for (const c of cameras ?? []) {
      if (seen.has(c.cameraSlot))
        throw new HairuiboError(
          LOCATION_ERROR_CODES.BLOCKING_PRESET_CAMERA_SLOT_DUPLICATE,
          'Duplicate cameraSlot: ' + c.cameraSlot,
          { cameraSlot: c.cameraSlot, childId: c.id },
        );
      seen.add(c.cameraSlot);
    }
  }

  private normalizeCreateInput(input: CreateBlockingPresetInput): CreateBlockingPresetInput {
    const pid = generateUuid();
    return {
      ...input,
      actorMarks: input.actorMarks?.map((m) => ({
        ...m,
        id: m.id || generateUuid(),
        presetId: pid,
      })),
      movementPaths: input.movementPaths?.map((p) => ({
        ...p,
        id: p.id || generateUuid(),
        presetId: pid,
      })),
      actionAxes: input.actionAxes?.map((a) => ({
        ...a,
        id: a.id || generateUuid(),
        presetId: pid,
      })),
      cameraSetups: input.cameraSetups?.map((c) => ({
        ...c,
        id: c.id || generateUuid(),
        presetId: pid,
      })),
      interactionPoints: input.interactionPoints?.map((p) => ({
        ...p,
        id: p.id || generateUuid(),
        presetId: pid,
      })),
      impactPoints: input.impactPoints?.map((p) => ({
        ...p,
        id: p.id || generateUuid(),
        presetId: pid,
      })),
    };
  }

  private normalizeUpdateInput(
    input: UpdateBlockingPresetInput,
    existing: BlockingPresetDetail,
  ): UpdateBlockingPresetInput {
    const pid = existing.id;
    const emi = new Set(existing.actorMarks.map((m) => m.id));
    const epi = new Set(existing.movementPaths.map((p) => p.id));
    const eai = new Set(existing.actionAxes.map((a) => a.id));
    const eci = new Set(existing.cameraSetups.map((c) => c.id));
    const eii = new Set(existing.interactionPoints.map((p) => p.id));
    const efii = new Set(existing.impactPoints.map((p) => p.id));
    return {
      ...input,
      actorMarks: input.actorMarks?.map((m) => ({
        ...m,
        id: emi.has(m.id) ? m.id : m.id || generateUuid(),
        presetId: pid,
      })),
      movementPaths: input.movementPaths?.map((p) => ({
        ...p,
        id: epi.has(p.id) ? p.id : p.id || generateUuid(),
        presetId: pid,
      })),
      actionAxes: input.actionAxes?.map((a) => ({
        ...a,
        id: eai.has(a.id) ? a.id : a.id || generateUuid(),
        presetId: pid,
      })),
      cameraSetups: input.cameraSetups?.map((c) => ({
        ...c,
        id: eci.has(c.id) ? c.id : c.id || generateUuid(),
        presetId: pid,
      })),
      interactionPoints: input.interactionPoints?.map((p) => ({
        ...p,
        id: eii.has(p.id) ? p.id : p.id || generateUuid(),
        presetId: pid,
      })),
      impactPoints: input.impactPoints?.map((p) => ({
        ...p,
        id: efii.has(p.id) ? p.id : p.id || generateUuid(),
        presetId: pid,
      })),
    };
  }

  private buildSummary(detail: BlockingPresetDetail): BlockingPresetSummary {
    return {
      id: detail.id,
      projectId: detail.projectId,
      locationId: detail.locationId,
      name: detail.name,
      description: detail.description,
      participantSlotCount: detail.participantSlots.length,
      cameraSetupCount: detail.cameraSetups.length,
      actorMarkCount: detail.actorMarks.length,
      movementPathCount: detail.movementPaths.length,
      isDefault: detail.isDefault,
      deletedAt: detail.deletedAt,
    };
  }
}
