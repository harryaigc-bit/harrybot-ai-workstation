import { useMemo, useState } from 'react';
import {
  characterLookNotes,
  readCharacterIpAppearances,
  readCharacterIpOrigin,
  withCharacterLookNotes,
  type Character,
  type CharacterIpAppearance,
  type CharacterState,
} from '@hairuibo/shared-types';
import type { WorkDto } from '@hairuibo/ipc-contracts';
import { readWorkPackPart } from '../../shared/work-pack';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { CharacterLookReuseDialog } from './CharacterLookReuseDialog';
import { charactersFrom, statesFrom } from './character-shapes';
import { useCharacters } from './CharactersProvider';
import {
  IP_APPEARANCE_PROFILE_KEYS,
  readIpCastingFit,
  summarizeIpAppearance,
  summarizeWorkLook,
  withIpCastingFit,
} from './general-profile-meta';

interface LinkedWorkSnapshot {
  readonly entry: CharacterIpAppearance;
  readonly workCharacter: Character | null;
  readonly workStates: readonly CharacterState[];
  readonly defaultState: CharacterState | null;
  readonly platform: string | null;
  readonly seriesName: string | null;
  readonly ordinal: number | null;
}

interface WorkAppearanceBundle {
  readonly linked: readonly LinkedWorkSnapshot[];
  readonly unlinkedSameName: readonly { readonly character: Character; readonly workTitle: string }[];
}

function normalizeName(value: string): string {
  return value.replace(/[\s·・()（）【】[\]_-]/gu, '').toLocaleLowerCase();
}

function mergeMetadata(
  targetMetadata: string | null,
  patch: { readonly appearanceNotes?: string; readonly ipCastingFit?: string },
): string {
  let next = targetMetadata ?? '{}';
  if (patch.appearanceNotes !== undefined) {
    next = withCharacterLookNotes(next, patch.appearanceNotes);
  }
  if (patch.ipCastingFit !== undefined) {
    next = withIpCastingFit(next, patch.ipCastingFit);
  }
  return next;
}

