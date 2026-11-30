import { useEffect, useMemo, useRef, useState } from 'react';
import type { CharacterRelationDto, WorldEntryDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog } from '../../shell/DialogKit';
import { Icon } from '../../shell/Icon';
import { charactersFromResponse } from '../../writing-desk/legacy-story-shapes';
import { useLoaded } from '../../writing-desk/tabs/use-loaded';
import {
  GraphCanvas,
  RELATION_TONES,
  type GraphContextTarget,
  type GraphFaction,
} from './GraphCanvas';
import { RelationEditorDialog, type RelationEditorCandidate } from './RelationEditorDialog';
import { exportGraphPng, exportGraphSvg } from './graph-export';
import {
  applyGraphLayout,
  buildVisualEdges,
  computeNeighborhood,
  layoutGraph,
  matches,
  type GraphEdge,
  type GraphLayoutMode,
  type GraphNode,
  type GraphSeedCharacter,
  type NodePositionOverride,
  type VisualEdge,
} from './graph-layout';
import { computeNodeRadii, type GraphMode } from './graph-projection';
import { useGraphAvatars } from './use-graph-avatars';
import './character-graph.css';

const FACTION_COLORS = [
  'var(--rg-faction-1)',
  'var(--rg-faction-2)',
  'var(--rg-faction-3)',
  'var(--rg-faction-4)',
  'var(--rg-faction-5)',
  'var(--rg-faction-6)',
] as const;

const LAYOUT_OPTIONS: readonly { readonly id: GraphLayoutMode; readonly label: string }[] = [
  { id: 'cluster', label: '聚类' },
  { id: 'force', label: '力导向' },
  { id: 'faction', label: '阵营' },
];

type GraphScope = 'work' | 'project';
type PopoverKind = 'view' | 'filter' | 'export' | null;

interface Loaded {
  readonly relations: readonly CharacterRelationDto[];
  readonly factions: readonly WorldEntryDto[] | null;
  readonly workCharacters: readonly GraphSeedCharacter[];
  readonly projectCharacters: readonly GraphSeedCharacter[];
  readonly workRosterAvailable: boolean;
}

interface Props {
  readonly projectId: string;
  readonly storyId: string;
  readonly readOnly?: boolean;
  readonly onOpenCharacter?: (characterId: string) => void;
}

const layoutStorageKey = (projectId: string, storyId: string): string =>
  `hairuibo.portfolio.graphPinned.${projectId}.${storyId}`;

