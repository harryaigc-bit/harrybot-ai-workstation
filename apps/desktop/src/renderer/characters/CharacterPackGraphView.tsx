import { useMemo, useState } from 'react';
import type { CharacterPlatform } from '@hairuibo/shared-types';
import type { CharacterRelationDto, WorldEntryDto } from '@hairuibo/ipc-contracts';
import { readWorkPackPart } from '../../shared/work-pack';
import { GraphCanvas, RELATION_TONES, type GraphFaction } from '../portfolio/overview/GraphCanvas';
import {
  applyGraphLayout,
  buildVisualEdges,
  computeNeighborhood,
  layoutGraph,
  matches,
  type GraphEdge,
  type GraphSeedCharacter,
} from '../portfolio/overview/graph-layout';
import { computeNodeRadii, type GraphMode } from '../portfolio/overview/graph-projection';
import { useGraphAvatars } from '../portfolio/overview/use-graph-avatars';
import { Icon } from '../shell/Icon';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { useCharacters } from './CharactersProvider';
import { SaveBadge } from './SaveBadge';
import '../portfolio/overview/character-graph.css';

const FACTION_COLORS = [
  'var(--rg-faction-1)',
  'var(--rg-faction-2)',
  'var(--rg-faction-3)',
  'var(--rg-faction-4)',
  'var(--rg-faction-5)',
  'var(--rg-faction-6)',
] as const;

interface PackGraphLoaded {
  readonly relations: readonly CharacterRelationDto[];
  readonly factions: readonly WorldEntryDto[];
}

interface CanonicalMember {
  readonly canonicalId: string;
  readonly name: string;
  readonly roleLabel: string | null;
  readonly defaultStateId: string;
  readonly primaryCollectionId: string;
  readonly partTitles: readonly string[];
}

function normalizeCharacterKey(name: string): string {
  return name.replace(/[\s·・()（）【】[\]_-]/gu, '').toLocaleLowerCase();
}

