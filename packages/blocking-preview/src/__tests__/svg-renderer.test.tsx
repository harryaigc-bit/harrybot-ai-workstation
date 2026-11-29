/**
 * @hairuibo/blocking-preview — SVG Renderer Tests (M08-A24)
 *
 * @vitest-environment jsdom
 */

import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { BlockingPreviewSvg } from '../svg-renderer';
import { buildBlockingPreview } from '../builder';
import type { BlockingPreviewInput, BlockingPreviewModel } from '../types';

// Helper: minimal valid model
function makeModel(overrides?: Partial<BlockingPreviewInput>): BlockingPreviewModel {
  const input: BlockingPreviewInput = {
    preset: {
      id: 'test-preset',
      projectId: 'proj-1',
      locationId: 'loc-1',
      name: 'Test Preset',
      participantSlots: [{ slotId: 's1', label: 'Actor A', role: 'lead', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'am1',
          presetId: 'test-preset',
          slotId: 's1',
          kind: 'START',
          position: { x: 2, y: 0, z: 3 },
          facing: { yaw: 90 },
          sortOrder: 0,
        },
      ],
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
    anchors: [
      {
        id: 'a1',
        projectId: 'proj-1',
        locationId: 'loc-1',
        type: 'door',
        name: 'Door',
        position: { x: 0, y: 0, z: 0 },
        orientation: { yaw: 0 },
        dimensions: { width: 2, depth: 1 },
        fixed: true,
        assetRef: null,
        description: null,
        metadata: null,
        deletedAt: null,
        sortOrder: 0,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
    ],
    location: {
      id: 'loc-1',
      name: 'Test Location',
      dimensions: { width: 10, height: 3, depth: 8 },
    },
    ...overrides,
  };
  return buildBlockingPreview(input);
}

describe('BlockingPreviewSvg', () => {
  it('renders an SVG element with correct dimensions', () => {
    const model = makeModel();
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('width')).toBe(String(model.transform.screenWidth));
    expect(svg?.getAttribute('height')).toBe(String(model.transform.screenHeight));
  });

  it('has data-role="blocking-preview" on root SVG', () => {
    const model = makeModel();
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('data-role')).toBe('blocking-preview');
  });

  it('has aria-label on root SVG', () => {
    const model = makeModel();
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-label')).toBeTruthy();
  });

  it('renders location outline when available', () => {
    const model = makeModel();
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const outline = container.querySelector('[data-role="location-outline"]');
    expect(outline).not.toBeNull();
  });

  it('renders anchor markers', () => {
    const model = makeModel();
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const anchors = container.querySelectorAll('[data-role="anchor"]');
    expect(anchors.length).toBeGreaterThan(0);
  });

  it('renders actor mark markers', () => {
    const model = makeModel();
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const marks = container.querySelectorAll('[data-role="actor-mark"]');
    expect(marks.length).toBeGreaterThan(0);
  });

  it('renders participant legend', () => {
    const model = makeModel();
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const legend = container.querySelector('[data-role="legend"]');
    expect(legend).not.toBeNull();
  });

  it('renders arrow marker definitions in defs', () => {
    const model = makeModel();
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const defs = container.querySelector('defs');
    expect(defs).not.toBeNull();
    const markers = defs?.querySelectorAll('marker');
    expect(markers?.length).toBeGreaterThanOrEqual(2);
  });

  it('renders movement paths', () => {
    const model = makeModel({
      preset: {
        id: 'test-preset',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Test',
        participantSlots: [{ slotId: 's1', label: 'Actor', sortOrder: 0 }],
        actorMarks: [],
        movementPaths: [
          {
            id: 'mp1',
            presetId: 'test-preset',
            slotId: 's1',
            orderedPoints: [
              { x: 0, y: 0, z: 0 },
              { x: 3, y: 0, z: 0 },
              { x: 3, y: 0, z: 4 },
            ],
            direction: 'forward',
            sortOrder: 0,
          },
        ],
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
    });
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const paths = container.querySelectorAll('[data-role="movement-path"]');
    expect(paths.length).toBe(1);
  });

  it('renders action axes', () => {
    const model = makeModel({
      preset: {
        id: 'test-preset',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Test',
        participantSlots: [],
        actorMarks: [],
        movementPaths: [],
        actionAxes: [
          {
            id: 'ax1',
            presetId: 'test-preset',
            start: { x: 0, y: 0, z: 0 },
            end: { x: 5, y: 0, z: 5 },
            sortOrder: 0,
          },
        ],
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
    });
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const axes = container.querySelectorAll('[data-role="action-axis"]');
    expect(axes.length).toBe(1);
  });

  it('renders cameras', () => {
    const model = makeModel({
      preset: {
        id: 'test-preset',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Test',
        participantSlots: [],
        actorMarks: [],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [
          {
            id: 'cam1',
            presetId: 'test-preset',
            cameraSlot: 'cam',
            position: { x: 5, y: 1.5, z: -3 },
            facing: { yaw: 180 },
            sortOrder: 0,
          },
        ],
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
    });
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const cameras = container.querySelectorAll('[data-role="camera"]');
    expect(cameras.length).toBe(1);
  });

  it('renders interaction points', () => {
    const model = makeModel({
      preset: {
        id: 'test-preset',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Test',
        participantSlots: [],
        actorMarks: [],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [],
        interactionPoints: [
          {
            id: 'ip1',
            presetId: 'test-preset',
            position: { x: 2, y: 0, z: 3 },
            participantSlotIds: [],
            sortOrder: 0,
          },
        ],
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
    });
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const ips = container.querySelectorAll('[data-role="interaction-point"]');
    expect(ips.length).toBe(1);
  });

  it('renders impact points', () => {
    const model = makeModel({
      preset: {
        id: 'test-preset',
        projectId: 'proj-1',
        locationId: 'loc-1',
        name: 'Test',
        participantSlots: [],
        actorMarks: [],
        movementPaths: [],
        actionAxes: [],
        cameraSetups: [],
        interactionPoints: [],
        impactPoints: [
          {
            id: 'imp1',
            presetId: 'test-preset',
            position: { x: -1, y: 0, z: -2 },
            participantSlotIds: [],
            sortOrder: 0,
          },
        ],
        description: null,
        previewData: null,
        metadata: null,
        isDefault: false,
        sortOrder: 0,
        deletedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
    });
    const { container } = render(<BlockingPreviewSvg model={model} />);

    const imps = container.querySelectorAll('[data-role="impact-point"]');
    expect(imps.length).toBe(1);
  });

  it('applies className and style props', () => {
    const model = makeModel();
    const { container } = render(
      <BlockingPreviewSvg
        model={model}
        className="test-class"
        style={{ border: '1px solid red' }}
      />,
    );

    const svg = container.querySelector('svg');
    expect(svg?.classList.contains('test-class')).toBe(true);
    expect(svg?.style.border).toBe('1px solid red');
  });
});
