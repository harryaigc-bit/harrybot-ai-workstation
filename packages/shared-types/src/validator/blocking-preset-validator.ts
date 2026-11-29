/**
 * Blocking Preset Validator — M08-A23 Domain Contract
 *
 * Validates BlockingPreset schema constraints:
 * - BlockingParticipantSlot: slotId/label non-empty, sortOrder finite
 * - BlockingActorMark: id/presetId/slotId non-empty, kind valid, position/orientation valid if provided
 * - BlockingMovementPath: id/presetId/slotId non-empty, orderedPoints min 2, speed >= 0
 * - BlockingActionAxis: id/presetId non-empty, start/end valid SpatialPosition
 * - BlockingCameraSetup: id/presetId/cameraSlot non-empty, position/orientation valid if provided
 * - BlockingInteractionPoint: id/presetId non-empty, participantSlotIds non-empty
 * - BlockingImpactPoint: id/presetId non-empty, participantSlotIds non-empty
 * - BlockingPreset: full entity validation
 * - CreateBlockingPresetInput: projectId/locationId/name non-empty, children validated
 * - UpdateBlockingPresetInput: partial validation, name non-empty if provided
 *
 * Reuses A22 validateSpatialPosition and validateSpatialOrientation.
 *
 * BOUNDARY: Validation ONLY. No database, no repository, no service.
 */

import type {
  BlockingParticipantSlot,
  BlockingActorMark,
  BlockingMovementPath,
  BlockingActionAxis,
  BlockingCameraSetup,
  BlockingInteractionPoint,
  BlockingImpactPoint,
  BlockingPreset,
  CreateBlockingPresetInput,
  UpdateBlockingPresetInput,
} from '../index';

import { validateSpatialPosition, validateSpatialOrientation } from './spatial-anchor-validator';

/** Validation error with field path and message */
export interface BlockingPresetValidationError {
  readonly field: string;
  readonly message: string;
}

/** Result of validating a BlockingPreset or input */
export interface BlockingPresetValidationResult {
  readonly valid: boolean;
  readonly errors: readonly BlockingPresetValidationError[];
}

/** Valid kind values for BlockingActorMark */
const VALID_KINDS: readonly string[] = ['START', 'END', 'INTERMEDIATE', 'HOLD', 'CUSTOM'];

/**
 * Validate BlockingParticipantSlot: slotId/label non-empty, sortOrder finite.
 */
export function validateBlockingParticipantSlot(
  slot: BlockingParticipantSlot,
  prefix: string = 'participantSlot',
): BlockingPresetValidationError[] {
  const errors: BlockingPresetValidationError[] = [];

  if (!slot.slotId || slot.slotId.trim() === '') {
    errors.push({ field: `${prefix}.slotId`, message: 'slotId is required and must be non-empty' });
  }
  if (!slot.label || slot.label.trim() === '') {
    errors.push({ field: `${prefix}.label`, message: 'label is required and must be non-empty' });
  }
  if (!Number.isFinite(slot.sortOrder)) {
    errors.push({
      field: `${prefix}.sortOrder`,
      message: `sortOrder must be finite, got ${slot.sortOrder}`,
    });
  }

  return errors;
}

/**
 * Validate BlockingActorMark: id/presetId/slotId non-empty, kind valid,
 * position/orientation valid if provided, time finite if provided, sortOrder finite.
 */