export function CharacterPackGraphView({
  packName,
  platform,
  onSwitchToCards,
}: {
  readonly packName: string;
  readonly platform: CharacterPlatform;
  readonly onSwitchToCards?: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { workProjectId, collectionsOf, charactersOf, workOf } = characters;
  const [mode, setMode] = useState<GraphMode>('3D');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [centerRequest] = useState<{ id: string; nonce: number } | null>(null);
  const [fitNonce, setFitNonce] = useState(0);

  const packCollections = useMemo(() => {
    return collectionsOf(platform)
      .map((col) => {
        const title = workOf(col.id)?.title ?? col.name;
        const part = readWorkPackPart(title);
        return { col, title, part };
      })
      .filter((entry) => entry.part?.name === packName)
      .sort(
        (a, b) =>
          (a.part?.ordinal ?? 9999) - (b.part?.ordinal ?? 9999) ||
          a.title.localeCompare(b.title, 'zh-CN', { numeric: true }),
      );
  }, [collectionsOf, platform, packName, workOf]);

  const packStoryIds = useMemo(
    () =>
      packCollections
        .map(({ col }) => workOf(col.id)?.storyId ?? null)
        .filter((id): id is string => Boolean(id)),
    [packCollections, workOf],
  );

  const { data, error } = useLoaded<PackGraphLoaded>(
    async () => {
      const api = window.hairuiboAPI;
      if (!workProjectId) return { relations: [], factions: [] };
      const [relRes, worldLists] = await Promise.all([
        typeof api.listCharacterRelations === 'function'
          ? api.listCharacterRelations({ projectId: workProjectId }).catch(() => ({ records: [] }))
          : Promise.resolve({ records: [] }),
        typeof api.listWritingWorld === 'function'
          ? Promise.all(
              packStoryIds.map((storyId) =>
                api
                  .listWritingWorld({ projectId: workProjectId, storyId, kind: 'FACTION' })
                  .then((res) => res.records)
                  .catch(() => [] as WorldEntryDto[]),
              ),
            )
          : Promise.resolve([] as WorldEntryDto[][]),
      ]);
      const factionMap = new Map<string, WorldEntryDto>();
      for (const entries of worldLists) {
        for (const entry of entries) {
          if (!factionMap.has(entry.id)) factionMap.set(entry.id, entry);
        }
      }
      return {
        relations: relRes.records,
        factions: [...factionMap.values()],
      };
    },
    `${workProjectId}:pack:${packName}:${packStoryIds.join(',')}`,
  );

  const { canonicalMembers, idToCanonical, seeds, relations } = useMemo(() => {
    const mapByKey = new Map<
      string,
      {
        canonicalId: string;
        name: string;
        roleLabel: string | null;
        defaultStateId: string;
        primaryCollectionId: string;
        partTitles: string[];
      }
    >();
    const rawToCanon = new Map<string, string>();

    for (const { col, title } of packCollections) {
      for (const ch of charactersOf(col.id)) {
        const key = normalizeCharacterKey(ch.name) || ch.id;
        let record = mapByKey.get(key);
        if (!record) {
          record = {
            canonicalId: ch.id,
            name: ch.name,
            roleLabel: ch.roleLabel,
            defaultStateId: ch.defaultStateId,
            primaryCollectionId: col.id,
            partTitles: [title],
          };
          mapByKey.set(key, record);
        } else {
          if (!record.roleLabel && ch.roleLabel) record.roleLabel = ch.roleLabel;
          if (!record.partTitles.includes(title)) record.partTitles.push(title);
        }
        rawToCanon.set(ch.id, record.canonicalId);
      }
    }

    const memberMap = new Map<string, CanonicalMember>();
    const seedList: GraphSeedCharacter[] = [];
    for (const item of mapByKey.values()) {
      memberMap.set(item.canonicalId, item);
      seedList.push({
        id: item.canonicalId,
        name: item.name,
        roleLabel: item.roleLabel,
        defaultStateId: item.defaultStateId,
      });
    }

    const dedupedRelations: CharacterRelationDto[] = [];
    const seenEdgeKeys = new Set<string>();
    for (const rel of data?.relations ?? []) {
      const fromId = rawToCanon.get(rel.fromCharacterId);
      const toId = rawToCanon.get(rel.toCharacterId);
      if (!fromId || !toId || fromId === toId) continue;
      const fromName = memberMap.get(fromId)?.name ?? rel.fromName;
      const toName = memberMap.get(toId)?.name ?? rel.toName;
      const key = `${fromId}=>${toId}:${rel.label.trim()}`;
      if (seenEdgeKeys.has(key)) continue;
      seenEdgeKeys.add(key);
      dedupedRelations.push({
        ...rel,
        fromCharacterId: fromId,
        fromName,
        toCharacterId: toId,
        toName,
      });
    }

    return {
      canonicalMembers: memberMap,
      idToCanonical: rawToCanon,
      seeds: seedList,
      relations: dedupedRelations,
    };
  }, [packCollections, charactersOf, data?.relations]);

  const baseGraph = useMemo(() => layoutGraph(relations, seeds), [relations, seeds]);

  const factionsByNode = useMemo(() => {
    const byNode = new Map<string, GraphFaction[]>();
    const validIds = new Set(baseGraph.nodes.map((n) => n.id));
    (data?.factions ?? []).forEach((entry, index) => {
      const faction: GraphFaction = {
        id: entry.id,
        name: entry.title,
        color: FACTION_COLORS[index % FACTION_COLORS.length] ?? FACTION_COLORS[0],
      };
      for (const link of entry.links) {
        if (!link.characterId) continue;
        const canonId = idToCanonical.get(link.characterId);
        if (!canonId || !validIds.has(canonId)) continue;
        const list = byNode.get(canonId) ?? [];
        if (!list.some((item) => item.id === faction.id)) {
          list.push(faction);
          byNode.set(canonId, list);
        }
      }
    });
    return byNode;
  }, [data?.factions, baseGraph.nodes, idToCanonical]);

  const nodeRadii = useMemo(() => computeNodeRadii(baseGraph.nodes), [baseGraph.nodes]);
  const canvasGraph = useMemo(
    () =>
      applyGraphLayout(baseGraph, 'cluster', factionsByNode, undefined, {
        nodeRadii,
      }),
    [baseGraph, factionsByNode, nodeRadii],
  );
  const visualEdges = useMemo(() => buildVisualEdges(canvasGraph.edges), [canvasGraph.edges]);

  const avatarTargets = useMemo(
    () =>
      canvasGraph.nodes.map((node) => ({
        id: node.id,
        defaultStateId: canonicalMembers.get(node.id)?.defaultStateId ?? null,
      })),
    [canvasGraph.nodes, canonicalMembers],
  );
  const avatarsByNode = useGraphAvatars(workProjectId, avatarTargets);

  const selectedMember = selectedId ? (canonicalMembers.get(selectedId) ?? null) : null;
  const selectedDirectEdges: readonly GraphEdge[] = useMemo(
    () =>
      selectedId
        ? canvasGraph.edges.filter((edge) => edge.from === selectedId || edge.to === selectedId)
        : [],
    [canvasGraph.edges, selectedId],
  );

  const selectedPartnerGroups = useMemo(() => {
    if (!selectedId) return [];
    const byOther = new Map<
      string,
      {
        readonly otherId: string;
        readonly otherName: string;
        readonly edges: GraphEdge[];
      }
    >();
    for (const edge of selectedDirectEdges) {
      const otherId = edge.from === selectedId ? edge.to : edge.from;
      const existing = byOther.get(otherId);
      if (existing) {
        existing.edges.push(edge);
      } else {
        byOther.set(otherId, {
          otherId,
          otherName: canonicalMembers.get(otherId)?.name ?? otherId,
          edges: [edge],
        });
      }
    }
    return [...byOther.values()].sort(
      (a, b) => b.edges.length - a.edges.length || a.otherName.localeCompare(b.otherName, 'zh-CN'),
    );
  }, [selectedId, selectedDirectEdges, canonicalMembers]);

  const searching = query.trim() !== '';
  const focused = useMemo<{
    readonly nodes: ReadonlySet<string> | null;
    readonly edges: ReadonlySet<string> | null;
  }>(() => {
    if (searching) {
      const matchedNodes = new Set(
        canvasGraph.nodes.filter((n) => matches(query, n.name)).map((n) => n.id),
      );
      const matchedEdges = new Set<string>();
      for (const edge of canvasGraph.edges) {
        if (matches(query, edge.label, edge.note ?? '')) {
          matchedNodes.add(edge.from);
          matchedNodes.add(edge.to);
          matchedEdges.add(edge.id);
        } else if (matchedNodes.has(edge.from) || matchedNodes.has(edge.to)) {
          matchedEdges.add(edge.id);
        }
      }
      return { nodes: matchedNodes, edges: matchedEdges };
    }
    if (selectedEdgeId) {
      const targetEdge = canvasGraph.edges.find((e) => e.id === selectedEdgeId);
      if (targetEdge) {
        return {
          nodes: new Set([targetEdge.from, targetEdge.to]),
          edges: new Set([targetEdge.id]),
        };
      }
    }
    if (selectedId) {
      const hood = computeNeighborhood(canvasGraph.edges, selectedId, 1);
      return { nodes: hood.nodeIds, edges: hood.edgeIds };
    }
    return { nodes: null, edges: null };
  }, [searching, query, canvasGraph.nodes, canvasGraph.edges, selectedEdgeId, selectedId]);

  const selectOrb = (id: string | null): void => {
    setSelectedId(id);
    setSelectedEdgeId(null);
  };

  return (
    <>
      <div className="u3-top char-wall-topbar" data-od-id="char-pack-graph">
        <div className="char-wall-top-title">
          <h1 style={{ fontSize: 17 }}>{packName}</h1>
          <span className="tag">共 {packCollections.length} 部</span>
          <span className="tag">{canvasGraph.nodes.length} 位角色</span>
          <span className="tag">{canvasGraph.edges.length} 条关系</span>
        </div>
        <div className="char-wall-top-actions">
          {onSwitchToCards && (
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="char-pack-view-cards"
              onClick={onSwitchToCards}
            >
              影片卡片
            </button>
          )}
          <div className="seg" role="tablist" aria-label="关系视图模式">
            <button
              type="button"
              role="tab"
              aria-selected={mode === '3D'}
              className={mode === '3D' ? 'on' : undefined}
              onClick={() => {
                setMode('3D');
                setFitNonce((n) => n + 1);
              }}
            >
              3D 球形
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === '2D'}
              className={mode === '2D' ? 'on' : undefined}
              onClick={() => {
                setMode('2D');
                setFitNonce((n) => n + 1);
              }}
            >
              2D 平面
            </button>
          </div>
          <label className="rg-search char-pack-search">
            <Icon name="search" size={14} />
            <input
              type="search"
              aria-label="搜索系列角色"
              placeholder="搜索角色或关系"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <SaveBadge status={characters.saveStatus} />
        </div>
      </div>

      <div className="u3-body char-pack-graph-body">
        {error ? (
          <div className="pstate bad" role="alert">
            {error}
          </div>
        ) : canvasGraph.nodes.length === 0 ? (
          <div className="pending" style={{ marginTop: 40 }}>
            <Icon name="user" size={30} />
            <b>「{packName}」系列内暂无角色</b>
            <span>从左侧展开各部合集后即可添加或管理角色。</span>
          </div>
        ) : (
          <div className={`rg-pane char-pack-rg-pane${selectedMember ? ' has-inspector' : ''}`}>
            <div className="rg-body">
              <GraphCanvas
                graph={canvasGraph}
                mode={mode}
                edges={canvasGraph.edges}
                visualEdges={visualEdges}
                factionsByNode={factionsByNode}
                avatarsByNode={avatarsByNode}
                nodeRadii={nodeRadii}
                focusedNodes={focused.nodes}
                focusedEdges={focused.edges}
                selectedId={selectedId}
                selectedEdgeId={selectedEdgeId}
                showFactions={mode === '2D'}
                readOnly
                defaultAutoRotate
                centerRequest={centerRequest}
                fitRequestNonce={fitNonce}
                onSelect={selectOrb}
                onSelectEdge={(edgeId) => {
                  setSelectedEdgeId(edgeId);
                  if (edgeId) setSelectedId(null);
                }}
              />

              {selectedMember && (
                <aside className="rg-details char-pack-inspector" aria-label="系列人物详情">
                  <header>
                    <div className="rg-details-ident">
                      {avatarsByNode.get(selectedMember.canonicalId) ? (
                        <img
                          className="rg-details-avatar"
                          src={avatarsByNode.get(selectedMember.canonicalId)}
                          alt=""
                        />
                      ) : (
                        <span className="rg-details-avatar-fallback" aria-hidden="true">
                          {Array.from(selectedMember.name)[0] ?? '?'}
                        </span>
                      )}
                      <div>
                        <h3>{selectedMember.name}</h3>
                        {selectedMember.roleLabel && (
                          <span className="rg-role-tag">{selectedMember.roleLabel}</span>
                        )}
                      </div>
                    </div>
                    <div className="rg-details-head-actions">
                      <button
                        type="button"
                        aria-label="关闭人物详情"
                        title="关闭"
                        onClick={() => selectOrb(null)}
                      >
                        <Icon name="close" size={16} />
                      </button>
                    </div>
                  </header>

                  <div className="rg-details-stats">
                    <span>登场 {selectedMember.partTitles.length} 部</span>
                    <span>关系 {selectedDirectEdges.length} 条</span>
                  </div>

                  <div className="rg-details-actions">
                    <button
                      type="button"
                      className="btn btn-primary sm"
                      onClick={() =>
                        characters.openCollectionCharacter(
                          selectedMember.primaryCollectionId,
                          selectedMember.canonicalId,
                        )
                      }
                    >
                      查看角色档案
                    </button>
                  </div>

                  {selectedDirectEdges.length === 0 ? (
                    <p className="rg-tip">该角色在当前系列内暂未配置关系连线。</p>
                  ) : (
                    <div className="char-pack-partner-list">
                      {selectedPartnerGroups.map((group) => (
                        <div key={group.otherId} className="char-pack-partner-card">
                          <div className="char-pack-partner-head">
                            <button
                              type="button"
                              className="rg-link-target"
                              onClick={() => selectOrb(group.otherId)}
                            >
                              {group.otherName}
                            </button>
                            <small>{group.edges.length} 条</small>
                          </div>
                          <div className="char-pack-rel-chips">
                            {group.edges.map((edge) => {
                              const outgoing = edge.from === selectedMember.canonicalId;
                              const tone = RELATION_TONES[edge.tone];
                              const activeEdge = selectedEdgeId === edge.id;
                              return (
                                <button
                                  key={edge.id}
                                  type="button"
                                  className={`char-pack-rel-chip${activeEdge ? ' is-active' : ''}`}
                                  style={{ borderColor: tone.color }}
                                  onClick={() => setSelectedEdgeId(activeEdge ? null : edge.id)}
                                >
                                  <i style={{ background: tone.color }} />
                                  <span>
                                    {outgoing ? '→' : '←'} {edge.label}
                                  </span>
                                  <small>{tone.label}</small>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </aside>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