export function GeneralWorksInfoTab(): React.ReactElement | null {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const { character, states, state, workProjectId, workReadOnly, readOnly, projectId } = characters;
  const defaultState =
    (character ? states.find((item) => item.id === character.defaultStateId) : undefined) ?? state;

  const [reusingLook, setReusingLook] = useState(false);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [lookFilter, setLookFilter] = useState<'all' | 'custom'>('all');
  const [workScopeFilter, setWorkScopeFilter] = useState<string>('all');
  const [collapsedSeries, setCollapsedSeries] = useState<ReadonlySet<string>>(new Set());

  const appearances = useMemo(
    () => readCharacterIpAppearances(defaultState?.metadata),
    [defaultState?.metadata],
  );
  const appearanceKey = JSON.stringify([
    projectId,
    character?.id ?? '',
    workProjectId,
    appearances.map((a) => `${a.projectId}:${a.characterId}:${a.collectionId}`),
    previewRevision,
    characters.syncVersion,
  ]);

  const { data: bundle, error: bundleError } = useLoaded(async (): Promise<WorkAppearanceBundle> => {
    if (!character) return { linked: [], unlinkedSameName: [] };
    const api = window.hairuiboAPI;
    const inCurrentProject = appearances.filter((item) => item.projectId === workProjectId);
    if (!workProjectId || !api.listWorks || !api.listCharactersByProject) {
      return { linked: [], unlinkedSameName: [] };
    }
    const [workAnswer, charAnswer] = await Promise.all([
      api.listWorks({ projectId: workProjectId }),
      api.listCharactersByProject({ projectId: workProjectId }),
    ]);
    const worksByCollection = new Map<string, WorkDto>(
      workAnswer.records
        .filter((work) => Boolean(work.collectionId))
        .map((work) => [work.collectionId!, work]),
    );
    const activeWorkChars = charactersFrom(charAnswer).filter((item) => !item.archivedAt);
    const workCharMap = new Map(activeWorkChars.map((item) => [item.id, item]));

    const entryMap = new Map<string, CharacterIpAppearance>();
    for (const item of inCurrentProject) {
      entryMap.set(item.characterId, item);
    }

    const detailByCharId = new Map<string, { workCharacter: Character; workStates: readonly CharacterState[] }>();
    const targetNameKey = normalizeName(character.name);
    const idsToInspect = new Set<string>([
      ...entryMap.keys(),
      ...activeWorkChars
        .filter((item) => normalizeName(item.name) === targetNameKey)
        .map((item) => item.id),
    ]);

    await Promise.all(
      [...idsToInspect].map(async (id) => {
        const meta = workCharMap.get(id);
        if (!meta) return;
        try {
          const detail = await api.getCharacterWithStates({ projectId: workProjectId, characterId: id });
          const ws = statesFrom(detail);
          detailByCharId.set(id, { workCharacter: meta, workStates: ws });
          const def = ws.find((s) => s.id === meta.defaultStateId);
          const origin = readCharacterIpOrigin(def?.metadata);
          if (origin?.generalCharacterId === character.id && !entryMap.has(id)) {
            const w = worksByCollection.get(meta.collectionId);
            entryMap.set(id, {
              projectId: workProjectId,
              storyId: w?.storyId ?? null,
              workTitle: w?.title ?? '当前项目作品',
              collectionId: meta.collectionId,
              characterId: meta.id,
              characterName: meta.name,
              linkedAt: origin.importedAt,
            });
          }
        } catch {
          // Leave unreadable entries cleanly degraded.
        }
      }),
    );

    const linked: LinkedWorkSnapshot[] = [...entryMap.values()]
      .map((entry) => {
        const detail = detailByCharId.get(entry.characterId);
        const wc = detail?.workCharacter ?? workCharMap.get(entry.characterId) ?? null;
        const ws = detail?.workStates ?? [];
        const def = wc ? (ws.find((s) => s.id === wc.defaultStateId) ?? null) : null;
        const w = worksByCollection.get(entry.collectionId);
        const packPart = readWorkPackPart(entry.workTitle);
        return {
          entry,
          workCharacter: wc,
          workStates: ws,
          defaultState: def,
          platform: w?.category ?? null,
          seriesName: packPart?.name ?? null,
          ordinal: packPart?.ordinal ?? null,
        };
      })
      .sort((a, b) => {
        if (a.seriesName && b.seriesName && a.seriesName === b.seriesName) {
          return (a.ordinal ?? 9999) - (b.ordinal ?? 9999);
        }
        return a.entry.workTitle.localeCompare(b.entry.workTitle, 'zh-CN', { numeric: true });
      });

    const unlinkedSameName = activeWorkChars
      .filter((item) => !entryMap.has(item.id) && normalizeName(item.name) === targetNameKey)
      .map((item) => ({
        character: item,
        workTitle: worksByCollection.get(item.collectionId)?.title ?? '当前项目作品',
      }))
      .sort((a, b) => a.workTitle.localeCompare(b.workTitle, 'zh-CN', { numeric: true }));

    return { linked, unlinkedSameName };
  }, appearanceKey);

  if (!character) return null;

  const profile = defaultState?.profileFields ?? {};
  const castingFit = readIpCastingFit(defaultState?.metadata);
  const appearanceNotes = characterLookNotes(defaultState?.metadata ?? null) ?? '';
  const otherProjectAppearances = appearances.filter((entry) => entry.projectId !== workProjectId);
  const canLookReuse = Boolean(
    workProjectId &&
    window.hairuiboAPI.listCharacterLookReuseOptions &&
    window.hairuiboAPI.reuseCharacterLook,
  );

  const pushAppearanceToWork = async (target: LinkedWorkSnapshot): Promise<void> => {
    if (!workProjectId || !defaultState || !target.defaultState || workReadOnly) return;
    setSyncingId(target.entry.characterId);
    try {
      const targetProfile: Record<string, string | null> = {
        ...(target.defaultState.profileFields ?? {}),
      };
      for (const key of IP_APPEARANCE_PROFILE_KEYS) {
        const val = profile[key];
        if (val !== undefined) targetProfile[key] = val;
      }
      const patchMeta = appearanceNotes.trim()
        ? withCharacterLookNotes(target.defaultState.metadata ?? null, appearanceNotes.trim())
        : undefined;
      await characters.trackSave(
        window.hairuiboAPI.updateCharacterState({
          projectId: workProjectId,
          stateId: target.defaultState.id,
          ...(defaultState.ageLabel !== null ? { ageLabel: defaultState.ageLabel } : {}),
          ...(defaultState.aliasesOverride !== null
            ? { aliasesOverride: defaultState.aliasesOverride }
            : {}),
          ...(defaultState.baseVoiceReferenceOverride !== null
            ? { baseVoiceReferenceOverride: defaultState.baseVoiceReferenceOverride }
            : {}),
          ...(defaultState.visualMetadata !== null
            ? { visualMetadata: defaultState.visualMetadata }
            : {}),
          profileFields: targetProfile,
          ...(patchMeta ? { metadata: patchMeta } : {}),
        }),
      );
      setPreviewRevision((n) => n + 1);
      toast(`已将母版外貌与声线同步至「${target.entry.workTitle}」`);
    } catch (failure: unknown) {
      toast(describeIpcError(failure));
    } finally {
      setSyncingId(null);
    }
  };

  const pullAppearanceFromWork = async (target: LinkedWorkSnapshot): Promise<void> => {
    if (!defaultState || !target.defaultState || readOnly) return;
    setSyncingId(`pull:${target.entry.characterId}`);
    try {
      const sourceProfile = target.defaultState.profileFields ?? {};
      const nextProfile: Record<string, string | null> = {
        ...(defaultState.profileFields ?? {}),
      };
      for (const key of IP_APPEARANCE_PROFILE_KEYS) {
        const val = sourceProfile[key];
        if (val?.trim()) nextProfile[key] = val.trim();
      }
      const sourceNotes = characterLookNotes(target.defaultState.metadata ?? null)?.trim();
      const nextMeta = mergeMetadata(defaultState.metadata ?? null, {
        ...(sourceNotes ? { appearanceNotes: sourceNotes } : {}),
        ...(castingFit ? { ipCastingFit: castingFit } : {}),
      });
      await characters.trackSave(
        window.hairuiboAPI.updateCharacterState({
          projectId,
          stateId: defaultState.id,
          ...(target.defaultState.ageLabel?.trim()
            ? { ageLabel: target.defaultState.ageLabel.trim() }
            : {}),
          ...(target.defaultState.baseVoiceReferenceOverride?.trim()
            ? { baseVoiceReferenceOverride: target.defaultState.baseVoiceReferenceOverride.trim() }
            : {}),
          ...(target.defaultState.visualMetadata
            ? { visualMetadata: target.defaultState.visualMetadata }
            : {}),
          profileFields: nextProfile,
          metadata: nextMeta,
        }),
      );
      characters.refreshStates();
      toast(`已从「${target.entry.workTitle}」更新母版外貌`);
    } catch (failure: unknown) {
      toast(describeIpcError(failure));
    } finally {
      setSyncingId(null);
    }
  };

  const integrateAll = async (
    items: readonly { readonly character: Character; readonly workTitle: string }[],
  ): Promise<void> => {
    if (!items.length || syncingId !== null) return;
    setSyncingId('collect-all');
    try {
      for (const item of items) {
        await characters.collectFromWork(item.character.id);
      }
      setPreviewRevision((n) => n + 1);
      toast(`已一键整合全部 ${items.length} 部同名角色到当前 IP 母版`);
    } catch (failure: unknown) {
      toast(describeIpcError(failure));
    } finally {
      setSyncingId(null);
    }
  };

  const linkedList = bundle?.linked ?? [];
  const totalWorkCount = linkedList.length + otherProjectAppearances.length;
  const totalLookCount = linkedList.reduce((sum, item) => sum + item.workStates.length, 0);

  const seriesMap = new Map<string, LinkedWorkSnapshot[]>();
  const standaloneWorks: LinkedWorkSnapshot[] = [];
  for (const item of linkedList) {
    if (item.seriesName) {
      const bucket = seriesMap.get(item.seriesName) ?? [];
      bucket.push(item);
      seriesMap.set(item.seriesName, bucket);
    } else {
      standaloneWorks.push(item);
    }
  }
  const seriesGroups = [...seriesMap.entries()].map(([name, parts]) => ({ name, parts }));

  const overviewLooks = linkedList.flatMap((snapshot) => {
    if (workScopeFilter !== 'all') {
      const matchesSeries = snapshot.seriesName && workScopeFilter === `series:${snapshot.seriesName}`;
      const matchesWork = workScopeFilter === `work:${snapshot.entry.characterId}`;
      if (!matchesSeries && !matchesWork) return [];
    }
    return snapshot.workStates
      .filter((st) => (lookFilter === 'custom' ? st.id !== snapshot.workCharacter?.defaultStateId : true))
      .map((st) => ({
        snapshot,
        look: st,
        isDefault: st.id === snapshot.workCharacter?.defaultStateId,
        summary: summarizeWorkLook(st),
      }));
  });

  const toggleSeries = (name: string): void => {
    setCollapsedSeries((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const renderWorkCard = (item: LinkedWorkSnapshot): React.ReactElement => {
    const workDef = item.defaultState;
    const workProfile = workDef?.profileFields ?? {};
    const workBio =
      workDef?.coreBiographyOverride?.trim() ||
      workDef?.backgroundStoryOverride?.trim() ||
      '';
    const workPersonality = workDef?.corePersonalityOverride?.trim() ?? '';
    const workAppearance = summarizeIpAppearance(workDef);
    const origin = readCharacterIpOrigin(workDef?.metadata);
    const roleSummary = [item.workCharacter?.roleLabel, workProfile['identity']]
      .filter(Boolean)
      .join(' · ');

    return (
      <article
        key={`${item.entry.collectionId}:${item.entry.characterId}`}
        className="general-work-card"
        data-od-id="general-work-card"
      >
        <div className="general-work-card-head">
          <div className="general-work-card-title">
            <b>{item.entry.workTitle}</b>
            {item.platform && (
              <span className="tag">{item.platform === 'SHORT_DRAMA' ? '短剧' : '电影'}</span>
            )}
            {origin && (
              <span className="tag">
                {origin.mode === 'skeleton_link' ? '外貌骨架复用' : '完整副本'}
              </span>
            )}
          </div>
          <span className="muted" style={{ fontSize: 12 }}>
            剧中角色：{item.workCharacter?.name ?? item.entry.characterName}
            {roleSummary ? `（${roleSummary}）` : ''}
          </span>
        </div>

        <div className="general-work-card-body">
          {workBio && (
            <p className="general-work-snippet">
              <b>作品简介/背景：</b>
              {workBio}
            </p>
          )}
          {workPersonality && (
            <p className="general-work-snippet">
              <b>剧中性格：</b>
              {workPersonality}
            </p>
          )}
          {workAppearance && (
            <p className="general-work-snippet">
              <b>外貌声线记录：</b>
              {workAppearance}
            </p>
          )}
          {item.workStates.length > 0 && (
            <div className="general-part-looks" data-od-id="general-part-looks">
              <div className="general-part-looks-title">
                <span>分部形象状态（{item.workStates.length}）</span>
              </div>
              <div className="general-part-looks-list">
                {item.workStates.map((st) => {
                  const isDefault = st.id === item.workCharacter?.defaultStateId;
                  const desc = summarizeWorkLook(st);
                  return (
                    <div key={st.id} className="general-part-look-row">
                      <span className={`tag${isDefault ? ' ok' : ''}`}>
                        {isDefault ? '默认状态' : '造型状态'}
                      </span>
                      <b>{st.name}</b>
                      {desc && <span className="muted">{desc}</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="general-work-actions">
          <button
            type="button"
            className="btn btn-primary sm"
            data-od-id={`open-work-appearance-${item.entry.characterId}`}
            onClick={() => characters.openIpAppearance(item.entry)}
          >
            查看 / 完整编辑
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id={`sync-master-to-work-${item.entry.characterId}`}
            disabled={workReadOnly || !item.defaultState || syncingId !== null}
            title={workReadOnly ? '当前项目只读，不能写回作品' : undefined}
            onClick={() => void pushAppearanceToWork(item)}
          >
            {syncingId === item.entry.characterId ? '同步中…' : '同步母版外貌到此部'}
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id={`pull-work-to-master-${item.entry.characterId}`}
            disabled={readOnly || !item.defaultState || syncingId !== null}
            onClick={() => void pullAppearanceFromWork(item)}
          >
            {syncingId === `pull:${item.entry.characterId}` ? '更新中…' : '从该部更新母版外貌'}
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="col general-profile-hub" data-od-id="general-works-info">
      <section className="general-work-section">
        <div className="general-work-section-head">
          <div>
            <h2>参演作品汇总与跨部关联</h2>
            <p className="muted">
              集中核对当前 IP 在各部/分部作品中的角色信息、分部形象状态及跨作品总览状态。
            </p>
          </div>
          <div className="general-work-section-actions">
            <span className="tag">共关联 {totalWorkCount} 部作品</span>
            {seriesGroups.length > 0 && <span className="tag">{seriesGroups.length} 个系列</span>}
            <span className="tag">作品形象状态 {totalLookCount} 项</span>
            {canLookReuse && linkedList.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="general-reuse-look"
                onClick={() => setReusingLook(true)}
              >
                复用各部状态到母版
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={!workProjectId}
              onClick={() => characters.openDialog({ kind: 'collect-from-work' })}
            >
              从作品收录…
            </button>
            <button
              type="button"
              className="btn btn-primary sm"
              disabled={!workProjectId || workReadOnly}
              onClick={() => characters.openDialog({ kind: 'import-character', id: character.id })}
            >
              派演 / 导出到作品…
            </button>
          </div>
        </div>

        {(bundle?.unlinkedSameName.length ?? 0) > 0 && (
          <div className="general-unlinked-banner" data-od-id="general-unlinked-candidates">
            <span>
              发现当前项目中有 {bundle!.unlinkedSameName.length} 部作品存在同名角色尚未关联此母版：
            </span>
            <div className="general-unlinked-list">
              <button
                type="button"
                className="btn btn-primary sm"
                data-od-id="integrate-all-work-chars"
                disabled={syncingId !== null}
                onClick={() => void integrateAll(bundle!.unlinkedSameName)}
              >
                {syncingId === 'collect-all'
                  ? '整合中…'
                  : `一键整合全部（${bundle!.unlinkedSameName.length} 部）`}
              </button>
              {bundle!.unlinkedSameName.slice(0, 6).map((candidate) => (
                <button
                  key={candidate.character.id}
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id={`integrate-work-char-${candidate.character.id}`}
                  disabled={syncingId !== null}
                  onClick={() => {
                    setSyncingId(`collect:${candidate.character.id}`);
                    void characters
                      .collectFromWork(candidate.character.id)
                      .then((name) => {
                        setPreviewRevision((n) => n + 1);
                        toast(`已将《${candidate.workTitle}》中的「${name}」整合到当前母版`);
                      })
                      .catch((failure: unknown) => toast(describeIpcError(failure)))
                      .finally(() => setSyncingId(null));
                  }}
                >
                  整合关联《{candidate.workTitle}》
                </button>
              ))}
              {bundle!.unlinkedSameName.length > 6 && (
                <span className="muted" style={{ fontSize: 12 }}>
                  其余 {bundle!.unlinkedSameName.length - 6} 部可点击「一键整合全部」
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      {linkedList.length > 0 && (
        <section className="general-work-section" data-od-id="general-overview-looks">
          <div className="general-work-section-head">
            <div>
              <h2>总览的形象状态（{overviewLooks.length}）</h2>
              <p className="muted">跨全部参演作品与系列分部聚合展示每一个形象造型。</p>
            </div>
            <div className="general-work-section-actions">
              <div className="seg" role="group" aria-label="筛选状态类型">
                <button
                  type="button"
                  className={lookFilter === 'all' ? 'on' : undefined}
                  onClick={() => setLookFilter('all')}
                >
                  全部状态
                </button>
                <button
                  type="button"
                  className={lookFilter === 'custom' ? 'on' : undefined}
                  onClick={() => setLookFilter('custom')}
                >
                  仅剧情造型
                </button>
              </div>
              {(seriesGroups.length > 0 || linkedList.length > 1) && (
                <select
                  className="input"
                  style={{ width: 'auto', minWidth: 160, height: 30, fontSize: 12.5 }}
                  aria-label="按系列或作品筛选形象状态"
                  value={workScopeFilter}
                  onChange={(e) => setWorkScopeFilter(e.target.value)}
                >
                  <option value="all">全部参演作品</option>
                  {seriesGroups.map((group) => (
                    <option key={group.name} value={`series:${group.name}`}>
                      系列 · {group.name}（{group.parts.length} 部）
                    </option>
                  ))}
                  {standaloneWorks.map((item) => (
                    <option key={item.entry.characterId} value={`work:${item.entry.characterId}`}>
                      作品 · {item.entry.workTitle}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="general-overview-looks-grid">
            {overviewLooks.map(({ snapshot, look, isDefault, summary }) => (
              <div
                key={`${snapshot.entry.characterId}:${look.id}`}
                className="general-overview-look-card"
                data-od-id="general-overview-look-item"
              >
                <div className="general-work-card-head">
                  <div className="general-work-card-title">
                    <span className="tag">{snapshot.entry.workTitle}</span>
                    <span className={`tag${isDefault ? ' ok' : ''}`}>
                      {isDefault ? '默认状态' : '剧情造型'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() => characters.openIpAppearance(snapshot.entry)}
                  >
                    前往编辑
                  </button>
                </div>
                <div className="general-overview-look-name">
                  <b>{look.name}</b>
                  {look.ageLabel && <span className="muted"> · {look.ageLabel}</span>}
                </div>
                {summary && <p className="general-work-snippet">{summary}</p>}
              </div>
            ))}
            {overviewLooks.length === 0 && (
              <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
                当前筛选条件下暂无非默认造型状态。
              </p>
            )}
          </div>
        </section>
      )}

      <section className="general-work-section" data-od-id="general-work-appearances">
        <div className="general-work-section-head">
          <div>
            <h2>参演作品与分部形象状态</h2>
            <p className="muted">按系列分部或单部作品查看详细角色信息、分部状态列表并进入作品页编辑。</p>
          </div>
        </div>

        {bundleError ? (
          <p role="alert" className="pstate bad">
            {bundleError}
          </p>
        ) : linkedList.length === 0 && otherProjectAppearances.length === 0 ? (
          <div className="pending" style={{ padding: '24px 18px' }}>
            <b>暂未关联任何作品</b>
            <span>点击「派演 / 导出到作品…」或「从作品收录…」，即可把该 IP 与多部作品绑定整合。</span>
          </div>
        ) : (
          <div className="general-works-groups">
            {seriesGroups.map((group) => {
              const collapsed = collapsedSeries.has(group.name);
              const groupLooks = group.parts.reduce((acc, part) => acc + part.workStates.length, 0);
              return (
                <div key={group.name} className="general-series-group" data-od-id="general-series-group">
                  <div className="general-series-head">
                    <div className="general-work-card-title">
                      <b>系列 · {group.name}</b>
                      <span className="tag">{group.parts.length} 个分部</span>
                      <span className="tag">共 {groupLooks} 项分部状态</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() => toggleSeries(group.name)}
                    >
                      {collapsed ? '展开全部分部' : '收起分部列表'}
                    </button>
                  </div>
                  {!collapsed && (
                    <div className="general-work-cards">
                      {group.parts.map(renderWorkCard)}
                    </div>
                  )}
                </div>
              );
            })}

            {standaloneWorks.length > 0 && (
              <div className="general-work-cards">
                {standaloneWorks.map(renderWorkCard)}
              </div>
            )}

            {otherProjectAppearances.length > 0 && (
              <div className="general-work-cards">
                {otherProjectAppearances.map((entry) => (
                  <article
                    key={`${entry.projectId}:${entry.characterId}`}
                    className="general-work-card is-external"
                    data-od-id="general-other-project-appearance"
                  >
                    <div className="general-work-card-head">
                      <div className="general-work-card-title">
                        <b>{entry.workTitle}</b>
                        <span className="tag">{entry.projectName || '其他项目'}</span>
                      </div>
                      <span className="muted" style={{ fontSize: 12 }}>
                        剧中角色：{entry.characterName}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {reusingLook && canLookReuse && (
        <CharacterLookReuseDialog
          key={`${projectId}:${character.id}:reuse`}
          characterId={character.id}
          onClose={() => setReusingLook(false)}
        />
      )}
    </div>
  );
}
