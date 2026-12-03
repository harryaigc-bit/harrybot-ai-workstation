/* eslint-disable @typescript-eslint/naming-convention, @typescript-eslint/no-non-null-assertion */
/**
 * @hairuibo/blocking-preview — SVG Renderer (M08-A24)
 *
 * React SVG component for rendering a BlockingPreviewModel as a top-down
 * technical preview. Pure presentation, no drag/edit/create/delete.
 *
 * Accessibility: data-role + aria-label on key SVG elements.
 * No heavy graphics dependencies (Three.js, Pixi, Konva, Fabric).
 */

import React from 'react';
import type {
  BlockingPreviewModel,
  PreviewAnchor,
  PreviewActorMark,
  PreviewMovementPath,
  PreviewActionAxis,
  PreviewCamera,
  PreviewInteractionPoint,
  PreviewImpactPoint,
} from './types';

// ---- SVG Primitive Renderers ----

/** Render a location outline rectangle */
function LocationOutlineRect(props: {
  readonly outline: BlockingPreviewModel['locationOutline'];
}): React.ReactElement | null {
  const { outline } = props;
  if (!outline.available || outline.outlineUnavailable) {
    return null;
  }
  return (
    <rect
      data-role="location-outline"
      aria-label="Location outline"
      x={outline.x}
      y={outline.y}
      width={outline.width}
      height={outline.height}
      fill="none"
      stroke="#666"
      strokeWidth={1.5}
      strokeDasharray="6 3"
    />
  );
}

/** Render an anchor marker */
function AnchorMarker(props: { readonly markerId: string; readonly anchor: PreviewAnchor }): React.ReactElement | null {
  const { anchor } = props;
  if (!anchor.screenPosition) {
    return null;
  }
  const { x, y } = anchor.screenPosition;
  const hw = anchor.screenWidth / 2;
  const hd = anchor.screenDepth / 2;

  return (
    <g data-role="anchor" aria-label={`Anchor: ${anchor.name}`}>
      {/* Anchor body: rectangle if dimensions, else diamond */}
      {hw > 0 && hd > 0 ? (
        <rect
          x={x - hw}
          y={y - hd}
          width={anchor.screenWidth}
          height={anchor.screenDepth}
          fill={anchor.fixed ? '#8B4513' : '#D2691E'}
          fillOpacity={0.3}
          stroke={anchor.fixed ? '#8B4513' : '#D2691E'}
          strokeWidth={1}
        />
      ) : (
        <polygon
          points={`${x},${y - 6} ${x + 6},${y} ${x},${y + 6} ${x - 6},${y}`}
          fill="#D2691E"
          fillOpacity={0.5}
          stroke="#8B4513"
          strokeWidth={1}
        />
      )}
      {/* Facing direction indicator */}
      {anchor.facingDeg !== null && (
        <line
          x1={x}
          y1={y}
          x2={x + Math.cos(((anchor.facingDeg - 90) * Math.PI) / 180) * 12}
          y2={y + Math.sin(((anchor.facingDeg - 90) * Math.PI) / 180) * 12}
          stroke="#8B4513"
          strokeWidth={1.5}
          markerEnd={`url(#${props.markerId})`}
        />
      )}
      {/* Label */}
      <text
        x={x}
        y={y - (hd > 0 ? hd + 4 : 10)}
        textAnchor="middle"
        fontSize={9}
        fill="#8B4513"
        fontWeight="bold"
      >
        {anchor.name}
      </text>
    </g>
  );
}

/** Render an actor mark */
function ActorMarkMarker(props: { readonly mark: PreviewActorMark }): React.ReactElement | null {
  const { mark } = props;
  if (!mark.screenPosition) {
    return null;
  }
  const { x, y } = mark.screenPosition;
  const radius = 8;

  return (
    <g data-role="actor-mark" aria-label={`${mark.kind} mark: ${mark.label}`}>
      <circle
        cx={x}
        cy={y}
        r={radius}
        fill={mark.color}
        fillOpacity={0.7}
        stroke={mark.color}
        strokeWidth={1.5}
      />
      {/* Facing direction indicator */}
      {mark.facingDeg !== null && (
        <line
          x1={x}
          y1={y}
          x2={x + Math.cos(((mark.facingDeg - 90) * Math.PI) / 180) * (radius + 6)}
          y2={y + Math.sin(((mark.facingDeg - 90) * Math.PI) / 180) * (radius + 6)}
          stroke={mark.color}
          strokeWidth={2}
        />
      )}
      {/* Label */}
      <text
        x={x}
        y={y - radius - 3}
        textAnchor="middle"
        fontSize={8}
        fill={mark.color}
        fontWeight="bold"
      >
        {mark.label}
      </text>
    </g>
  );
}