export function validateBlockingActorMark(
  mark: BlockingActorMark,
  prefix: string = 'actorMark',
): BlockingPresetValidationError[] {
  const errors: BlockingPresetValidationError[] = [];

  if (!mark.id || mark.id.trim() === '') {
    errors.push({ field: `${prefix}.id`, message: 'id is required and must be non-empty' });
  }
  if (!mark.presetId || mark.presetId.trim() === '') {
    errors.push({
      field: `${prefix}.presetId`,
      message: 'presetId is required and must be non-empty',
    });
  }
  if (!mark.slotId || mark.slotId.trim() === '') {
    errors.push({ field: `${prefix}.slotId`, message: 'slotId is required and must be non-empty' });
  }
  if (!VALID_KINDS.includes(mark.kind)) {
    errors.push({
      field: `${prefix}.kind`,
      message: `kind must be one of ${VALID_KINDS.join(', ')}, got ${mark.kind}`,
    });
  }
  if (mark.position !== null) {
    errors.push(
      ...validateSpatialPosition(mark.position).map((e) => ({
        field: `${prefix}.${e.field}`,
        message: e.message,
      })),
    );
  }
  if (mark.facing !== null) {
    errors.push(
      ...validateSpatialOrientation(mark.facing).map((e) => ({
        field: `${prefix}.${e.field}`,
        message: e.message,
      })),
    );
  }
  if (mark.time !== undefined && mark.time !== null && !Number.isFinite(mark.time)) {
    errors.push({
      field: `${prefix}.time`,
      message: `time must be finite when provided, got ${mark.time}`,
    });
  }
  if (!Number.isFinite(mark.sortOrder)) {
    errors.push({
      field: `${prefix}.sortOrder`,
      message: `sortOrder must be finite, got ${mark.sortOrder}`,
    });
  }

  return errors;
}

/**
 * Validate BlockingMovementPath: id/presetId/slotId non-empty, orderedPoints min 2,
 * all points finite, speed >= 0 if provided, startTime/endTime finite if provided,
 * endTime >= startTime if both provided, sortOrder finite.
 */
export function validateBlockingMovementPath(
  path: BlockingMovementPath,
  prefix: string = 'movementPath',
): BlockingPresetValidationError[] {
  const errors: BlockingPresetValidationError[] = [];

  if (!path.id || path.id.trim() === '') {
    errors.push({ field: `${prefix}.id`, message: 'id is required and must be non-empty' });
  }
  if (!path.presetId || path.presetId.trim() === '') {
    errors.push({
      field: `${prefix}.presetId`,
      message: 'presetId is required and must be non-empty',
    });
  }
  if (!path.slotId || path.slotId.trim() === '') {
    errors.push({ field: `${prefix}.slotId`, message: 'slotId is required and must be non-empty' });
  }
  if (!Array.isArray(path.orderedPoints) || path.orderedPoints.length < 2) {
    errors.push({
      field: `${prefix}.orderedPoints`,
      message: 'orderedPoints must have at least 2 points',
    });
  } else {
    for (const point of path.orderedPoints) {
      errors.push(
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        ...validateSpatialPosition(point).map((e) => ({
          field: `${prefix}.orderedPoints.${e.field}`,
          message: e.message,
        })),
      );
    }
  }
  if (path.speed !== undefined && path.speed !== null) {
    if (!Number.isFinite(path.speed)) {
      errors.push({
        field: `${prefix}.speed`,
        message: `speed must be finite when provided, got ${path.speed}`,
      });
    } else if (path.speed < 0) {
      errors.push({
        field: `${prefix}.speed`,
        message: `speed must be non-negative, got ${path.speed}`,
      });
    }
  }
  if (path.startTime !== undefined && path.startTime !== null && !Number.isFinite(path.startTime)) {
    errors.push({
      field: `${prefix}.startTime`,
      message: `startTime must be finite when provided, got ${path.startTime}`,
    });
  }
  if (path.endTime !== undefined && path.endTime !== null && !Number.isFinite(path.endTime)) {
    errors.push({
      field: `${prefix}.endTime`,
      message: `endTime must be finite when provided, got ${path.endTime}`,
    });
  }
  if (
    path.startTime !== undefined &&
    path.startTime !== null &&
    path.endTime !== undefined &&
    path.endTime !== null &&
    Number.isFinite(path.startTime) &&
    Number.isFinite(path.endTime) &&
    path.endTime < path.startTime
  ) {
    errors.push({
      field: `${prefix}.endTime`,
      message: 'endTime must be >= startTime when both provided',
    });
  }
  if (!Number.isFinite(path.sortOrder)) {
    errors.push({
      field: `${prefix}.sortOrder`,
      message: `sortOrder must be finite, got ${path.sortOrder}`,
    });
  }

  return errors;
}

