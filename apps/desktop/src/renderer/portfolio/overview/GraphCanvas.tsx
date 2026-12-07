import type { MutableRefObject, ReactNode } from 'react';
import { RelationGraph2DView, type Graph2DExportHandle } from '../../characters/relation-graph-2d';
import { GalaxyGraph3D } from './GalaxyGraph3D';
import type { Graph, GraphEdge, VisualEdge } from './graph-layout';
import type { GraphMode } from './graph-projection';

export const RELATION_TONES: Readonly<Record<GraphEdge['tone'], { label: string; color: string }>> =
  {
    POSITIVE: { label: '正向', color: 'var(--rg-positive)' },
    NEGATIVE: { label: '对立', color: 'var(--rg-negative)' },
    NEUTRAL: { label: '中性', color: 'var(--rg-neutral)' },
  };

export interface GraphFaction {
  readonly id: string;
  readonly name: string;
  readonly color: string;
}

export type GraphContextTarget =
  | { readonly kind: 'node'; readonly nodeId: string }
  | {
      readonly kind: 'edge';
      readonly edgeId: string;
      readonly primaryEdgeId: string;
      readonly reciprocalEdgeId?: string;
    }
  | { readonly kind: 'canvas' };

interface Props {
  readonly graph: Graph;
  readonly mode: GraphMode;
  readonly edges: readonly GraphEdge[];
  readonly visualEdges?: readonly VisualEdge[];
  readonly factionsByNode: ReadonlyMap<string, readonly GraphFaction[]>;
  readonly avatarsByNode?: ReadonlyMap<string, string>;
  readonly nodeRadii?: ReadonlyMap<string, number>;
  readonly focusedNodes: ReadonlySet<string> | null;
  readonly focusedEdges: ReadonlySet<string> | null;
  readonly selectedId: string | null;
  readonly selectedEdgeId?: string | null;
  readonly recentEdgeId?: string | null;
  readonly showFactions?: boolean;
  readonly readOnly?: boolean;
  readonly fullscreen?: boolean;
  readonly defaultAutoRotate?: boolean;
  readonly title?: string;
  readonly centerRequest?: { readonly id: string; readonly nonce: number } | null;
  readonly fitRequestNonce?: number;
  readonly svgRefOut?: MutableRefObject<SVGSVGElement | null>;
  readonly exportApiRef?: MutableRefObject<Graph2DExportHandle | null>;
  readonly breadcrumb?: ReactNode;
  readonly onViewportAspect?: (aspect: number) => void;
  readonly onSelect: (id: string | null) => void;
  readonly onSelectEdge?: (id: string | null) => void;
  readonly onNodeDrag?: (id: string, x: number, y: number) => void;
  readonly onConnectNodes?: (fromId: string, toId: string) => void;
  readonly onToggleFullscreen?: () => void;
  readonly onContextMenuTarget?: (
    target: GraphContextTarget,
    clientX: number,
    clientY: number,
  ) => void;
}

export function GraphCanvas(props: Props): React.ReactElement {
  if (props.mode === '3D') {
    return (
      <GalaxyGraph3D
        graph={props.graph}
        edges={props.edges}
        visualEdges={props.visualEdges}
        factionsByNode={props.factionsByNode}
        avatarsByNode={props.avatarsByNode}
        nodeRadii={props.nodeRadii}
        focusedNodes={props.focusedNodes}
        focusedEdges={props.focusedEdges}
        selectedId={props.selectedId}
        selectedEdgeId={props.selectedEdgeId}
        fullscreen={props.fullscreen}
        defaultAutoRotate={props.defaultAutoRotate}
        centerRequest={props.centerRequest}
        fitRequestNonce={props.fitRequestNonce}
        breadcrumb={props.breadcrumb}
        onSelect={props.onSelect}
        onSelectEdge={props.onSelectEdge}
        onToggleFullscreen={props.onToggleFullscreen}
        onContextMenuTarget={props.onContextMenuTarget}
      />
    );
  }

  return (
    <RelationGraph2DView
      graph={props.graph}
      edges={props.edges}
      visualEdges={props.visualEdges}
      factionsByNode={props.factionsByNode}
      avatarsByNode={props.avatarsByNode}
      focusedNodes={props.focusedNodes}
      focusedEdges={props.focusedEdges}
      selectedId={props.selectedId}
      selectedEdgeId={props.selectedEdgeId}
      showFactions={props.showFactions}
      readOnly={props.readOnly}
      fullscreen={props.fullscreen}
      title={props.title}
      centerRequest={props.centerRequest}
      fitRequestNonce={props.fitRequestNonce}
      exportApiRef={props.exportApiRef}
      breadcrumb={props.breadcrumb}
      onSelect={props.onSelect}
      onSelectEdge={props.onSelectEdge}
      onNodeDrag={props.onNodeDrag}
      onConnectNodes={props.onConnectNodes}
      onToggleFullscreen={props.onToggleFullscreen}
      onContextMenuTarget={props.onContextMenuTarget}
    />
  );
}
