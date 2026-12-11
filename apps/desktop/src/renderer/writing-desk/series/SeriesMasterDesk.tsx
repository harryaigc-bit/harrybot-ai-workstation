import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AssetInfoResponse,
  SeriesArcPlan,
  SeriesCastAssignment,
  SeriesPartPlan,
  SeriesPlatform,
  WorkSeriesBibleDto,
} from '@hairuibo/ipc-contracts';
import { WORLD_SECTIONS } from '../../../shared/world-bible';
import { characterStateScope } from '../../characters/character-state-scope';
import { requestAssistantCompose } from '../../codex/assistant-compose';
import { useFeedback } from '../../shell/FeedbackProvider';
import { emitSeriesBibleChanged, setActiveWorkContext } from '../../shell/active-work-context';
import { emitStructureChanged } from '../../shell/structure-events';
import { describeIpcError } from '../../shell/ipc-error';
import './series-master-desk.css';

type MasterTab = 'plan' | 'world' | 'cast';

export interface SeriesMasterDeskProps {
  readonly projectId: string;
  readonly platform: SeriesPlatform;
  readonly seriesName: string;
  readonly readOnly: boolean;
  readonly onOpenWork: (storyId: string) => void;
  readonly onWorksChanged?: () => void;
}

function padOrdinal(n: number): string {
  return String(n).padStart(2, '0');
}