/**
 * Validate BlockingActionAxis: id/presetId non-empty, start/end valid SpatialPosition, sortOrder finite.
 */
export function validateBlockingActionAxis(
  axis: BlockingActionAxis,
  prefix: string = 'actionAxis',
): BlockingPresetValidationError[] {
  const errors: BlockingPresetValidationError[] = [];

  if (!axis.id || axis.id.trim() === '') {
    errors.push({ field: `${prefix}.id`, message: 'id is required and must be non-empty' });
  }
  if (!axis.presetId || axis.presetId.trim() === '') {
    errors.push({
      field: `${prefix}.presetId`,
      message: 'presetId is required and must be non-empty',
    });
  }
  errors.push(
    ...validateSpatialPosition(axis.start).map((e) => ({
      field: `${prefix}.start.${e.field}`,
      message: e.message,
    })),
  );
  errors.push(
    ...validateSpatialPosition(axis.end).map((e) => ({
      field: `${prefix}.end.${e.field}`,
      message: e.message,
    })),
  );
  if (!Number.isFinite(axis.sortOrder)) {
    errors.push({
      field: `${prefix}.sortOrder`,
      message: `sortOrder must be finite, got ${axis.sortOrder}`,
    });
  }

  return errors;
}

/**
 * Validate BlockingCameraSetup: id/presetId/cameraSlot non-empty,
 * position/orientation valid if provided, targetPosition valid if provided, sortOrder finite.
 */
export function validateBlockingCameraSetup(
  cam: BlockingCameraSetup,
  prefix: string = 'cameraSetup',
): BlockingPresetValidationError[] {
  const errors: BlockingPresetValidationError[] = [];

  if (!cam.id || cam.id.trim() === '') {
    errors.push({ field: `${prefix}.id`, message: 'id is required and must be non-empty' });
  }
  if (!cam.presetId || cam.presetId.trim() === '') {
    errors.push({
      field: `${prefix}.presetId`,
      message: 'presetId is required and must be non-empty',
    });
  }
  if (!cam.cameraSlot || cam.cameraSlot.trim() === '') {
    errors.push({
      field: `${prefix}.cameraSlot`,
      message: 'cameraSlot is required and must be non-empty',
    });
  }
  if (cam.position !== null) {
    errors.push(
      ...validateSpatialPosition(cam.position).map((e) => ({
        field: `${prefix}.${e.field}`,
        message: e.message,
      })),
    );
  }
  if (cam.facing !== null) {
    errors.push(
      ...validateSpatialOrientation(cam.facing).map((e) => ({
        field: `${prefix}.${e.field}`,
        message: e.message,
      })),
    );
  }
  if (cam.targetPosition !== undefined && cam.targetPosition !== null) {
    errors.push(
      ...validateSpatialPosition(cam.targetPosition).map((e) => ({
        field: `${prefix}.targetPosition.${e.field}`,
        message: e.message,
      })),
    );
  }
  if (!Number.isFinite(cam.sortOrder)) {
    errors.push({
      field: `${prefix}.sortOrder`,
      message: `sortOrder must be finite, got ${cam.sortOrder}`,
    });
  }

  return errors;
}

/**
 * Validate BlockingInteractionPoint: id/presetId non-empty, position valid if provided,
 * participantSlotIds non-empty array, sortOrder finite.
 */
export function validateBlockingInteractionPoint(
  pt: BlockingInteractionPoint,
  prefix: string = 'interactionPoint',
): BlockingPresetValidationError[] {
  const errors: BlockingPresetValidationError[] = [];

  if (!pt.id || pt.id.trim() === '') {
    errors.push({ field: `${prefix}.id`, message: 'id is required and must be non-empty' });
  }
  if (!pt.presetId || pt.presetId.trim() === '') {
    errors.push({
      field: `${prefix}.presetId`,
      message: 'presetId is required and must be non-empty',
    });
  }
  if (pt.position !== null) {
    errors.push(
      ...validateSpatialPosition(pt.position).map((e) => ({
        field: `${prefix}.${e.field}`,
        message: e.message,
      })),
    );
  }
  if (!Array.isArray(pt.participantSlotIds) || pt.participantSlotIds.length === 0) {
    errors.push({
      field: `${prefix}.participantSlotIds`,
      message: 'participantSlotIds must be a non-empty array',
    });
  }
  if (!Number.isFinite(pt.sortOrder)) {
    errors.push({
      field: `${prefix}.sortOrder`,
      message: `sortOrder must be finite, got ${pt.sortOrder}`,
    });
  }

  return errors;
}

