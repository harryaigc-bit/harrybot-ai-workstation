import { useEffect, useMemo, useState } from 'react';
import type { CharacterRelationDto, WorldEntryDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog } from '../../shell/DialogKit';
import { Icon } from '../../shell/Icon';
import { charactersFromResponse } from '../../writing-desk/legacy-story-shapes';
import { useLoaded } from '../../writing-desk/tabs/use-loaded';
import { GraphCanvas, RELATION_TONES, type GraphFaction } from './GraphCanvas';
import { RelationEditorDialog, type RelationEditorCandidate } from './RelationEditorDialog';
import {
  applyGraphLayout,
  computeNeighborhood,
  layoutGraph,
  matches,
  type GraphEdge,
  type GraphLayoutMode,
  type GraphNode,
  type GraphSeedCharacter,
  type NodePositionOverride,
} from './graph-layout';
import type { GraphMode } from './graph-projection';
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

interface Loaded {
  readonly relations: readonly CharacterRelationDto[];
  readonly factions: readonly WorldEntryDto[] | null;
  readonly workCharacters: readonly GraphSeedCharacter[];
  readonly projectCharacters: readonly GraphSeedCharacter[];
  readonly hasWorkRoster: boolean;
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
): { byNode: Map<string, GraphFaction[]>; list: GraphFaction[] } {
  const byNode = new Map<string, GraphFaction[]>();
  const list: GraphFaction[] = [];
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
    for (const member of members) {
      if (member === null || !graphIds.has(member)) continue;
      const memberships = byNode.get(member) ?? [];
      memberships.push(faction);
      byNode.set(member, memberships);
    }
  });
  return { byNode, list };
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
  const outCount = allEdges.filter((e) => e.from === node.id).length;
  const inCount = allEdges.filter((e) => e.to === node.id).length;
  const neighborCount = new Set(
    allEdges
      .filter((e) => e.from === node.id || e.to === node.id)
      .map((e) => (e.from === node.id ? e.to : e.from)),
  ).size;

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
        <p className="rg-tip">当前筛选下没有关系。</p>
      ) : (
        <ul className="rg-links" aria-label="直接关系">
          {edges.map((edge) => {
            const outgoing = edge.from === node.id;
            const other = nodeById.get(outgoing ? edge.to : edge.from);
            const tone = RELATION_TONES[edge.tone];
            return (
              <li key={edge.id}>
                <div className="rg-link-tone">
                  <i style={{ background: tone.color }} />
                  <button
                    type="button"
                    className="rg-link-label-btn"
                    title="选中此关系连线"
                    onClick={() => onSelectEdge(edge.id)}
                  >
                    {edge.label}
                  </button>
                  <small>{tone.label}</small>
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
    </aside>
  );
}

function RelationEdgeDetails({
  edge,
  fromNode,
  toNode,
  reverseEdge,
  readOnly,
  onSelectNode,
  onSelectEdge,
  onEdit,
  onDelete,
  onClose,
}: {
  readonly edge: GraphEdge;
  readonly fromNode?: GraphNode;
  readonly toNode?: GraphNode;
  readonly reverseEdge?: GraphEdge;
  readonly readOnly: boolean;
  readonly onSelectNode: (id: string) => void;
  readonly onSelectEdge: (edgeId: string) => void;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const tone = RELATION_TONES[edge.tone];
  return (
    <aside className="rg-details" aria-label="人物关系详情">
      <header>
        <div className="rg-link-tone" style={{ fontSize: 15 }}>
          <i style={{ background: tone.color }} />
          <span>{edge.label}</span>
          <small>{tone.label}</small>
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
          →
        </span>
        <button
          type="button"
          className="btn btn-secondary sm"
          onClick={() => onSelectNode(edge.to)}
        >
          目标：{toNode?.name ?? edge.to}
        </button>
      </div>

      {edge.note ? (
        <div className="rg-edge-note-box">
          <b>关系备注</b>
          <p>{edge.note}</p>
        </div>
      ) : (
        <p className="rg-tip">暂无备注说明。</p>
      )}

      {reverseEdge && (
        <div className="rg-edge-reverse-box">
          <span>对方存在反向关系：</span>
          <button
            type="button"
            className="rg-link-target"
            onClick={() => onSelectEdge(reverseEdge.id)}
          >
            {reverseEdge.label}（{RELATION_TONES[reverseEdge.tone].label}）
          </button>
        </div>
      )}

      {!readOnly && (
        <div className="rg-details-actions">
          <button type="button" className="btn btn-secondary sm" onClick={onEdit}>
            <Icon name="edit" size={13} />
            编辑关系
          </button>
          <button type="button" className="btn btn-danger sm" onClick={onDelete}>
            <Icon name="trash" size={13} />
            删除关系
          </button>
        </div>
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
  const [hidden, setHidden] = useState<ReadonlySet<GraphEdge['tone']>>(new Set());
  const [showFactions, setShowFactions] = useState(true);
  const [activeFactionId, setActiveFactionId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [centerRequest, setCenterRequest] = useState<{ id: string; nonce: number } | null>(null);
  const [pinnedPositions, setPinnedPositions] = useState<Record<string, NodePositionOverride>>(() =>
    readPinnedPositions(projectId, storyId),
  );
  const [editor, setEditor] = useState<
    | { kind: 'create'; defaultFromId?: string }
    | { kind: 'edit'; relation: CharacterRelationDto }
    | null
  >(null);
  const [pendingDelete, setPendingDelete] = useState<CharacterRelationDto | null>(null);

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

    const hasWorkRoster = castMembers.length > 0 || Boolean(collectionId && charResp);

    return {
      relations: relations.records,
      factions: world?.records ?? null,
      workCharacters,
      projectCharacters,
      hasWorkRoster,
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

  const effectiveScope: GraphScope = data?.hasWorkRoster ? scope : 'project';

  const scopedData = useMemo(() => {
    const allRelations = data?.relations ?? [];
    if (!data) {
      return {
        relations: allRelations,
        seeds: [] as readonly GraphSeedCharacter[],
        candidates: [] as readonly RelationEditorCandidate[],
      };
    }
    if (effectiveScope === 'work' && data.hasWorkRoster) {
      const workIds = new Set(data.workCharacters.map((c) => c.id));
      const workRelations = allRelations.filter(
        (r) => workIds.has(r.fromCharacterId) && workIds.has(r.toCharacterId),
      );
      const seeds = includeIsolated ? data.workCharacters : [];
      const candidates = data.workCharacters.map((c) => ({ id: c.id, name: c.name }));
      return { relations: workRelations, seeds, candidates };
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
      candidates: [...candidateMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh')),
    };
  }, [data, effectiveScope, includeIsolated]);

  const baseGraph = useMemo(
    () => layoutGraph(scopedData.relations, scopedData.seeds),
    [scopedData.relations, scopedData.seeds],
  );
  const baseNodeById = useMemo(
    () => new Map(baseGraph.nodes.map((node) => [node.id, node])),
    [baseGraph.nodes],
  );
  const { byNode: factions, list: factionList } = useMemo(
    () => makeFactions(data?.factions ?? [], baseNodeById),
    [data?.factions, baseNodeById],
  );
  const graph = useMemo(
    () => applyGraphLayout(baseGraph, layoutMode, factions, pinnedPositions),
    [baseGraph, layoutMode, factions, pinnedPositions],
  );
  const nodeById = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node])),
    [graph.nodes],
  );

  const avatarTargets = useMemo(() => {
    const map = new Map<string, { id: string; defaultStateId?: string | null }>();
    for (const c of data?.projectCharacters ?? []) {
      map.set(c.id, { id: c.id, defaultStateId: c.defaultStateId });
    }
    for (const c of data?.workCharacters ?? []) {
      if (!map.has(c.id)) map.set(c.id, { id: c.id, defaultStateId: c.defaultStateId });
    }
    return graph.nodes.map((n) => map.get(n.id) ?? { id: n.id, defaultStateId: null });
  }, [data?.projectCharacters, data?.workCharacters, graph.nodes]);
  const avatarsByNode = useGraphAvatars(projectId, avatarTargets);

  const selected = selectedId ? nodeById.get(selectedId) : undefined;
  const edges = useMemo(
    () => graph.edges.filter((edge) => !hidden.has(edge.tone)),
    [graph.edges, hidden],
  );
  const selectedEdge = selectedEdgeId ? edges.find((e) => e.id === selectedEdgeId) : undefined;

  const directEdges = useMemo(
    () =>
      selected ? edges.filter((edge) => edge.from === selected.id || edge.to === selected.id) : [],
    [edges, selected],
  );

  const searching = query.trim() !== '';
  const matchedNodes = new Set(
    searching ? graph.nodes.filter((node) => matches(query, node.name)).map((node) => node.id) : [],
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

  let focusedNodes: ReadonlySet<string> | null = null;
  let focusedEdges: ReadonlySet<string> | null = null;
  if (selected) {
    const hood = computeNeighborhood(edges, selected.id, hops);
    focusedNodes = hood.nodeIds;
    focusedEdges = hood.edgeIds;
  } else if (selectedEdge) {
    focusedNodes = new Set([selectedEdge.from, selectedEdge.to]);
    focusedEdges = new Set([selectedEdge.id]);
  } else if (activeFactionId) {
    const memberIds = new Set(
      graph.nodes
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
  };

  const notifyRelationsChanged = (): void => {
    window.dispatchEvent(
      new CustomEvent('hairuibo:character-relations-changed', { detail: projectId }),
    );
    void reload();
  };

  const hasCustomLayout = Object.keys(pinnedPositions).length > 0;
  const canCreate = !readOnly && scopedData.candidates.length >= 2;
  const reverseEdge = selectedEdge
    ? edges.find((e) => e.from === selectedEdge.to && e.to === selectedEdge.from)
    : undefined;

  return (
    <div className="rg-pane" data-od-id="character-graph">
      <div className="rg-toolbar">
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

        {data?.hasWorkRoster && (
          <div className="seg rg-scope-seg" role="group" aria-label="人物范围">
            <button
              type="button"
              aria-pressed={effectiveScope === 'work'}
              onClick={() => {
                setScope('work');
                handleSelectNode(null);
              }}
            >
              本作品
            </button>
            <button
              type="button"
              aria-pressed={effectiveScope === 'project'}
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
          <Icon name="search" size={16} />
          <input
            placeholder="姓名 / 关系 / 备注"
            aria-label="搜索关系图"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedId(null);
              setSelectedEdgeId(null);
            }}
            onKeyDown={(event) => {
              const first = matchedNodes.values().next().value;
              if (event.key === 'Enter' && first !== undefined) {
                handleSelectNode(first);
                setCenterRequest({ id: first, nonce: Date.now() });
              }
            }}
          />
          {query.length > 0 && (
            <button
              type="button"
              aria-label="清除搜索"
              title="清除搜索"
              onClick={() => {
                setQuery('');
                setSelectedId(null);
                setSelectedEdgeId(null);
              }}
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </label>

        {data !== null && (
          <span className="rg-count" aria-live="polite">
            {searching
              ? `匹配 ${matchedNodes.size} 位人物`
              : `${graph.nodes.length} 位人物 · ${edges.length} 条关系`}
          </span>
        )}

        <div className="rg-filters" role="group" aria-label="筛选关系">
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
          {data && (data.workCharacters.length > 0 || data.projectCharacters.length > 0) && (
            <label className="rg-faction-toggle">
              <input
                type="checkbox"
                checked={includeIsolated}
                onChange={(event) => setIncludeIsolated(event.target.checked)}
              />
              含未连线
            </label>
          )}
          <label className="rg-faction-toggle">
            <input
              type="checkbox"
              checked={showFactions}
              onChange={(event) => {
                setShowFactions(event.target.checked);
                if (!event.target.checked) setActiveFactionId(null);
              }}
            />
            阵营轮廓
          </label>
          {!readOnly && (
            <button
              type="button"
              className="btn btn-primary sm rg-add-btn"
              data-od-id="graph-add-relation"
              disabled={!canCreate}
              title={canCreate ? '直接新增一条角色关系' : '请先在角色库准备至少两位角色'}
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

      {showFactions && factionList.length > 0 && graph.nodes.length > 0 && (
        <div className="rg-faction-bar" role="group" aria-label="阵营筛选">
          <span className="rg-faction-bar-title">阵营：</span>
          <button
            type="button"
            className={`rg-faction-chip${activeFactionId === null ? ' is-active' : ''}`}
            onClick={() => setActiveFactionId(null)}
          >
            全部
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
              {faction.name}
            </button>
          ))}
        </div>
      )}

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

      {data !== null && graph.nodes.length === 0 && (
        <div className="pending rg-empty">
          <b>还没有人物关系</b>
          <span>在角色库添加人物关系后，2D 和 3D 视图都会显示在这里。</span>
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

      {graph.nodes.length > 0 && (
        <div className={`rg-body${selected || selectedEdge ? ' has-details' : ''}`}>
          <GraphCanvas
            key={mode}
            graph={graph}
            mode={mode}
            edges={edges}
            factionsByNode={showFactions ? factions : NO_FACTIONS}
            avatarsByNode={avatarsByNode}
            focusedNodes={focusedNodes}
            focusedEdges={focusedEdges}
            selectedId={selected?.id ?? null}
            selectedEdgeId={selectedEdge?.id ?? null}
            showFactions={showFactions}
            hasCustomLayout={hasCustomLayout}
            centerRequest={centerRequest}
            onSelect={handleSelectNode}
            onSelectEdge={handleSelectEdge}
            onNodeDrag={handleNodeDrag}
            onResetLayout={handleResetLayout}
          />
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
              fromNode={nodeById.get(selectedEdge.from)}
              toNode={nodeById.get(selectedEdge.to)}
              reverseEdge={reverseEdge}
              readOnly={readOnly}
              onSelectNode={handleSelectNode}
              onSelectEdge={handleSelectEdge}
              onEdit={() =>
                setEditor({ kind: 'edit', relation: toDto(selectedEdge, projectId, nodeById) })
              }
              onDelete={() => setPendingDelete(toDto(selectedEdge, projectId, nodeById))}
              onClose={() => setSelectedEdgeId(null)}
            />
          )}
        </div>
      )}

      {data?.factions === null && showFactions && (
        <p className="rg-tip" role="status">
          暂时无法读取本作品的阵营。
        </p>
      )}

      {editor && (
        <RelationEditorDialog
          projectId={projectId}
          candidates={scopedData.candidates}
          initial={editor.kind === 'edit' ? editor.relation : null}
          defaultFromId={editor.kind === 'create' ? editor.defaultFromId : undefined}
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
