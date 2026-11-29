/**
 * @hairuibo/blocking-preview �?Builder Tests (M08-A24)
 */

import { describe, it, expect } from 'vitest';
import { buildBlockingPreview, deterministicColor } from '../builder';
import type { SpatialAnchor } from '@hairuibo/shared-types';
import type {
  BlockingPreviewInput,
  BlockingParticipantSlot,
  BlockingActorMark,
  BlockingMovementPath,
  BlockingActionAxis,
  BlockingCameraSetup,
  BlockingInteractionPoint,
  BlockingImpactPoint,
} from '../types';

// ---- deterministicColor ----

describe('deterministicColor', () => {
  it('returns hsl color string', () => {
    const color = deterministicColor('slot-1', 0);
    expect(color).toMatch(/^hsl\(\d+, 70%, 45%\)$/);
  });

  it('is deterministic: same inputs always produce same output', () => {
    const a = deterministicColor('slot-1', 0);
    const b = deterministicColor('slot-1', 0);
    expect(a).toBe(b);
  });

  it('cycles through PARTICIPANT_HUES based on index', () => {
    const c0 = deterministicColor('slot-1', 0);
    const c1 = deterministicColor('slot-1', 1);
    const c18 = deterministicColor('slot-1', 18);
    expect(c0).toBe(c18); // wraps around at 18 hues
    expect(c0).not.toBe(c1);
  });
});

// ---- buildBlockingPreview ----