/** Render a movement path as a polyline */
function MovementPathLine(props: { readonly markerId: string;
  readonly path: PreviewMovementPath;
}): React.ReactElement | null {
  const { path } = props;
  if (path.screenPoints.length < 2) {
    return null;
  }

  const pointsStr = path.screenPoints.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <g data-role="movement-path" aria-label={path.label}>
      <polyline
        points={pointsStr}
        fill="none"
        stroke={path.color}
        strokeWidth={2}
        strokeDasharray="8 4"
        markerEnd={`url(#${props.markerId})`}
      />
      {/* Path label at midpoint */}
      {path.screenPoints.length >= 2 &&
        (() => {
          const midIdx = Math.floor(path.screenPoints.length / 2);
          const mid = path.screenPoints[midIdx]!;
          return (
            <text x={mid.x + 4} y={mid.y - 4} fontSize={7} fill={path.color} fontStyle="italic">
              {path.label}
            </text>
          );
        })()}
    </g>
  );
}

/** Render an action axis as a directed line */
function ActionAxisLine(props: { readonly markerId: string; readonly axis: PreviewActionAxis }): React.ReactElement {
  const { axis } = props;
  return (
    <g data-role="action-axis" aria-label={axis.label}>
      <line
        x1={axis.screenStart.x}
        y1={axis.screenStart.y}
        x2={axis.screenEnd.x}
        y2={axis.screenEnd.y}
        stroke="#FF6600"
        strokeWidth={2}
        markerEnd={`url(#${props.markerId})`}
      />
      {/* Label at midpoint */}
      <text
        x={(axis.screenStart.x + axis.screenEnd.x) / 2 + 4}
        y={(axis.screenStart.y + axis.screenEnd.y) / 2 - 4}
        fontSize={7}
        fill="#FF6600"
      >
        {axis.label}
      </text>
    </g>
  );
}

/** Render a camera setup */
function CameraMarker(props: { readonly camera: PreviewCamera }): React.ReactElement | null {
  const { camera } = props;
  if (!camera.screenPosition) {
    return null;
  }
  const { x, y } = camera.screenPosition;
  const size = 10;

  return (
    <g data-role="camera" aria-label={camera.label}>
      {/* Camera icon: trapezoid shape */}
      <polygon
        points={`${x - size},${y - size / 2} ${x + size / 2},${y - size / 2} ${x + size},${y - size} ${x + size},${y + size} ${x + size / 2},${y + size / 2} ${x - size},${y + size / 2}`}
        fill="none"
        stroke="#0066CC"
        strokeWidth={1.5}
      />
      {/* Facing direction */}
      {camera.facingDeg !== null && (
        <line
          x1={x}
          y1={y}
          x2={x + Math.cos(((camera.facingDeg - 90) * Math.PI) / 180) * 16}
          y2={y + Math.sin(((camera.facingDeg - 90) * Math.PI) / 180) * 16}
          stroke="#0066CC"
          strokeWidth={1}
          strokeDasharray="3 2"
        />
      )}
      {/* Target line */}
      {camera.targetScreenPosition && (
        <line
          x1={x}
          y1={y}
          x2={camera.targetScreenPosition.x}
          y2={camera.targetScreenPosition.y}
          stroke="#0066CC"
          strokeWidth={0.8}
          strokeDasharray="2 2"
          opacity={0.5}
        />
      )}
      {/* Label */}
      <text x={x - size - 2} y={y} textAnchor="end" fontSize={8} fill="#0066CC" fontWeight="bold">
        {camera.label}
      </text>
    </g>
  );
}

/** Render an interaction point */
function InteractionPointMarker(props: {
  readonly point: PreviewInteractionPoint;
}): React.ReactElement | null {
  const { point } = props;
  if (!point.screenPosition) {
    return null;
  }
  const { x, y } = point.screenPosition;

  return (
    <g data-role="interaction-point" aria-label={point.label}>
      <circle
        cx={x}
        cy={y}
        r={6}
        fill="#00AA00"
        fillOpacity={0.4}
        stroke="#00AA00"
        strokeWidth={1.5}
      />
      {/* Cross marker */}
      <line x1={x - 4} y1={y} x2={x + 4} y2={y} stroke="#00AA00" strokeWidth={1} />
      <line x1={x} y1={y - 4} x2={x} y2={y + 4} stroke="#00AA00" strokeWidth={1} />
      {/* Label */}
      <text x={x + 8} y={y - 2} fontSize={7} fill="#00AA00">
        {point.label}
      </text>
    </g>
  );
}