function readPinnedPositions(
  projectId: string,
  storyId: string,
): Record<string, NodePositionOverride> {
  try {
    const raw = window.localStorage.getItem(layoutStorageKey(projectId, storyId));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, NodePositionOverride> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        val &&
        typeof val === 'object' &&
        typeof (val as { x?: unknown }).x === 'number' &&
        typeof (val as { y?: unknown }).y === 'number'
      ) {
        out[key] = { x: (val as { x: number }).x, y: (val as { y: number }).y };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writePinnedPositions(
  projectId: string,
  storyId: string,
  next: Readonly<Record<string, NodePositionOverride>>,
): void {
  try {
    if (Object.keys(next).length === 0) {
      window.localStorage.removeItem(layoutStorageKey(projectId, storyId));
    } else {
      window.localStorage.setItem(layoutStorageKey(projectId, storyId), JSON.stringify(next));
    }
  } catch {
    // Device layout persistence is convenience-only.
  }
}

function makeFactions(
  entries: readonly WorldEntryDto[],
  graphIds: ReadonlyMap<string, GraphNode>,
): { byNode: Map<string, GraphFaction[]>; list: GraphFaction[]; counts: Map<string, number> } {
  const byNode = new Map<string, GraphFaction[]>();
  const list: GraphFaction[] = [];
  const counts = new Map<string, number>();
  const ordered = [...entries].sort(
    (a, b) => a.title.localeCompare(b.title, 'zh') || a.id.localeCompare(b.id),
  );
  ordered.forEach((entry, index) => {
    const faction: GraphFaction = {
      id: entry.id,
      name: entry.title,
      color: FACTION_COLORS[index % FACTION_COLORS.length] ?? FACTION_COLORS[0],
    };
    list.push(faction);
    const members = new Set(entry.links.map((link) => link.characterId));
    let visibleCount = 0;
    for (const member of members) {
      if (member === null || !graphIds.has(member)) continue;
      visibleCount += 1;
      const memberships = byNode.get(member) ?? [];
      memberships.push(faction);
      byNode.set(member, memberships);
    }
    counts.set(faction.id, visibleCount);
  });
  return { byNode, list, counts };
}

function RelationshipDetails({
  node,
  edges,
  allEdges,
  nodeById,
  factions,
  avatarUrl,
  hops,
  readOnly,
  onChangeHops,
  onSelect,
  onSelectEdge,
  onCenter,
  onAddRelation,
  onEditRelation,
  onDeleteRelation,
  onOpenCharacter,
}: {
  readonly node: GraphNode;
  readonly edges: readonly GraphEdge[];
  readonly allEdges: readonly GraphEdge[];
  readonly nodeById: ReadonlyMap<string, GraphNode>;
  readonly factions: readonly GraphFaction[];
  readonly avatarUrl?: string;
  readonly hops: 1 | 2;
  readonly readOnly: boolean;
  readonly onChangeHops: (hops: 1 | 2) => void;
  readonly onSelect: (id: string | null) => void;
  readonly onSelectEdge: (edgeId: string) => void;
  readonly onCenter: () => void;
  readonly onAddRelation: () => void;
  readonly onEditRelation: (edge: GraphEdge) => void;
  readonly onDeleteRelation: (edge: GraphEdge) => void;
  readonly onOpenCharacter?: (characterId: string) => void;
}): React.ReactElement {
  const [collapsedTones, setCollapsedTones] = useState<ReadonlySet<GraphEdge['tone']>>(new Set());

  const outCount = allEdges.filter((e) => e.from === node.id).length;
  const inCount = allEdges.filter((e) => e.to === node.id).length;
  const neighborCount = new Set(
    allEdges
      .filter((e) => e.from === node.id || e.to === node.id)
      .map((e) => (e.from === node.id ? e.to : e.from)),
  ).size;

  const groupedByTone = (['POSITIVE', 'NEGATIVE', 'NEUTRAL'] as const)
    .map((tone) => ({
      tone,
      items: edges.filter((e) => e.tone === tone),
    }))
    .filter((group) => group.items.length > 0);

  const toggleGroup = (tone: GraphEdge['tone']): void => {
    setCollapsedTones((prev) => {
      const next = new Set(prev);
      if (!next.delete(tone)) next.add(tone);
      return next;
    });
  };

  return (
    <aside className="rg-details" aria-label="人物关系详情">
      <header>
        <div className="rg-details-ident">
          {avatarUrl ? (
            <img className="rg-details-avatar" src={avatarUrl} alt="" />
          ) : (
            <span className="rg-details-avatar-fallback" aria-hidden="true">
              {Array.from(node.name)[0] ?? '?'}
            </span>
          )}
          <div>
            <h3>{node.name}</h3>
            {node.roleLabel && <span className="rg-role-tag">{node.roleLabel}</span>}
          </div>
        </div>
        <div className="rg-details-head-actions">
          <button type="button" aria-label="居中定位人物" title="居中定位" onClick={onCenter}>
            <Icon name="search" size={14} />
          </button>
          <button
            type="button"
            aria-label="关闭人物详情"
            title="关闭人物详情"
            onClick={() => onSelect(null)}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      </header>

      <div className="rg-details-stats">
        <span>关联 {neighborCount} 人</span>
        <span>指向 {outCount}</span>
        <span>来自 {inCount}</span>
      </div>

      <div className="rg-details-actions">
        {!readOnly && (
          <button type="button" className="btn btn-secondary sm" onClick={onAddRelation}>
            <Icon name="plus" size={13} />
            添加关系
          </button>
        )}
        {onOpenCharacter && (
          <button
            type="button"
            className="btn btn-secondary sm"
            onClick={() => onOpenCharacter(node.id)}
          >
            在角色库查看
          </button>
        )}
        <div className="rg-hop-toggle" role="group" aria-label="关联聚焦深度">
          {([1, 2] as const).map((h) => (
            <button key={h} type="button" aria-pressed={hops === h} onClick={() => onChangeHops(h)}>
              {h} 跳
            </button>
          ))}
        </div>
      </div>

      {factions.length > 0 && (
        <div className="rg-factions" aria-label="所属阵营">
          {factions.map((faction) => (
            <span key={faction.id}>
              <i style={{ background: faction.color }} />
              {faction.name}
            </span>
          ))}
        </div>
      )}

      {edges.length === 0 ? (
        <p className="rg-tip">当前筛选下没有直接关系。</p>
      ) : (
        <div className="rg-link-groups" aria-label="直接关系">
          {groupedByTone.map(({ tone, items }) => {
            const collapsed = collapsedTones.has(tone);
            const toneMeta = RELATION_TONES[tone];
            return (
              <section className="rg-link-group" key={tone}>
                <button
                  type="button"
                  className="rg-link-group-head"
                  aria-expanded={!collapsed}
                  onClick={() => toggleGroup(tone)}
                >
                  <i style={{ background: toneMeta.color }} />
                  <span>{toneMeta.label}关系</span>
                  <small>{items.length}</small>
                  <Icon name={collapsed ? 'chevR' : 'chevD'} size={12} />
                </button>
                {!collapsed && (
                  <ul className="rg-links">
                    {items.map((edge) => {
                      const outgoing = edge.from === node.id;
                      const other = nodeById.get(outgoing ? edge.to : edge.from);
                      return (
                        <li key={edge.id}>
                          <div className="rg-link-tone">
                            <i style={{ background: toneMeta.color }} />
                            <button
                              type="button"
                              className="rg-link-label-btn"
                              title="选中此关系连线"
                              onClick={() => onSelectEdge(edge.id)}
                            >
                              {edge.label}
                            </button>
                            <small>{toneMeta.label}</small>
                          </div>
                          <div className="rg-link-row-foot">
                            {other && (
                              <button
                                type="button"
                                className="rg-link-target"
                                onClick={() => onSelect(other.id)}
                                aria-label={`${outgoing ? '指向' : '来自'} ${other.name}`}
                              >
                                {outgoing ? '→' : '←'} {other.name}
                              </button>
                            )}
                            {!readOnly && (
                              <span className="rg-link-actions">
                                <button
                                  type="button"
                                  aria-label={`编辑关系 ${edge.label}`}
                                  title="编辑关系"
                                  onClick={() => onEditRelation(edge)}
                                >
                                  <Icon name="edit" size={12} />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`删除关系 ${edge.label}`}
                                  title="删除关系"
                                  onClick={() => onDeleteRelation(edge)}
                                >
                                  <Icon name="trash" size={12} />
                                </button>
                              </span>
                            )}
                          </div>
                          {edge.note && <p>{edge.note}</p>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </aside>
  );
}

function RelationEdgeDetails({
  edge,
  reciprocalEdge,
  fromNode,
  toNode,
  readOnly,
  onSelectNode,
  onEdit,
  onDelete,
  onAddReverse,
  onClose,
}: {
  readonly edge: GraphEdge;
  readonly reciprocalEdge?: GraphEdge;
  readonly fromNode?: GraphNode;
  readonly toNode?: GraphNode;
  readonly readOnly: boolean;
  readonly onSelectNode: (id: string) => void;
  readonly onEdit: (targetEdge: GraphEdge) => void;
  readonly onDelete: (targetEdge: GraphEdge) => void;
  readonly onAddReverse: () => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const renderEdgeCard = (item: GraphEdge, titlePrefix: string): React.ReactElement => {
    const tone = RELATION_TONES[item.tone];
    const startName =
      item.from === edge.from ? (fromNode?.name ?? item.from) : (toNode?.name ?? item.from);
    const endName = item.to === edge.to ? (toNode?.name ?? item.to) : (fromNode?.name ?? item.to);
    return (
      <div className="rg-edge-card" key={item.id}>
        <div className="rg-link-tone">
          <i style={{ background: tone.color }} />
          <span>
            {titlePrefix}：{item.label}
          </span>
          <small>{tone.label}</small>
        </div>
        <div className="rg-edge-card-dir">
          <span>
            {startName} → {endName}
          </span>
        </div>
        {item.note ? (
          <p className="rg-edge-card-note">{item.note}</p>
        ) : (
          <p className="rg-tip">暂无备注说明。</p>
        )}
        {!readOnly && (
          <div className="rg-details-actions">
            <button type="button" className="btn btn-secondary sm" onClick={() => onEdit(item)}>
              <Icon name="edit" size={13} />
              编辑
            </button>
            <button type="button" className="btn btn-danger sm" onClick={() => onDelete(item)}>
              <Icon name="trash" size={13} />
              删除
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="rg-details" aria-label="人物关系详情">
      <header>
        <div className="rg-link-tone" style={{ fontSize: 15 }}>
          <i style={{ background: RELATION_TONES[edge.tone].color }} />
          <span>{reciprocalEdge ? '双向关系详情' : edge.label}</span>
          <small>{RELATION_TONES[edge.tone].label}</small>
        </div>
        <button type="button" aria-label="关闭关系详情" title="关闭关系详情" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </header>

      <div className="rg-edge-endpoints">
        <button
          type="button"
          className="btn btn-secondary sm"
          onClick={() => onSelectNode(edge.from)}
        >
          起点：{fromNode?.name ?? edge.from}
        </button>
        <span className="rg-edge-arrow" aria-hidden="true">
          {reciprocalEdge ? '⇄' : '→'}
        </span>
        <button
          type="button"
          className="btn btn-secondary sm"
          onClick={() => onSelectNode(edge.to)}
        >
          目标：{toNode?.name ?? edge.to}
        </button>
      </div>

      {renderEdgeCard(edge, reciprocalEdge ? '正向' : '关系')}

      {reciprocalEdge
        ? renderEdgeCard(reciprocalEdge, '反向')
        : !readOnly && (
            <button type="button" className="btn btn-secondary sm" onClick={onAddReverse}>
              <Icon name="plus" size={13} />
              补充反向关系（{toNode?.name ?? edge.to} → {fromNode?.name ?? edge.from}）
            </button>
          )}
    </aside>
  );
}

function toDto(
  edge: GraphEdge,
  projectId: string,
  nodeById: ReadonlyMap<string, GraphNode>,
): CharacterRelationDto {
  return {
    id: edge.id,
    projectId,
    fromCharacterId: edge.from,
    fromName: nodeById.get(edge.from)?.name ?? edge.from,
    toCharacterId: edge.to,
    toName: nodeById.get(edge.to)?.name ?? edge.to,
    label: edge.label,
    tone: edge.tone,
    note: edge.note,
    createdAt: '',
    updatedAt: '',
  };
}

function RelationshipGraph({
  projectId,
  storyId,
  readOnly = false,
  onOpenCharacter,
}: Props): React.ReactElement {
  const [mode, setMode] = useState<GraphMode>('2D');
  const [layoutMode, setLayoutMode] = useState<GraphLayoutMode>('cluster');
  const [scope, setScope] = useState<GraphScope>('work');
  const [includeIsolated, setIncludeIsolated] = useState(true);
  const [hops, setHops] = useState<1 | 2>(1);
  const [query, setQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);
  const [hidden, setHidden] = useState<ReadonlySet<GraphEdge['tone']>>(new Set());
  const [showFactions, setShowFactions] = useState(true);
  const [activeFactionId, setActiveFactionId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [openPopover, setOpenPopover] = useState<PopoverKind>(null);
  const [trayCollapsed, setTrayCollapsed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [canvasAspect, setCanvasAspect] = useState(1.85);
  const [recentEdgeId, setRecentEdgeId] = useState<string | null>(null);
  const [centerRequest, setCenterRequest] = useState<{ id: string; nonce: number } | null>(null);
  const [fitRequestNonce, setFitRequestNonce] = useState(0);
  const [pinnedPositions, setPinnedPositions] = useState<Record<string, NodePositionOverride>>(() =>
    readPinnedPositions(projectId, storyId),
  );
  const [contextMenu, setContextMenu] = useState<{
    readonly target: GraphContextTarget;
    readonly x: number;
    readonly y: number;
  } | null>(null);
  const [editor, setEditor] = useState<
    | { kind: 'create'; defaultFromId?: string; defaultToId?: string; lockedEndpoints?: boolean }
    | { kind: 'edit'; relation: CharacterRelationDto }
    | null
  >(null);
  const [pendingDelete, setPendingDelete] = useState<CharacterRelationDto | null>(null);

  const paneRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const popoverAreaRef = useRef<HTMLDivElement>(null);

  const { data, error, reload } = useLoaded<Loaded>(async () => {
    const api = window.hairuiboAPI;
    const [relations, world, castResp, charResp, worksResp] = await Promise.all([
      api.listCharacterRelations({ projectId }),
      api.listWritingWorld({ projectId, storyId, kind: 'FACTION' }).catch(() => null),
      typeof api.listStoryCast === 'function'
        ? api.listStoryCast({ projectId, storyId }).catch(() => null)
        : Promise.resolve(null),
      typeof api.listCharactersByProject === 'function'
        ? api.listCharactersByProject({ projectId }).catch(() => null)
        : Promise.resolve(null),

      typeof api.listWorks === 'function'
        ? api.listWorks({ projectId }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const collectionId = worksResp?.records.find((work) => work.storyId === storyId)?.collectionId;
    const allCharsRaw = charResp ? charactersFromResponse(charResp) : [];

    const projectCharacters: GraphSeedCharacter[] = allCharsRaw.map((c) => ({
      id: c.id,
      name: c.name,
      roleLabel: c.roleLabel,
      defaultStateId: c.defaultStateId,
    }));

    const castMembers = castResp?.records ?? [];
    let workCharacters: GraphSeedCharacter[] = [];
    if (castMembers.length > 0) {
      const charMap = new Map(projectCharacters.map((c) => [c.id, c]));
      workCharacters = castMembers.map((m) => ({
        id: m.characterId,
        name: m.name,
        roleLabel: m.roleLabel ?? charMap.get(m.characterId)?.roleLabel ?? null,
        defaultStateId: charMap.get(m.characterId)?.defaultStateId ?? null,
      }));
    } else if (collectionId) {
      workCharacters = allCharsRaw
        .filter((character) => character.collectionId === collectionId)
        .map((c) => ({
          id: c.id,
          name: c.name,
          roleLabel: c.roleLabel,
          defaultStateId: c.defaultStateId,
        }));
    }

    const workRosterAvailable =
      castMembers.length > 0 || (collectionId ? charResp !== null : castResp !== null);

    return {
      relations: relations.records,
      factions: world?.records ?? null,
      workCharacters,
      projectCharacters,
      workRosterAvailable,
    };
  }, `${projectId}:${storyId}:graph`);

  useEffect(() => {
    const refresh = (event: Event): void => {
      if ((event as CustomEvent<string>).detail === projectId) void reload();
    };
    window.addEventListener('hairuibo:character-relations-changed', refresh);
    const unsubAgent = window.hairuiboAgent?.onCreativeChanged?.((change) => {
      if (change.projectId === projectId && ['characters', 'writing'].includes(change.module)) {
        void reload();
      }
    });
    return () => {
      window.removeEventListener('hairuibo:character-relations-changed', refresh);
      unsubAgent?.();
    };
  }, [projectId, reload]);

  // Dismiss open popovers or context menus on outside pointerdown.
  useEffect(() => {
    if (!openPopover && !contextMenu) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (openPopover && popoverAreaRef.current && !popoverAreaRef.current.contains(target)) {
        setOpenPopover(null);
      }
      if (contextMenu && !(target instanceof Element && target.closest('.rg-ctx-menu'))) {
        setContextMenu(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [openPopover, contextMenu]);

  // Brief highlight pulse cleanup for newly created relations.
  useEffect(() => {
    if (!recentEdgeId) return;
    const timer = window.setTimeout(() => setRecentEdgeId(null), 1600);
    return () => window.clearTimeout(timer);
  }, [recentEdgeId]);

  const scopedData = useMemo(() => {
    const allRelations = data?.relations ?? [];
    if (!data) {
      return {
        relations: allRelations,
        seeds: [] as readonly GraphSeedCharacter[],
        rawCandidates: [] as readonly RelationEditorCandidate[],
      };
    }
    if (scope === 'work') {
      const workIds = new Set(data.workCharacters.map((c) => c.id));
      const workRelations = allRelations.filter(
        (r) => workIds.has(r.fromCharacterId) && workIds.has(r.toCharacterId),
      );
      const seeds = includeIsolated ? data.workCharacters : [];
      const rawCandidates = data.workCharacters.map((c) => ({ id: c.id, name: c.name }));
      return { relations: workRelations, seeds, rawCandidates };
    }
    const seeds = includeIsolated ? data.projectCharacters : [];
    const candidateMap = new Map<string, RelationEditorCandidate>();
    for (const c of data.projectCharacters) candidateMap.set(c.id, { id: c.id, name: c.name });
    for (const r of allRelations) {
      if (!candidateMap.has(r.fromCharacterId))
        candidateMap.set(r.fromCharacterId, { id: r.fromCharacterId, name: r.fromName });
      if (!candidateMap.has(r.toCharacterId))
        candidateMap.set(r.toCharacterId, { id: r.toCharacterId, name: r.toName });
    }
    return {
      relations: allRelations,
      seeds,
      rawCandidates: [...candidateMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh')),
    };
  }, [data, scope, includeIsolated]);

  const baseGraph = useMemo(
    () => layoutGraph(scopedData.relations, scopedData.seeds),
    [scopedData.relations, scopedData.seeds],
  );
  const baseNodeById = useMemo(
    () => new Map(baseGraph.nodes.map((node) => [node.id, node])),
    [baseGraph.nodes],
  );
  const {
    byNode: factions,
    list: factionList,
    counts: factionCounts,
  } = useMemo(
    () => makeFactions(data?.factions ?? [], baseNodeById),
    [data?.factions, baseNodeById],
  );

  const nodeRadii = useMemo(() => computeNodeRadii(baseGraph.nodes), [baseGraph.nodes]);

  const linkedBaseGraph = useMemo(
    () =>
      scopedData.relations.length > 0
        ? { nodes: baseGraph.nodes.filter((n) => !n.isolated), edges: baseGraph.edges }
        : baseGraph,
    [baseGraph, scopedData.relations.length],
  );

  const canvasGraph = useMemo(
    () =>
      applyGraphLayout(linkedBaseGraph, layoutMode, factions, pinnedPositions, {
        aspect: canvasAspect,
        nodeRadii,
      }),
    [linkedBaseGraph, layoutMode, factions, pinnedPositions, canvasAspect, nodeRadii],
  );

  const isolatedNodes = useMemo(
    () => (scopedData.relations.length > 0 ? baseGraph.nodes.filter((n) => n.isolated) : []),
    [baseGraph.nodes, scopedData.relations.length],
  );

  const allGraphNodes = useMemo(
    () => [...canvasGraph.nodes, ...isolatedNodes],
    [canvasGraph.nodes, isolatedNodes],
  );

  const nodeById = useMemo(
    () => new Map(allGraphNodes.map((node) => [node.id, node])),
    [allGraphNodes],
  );

  const avatarTargets = useMemo(() => {
    const map = new Map<string, { id: string; defaultStateId?: string | null }>();
    for (const c of data?.projectCharacters ?? []) {
      map.set(c.id, { id: c.id, defaultStateId: c.defaultStateId });
    }
    for (const c of data?.workCharacters ?? []) {
      if (!map.has(c.id)) map.set(c.id, { id: c.id, defaultStateId: c.defaultStateId });
    }
    return allGraphNodes.map((n) => map.get(n.id) ?? { id: n.id, defaultStateId: null });
  }, [data?.projectCharacters, data?.workCharacters, allGraphNodes]);
  const avatarsByNode = useGraphAvatars(projectId, avatarTargets);

  const editorCandidates: readonly RelationEditorCandidate[] = useMemo(
    () =>
      scopedData.rawCandidates.map((c) => ({
        id: c.id,
        name: c.name,
        avatarUrl: avatarsByNode.get(c.id),
        factionColor: factions.get(c.id)?.[0]?.color,
      })),
    [scopedData.rawCandidates, avatarsByNode, factions],
  );

  const selected = selectedId ? nodeById.get(selectedId) : undefined;
  const edges = useMemo(
    () => canvasGraph.edges.filter((edge) => !hidden.has(edge.tone)),
    [canvasGraph.edges, hidden],
  );
  const visualEdges = useMemo(() => buildVisualEdges(edges), [edges]);
  const selectedEdge = selectedEdgeId ? edges.find((e) => e.id === selectedEdgeId) : undefined;
  const selectedVisualEdge: VisualEdge | undefined = selectedEdgeId
    ? visualEdges.find((v) => v.edgeIds.includes(selectedEdgeId))
    : undefined;
  const reciprocalSelectedEdge =
    selectedVisualEdge && selectedEdge
      ? selectedVisualEdge.primary.id === selectedEdge.id
        ? selectedVisualEdge.reciprocal
        : selectedVisualEdge.primary
      : undefined;

  const directEdges = useMemo(
    () =>
      selected ? edges.filter((edge) => edge.from === selected.id || edge.to === selected.id) : [],
    [edges, selected],
  );

  const searching = query.trim() !== '';
  const matchedNodes = new Set(
    searching
      ? allGraphNodes.filter((node) => matches(query, node.name)).map((node) => node.id)
      : [],
  );
  const namesMatched = new Set(matchedNodes);
  const matchedEdges = new Set<string>();
  if (searching) {
    for (const edge of edges) {
      if (matches(query, edge.label, edge.note ?? '')) {
        matchedNodes.add(edge.from);
        matchedNodes.add(edge.to);
        matchedEdges.add(edge.id);
      } else if (namesMatched.has(edge.from) || namesMatched.has(edge.to)) {
        matchedEdges.add(edge.id);
      }
    }
  }
  const matchedList = [...matchedNodes];

  let focusedNodes: ReadonlySet<string> | null = null;
  let focusedEdges: ReadonlySet<string> | null = null;
  if (selected) {
    const hood = computeNeighborhood(edges, selected.id, hops);
    focusedNodes = hood.nodeIds;
    focusedEdges = hood.edgeIds;
  } else if (selectedEdge) {
    focusedNodes = new Set([selectedEdge.from, selectedEdge.to]);
    focusedEdges = new Set(selectedVisualEdge?.edgeIds ?? [selectedEdge.id]);
  } else if (activeFactionId) {
    const memberIds = new Set(
      canvasGraph.nodes
        .filter((n) => factions.get(n.id)?.some((f) => f.id === activeFactionId))
        .map((n) => n.id),
    );
    focusedNodes = memberIds;
    focusedEdges = new Set(
      edges.filter((e) => memberIds.has(e.from) && memberIds.has(e.to)).map((e) => e.id),
    );
  } else if (searching) {
    focusedNodes = matchedNodes;
    focusedEdges = matchedEdges;
  }

  const handleSelectNode = (id: string | null): void => {
    setSelectedEdgeId(null);
    setSelectedId(id);
  };

  const handleSelectEdge = (edgeId: string | null): void => {
    setSelectedId(null);
    setSelectedEdgeId(edgeId);
  };

  const exitFocus = (): void => {
    setSelectedId(null);
    setSelectedEdgeId(null);
    setActiveFactionId(null);
    setFitRequestNonce((n) => n + 1);
  };

  const handleNodeDrag = (nodeId: string, x: number, y: number): void => {
    setPinnedPositions((current) => {
      const next = { ...current, [nodeId]: { x, y } };
      writePinnedPositions(projectId, storyId, next);
      return next;
    });
  };

  const handleResetLayout = (): void => {
    setPinnedPositions({});
    writePinnedPositions(projectId, storyId, {});
    setFitRequestNonce((n) => n + 1);
  };

  const notifyRelationsChanged = (createdIds?: readonly string[]): void => {
    if (createdIds && createdIds.length > 0) {
      setRecentEdgeId(createdIds[0]!);
    }
    window.dispatchEvent(
      new CustomEvent('hairuibo:character-relations-changed', { detail: projectId }),
    );
    void reload();
  };

  const hasCustomLayout = Object.keys(pinnedPositions).length > 0;
  const canCreate = !readOnly && editorCandidates.length >= 2;
  const activeFilterCount = hidden.size + (activeFactionId ? 1 : 0) + (!includeIsolated ? 1 : 0);
  const activeFaction = activeFactionId
    ? factionList.find((f) => f.id === activeFactionId)
    : undefined;
  const hasDrawer = Boolean(selected || selectedEdge);

  // Global keyboard shortcuts (disabled inside text inputs and modal dialogs).
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        if (event.key === 'Escape' && target === searchInputRef.current) {
          target.blur();
        }
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (paneRef.current && paneRef.current.offsetParent === null) return;

      switch (event.key) {
        case '/':
          event.preventDefault();
          searchInputRef.current?.focus();
          break;
        case 'f':
        case 'F':
          event.preventDefault();
          setFitRequestNonce((n) => n + 1);
          break;
        case '1':
          setLayoutMode('cluster');
          break;
        case '2':
          setLayoutMode('force');
          break;
        case '3':
          setLayoutMode('faction');
          break;
        case 'n':
        case 'N':
          if (canCreate) {
            event.preventDefault();
            setEditor({
              kind: 'create',
              ...(selectedId ? { defaultFromId: selectedId } : {}),
            });
          }
          break;
        case 'Delete':
          if (!readOnly && selectedEdge) {
            event.preventDefault();
            setPendingDelete(toDto(selectedEdge, projectId, nodeById));
          }
          break;
        case 'Escape':
          if (contextMenu) {
            setContextMenu(null);
          } else if (openPopover) {
            setOpenPopover(null);
          } else if (selectedId || selectedEdgeId || activeFactionId) {
            exitFocus();
          } else if (fullscreen) {
            setFullscreen(false);
          }
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canCreate,
    readOnly,
    selectedId,
    selectedEdge,
    selectedEdgeId,
    activeFactionId,
    contextMenu,
    openPopover,
    fullscreen,
    projectId,
    nodeById,
  ]);

  const breadcrumbNode =
    selected || selectedEdge || activeFaction ? (
      <div className="rg-breadcrumb" role="navigation" aria-label="聚焦路径">
        <button type="button" className="rg-bc-root" onClick={exitFocus}>
          全部
        </button>
        <span aria-hidden="true">›</span>
        {selected && (
          <>
            <b>{selected.name}</b>
            <span className="rg-bc-tag">
              ({hops} 跳 · {directEdges.length} 条)
            </span>
          </>
        )}
        {!selected && selectedEdge && (
          <b>
            {nodeById.get(selectedEdge.from)?.name ?? selectedEdge.from}
            {reciprocalSelectedEdge ? ' ⇄ ' : ' → '}
            {nodeById.get(selectedEdge.to)?.name ?? selectedEdge.to}
          </b>
        )}
        {!selected && !selectedEdge && activeFaction && (
          <b>
            <i style={{ background: activeFaction.color }} />
            {activeFaction.name}
          </b>
        )}
        <button
          type="button"
          className="rg-bc-close"
          aria-label="退出聚焦"
          title="退出聚焦 (Esc)"
          onClick={exitFocus}
        >
          <Icon name="close" size={12} />
        </button>
      </div>
    ) : null;

  return (
    <div
      ref={paneRef}
      className={`rg-pane${fullscreen ? ' is-fullscreen' : ''}`}
      data-od-id="character-graph"
    >
      <div className="rg-toolbar">
        <div className="rg-toolbar-left">
          {data !== null && (
            <div className="seg rg-scope-seg" role="group" aria-label="人物范围">
              <button
                type="button"
                aria-pressed={scope === 'work'}
                onClick={() => {
                  setScope('work');
                  handleSelectNode(null);
                }}
              >
                本作品
              </button>
              <button
                type="button"
                aria-pressed={scope === 'project'}
                onClick={() => {
                  setScope('project');
                  handleSelectNode(null);
                }}
              >
                全项目
              </button>
            </div>
          )}

          <label className="rg-search">
            <Icon name="search" size={15} />
            <input
              ref={searchInputRef}
              placeholder="搜索姓名 / 关系 / 备注 (/)"
              aria-label="搜索关系图"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSearchCursor(0);
                setSelectedId(null);
                setSelectedEdgeId(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && matchedList.length > 0) {
                  event.preventDefault();
                  const idx = searchCursor % matchedList.length;
                  const target = matchedList[idx]!;
                  handleSelectNode(target);
                  setCenterRequest({ id: target, nonce: Date.now() });
                  setSearchCursor((idx + 1) % matchedList.length);
                }
              }}
            />
            {searching && matchedList.length > 0 && (
              <span className="rg-search-hits">
                {(searchCursor % matchedList.length) + 1}/{matchedList.length}
              </span>
            )}
            {query.length > 0 && (
              <button
                type="button"
                aria-label="清除搜索"
                title="清除搜索"
                onClick={() => {
                  setQuery('');
                  setSearchCursor(0);
                  setSelectedId(null);
                  setSelectedEdgeId(null);
                }}
              >
                <Icon name="close" size={13} />
              </button>
            )}
          </label>

          {data !== null && (
            <span className="rg-count" aria-live="polite">
              {searching
                ? `匹配 ${matchedNodes.size} 位人物`
                : `${allGraphNodes.length} 位人物 · ${edges.length} 条关系`}
            </span>
          )}
        </div>

        <div className="rg-toolbar-actions" ref={popoverAreaRef}>
          <div className="rg-pop-wrap">
            <button
              type="button"
              className={`btn btn-secondary sm rg-pop-trigger${openPopover === 'view' ? ' is-open' : ''}`}
              data-od-id="graph-view-trigger"
              aria-expanded={openPopover === 'view'}
              onClick={() => setOpenPopover((cur) => (cur === 'view' ? null : 'view'))}
            >
              <Icon name="sliders" size={13} />
              视图
              <Icon name="chevD" size={12} />
            </button>
            {openPopover === 'view' && (
              <div className="rg-popover" role="group" aria-label="视图设置">
                <div className="rg-pop-section">
                  <span className="rg-pop-label">布局方式</span>
                  <div className="seg rg-layout-seg" role="group" aria-label="布局算法">
                    {LAYOUT_OPTIONS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={layoutMode === item.id}
                        onClick={() => setLayoutMode(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="rg-pop-section">
                  <span className="rg-pop-label">画面透视</span>
                  <div className="seg rg-mode" role="group" aria-label="关系图视图">
                    {(['2D', '3D'] as const).map((item) => (
                      <button
                        key={item}
                        type="button"
                        aria-pressed={mode === item}
                        onClick={() => setMode(item)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="rg-pop-check">
                  <input
                    type="checkbox"
                    checked={showFactions}
                    onChange={(event) => {
                      setShowFactions(event.target.checked);
                      if (!event.target.checked) setActiveFactionId(null);
                    }}
                  />
                  <span>显示阵营轮廓</span>
                </label>
                {hasCustomLayout && (
                  <button
                    type="button"
                    className="btn btn-secondary sm rg-pop-full-btn"
                    onClick={handleResetLayout}
                  >
                    重置手动布局
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="rg-pop-wrap">
            <button
              type="button"
              className={`btn btn-secondary sm rg-pop-trigger${openPopover === 'filter' ? ' is-open' : ''}${activeFilterCount > 0 ? ' has-active' : ''}`}
              data-od-id="graph-filter-trigger"
              aria-expanded={openPopover === 'filter'}
              onClick={() => setOpenPopover((cur) => (cur === 'filter' ? null : 'filter'))}
            >
              筛选{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ''}
              <Icon name="chevD" size={12} />
            </button>
            {openPopover === 'filter' && (
              <div className="rg-popover rg-popover-wide" role="group" aria-label="筛选关系">
                <div className="rg-pop-section">
                  <span className="rg-pop-label">关系倾向（点击切换显示）</span>
                  <div className="rg-pop-filters">
                    {(Object.keys(RELATION_TONES) as GraphEdge['tone'][]).map((tone) => (
                      <button
                        key={tone}
                        type="button"
                        className="rg-filter"
                        aria-pressed={!hidden.has(tone)}
                        onClick={() =>
                          setHidden((current) => {
                            const next = new Set(current);
                            if (!next.delete(tone)) next.add(tone);
                            return next;
                          })
                        }
                      >
                        <i style={{ background: RELATION_TONES[tone].color }} />
                        {RELATION_TONES[tone].label}
                      </button>
                    ))}
                  </div>
                </div>

                {showFactions && factionList.length > 0 && (
                  <div className="rg-pop-section">
                    <span className="rg-pop-label">按阵营聚焦</span>
                    <div className="rg-pop-factions">
                      <button
                        type="button"
                        className={`rg-faction-chip${activeFactionId === null ? ' is-active' : ''}`}
                        onClick={() => setActiveFactionId(null)}
                      >
                        全部阵营
                      </button>
                      {factionList.map((faction) => (
                        <button
                          key={faction.id}
                          type="button"
                          className={`rg-faction-chip${activeFactionId === faction.id ? ' is-active' : ''}`}
                          onClick={() => {
                            setSelectedId(null);
                            setSelectedEdgeId(null);
                            setActiveFactionId((cur) => (cur === faction.id ? null : faction.id));
                          }}
                        >
                          <i style={{ background: faction.color }} />
                          <span>{faction.name}</span>
                          <small>{factionCounts.get(faction.id) ?? 0} 人</small>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {data && (data.workCharacters.length > 0 || data.projectCharacters.length > 0) && (
                  <label className="rg-pop-check">
                    <input
                      type="checkbox"
                      checked={includeIsolated}
                      onChange={(event) => setIncludeIsolated(event.target.checked)}
                    />
                    <span>包含未连线角色</span>
                  </label>
                )}

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary sm rg-pop-full-btn"
                    onClick={() => {
                      setHidden(new Set());
                      setActiveFactionId(null);
                      setIncludeIsolated(true);
                    }}
                  >
                    清空全部筛选
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="rg-pop-wrap">
            <button
              type="button"
              className={`btn btn-secondary sm rg-pop-trigger${openPopover === 'export' ? ' is-open' : ''}`}
              data-od-id="graph-export-trigger"
              aria-expanded={openPopover === 'export'}
              disabled={allGraphNodes.length === 0}
              onClick={() => setOpenPopover((cur) => (cur === 'export' ? null : 'export'))}
            >
              <Icon name="download" size={13} />
              导出
              <Icon name="chevD" size={12} />
            </button>
            {openPopover === 'export' && (
              <div className="rg-popover rg-popover-menu" role="menu" aria-label="导出图谱">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (svgRef.current) void exportGraphSvg(svgRef.current);
                    setOpenPopover(null);
                  }}
                >
                  导出 SVG 矢量图
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (svgRef.current) void exportGraphPng(svgRef.current);
                    setOpenPopover(null);
                  }}
                >
                  导出 PNG 高清图 (2x)
                </button>
              </div>
            )}
          </div>

          {!readOnly && (
            <button
              type="button"
              className="btn btn-primary sm rg-add-btn"
              data-od-id="graph-add-relation"
              disabled={!canCreate}
              title={canCreate ? '新增人物关系 (N)' : '请先在角色库准备至少两位角色'}
              onClick={() =>
                setEditor({ kind: 'create', ...(selectedId ? { defaultFromId: selectedId } : {}) })
              }
            >
              <Icon name="plus" size={14} />
              新增关系
            </button>
          )}
        </div>
      </div>

      {error !== null && (
        <div className="pstate bad" role="alert">
          <b>无法读取角色关系</b>
          {error}
          <button type="button" className="btn btn-secondary sm" onClick={() => void reload()}>
            重试
          </button>
        </div>
      )}

      {data === null && error === null && (
        <p className="rg-tip" role="status">
          正在载入人物关系…
        </p>
      )}

      {data !== null && allGraphNodes.length === 0 && (
        <div className="pending rg-empty">
          {scope === 'work' && !data.workRosterAvailable ? (
            <>
              <b>无法读取本作品角色名单</b>
              <button type="button" className="btn btn-secondary sm" onClick={() => void reload()}>
                重试
              </button>
            </>
          ) : (
            <>
              <b>还没有人物关系</b>
              <span>在角色库添加人物关系后，关系图会显示在这里。</span>
            </>
          )}
          {canCreate && (
            <button
              type="button"
              className="btn btn-primary sm"
              onClick={() => setEditor({ kind: 'create' })}
            >
              <Icon name="plus" size={14} />
              立即新增人物关系
            </button>
          )}
        </div>
      )}

      {allGraphNodes.length > 0 && (
        <div className={`rg-body${hasDrawer ? ' has-details' : ''}`}>
          <div className="rg-stage-column">
            <GraphCanvas
              key={mode}
              graph={canvasGraph}
              mode={mode}
              edges={edges}
              visualEdges={visualEdges}
              factionsByNode={showFactions ? factions : NO_FACTIONS}
              avatarsByNode={avatarsByNode}
              nodeRadii={nodeRadii}
              focusedNodes={focusedNodes}
              focusedEdges={focusedEdges}
              selectedId={selected?.id ?? null}
              selectedEdgeId={selectedEdge?.id ?? null}
              recentEdgeId={recentEdgeId}
              showFactions={showFactions}
              readOnly={readOnly}
              fullscreen={fullscreen}
              centerRequest={centerRequest}
              fitRequestNonce={fitRequestNonce}
              svgRefOut={svgRef}
              breadcrumb={breadcrumbNode}
              onViewportAspect={setCanvasAspect}
              onSelect={handleSelectNode}
              onSelectEdge={handleSelectEdge}
              onNodeDrag={handleNodeDrag}
              onConnectNodes={(fromId, toId) => {
                if (!readOnly) {
                  setEditor({
                    kind: 'create',
                    defaultFromId: fromId,
                    defaultToId: toId,
                    lockedEndpoints: true,
                  });
                }
              }}
              onToggleFullscreen={() => setFullscreen((cur) => !cur)}
              onContextMenuTarget={(target, clientX, clientY) => {
                setContextMenu({
                  target,
                  x: Math.max(8, Math.min(window.innerWidth - 188, clientX)),
                  y: Math.max(8, Math.min(window.innerHeight - 240, clientY)),
                });
              }}
            />

            {includeIsolated && isolatedNodes.length > 0 && (
              <div className="rg-unlinked-tray" data-od-id="graph-unlinked-tray">
                <button
                  type="button"
                  className="rg-tray-toggle"
                  aria-expanded={!trayCollapsed}
                  onClick={() => setTrayCollapsed((cur) => !cur)}
                >
                  <span>未连线 · {isolatedNodes.length}</span>
                  <Icon name={trayCollapsed ? 'chevR' : 'chevD'} size={13} />
                  <small className="rg-tray-hint">拖到画布人物上即可建立关系</small>
                </button>
                {!trayCollapsed && (
                  <div className="rg-tray-list" role="list">
                    {isolatedNodes.map((iso) => {
                      const avatar = avatarsByNode.get(iso.id);
                      const isSel = selectedId === iso.id;
                      return (
                        <button
                          key={iso.id}
                          type="button"
                          role="listitem"
                          className={`rg-unlinked-chip${isSel ? ' is-selected' : ''}`}
                          data-node={iso.name}
                          data-isolated="true"
                          draggable={!readOnly}
                          title={`${iso.name}${iso.roleLabel ? `（${iso.roleLabel}）` : ''} — 点击查看，拖到主图人物上快速连线`}
                          onDragStart={(event) => {
                            event.dataTransfer.setData('text/hairuibo-character-id', iso.id);
                            event.dataTransfer.effectAllowed = 'link';
                          }}
                          onClick={() => handleSelectNode(isSel ? null : iso.id)}
                        >
                          <span className="rg-tray-avatar" aria-hidden="true">
                            {avatar ? (
                              <img src={avatar} alt="" />
                            ) : (
                              <span>{Array.from(iso.name)[0] ?? '?'}</span>
                            )}
                          </span>
                          <span className="rg-tray-name">{iso.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className={`rg-drawer${hasDrawer ? ' is-open' : ''}`} aria-hidden={!hasDrawer}>
            {selected && (
              <RelationshipDetails
                node={selected}
                edges={directEdges}
                allEdges={edges}
                nodeById={nodeById}
                factions={factions.get(selected.id) ?? []}
                avatarUrl={avatarsByNode.get(selected.id)}
                hops={hops}
                readOnly={readOnly}
                onChangeHops={setHops}
                onSelect={handleSelectNode}
                onSelectEdge={handleSelectEdge}
                onCenter={() => setCenterRequest({ id: selected.id, nonce: Date.now() })}
                onAddRelation={() => setEditor({ kind: 'create', defaultFromId: selected.id })}
                onEditRelation={(edge) =>
                  setEditor({ kind: 'edit', relation: toDto(edge, projectId, nodeById) })
                }
                onDeleteRelation={(edge) => setPendingDelete(toDto(edge, projectId, nodeById))}
                onOpenCharacter={onOpenCharacter}
              />
            )}
            {!selected && selectedEdge && (
              <RelationEdgeDetails
                edge={selectedEdge}
                reciprocalEdge={reciprocalSelectedEdge}
                fromNode={nodeById.get(selectedEdge.from)}
                toNode={nodeById.get(selectedEdge.to)}
                readOnly={readOnly}
                onSelectNode={handleSelectNode}
                onEdit={(targetEdge) =>
                  setEditor({ kind: 'edit', relation: toDto(targetEdge, projectId, nodeById) })
                }
                onDelete={(targetEdge) => setPendingDelete(toDto(targetEdge, projectId, nodeById))}
                onAddReverse={() =>
                  setEditor({
                    kind: 'create',
                    defaultFromId: selectedEdge.to,
                    defaultToId: selectedEdge.from,
                    lockedEndpoints: true,
                  })
                }
                onClose={() => setSelectedEdgeId(null)}
              />
            )}
          </div>
        </div>
      )}

      {data?.factions === null && showFactions && (
        <p className="rg-tip" role="status">
          暂时无法读取本作品的阵营。
        </p>
      )}

      {contextMenu && (
        <div
          className="menu open rg-ctx-menu"
          role="menu"
          style={{ position: 'fixed', left: contextMenu.x, top: contextMenu.y, zIndex: 1200 }}
        >
          {contextMenu.target.kind === 'node' &&
            (() => {
              const nid = contextMenu.target.nodeId;
              return (
                <>
                  {!readOnly && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setContextMenu(null);
                        setEditor({ kind: 'create', defaultFromId: nid });
                      }}
                    >
                      添加关系
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContextMenu(null);
                      setHops(1);
                      handleSelectNode(nid);
                    }}
                  >
                    聚焦 1 跳关系
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContextMenu(null);
                      setHops(2);
                      handleSelectNode(nid);
                    }}
                  >
                    聚焦 2 跳关系
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContextMenu(null);
                      handleSelectNode(nid);
                      setCenterRequest({ id: nid, nonce: Date.now() });
                    }}
                  >
                    居中定位
                  </button>
                  {pinnedPositions[nid] && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setContextMenu(null);
                        setPinnedPositions((cur) => {
                          const next = { ...cur };
                          delete next[nid];
                          writePinnedPositions(projectId, storyId, next);
                          return next;
                        });
                      }}
                    >
                      取消固定位置
                    </button>
                  )}
                  {onOpenCharacter && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setContextMenu(null);
                        onOpenCharacter(nid);
                      }}
                    >
                      在角色库打开
                    </button>
                  )}
                </>
              );
            })()}

          {contextMenu.target.kind === 'edge' &&
            (() => {
              const target = contextMenu.target;
              const targetEdge = edges.find((e) => e.id === target.primaryEdgeId);
              if (!targetEdge) return null;
              return (
                <>
                  {!readOnly && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setContextMenu(null);
                        setEditor({
                          kind: 'edit',
                          relation: toDto(targetEdge, projectId, nodeById),
                        });
                      }}
                    >
                      编辑关系
                    </button>
                  )}
                  {!readOnly && !target.reciprocalEdgeId && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setContextMenu(null);
                        setEditor({
                          kind: 'create',
                          defaultFromId: targetEdge.to,
                          defaultToId: targetEdge.from,
                          lockedEndpoints: true,
                        });
                      }}
                    >
                      创建反向关系
                    </button>
                  )}
                  {!readOnly && (
                    <button
                      type="button"
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setContextMenu(null);
                        setPendingDelete(toDto(targetEdge, projectId, nodeById));
                      }}
                    >
                      删除关系
                    </button>
                  )}
                </>
              );
            })()}

          {contextMenu.target.kind === 'canvas' && (
            <>
              {canCreate && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setContextMenu(null);
                    setEditor({ kind: 'create' });
                  }}
                >
                  新增人物关系
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  setFitRequestNonce((n) => n + 1);
                }}
              >
                适合画布
              </button>
              {hasCustomLayout && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setContextMenu(null);
                    handleResetLayout();
                  }}
                >
                  重置手动布局
                </button>
              )}
            </>
          )}
        </div>
      )}

      {editor && (
        <RelationEditorDialog
          projectId={projectId}
          candidates={editorCandidates}
          initial={editor.kind === 'edit' ? editor.relation : null}
          existingRelations={scopedData.relations}
          defaultFromId={editor.kind === 'create' ? editor.defaultFromId : undefined}
          defaultToId={editor.kind === 'create' ? editor.defaultToId : undefined}
          lockedEndpoints={editor.kind === 'create' ? editor.lockedEndpoints : false}
          onSaved={notifyRelationsChanged}
          onClose={() => setEditor(null)}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="删除人物关系"
          body={`删除“${pendingDelete.fromName} → ${pendingDelete.toName}”的「${pendingDelete.label}」关系？`}
          okLabel="删除"
          danger
          onClose={() => setPendingDelete(null)}
          onConfirm={async () => {
            await window.hairuiboAPI.deleteCharacterRelation({
              projectId,
              relationId: pendingDelete.id,
            });
            if (selectedEdgeId === pendingDelete.id) setSelectedEdgeId(null);
            notifyRelationsChanged();
          }}
        />
      )}
    </div>
  );
}

const NO_FACTIONS = new Map<string, readonly GraphFaction[]>();

export function GraphPane(props: Props): React.ReactElement {
  return <RelationshipGraph key={`${props.projectId}:${props.storyId}`} {...props} />;
}