describe('buildBlockingPreview', () => {
  const makeSlot = (id: string, label: string, role?: string): BlockingParticipantSlot => ({
    slotId: id,
    label,
    ...(role ? { role } : {}),
    sortOrder: 0,
  });

  const makeAnchor = (id: string, name: string, x: number, z: number): SpatialAnchor => ({
    id,
    projectId: 'proj-1',
    locationId: 'loc-1',
    type: 'door',
    name,
    position: { x, y: 0, z },
    orientation: { yaw: 0 },
    dimensions: { width: 2, depth: 2 },
    fixed: false,
    assetRef: null,
    description: null,
    metadata: null,
    deletedAt: null,
    sortOrder: 0,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  });

  const makeActorMark = (id: string, slotId: string, x: number, z: number): BlockingActorMark => ({
    id,
    presetId: 'preset-1',
    slotId,
    kind: 'START',
    position: { x, y: 0, z },
    facing: { yaw: 0 },
    sortOrder: 0,
  });

  it('produces a model with empty input', () => {
    const input: BlockingPreviewInput = {
      preset: {
        id: 'preset-1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Empty',
        participantSlots: [],
        actorMarks: [],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [],
        interactionPoints: [],
        impactPoints: [],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
      anchors: [],
      location: { id: 'loc-1', name: 'Test Location', dimensions: null },
    };
    const model = buildBlockingPreview(input);

    expect(model.transform).toBeDefined();
    expect(model.locationOutline.available).toBe(false);
    expect(model.locationOutline.outlineUnavailable).toBe(true);
    expect(model.anchors).toHaveLength(0);
    expect(model.actorMarks).toHaveLength(0);
    expect(model.warnings.length).toBeGreaterThan(0);
    // Should have NO_SPATIAL_DATA warning
    expect(model.warnings.some((w) => w.code === 'NO_SPATIAL_DATA')).toBe(true);
  });

  it('computes bounds from location dimensions when available', () => {
    const input: BlockingPreviewInput = {
      preset: {
        id: 'preset-1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'With Location',
        participantSlots: [],
        actorMarks: [],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [],
        interactionPoints: [],
        impactPoints: [],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
      anchors: [],
      location: {
        id: 'loc-1',
        name: 'Test Location',
        dimensions: { width: 10, height: 3, depth: 8 },
      },
    };
    const model = buildBlockingPreview(input);

    expect(model.locationOutline.available).toBe(true);
    expect(model.locationOutline.outlineUnavailable).toBe(false);
    expect(model.bounds.derived).toBe(false);
  });

  it('derives bounds from spatial data when no location dimensions', () => {
    const input: BlockingPreviewInput = {
      preset: {
        id: 'preset-1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'With Anchors',
        participantSlots: [makeSlot('s1', 'Actor A')],
        actorMarks: [makeActorMark('am1', 's1', 3, 4)],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [],
        interactionPoints: [],
        impactPoints: [],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
      anchors: [makeAnchor('a1', 'Anchor 1', 1, 2)],
      location: { id: 'loc-1', name: 'Test Location', dimensions: null },
    };
    const model = buildBlockingPreview(input);

    expect(model.bounds.derived).toBe(true);
    expect(model.locationOutline.available).toBe(true);
  });

  it('assigns colors to participants based on slot index', () => {
    const slots = [makeSlot('s1', 'Actor A', 'lead'), makeSlot('s2', 'Actor B', 'support')];
    const input: BlockingPreviewInput = {
      preset: {
        id: 'preset-1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Colored',
        participantSlots: slots,
        actorMarks: [makeActorMark('am1', 's1', 1, 0), makeActorMark('am2', 's2', -1, 0)],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [],
        interactionPoints: [],
        impactPoints: [],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
      anchors: [],
      location: { id: 'loc-1', name: 'Test Location', dimensions: null },
    };
    const model = buildBlockingPreview(input);

    expect(model.participants).toHaveLength(2);
    expect(model.participants[0]!.color).not.toBe(model.participants[1]!.color);
    expect(model.actorMarks[0]!.color).toBe(model.participants[0]!.color);
    expect(model.actorMarks[1]!.color).toBe(model.participants[1]!.color);
  });

  it('maps anchors to preview anchors with screen positions', () => {
    const input: BlockingPreviewInput = {
      preset: {
        id: 'preset-1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Anchors',
        participantSlots: [],
        actorMarks: [],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [],
        interactionPoints: [],
        impactPoints: [],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
      anchors: [makeAnchor('a1', 'Door', 2, 3), makeAnchor('a2', 'Window', -1, 5)],
      location: { id: 'loc-1', name: 'Test Location', dimensions: null },
    };
    const model = buildBlockingPreview(input);

    expect(model.anchors).toHaveLength(2);
    expect(model.anchors[0]!.screenPosition).toBeDefined();
    expect(model.anchors[0]!.name).toBe('Door');
    expect(model.anchors[1]!.name).toBe('Window');
  });

  it('maps movement paths to screen polylines', () => {
    const path: BlockingMovementPath = {
      id: 'mp1',
      presetId: 'preset-1',
      slotId: 's1',
      orderedPoints: [
        { x: 0, y: 0, z: 0 },
        { x: 5, y: 0, z: 0 },
        { x: 5, y: 0, z: 5 },
      ],
      direction: 'forward',
      sortOrder: 0,
    };
    const input: BlockingPreviewInput = {
      preset: {
        id: 'preset-1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Paths',
        participantSlots: [makeSlot('s1', 'Actor')],
        actorMarks: [],
        movementPaths: [path],
        actionAxes: [],
        cameraSetups: [],
        interactionPoints: [],
        impactPoints: [],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
      anchors: [],
      location: { id: 'loc-1', name: 'Test Location', dimensions: null },
    };
    const model = buildBlockingPreview(input);

    expect(model.movementPaths).toHaveLength(1);
    expect(model.movementPaths[0]!.screenPoints).toHaveLength(3);
    expect(model.movementPaths[0]!.label).toContain('Actor');
  });

  it('maps action axes with screen start/end', () => {
    const axis: BlockingActionAxis = {
      id: 'ax1',
      presetId: 'preset-1',
      start: { x: 0, y: 0, z: 0 },
      end: { x: 10, y: 0, z: 0 },
      sortOrder: 0,
    };
    const input: BlockingPreviewInput = {
      preset: {
        id: 'preset-1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Axes',
        participantSlots: [],
        actorMarks: [],
        movementPaths: [],
        actionAxes: [axis],
        cameraSetups: [],
        interactionPoints: [],
        impactPoints: [],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
      anchors: [],
      location: { id: 'loc-1', name: 'Test Location', dimensions: null },
    };
    const model = buildBlockingPreview(input);

    expect(model.actionAxes).toHaveLength(1);
    expect(model.actionAxes[0]!.screenStart).toBeDefined();
    expect(model.actionAxes[0]!.screenEnd).toBeDefined();
  });

  it('maps cameras with screen positions and optional target', () => {
    const cam: BlockingCameraSetup = {
      id: 'cam1',
      presetId: 'preset-1',
      cameraSlot: 'camera-1',
      position: { x: 5, y: 1.5, z: -3 },
      facing: { yaw: 180 },
      targetPosition: { x: 0, y: 0, z: 0 },
      sortOrder: 0,
    };
    const input: BlockingPreviewInput = {
      preset: {
        id: 'preset-1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Cameras',
        participantSlots: [],
        actorMarks: [],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [cam],
        interactionPoints: [],
        impactPoints: [],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
      anchors: [],
      location: { id: 'loc-1', name: 'Test Location', dimensions: null },
    };
    const model = buildBlockingPreview(input);

    expect(model.cameras).toHaveLength(1);
    expect(model.cameras[0]!.screenPosition).toBeDefined();
    expect(model.cameras[0]!.targetScreenPosition).toBeDefined();
  });

  it('maps interaction and impact points', () => {
    const ip: BlockingInteractionPoint = {
      id: 'ip1',
      presetId: 'preset-1',
      position: { x: 2, y: 0, z: 3 },
      participantSlotIds: ['s1'],
      sortOrder: 0,
    };
    const impact: BlockingImpactPoint = {
      id: 'imp1',
      presetId: 'preset-1',
      position: { x: -1, y: 0, z: -2 },
      participantSlotIds: ['s1'],
      sortOrder: 0,
    };
    const input: BlockingPreviewInput = {
      preset: {
        id: 'preset-1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Points',
        participantSlots: [makeSlot('s1', 'Actor')],
        actorMarks: [],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [],
        interactionPoints: [ip],
        impactPoints: [impact],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
      anchors: [],
      location: { id: 'loc-1', name: 'Test Location', dimensions: null },
    };
    const model = buildBlockingPreview(input);

    expect(model.interactionPoints).toHaveLength(1);
    expect(model.interactionPoints[0]!.screenPosition).toBeDefined();
    expect(model.impactPoints).toHaveLength(1);
    expect(model.impactPoints[0]!.screenPosition).toBeDefined();
  });

  it('emits DEGENERATE_BOUNDS warning for single-point data', () => {
    const input: BlockingPreviewInput = {
      preset: {
        id: 'preset-1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Single',
        participantSlots: [],
        actorMarks: [makeActorMark('am1', 's1', 5, 5)],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [],
        interactionPoints: [],
        impactPoints: [],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
      anchors: [],
      location: {
        id: 'loc-1',
        name: 'Test Location',
        dimensions: { width: 0, height: 0, depth: 0 },
      },
    };
    const model = buildBlockingPreview(input);

    expect(model.warnings.some((w) => w.code === 'SINGLE_POINT_DATA')).toBe(true);
  });
});