/** Render an impact point */
function ImpactPointMarker(props: {
  readonly point: PreviewImpactPoint;
}): React.ReactElement | null {
  const { point } = props;
  if (!point.screenPosition) {
    return null;
  }
  const { x, y } = point.screenPosition;

  return (
    <g data-role="impact-point" aria-label={point.label}>
      {/* Star/burst shape */}
      <polygon
        points={`${x},${y - 8} ${x + 2},${y - 2} ${x + 8},${y - 2} ${x + 3},${y + 2} ${x + 5},${y + 8} ${x},${y + 4} ${x - 5},${y + 8} ${x - 3},${y + 2} ${x - 8},${y - 2} ${x - 2},${y - 2}`}
        fill="#CC0000"
        fillOpacity={0.5}
        stroke="#CC0000"
        strokeWidth={1}
      />
      {/* Label */}
      <text x={x + 10} y={y - 2} fontSize={7} fill="#CC0000">
        {point.label}
      </text>
    </g>
  );
}

// ---- Main SVG Component ----

export interface BlockingPreviewSvgProps {
  readonly model: BlockingPreviewModel;
  readonly className?: string;
  readonly style?: React.CSSProperties;
}

/**
 * BlockingPreviewSvg — React SVG component for top-down blocking preview.
 *
 * Renders a BlockingPreviewModel as an SVG with:
 * - Location outline (dashed rectangle)
 * - Anchor markers (diamonds/rectangles)
 * - Actor marks (colored circles with facing indicators)
 * - Movement paths (dashed polylines with arrows)
 * - Action axes (directed lines)
 * - Camera setups (trapezoid icons with FOV indicators)
 * - Interaction points (green cross circles)
 * - Impact points (red star/burst markers)
 *
 * Read-only: no drag, edit, create, or delete operations.
 */
export function BlockingPreviewSvg(props: BlockingPreviewSvgProps): React.ReactElement {
  const prefix = React.useId();
  const { model, className, style } = props;
  const { transform } = model;

  return (
    <svg
      data-role="blocking-preview"
      aria-label="Blocking preview top-down view"
      width={transform.screenWidth}
      height={transform.screenHeight}
      viewBox={`0 0 ${transform.screenWidth} ${transform.screenHeight}`}
      className={className}
      style={style}
    >
      <defs>
        {/* Arrow markers */}
        <marker
          id={`${prefix}-arrowhead-anchor`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#8B4513" />
        </marker>
        <marker
          id={`${prefix}-arrowhead-path`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#666" />
        </marker>
        <marker
          id={`${prefix}-arrowhead-axis`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#FF6600" />
        </marker>
      </defs>

      {/* Background */}
      <rect
        x={0}
        y={0}
        width={transform.screenWidth}
        height={transform.screenHeight}
        fill="#FAFAFA"
      />

      {/* Location outline */}
      <LocationOutlineRect outline={model.locationOutline} />

      {/* Anchors */}
      {model.anchors.map((anchor) => (
        <AnchorMarker markerId={`${prefix}-arrowhead-anchor`} key={anchor.sourceId} anchor={anchor} />
      ))}

      {/* Movement paths (rendered before actor marks so marks appear on top) */}
      {model.movementPaths.map((path) => (
        <MovementPathLine markerId={`${prefix}-arrowhead-path`} key={path.sourceId} path={path} />
      ))}

      {/* Action axes */}
      {model.actionAxes.map((axis) => (
        <ActionAxisLine markerId={`${prefix}-arrowhead-axis`} key={axis.sourceId} axis={axis} />
      ))}

      {/* Interaction points */}
      {model.interactionPoints.map((point) => (
        <InteractionPointMarker key={point.sourceId} point={point} />
      ))}

      {/* Impact points */}
      {model.impactPoints.map((point) => (
        <ImpactPointMarker key={point.sourceId} point={point} />
      ))}

      {/* Cameras */}
      {model.cameras.map((camera) => (
        <CameraMarker key={camera.sourceId} camera={camera} />
      ))}

      {/* Actor marks (on top of everything else) */}
      {model.actorMarks.map((mark) => (
        <ActorMarkMarker key={mark.sourceId} mark={mark} />
      ))}

      {/* Legend: participants */}
      {model.participants.length > 0 && (
        <g
          data-role="legend"
          aria-label="Participant legend"
          transform={`translate(8, ${transform.screenHeight - 16 - model.participants.length * 14})`}
        >
          {model.participants.map((p, i) => (
            <g key={p.slotId} transform={`translate(0, ${i * 14})`}>
              <circle
                cx={5}
                cy={-3}
                r={4}
                fill={p.color}
                fillOpacity={0.7}
                stroke={p.color}
                strokeWidth={1}
              />
              <text x={14} y={0} fontSize={8} fill="#333">
                {p.label}
                {p.role ? ` (${p.role})` : ''}
              </text>
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}
