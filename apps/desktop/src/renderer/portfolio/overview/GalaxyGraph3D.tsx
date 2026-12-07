import type { ReactNode } from 'react';
import {
  CharacterGalaxyView,
  type CharacterGalaxyViewProps,
} from '../../characters/galaxy-graph-3d';
import type { GraphContextTarget, GraphFaction } from './GraphCanvas';
import type { Graph, GraphEdge, VisualEdge } from './graph-layout';

export interface GalaxyGraph3DProps {
  readonly graph: Graph;
  readonly edges: readonly GraphEdge[];
  readonly visualEdges?: readonly VisualEdge[];
  readonly factionsByNode: ReadonlyMap<string, readonly GraphFaction[]>;
  readonly avatarsByNode?: ReadonlyMap<string, string>;
  readonly nodeRadii?: ReadonlyMap<string, number>;
  readonly looksCountByNode?: ReadonlyMap<string, number>;
  readonly focusedNodes: ReadonlySet<string> | null;
  readonly focusedEdges: ReadonlySet<string> | null;
  readonly selectedId: string | null;
  readonly selectedEdgeId?: string | null;
  readonly fullscreen?: boolean;
  readonly defaultAutoRotate?: boolean;
  readonly storageKey?: string;
  readonly centerRequest?: { readonly id: string; readonly nonce: number } | null;
  readonly fitRequestNonce?: number;
  readonly breadcrumb?: ReactNode;
  readonly onSelect: (id: string | null) => void;
  readonly onSelectEdge?: (id: string | null) => void;
  readonly onToggleFullscreen?: () => void;
  readonly onContextMenuTarget?: (
    target: GraphContextTarget,
    clientX: number,
    clientY: number,
  ) => void;
}

export function GalaxyGraph3D(props: GalaxyGraph3DProps): React.ReactElement {
  const viewProps: CharacterGalaxyViewProps = props;
  return <CharacterGalaxyView {...viewProps} />;
}