export function SeriesMasterDesk({
  projectId,
  platform,
  seriesName,
  readOnly,
  onOpenWork,
  onWorksChanged,
}: SeriesMasterDeskProps): React.ReactElement {
  const { toast } = useFeedback();
  const [tab, setTab] = useState<MasterTab>('plan');
  const [bible, setBible] = useState<WorkSeriesBibleDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [assets, setAssets] = useState<readonly AssetInfoResponse[]>([]);
  const [assetQuery, setAssetQuery] = useState('');
  const [newCastName, setNewCastName] = useState('');
  const [newCastRole, setNewCastRole] = useState('主角');

  const loadBible = useCallback(async () => {
    const api = window.hairuiboAPI.seriesBible;
    if (!projectId || !seriesName || !api) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.GET({ projectId, platform, seriesName });
      setBible(res.record);
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setLoading(false);
    }
  }, [projectId, platform, seriesName, toast]);

  useEffect(() => {
    void loadBible();
  }, [loadBible]);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    void window.hairuiboAPI
      .listAssets({ projectId })
      .then((res) => {
        if (!cancelled) setAssets(res.assets);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const persistBible = useCallback(
    async (draft: WorkSeriesBibleDto, silent = false): Promise<WorkSeriesBibleDto | null> => {
      const api = window.hairuiboAPI.seriesBible;
      if (!api || readOnly) return null;
      setSaving(true);
      try {
        const res = await api.SAVE({
          projectId,
          platform: draft.platform,
          seriesName: draft.seriesName,
          targetPartsCount: draft.targetPartsCount,
          totalTargetMinutes: draft.totalTargetMinutes,
          genre: draft.genre,
          tone: draft.tone,
          seriesPremise: draft.seriesPremise,
          arcs: draft.arcs,
          partsPlan: draft.partsPlan,
          sharedWorld: draft.sharedWorld,
          sharedAssetIds: draft.sharedAssetIds,
          castMatrix: draft.castMatrix,
          ...(draft.id ? { expectedRevision: draft.revision } : {}),
        });
        setBible(res.record);
        emitSeriesBibleChanged(projectId);
        if (!silent) toast('系列总纲已保存');
        return res.record;
      } catch (error) {
        toast(describeIpcError(error));
        return null;
      } finally {
        setSaving(false);
      }
    },
    [projectId, readOnly, toast],
  );

  const handleMaterialize = async (ordinals?: readonly number[]): Promise<void> => {
    if (!bible || readOnly) return;
    const api = window.hairuiboAPI.seriesBible;
    if (!api) return;
    setBusyMessage(
      ordinals?.length === 1
        ? `正在立项第 ${padOrdinal(ordinals[0]!)} 部…`
        : '正在批量派生系列作品骨架…',
    );
    try {
      const saved = await persistBible(bible, true);
      if (!saved) return;
      const res = await api.MATERIALIZE_PARTS({
        projectId,
        platform: saved.platform,
        seriesName: saved.seriesName,
        ...(ordinals ? { ordinals } : {}),
      });
      setBible(res.record);
      emitSeriesBibleChanged(projectId);
      emitStructureChanged({ scope: 'work', source: 'writing', projectId });
      onWorksChanged?.();
      toast(
        `已完成派生同步：新建 ${res.createdStoryIds.length} 部，同步 ${res.updatedStoryIds.length} 部`,
      );
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusyMessage(null);
    }
  };

  const handleAiPlanBrief = (): void => {
    if (!bible) return;
    const lines = [
      `请为${bible.platform === 'MOVIE' ? '电影' : '短剧'}系列《${bible.seriesName}》（共规划 ${bible.targetPartsCount} 部${
        bible.totalTargetMinutes ? `，总时长约 ${bible.totalTargetMinutes} 分钟` : ''
      }）制定完整的系列总纲与分卷分部规划：`,
      `1. 先调用 getSeriesBible 读取当前系列总纲（projectId=${projectId}, platform=${bible.platform}, seriesName=${bible.seriesName}）。`,
      `2. 补全 sharedWorld（7 维系列共享世界观）与 3~5 个叙事大卷（arcs）。`,
      `3. 为全部 1~${bible.targetPartsCount} 部填写副标题（subtitle）、预计时长（targetMinutes）、核心冲突梗概（synopsis）与卷尾伏笔钩子（hookNote），确保跨部节奏递进与伏笔呼应。`,
      `4. 规划跨部常驻角色出场与造型演进（castMatrix），最后调用 saveSeriesBible 保存总纲并提示我审阅确认后再派生分部。`,
    ];
    requestAssistantCompose({
      projectId,
      text: lines.join('\n'),
      autoSend: false,
    });
    toast('已将系列总纲推演指令写入随行 AI 助手输入框');
  };

  const handleSyncCastToParts = async (): Promise<void> => {
    if (!bible || readOnly) return;
    const saved = await persistBible(bible, true);
    if (!saved) return;
    setBusyMessage('正在同步跨部角色出场与时期造型…');
    let synced = 0;
    try {
      const projChars = await window.hairuiboAPI.listCharactersByProject({ projectId });
      const generalCollections = await window.hairuiboAPI.listCharacterCollections({ projectId });
      for (const member of saved.castMatrix) {
        const matchedChar = projChars.characters.find(
          (c) => c.id === member.characterKey || c.name === member.characterName,
        );
        for (const binding of member.partBindings) {
          const part = saved.partsPlan.find((p) => p.ordinal === binding.ordinal);
          if (!part?.boundStoryId) continue;
          if (matchedChar) {
            try {
              await window.hairuiboAPI.addStoryCastMember({
                projectId,
                storyId: part.boundStoryId,
                characterId: matchedChar.id,
                positioning: member.roleLabel || undefined,
              });
              synced += 1;
            } catch {
              // Ignore if already in cast.
            }
          }
          const targetCol = generalCollections.collections.find(
            (c) => c.name.includes(saved.seriesName) && c.name.includes(`第 ${binding.ordinal} 部`),
          );
          if (targetCol && matchedChar && binding.lookName.trim()) {
            try {
              const scopeStoryId = await characterStateScope(projectId, {
                characterId: matchedChar.id,
              });
              await window.hairuiboAPI.createCharacterState({
                projectId,
                storyId: scopeStoryId,
                characterId: matchedChar.id,
                name: binding.lookName.trim(),
              });
            } catch {
              // Ignore duplicate state name or unbound character.
            }
          }
        }
      }
      toast(`已同步跨部派演记录（${synced} 处分部出场关联）`);
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusyMessage(null);
    }
  };

  const arcGroups = useMemo(() => {
    if (!bible) return [];
    const arcs = bible.arcs;
    if (arcs.length === 0) {
      return [
        {
          arc: null as SeriesArcPlan | null,
          parts: bible.partsPlan,
        },
      ];
    }
    const groups: Array<{ arc: SeriesArcPlan | null; parts: SeriesPartPlan[] }> = [];
    const assigned = new Set<number>();
    for (const arc of arcs) {
      const parts = bible.partsPlan.filter(
        (p) => p.ordinal >= arc.startOrdinal && p.ordinal <= arc.endOrdinal,
      );
      for (const p of parts) assigned.add(p.ordinal);
      groups.push({ arc, parts });
    }
    const unassigned = bible.partsPlan.filter((p) => !assigned.has(p.ordinal));
    if (unassigned.length > 0) {
      groups.push({ arc: null, parts: unassigned });
    }
    return groups;
  }, [bible]);

  const filteredAssets = useMemo(() => {
    const q = assetQuery.trim().toLowerCase();
    return assets.filter((a) => !q || a.name.toLowerCase().includes(q));
  }, [assets, assetQuery]);

  if (loading || !bible) {
    return (
      <div className="smd-root">
        <div className="smd-body">
          <div className="smd-status-msg">{loading ? '正在加载系列总纲…' : '未找到系列总纲'}</div>
        </div>
      </div>
    );
  }

  const updatePart = (ordinal: number, patch: Partial<SeriesPartPlan>): void => {
    setBible((prev) =>
      prev
        ? {
            ...prev,
            partsPlan: prev.partsPlan.map((p) => (p.ordinal === ordinal ? { ...p, ...patch } : p)),
          }
        : prev,
    );
  };

  const addArc = (): void => {
    setBible((prev) => {
      if (!prev) return prev;
      const lastEnd = prev.arcs.at(-1)?.endOrdinal ?? 0;
      const startOrdinal = Math.min(prev.targetPartsCount, lastEnd + 1);
      const endOrdinal = Math.min(prev.targetPartsCount, Math.max(startOrdinal, startOrdinal + 4));
      const nextArc: SeriesArcPlan = {
        arcId: `arc-${Date.now()}`,
        title: `第 ${prev.arcs.length + 1} 卷`,
        startOrdinal,
        endOrdinal,
        coreTheme: '',
      };
      return { ...prev, arcs: [...prev.arcs, nextArc] };
    });
  };

  const appendPart = (): void => {
    setBible((prev) => {
      if (!prev) return prev;
      const nextOrdinal = prev.targetPartsCount + 1;
      return {
        ...prev,
        targetPartsCount: nextOrdinal,
        partsPlan: [
          ...prev.partsPlan,
          {
            ordinal: nextOrdinal,
            subtitle: '',
            targetMinutes:
              prev.totalTargetMinutes && nextOrdinal > 0
                ? Math.round(prev.totalTargetMinutes / nextOrdinal)
                : null,
            targetEpisodes: null,
            synopsis: '',
            hookNote: '',
            boundStoryId: null,
          },
        ],
      };
    });
  };

  return (
    <div className="smd-root" data-od-id="series-master-desk">
      <header className="smd-header">
        <div className="smd-header-left">
          <h2 className="smd-title">🌐 《{bible.seriesName}》系列总纲与共享底座</h2>
          <span className="smd-scale-pill">
            {bible.targetPartsCount} 部
            {bible.totalTargetMinutes ? ` · ${bible.totalTargetMinutes.toLocaleString()} 分钟` : ''}
          </span>
          {busyMessage && <span className="smd-status-msg">{busyMessage}</span>}
        </div>
        <div className="smd-header-actions">
          <button type="button" className="smd-btn" disabled={readOnly || saving} onClick={addArc}>
            + 新增叙事卷
          </button>
          <button
            type="button"
            className="smd-btn"
            disabled={readOnly || saving}
            onClick={appendPart}
          >
            + 追加分部
          </button>
          <button type="button" className="smd-btn" onClick={handleAiPlanBrief}>
            ✨ 让 AI 推演/补全分部总纲
          </button>
          <button
            type="button"
            className="smd-btn"
            disabled={readOnly || saving || Boolean(busyMessage)}
            onClick={() => void handleMaterialize()}
          >
            ⚡ 按总纲批量派生/同步作品骨架
          </button>
          <button
            type="button"
            className="smd-btn is-primary"
            disabled={readOnly || saving}
            onClick={() => void persistBible(bible)}
          >
            {saving ? '保存中…' : '保存总纲'}
          </button>
        </div>
      </header>

      <div className="smd-tabs" role="tablist" aria-label="系列总纲页签">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'plan'}
          className={`smd-tab${tab === 'plan' ? ' is-active' : ''}`}
          onClick={() => setTab('plan')}
        >
          系列总纲与分卷规划
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'world'}
          className={`smd-tab${tab === 'world' ? ' is-active' : ''}`}
          onClick={() => setTab('world')}
        >
          系列共享世界观与常驻资产池
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'cast'}
          className={`smd-tab${tab === 'cast' ? ' is-active' : ''}`}
          onClick={() => setTab('cast')}
        >
          跨部角色出场与造型演进表
        </button>
      </div>

      <div className="smd-body">
        {tab === 'plan' && (
          <>
            <section className="smd-premise-card" aria-label="系列核心设定">
              <label className="smd-field">
                <span className="smd-label">题材类型</span>
                <input
                  className="smd-input"
                  value={bible.genre}
                  disabled={readOnly}
                  placeholder="如：东方奇幻 / 悬疑罪案"
                  onChange={(e) => setBible({ ...bible, genre: e.target.value })}
                />
              </label>
              <label className="smd-field">
                <span className="smd-label">系列基调</span>
                <input
                  className="smd-input"
                  value={bible.tone}
                  disabled={readOnly}
                  placeholder="如：冷峻写实 / 史诗厚重"
                  onChange={(e) => setBible({ ...bible, tone: e.target.value })}
                />
              </label>
              <label className="smd-field">
                <span className="smd-label">规划总时长（分钟）</span>
                <input
                  type="number"
                  min={1}
                  className="smd-input"
                  value={bible.totalTargetMinutes ?? ''}
                  disabled={readOnly}
                  placeholder="如：3000"
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setBible({
                      ...bible,
                      totalTargetMinutes: Number.isFinite(n) && n > 0 ? Math.round(n) : null,
                    });
                  }}
                />
              </label>
              <label className="smd-field is-wide">
                <span className="smd-label">系列总前提 / 跨部主线（Premise）</span>
                <textarea
                  className="smd-textarea"
                  value={bible.seriesPremise}
                  disabled={readOnly}
                  placeholder="描述贯穿全系列的核心世界危机、人物宿命与终极收束方向…"
                  onChange={(e) => setBible({ ...bible, seriesPremise: e.target.value })}
                />
              </label>
            </section>

            {arcGroups.map((group, groupIdx) => (
              <section key={group.arc?.arcId ?? `unassigned-${groupIdx}`} className="smd-arc-group">
                {group.arc ? (
                  <div className="smd-arc-head">
                    <input
                      className="smd-input"
                      style={{ width: 200, fontWeight: 600 }}
                      value={group.arc.title}
                      disabled={readOnly}
                      onChange={(e) => {
                        const title = e.target.value;
                        setBible((prev) =>
                          prev
                            ? {
                                ...prev,
                                arcs: prev.arcs.map((a) =>
                                  a.arcId === group.arc?.arcId ? { ...a, title } : a,
                                ),
                              }
                            : prev,
                        );
                      }}
                    />
                    <span className="smd-label">部号范围</span>
                    <input
                      type="number"
                      min={1}
                      max={bible.targetPartsCount}
                      className="smd-input"
                      style={{ width: 64 }}
                      value={group.arc.startOrdinal}
                      disabled={readOnly}
                      onChange={(e) => {
                        const startOrdinal = Math.max(1, Number(e.target.value) || 1);
                        setBible((prev) =>
                          prev
                            ? {
                                ...prev,
                                arcs: prev.arcs.map((a) =>
                                  a.arcId === group.arc?.arcId ? { ...a, startOrdinal } : a,
                                ),
                              }
                            : prev,
                        );
                      }}
                    />
                    <span>~</span>
                    <input
                      type="number"
                      min={1}
                      max={bible.targetPartsCount}
                      className="smd-input"
                      style={{ width: 64 }}
                      value={group.arc.endOrdinal}
                      disabled={readOnly}
                      onChange={(e) => {
                        const endOrdinal = Math.max(1, Number(e.target.value) || 1);
                        setBible((prev) =>
                          prev
                            ? {
                                ...prev,
                                arcs: prev.arcs.map((a) =>
                                  a.arcId === group.arc?.arcId ? { ...a, endOrdinal } : a,
                                ),
                              }
                            : prev,
                        );
                      }}
                    />
                    <input
                      className="smd-input"
                      style={{ flex: 1, minWidth: 180 }}
                      placeholder="本卷核心主题…"
                      value={group.arc.coreTheme}
                      disabled={readOnly}
                      onChange={(e) => {
                        const coreTheme = e.target.value;
                        setBible((prev) =>
                          prev
                            ? {
                                ...prev,
                                arcs: prev.arcs.map((a) =>
                                  a.arcId === group.arc?.arcId ? { ...a, coreTheme } : a,
                                ),
                              }
                            : prev,
                        );
                      }}
                    />
                  </div>
                ) : (
                  <div className="smd-arc-head">
                    <strong className="smd-label">分部规划清单（未归卷）</strong>
                  </div>
                )}

                <div className="smd-part-list">
                  {group.parts.map((part) => (
                    <div key={part.ordinal} className="smd-part-card">
                      <div className="smd-part-badge">
                        <span>第 {padOrdinal(part.ordinal)} 部</span>
                        <span className="smd-label">
                          {part.boundStoryId ? '已立项' : '规划槽位'}
                        </span>
                      </div>
                      <div className="smd-part-fields">
                        <input
                          className="smd-input"
                          placeholder="副标题（如：初契，可初期留空）"
                          value={part.subtitle}
                          disabled={readOnly}
                          onChange={(e) => updatePart(part.ordinal, { subtitle: e.target.value })}
                        />
                        <input
                          type="number"
                          min={1}
                          className="smd-input"
                          placeholder="时长(分)"
                          value={part.targetMinutes ?? ''}
                          disabled={readOnly}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            updatePart(part.ordinal, {
                              targetMinutes: Number.isFinite(n) && n > 0 ? Math.round(n) : null,
                            });
                          }}
                        />
                        <textarea
                          className="smd-textarea"
                          style={{ gridColumn: '1 / -1' }}
                          placeholder="本部核心主线与冲突梗概…"
                          value={part.synopsis}
                          disabled={readOnly}
                          onChange={(e) => updatePart(part.ordinal, { synopsis: e.target.value })}
                        />
                        <input
                          className="smd-input"
                          style={{ gridColumn: '1 / -1' }}
                          placeholder="跨部伏笔与卷尾钩子…"
                          value={part.hookNote}
                          disabled={readOnly}
                          onChange={(e) => updatePart(part.ordinal, { hookNote: e.target.value })}
                        />
                      </div>
                      <div className="smd-part-actions">
                        {part.boundStoryId ? (
                          <button
                            type="button"
                            className="smd-btn is-primary"
                            onClick={() => {
                              setActiveWorkContext(projectId, {
                                platform: bible.platform,
                                activePackName: bible.seriesName,
                                activeWorkId: part.boundStoryId,
                                viewMode: 'WORK',
                              });
                              onOpenWork(part.boundStoryId!);
                            }}
                          >
                            进入本部写作 ↗
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="smd-btn"
                            disabled={readOnly || Boolean(busyMessage)}
                            onClick={() => void handleMaterialize([part.ordinal])}
                          >
                            立项生成本部
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </>
        )}

        {tab === 'world' && (
          <>
            <section className="smd-world-grid" aria-label="系列共享七维世界观">
              {WORLD_SECTIONS.map((section) => {
                const secValues = bible.sharedWorld[section.id] ?? {};
                return (
                  <div key={section.id} className="smd-world-card">
                    <h3 className="smd-world-title">{section.title}</h3>
                    {section.fields.map((field) => (
                      <label key={field.id} className="smd-field">
                        <span className="smd-label">{field.label}</span>
                        <textarea
                          className="smd-textarea"
                          placeholder={field.prompt}
                          value={secValues[field.id] ?? ''}
                          disabled={readOnly}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setBible((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    sharedWorld: {
                                      ...prev.sharedWorld,
                                      [section.id]: {
                                        ...(prev.sharedWorld[section.id] ?? {}),
                                        [field.id]: nextVal,
                                      },
                                    },
                                  }
                                : prev,
                            );
                          }}
                        />
                      </label>
                    ))}
                  </div>
                );
              })}
            </section>

            <section className="smd-arc-group" aria-label="系列跨部常驻资产池">
              <div className="smd-arc-head">
                <strong className="smd-world-title">
                  系列跨部常驻资产池（已选 {bible.sharedAssetIds.length} 项）
                </strong>
                <input
                  type="search"
                  className="smd-input"
                  style={{ width: 220 }}
                  placeholder="过滤项目资产…"
                  value={assetQuery}
                  onChange={(e) => setAssetQuery(e.target.value)}
                />
                <button
                  type="button"
                  className="smd-btn"
                  disabled={readOnly}
                  onClick={() => {
                    void (async () => {
                      try {
                        const imported = await window.hairuiboAPI.importAsset({ projectId });
                        if (imported.status === 'IMPORTED') {
                          setAssets((prev) => [imported, ...prev]);
                          setBible((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  sharedAssetIds: Array.from(
                                    new Set([...prev.sharedAssetIds, imported.assetId]),
                                  ),
                                }
                              : prev,
                          );
                        }
                      } catch (error) {
                        toast(describeIpcError(error));
                      }
                    })();
                  }}
                >
                  + 导入新资产到系列池
                </button>
              </div>
              <div className="smd-asset-pool">
                {filteredAssets.map((asset) => {
                  const selected = bible.sharedAssetIds.includes(asset.assetId);
                  return (
                    <button
                      key={asset.assetId}
                      type="button"
                      className={`smd-asset-chip${selected ? ' is-selected' : ''}`}
                      disabled={readOnly}
                      onClick={() =>
                        setBible((prev) => {
                          if (!prev) return prev;
                          const nextIds = selected
                            ? prev.sharedAssetIds.filter((id) => id !== asset.assetId)
                            : [...prev.sharedAssetIds, asset.assetId];
                          return { ...prev, sharedAssetIds: nextIds };
                        })
                      }
                    >
                      <span className="uwn-work-title">{asset.name}</span>
                      <span className="smd-label">{selected ? '✓ 系列共享' : asset.type}</span>
                    </button>
                  );
                })}
                {filteredAssets.length === 0 && (
                  <span className="smd-status-msg">
                    暂无可勾选的项目资产，可先导入场景/道具参考图。
                  </span>
                )}
              </div>
            </section>
          </>
        )}

        {tab === 'cast' && (
          <section className="smd-arc-group" aria-label="跨部角色出场与造型演进表">
            <div className="smd-arc-head">
              <input
                className="smd-input"
                style={{ width: 160 }}
                placeholder="新增系列角色名…"
                value={newCastName}
                disabled={readOnly}
                onChange={(e) => setNewCastName(e.target.value)}
              />
              <input
                className="smd-input"
                style={{ width: 120 }}
                placeholder="定位（如 主角）"
                value={newCastRole}
                disabled={readOnly}
                onChange={(e) => setNewCastRole(e.target.value)}
              />
              <button
                type="button"
                className="smd-btn"
                disabled={readOnly || !newCastName.trim()}
                onClick={() => {
                  const clean = newCastName.trim();
                  if (!clean) return;
                  const nextMember: SeriesCastAssignment = {
                    characterKey: clean,
                    characterName: clean,
                    roleLabel: newCastRole.trim() || '常驻',
                    partBindings: [],
                  };
                  setBible((prev) =>
                    prev ? { ...prev, castMatrix: [...prev.castMatrix, nextMember] } : prev,
                  );
                  setNewCastName('');
                }}
              >
                + 加入系列演员表
              </button>
              <button
                type="button"
                className="smd-btn is-primary"
                disabled={readOnly || Boolean(busyMessage)}
                onClick={() => void handleSyncCastToParts()}
              >
                一键派演并同步造型至目标分部
              </button>
            </div>

            <div className="smd-cast-table-wrap">
              <table className="smd-cast-table">
                <thead>
                  <tr>
                    <th className="smd-cast-th is-sticky">角色 / 定位</th>
                    {bible.partsPlan.map((part) => (
                      <th key={part.ordinal} className="smd-cast-th">
                        {padOrdinal(part.ordinal)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bible.castMatrix.map((member, idx) => (
                    <tr key={`${member.characterKey}-${idx}`}>
                      <td className="smd-cast-td is-sticky">
                        <strong>{member.characterName}</strong>{' '}
                        <span className="smd-label">({member.roleLabel})</span>
                      </td>
                      {bible.partsPlan.map((part) => {
                        const existing = member.partBindings.find(
                          (b) => b.ordinal === part.ordinal,
                        );
                        return (
                          <td key={part.ordinal} className="smd-cast-td">
                            <button
                              type="button"
                              className={`smd-cast-cell-btn${existing ? ' is-bound' : ''}`}
                              disabled={readOnly}
                              title={
                                existing
                                  ? `第 ${part.ordinal} 部造型：${existing.lookName || '默认'}（点击切换/修改）`
                                  : `点击设置第 ${part.ordinal} 部出场造型`
                              }
                              onClick={() => {
                                setBible((prev) => {
                                  if (!prev) return prev;
                                  return {
                                    ...prev,
                                    castMatrix: prev.castMatrix.map((row, rowIdx) => {
                                      if (rowIdx !== idx) return row;
                                      const has = row.partBindings.some(
                                        (b) => b.ordinal === part.ordinal,
                                      );
                                      const nextBindings = has
                                        ? row.partBindings.filter((b) => b.ordinal !== part.ordinal)
                                        : [
                                            ...row.partBindings,
                                            { ordinal: part.ordinal, lookName: '常规造型' },
                                          ];
                                      return { ...row, partBindings: nextBindings };
                                    }),
                                  };
                                });
                              }}
                            >
                              {existing ? existing.lookName || '出场' : '—'}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {bible.castMatrix.length === 0 && (
                    <tr>
                      <td className="smd-cast-td" colSpan={bible.partsPlan.length + 1}>
                        尚未加入跨部角色。添加角色后，可点选各分部网格设置时期造型并一键派演。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