/**
 * Validate BlockingImpactPoint: id/presetId non-empty, position valid if provided,
 * participantSlotIds non-empty array, sortOrder finite.
 */
export function validateBlockingImpactPoint(
  pt: BlockingImpactPoint,
  prefix: string = 'impactPoint',
): BlockingPresetValidationError[] {
  const errors: BlockingPresetValidationError[] = [];

  if (!pt.id || pt.id.trim() === '') {
    errors.push({ field: `${prefix}.id`, message: 'id is required and must be non-empty' });
  }
  if (!pt.presetId || pt.presetId.trim() === '') {
    errors.push({
      field: `${prefix}.presetId`,
      message: 'presetId is required and must be non-empty',
    });
  }
  if (pt.position !== null) {
    errors.push(
      ...validateSpatialPosition(pt.position).map((e) => ({
        field: `${prefix}.${e.field}`,
        message: e.message,
      })),
    );
  }
  if (!Array.isArray(pt.participantSlotIds) || pt.participantSlotIds.length === 0) {
    errors.push({
      field: `${prefix}.participantSlotIds`,
      message: 'participantSlotIds must be a non-empty array',
    });
  }
  if (!Number.isFinite(pt.sortOrder)) {
    errors.push({
      field: `${prefix}.sortOrder`,
      message: `sortOrder must be finite, got ${pt.sortOrder}`,
    });
  }

  return errors;
}

/**
 * Validate a CreateBlockingPresetInput.
 */
export function validateBlockingPresetCreateInput(
  input: CreateBlockingPresetInput,
): BlockingPresetValidationResult {
  const errors: BlockingPresetValidationError[] = [];

  if (!input.projectId || input.projectId.trim() === '') {
    errors.push({ field: 'projectId', message: 'projectId is required and must be non-empty' });
  }
  if (!input.locationId || input.locationId.trim() === '') {
    errors.push({ field: 'locationId', message: 'locationId is required and must be non-empty' });
  }
  if (!input.name || input.name.trim() === '') {
    errors.push({ field: 'name', message: 'name is required and must be non-empty' });
  }

  if (input.participantSlots) {
    for (const [i, slot] of input.participantSlots.entries()) {
      errors.push(...validateBlockingParticipantSlot(slot, `participantSlots[${i}]`));
    }
  }
  if (input.actorMarks) {
    for (const [i, mark] of input.actorMarks.entries()) {
      errors.push(...validateBlockingActorMark(mark, `actorMarks[${i}]`));
    }
  }
  if (input.movementPaths) {
    for (const [i, path] of input.movementPaths.entries()) {
      errors.push(...validateBlockingMovementPath(path, `movementPaths[${i}]`));
    }
  }
  if (input.actionAxes) {
    for (const [i, axis] of input.actionAxes.entries()) {
      errors.push(...validateBlockingActionAxis(axis, `actionAxes[${i}]`));
    }
  }
  if (input.cameraSetups) {
    for (const [i, setup] of input.cameraSetups.entries()) {
      errors.push(...validateBlockingCameraSetup(setup, `cameraSetups[${i}]`));
    }
  }
  if (input.interactionPoints) {
    for (const [i, point] of input.interactionPoints.entries()) {
      errors.push(...validateBlockingInteractionPoint(point, `interactionPoints[${i}]`));
    }
  }
  if (input.impactPoints) {
    for (const [i, point] of input.impactPoints.entries()) {
      errors.push(...validateBlockingImpactPoint(point, `impactPoints[${i}]`));
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate an UpdateBlockingPresetInput.
 * Partial validation — only validate provided fields.
 */
export function validateBlockingPresetUpdateInput(
  input: UpdateBlockingPresetInput,
): BlockingPresetValidationResult {
  const errors: BlockingPresetValidationError[] = [];

  if (input.name !== undefined && input.name.trim() === '') {
    errors.push({ field: 'name', message: 'name must be non-empty when provided' });
  }

  if (input.participantSlots) {
    for (const [i, slot] of input.participantSlots.entries()) {
      errors.push(...validateBlockingParticipantSlot(slot, `participantSlots[${i}]`));
    }
  }
  if (input.actorMarks) {
    for (const [i, mark] of input.actorMarks.entries()) {
      errors.push(...validateBlockingActorMark(mark, `actorMarks[${i}]`));
    }
  }
  if (input.movementPaths) {
    for (const [i, path] of input.movementPaths.entries()) {
      errors.push(...validateBlockingMovementPath(path, `movementPaths[${i}]`));
    }
  }
  if (input.actionAxes) {
    for (const [i, axis] of input.actionAxes.entries()) {
      errors.push(...validateBlockingActionAxis(axis, `actionAxes[${i}]`));
    }
  }
  if (input.cameraSetups) {
    for (const [i, setup] of input.cameraSetups.entries()) {
      errors.push(...validateBlockingCameraSetup(setup, `cameraSetups[${i}]`));
    }
  }
  if (input.interactionPoints) {
    for (const [i, point] of input.interactionPoints.entries()) {
      errors.push(...validateBlockingInteractionPoint(point, `interactionPoints[${i}]`));
    }
  }
  if (input.impactPoints) {
    for (const [i, point] of input.impactPoints.entries()) {
      errors.push(...validateBlockingImpactPoint(point, `impactPoints[${i}]`));
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate a complete BlockingPreset entity.
 */
export function validateBlockingPreset(preset: BlockingPreset): BlockingPresetValidationResult {
  const errors: BlockingPresetValidationError[] = [];

  if (!preset.id || preset.id.trim() === '') {
    errors.push({ field: 'id', message: 'id is required' });
  }
  if (!preset.projectId || preset.projectId.trim() === '') {
    errors.push({ field: 'projectId', message: 'projectId is required' });
  }
  if (!preset.locationId || preset.locationId.trim() === '') {
    errors.push({ field: 'locationId', message: 'locationId is required' });
  }
  if (!preset.name || preset.name.trim() === '') {
    errors.push({ field: 'name', message: 'name must be non-empty' });
  }

  for (const [i, slot] of preset.participantSlots.entries()) {
    errors.push(...validateBlockingParticipantSlot(slot, `participantSlots[${i}]`));
  }
  for (const [i, mark] of preset.actorMarks.entries()) {
    errors.push(...validateBlockingActorMark(mark, `actorMarks[${i}]`));
  }
  for (const [i, path] of preset.movementPaths.entries()) {
    errors.push(...validateBlockingMovementPath(path, `movementPaths[${i}]`));
  }
  for (const [i, axis] of preset.actionAxes.entries()) {
    errors.push(...validateBlockingActionAxis(axis, `actionAxes[${i}]`));
  }
  for (const [i, setup] of preset.cameraSetups.entries()) {
    errors.push(...validateBlockingCameraSetup(setup, `cameraSetups[${i}]`));
  }
  for (const [i, point] of preset.interactionPoints.entries()) {
    errors.push(...validateBlockingInteractionPoint(point, `interactionPoints[${i}]`));
  }
  for (const [i, point] of preset.impactPoints.entries()) {
    errors.push(...validateBlockingImpactPoint(point, `impactPoints[${i}]`));
  }

  // deletedAt consistency
  if (preset.deletedAt !== null) {
    if (typeof preset.deletedAt !== 'string' || !/\d{4}-\d{2}-\d{2}/.test(preset.deletedAt)) {
      errors.push({
        field: 'deletedAt',
        message: 'deletedAt must be a valid ISO date string when set',
      });
    }
  }

  return { valid: errors.length === 0, errors };
}
