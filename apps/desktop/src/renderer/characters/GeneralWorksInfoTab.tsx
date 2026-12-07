import { useEffect, useMemo, useState } from 'react';
import {
  characterLookNotes,
  readCharacterIpAppearances,
  readCharacterIpOrigin,
  withCharacterLookNotes,
  type Character,
  type CharacterIpAppearance,
  type CharacterState,
} from '@hairuibo/shared-types';
import {
  GENERAL_LIBRARY_PROJECT_ID,
  type CharacterIpCrossProjectAppearanceItem,
  type WorkDto,
} from '@hairuibo/ipc-contracts';
import { readWorkPackPart } from '../../shared/work-pack';
import { Dialog } from '../shell/Dialog';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { useWorkPackNavigation } from '../work-intro/work-pack-navigation';
import { WorkCover } from '../work-intro/WorkCover';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { AssetMedia } from './AssetMedia';
import {
  AppearanceSyncDiffDialog,
  CopyLookAcrossWorksDialog,
  MergeCandidatesDialog,
  QuickEditWorkDialog,
  type LinkedWorkCardSnapshot,
} from './GeneralWorksDialogs';
import { StateLookThumb } from './StateLookThumb';
import { charactersFrom, statesFrom } from './character-shapes';
import { useCharacters } from './CharactersProvider';
import {
  IP_INNATE_PHYSIQUE_KEYS,
  IP_OPTIONAL_STYLING_KEYS,
  readIpCastingFit,
  withIpCastingFit,
} from './general-profile-meta';
import {
  buildBoundWorkStateGroups,
  findGroupForState,
  type BoundWorkStateGroup,
  type BoundWorkStateMember,
} from './general-work-state-groups';
import { useStateAssets } from './use-state-assets';
import '../portfolio/portfolio-overview.css';

type LinkedWorkSnapshot = LinkedWorkCardSnapshot;

interface WorkAppearanceBundle {
  readonly linked: readonly LinkedWorkSnapshot[];
  readonly unlinkedSameName: readonly {
    readonly character: Character;
    readonly workTitle: string;
  }[];
  readonly externalLive: readonly CharacterIpCrossProjectAppearanceItem[];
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

function StateTurnaroundLightbox({
  workProjectId,
  group,
  focusMember,
  onClose,
}: {
  readonly workProjectId: string;
  readonly group: BoundWorkStateGroup;
  readonly focusMember: BoundWorkStateMember;
  readonly onClose: () => void;
}): React.ReactElement {
  const { trackSave } = useCharacters();
  const assets = useStateAssets(workProjectId, focusMember.look.id, trackSave);
  const sheet = assets.bySlot('TURNAROUND');
  return (
    <Dialog
      title={`${focusMember.look.name} · 四视图`}
      boxClass="character-asset-viewer"
      dataOdId="general-state-lightbox"
      dismissible
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          关闭
        </button>
      }
    >
      <div className="general-face-lightbox">
        {sheet ? (
          <AssetMedia
            projectId={workProjectId}
            asset={sheet}
            label={`${focusMember.look.name} · 四视图`}
            controls
          />
        ) : (
          <div className="pending" style={{ width: '100%', padding: '32px 18px' }}>
            <b>暂无四视图</b>
            <span>
              {group.members.length > 1
                ? `该状态已绑定《${group.members
                    .map((m) => m.snapshot.entry.workTitle)
                    .slice(0, 3)
                    .join('》《')}》等 ${group.members.length} 部作品，暂未上传四视图。`
                : `《${focusMember.snapshot.entry.workTitle}》该状态暂未上传四视图。`}
            </span>
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function GeneralWorksInfoTab(): React.ReactElement | null {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const { character, states, state, workProjectId, workReadOnly, readOnly, projectId } = characters;
  const defaultState =
    (character ? states.find((item) => item.id === character.defaultStateId) : undefined) ?? state;

  const [viewMode, setViewMode] = useState<'by-work' | 'all-states'>('by-work');
  const [activePackName, setActivePackName] = useState<string | null>(null);
  const [selectedWorkCharId, setSelectedWorkCharId] = useState<string | null>(null);
  const [previewStateTarget, setPreviewStateTarget] = useState<{
    readonly group: BoundWorkStateGroup;
    readonly focusMember: BoundWorkStateMember;
  } | null>(null);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [showMergeDialog, setShowMergeDialog] = useState(false);
  const [quickEditTarget, setQuickEditTarget] = useState<LinkedWorkSnapshot | null>(null);
  const [copyLookTarget, setCopyLookTarget] = useState<{
    readonly snapshot: LinkedWorkSnapshot;
    readonly look: CharacterState;
  } | null>(null);
  const [syncDiffTarget, setSyncDiffTarget] = useState<{
    readonly direction: 'master_to_work' | 'work_to_master';
    readonly snapshot: LinkedWorkSnapshot;
  } | null>(null);

  useEffect(() => {
    setActivePackName(null);
    setSelectedWorkCharId(null);
    setPreviewStateTarget(null);
  }, [character?.id]);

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

  const { data: bundle, error: bundleError } = useLoaded(
    async (): Promise<WorkAppearanceBundle> => {
      if (!character) return { linked: [], unlinkedSameName: [], externalLive: [] };
      const api = window.hairuiboAPI;
      const crossProjectPromise = api.listCharacterIpCrossProjectAppearances
        ? api
            .listCharacterIpCrossProjectAppearances({
              projectId: GENERAL_LIBRARY_PROJECT_ID,
              generalCharacterId: character.id,
            })
            .then((res) => res.appearances.filter((item) => !item.isCurrentProject))
            .catch(() => [] as CharacterIpCrossProjectAppearanceItem[])
        : Promise.resolve([] as CharacterIpCrossProjectAppearanceItem[]);
      const inCurrentProject = appearances.filter((item) => item.projectId === workProjectId);
      if (!workProjectId) {
        return { linked: [], unlinkedSameName: [], externalLive: await crossProjectPromise };
      }
      const [workAnswer, charAnswer, externalLive] = await Promise.all([
        api.listWorks({ projectId: workProjectId }),
        api.listCharactersByProject({ projectId: workProjectId }),
        crossProjectPromise,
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

      const detailByCharId = new Map<
        string,
        { workCharacter: Character; workStates: readonly CharacterState[] }
      >();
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
            const detail = await api.getCharacterWithStates({
              projectId: workProjectId,
              characterId: id,
            });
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
            entry: w?.storyId && !entry.storyId ? { ...entry, storyId: w.storyId } : entry,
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

      return { linked, unlinkedSameName, externalLive };
    },
    appearanceKey,
  );

  const linkedList = bundle?.linked ?? [];
  const boundGroups = useMemo(() => buildBoundWorkStateGroups(linkedList), [linkedList]);
  const packs = useWorkPackNavigation(
    `${projectId}:${character?.id ?? ''}`,
    linkedList,
    (item) => item.entry.workTitle,
    { name: activePackName, setName: setActivePackName },
  );

  if (!character) return null;

  const castingFit = readIpCastingFit(defaultState?.metadata);
  const externalLive = bundle?.externalLive ?? [];
  const otherProjectAppearances: readonly CharacterIpCrossProjectAppearanceItem[] =
    externalLive.length > 0
      ? externalLive
      : appearances
          .filter((entry) => entry.projectId !== workProjectId)
          .map((entry) => ({
            projectId: entry.projectId,
            projectName: entry.projectName || '其他项目',
            projectPath: '',
            workTitle: entry.workTitle,
            collectionId: entry.collectionId,
            characterId: entry.characterId,
            characterName: entry.characterName,
            roleLabel: null,
            stateCount: 0,
            statesSummary: [],
            isCurrentProject: false,
          }));

  const executeAppearanceSync = async (
    direction: 'master_to_work' | 'work_to_master',
    target: LinkedWorkSnapshot,
    opts: {
      readonly generalStateId: string;
      readonly includeStyling: boolean;
      readonly includeAssets: boolean;
    },
  ): Promise<void> => {
    if (!defaultState || !target.defaultState) return;
    if (direction === 'master_to_work' && (!workProjectId || workReadOnly)) return;
    if (direction === 'work_to_master' && readOnly) return;

    const syncTag =
      direction === 'master_to_work'
        ? target.entry.characterId
        : `pull:${target.entry.characterId}`;
    setSyncingId(syncTag);
    try {
      const syncIpc = window.hairuiboAPI.syncCharacterIpAppearance;
      if (syncIpc && workProjectId) {
        const res = await characters.trackSave(
          syncIpc({
            projectId: workProjectId,
            generalCharacterId: character.id,
            generalStateId: opts.generalStateId,
            workCharacterId: target.entry.characterId,
            direction,
            includeStyling: opts.includeStyling,
            includeAssets: opts.includeAssets,
          }),
        );
        setPreviewRevision((n) => n + 1);
        characters.refreshStates();
        toast(
          direction === 'master_to_work'
            ? `已同步骨相到《${target.entry.workTitle}》（更新 ${res.updatedFields.length} 项、同步 ${res.copiedAssetCount} 份资产）`
            : `已从《${target.entry.workTitle}》更新母版（更新 ${res.updatedFields.length} 项、同步 ${res.copiedAssetCount} 份资产）`,
        );
        return;
      }

      const sourceState =
        direction === 'master_to_work'
          ? (states.find((s) => s.id === opts.generalStateId) ?? defaultState)
          : target.defaultState;
      const destState =
        direction === 'master_to_work'
          ? target.defaultState
          : (states.find((s) => s.id === opts.generalStateId) ?? defaultState);
      const destProjectId = direction === 'master_to_work' ? workProjectId : projectId;
      const keys: readonly string[] = opts.includeStyling
        ? [...IP_INNATE_PHYSIQUE_KEYS, ...IP_OPTIONAL_STYLING_KEYS]
        : [...IP_INNATE_PHYSIQUE_KEYS];
      const sourceProfile = sourceState.profileFields ?? {};
      const nextProfile: Record<string, string | null> = { ...(destState.profileFields ?? {}) };
      for (const key of keys) {
        const val = sourceProfile[key];
        if (val?.trim()) nextProfile[key] = val.trim();
      }
      const sourceNotes = opts.includeStyling
        ? characterLookNotes(sourceState.metadata ?? null)?.trim()
        : undefined;
      const nextMeta = mergeMetadata(destState.metadata ?? null, {
        ...(sourceNotes ? { appearanceNotes: sourceNotes } : {}),
        ...(direction === 'work_to_master' && castingFit ? { ipCastingFit: castingFit } : {}),
      });
      await characters.trackSave(
        window.hairuiboAPI.updateCharacterState({
          projectId: destProjectId,
          stateId: destState.id,
          ...(sourceState.ageLabel?.trim() ? { ageLabel: sourceState.ageLabel.trim() } : {}),
          ...(sourceState.baseVoiceReferenceOverride?.trim()
            ? { baseVoiceReferenceOverride: sourceState.baseVoiceReferenceOverride.trim() }
            : {}),
          ...(sourceState.visualMetadata ? { visualMetadata: sourceState.visualMetadata } : {}),
          profileFields: nextProfile,
          metadata: nextMeta,
        }),
      );
      setPreviewRevision((n) => n + 1);
      characters.refreshStates();
      toast(
        direction === 'master_to_work'
          ? `已同步骨相到《${target.entry.workTitle}》`
          : `已从《${target.entry.workTitle}》更新母版`,
      );
    } catch (failure: unknown) {
      toast(describeIpcError(failure));
    } finally {
      setSyncingId(null);
    }
  };

  const integrateSelected = async (characterIds: readonly string[]): Promise<void> => {
    if (!characterIds.length || syncingId !== null) return;
    setSyncingId('collect-all');
    try {
      for (const charId of characterIds) {
        await characters.collectFromWork(charId);
      }
      setPreviewRevision((n) => n + 1);
      toast(`已整合所选 ${characterIds.length} 部同名角色`);
    } catch (failure: unknown) {
      toast(describeIpcError(failure));
    } finally {
      setSyncingId(null);
    }
  };

  const selectedWork =
    selectedWorkCharId !== null
      ? (linkedList.find((item) => item.entry.characterId === selectedWorkCharId) ?? null)
      : null;

  const renderStateCard = ({
    group,
    focusMember,
    showWorkBadge,
  }: {
    readonly group: BoundWorkStateGroup;
    readonly focusMember: BoundWorkStateMember;
    readonly showWorkBadge: boolean;
  }): React.ReactElement => {
    const { snapshot, look, isDefault, summary } = focusMember;
    const workSummaryLabel =
      showWorkBadge && group.members.length > 1
        ? `${snapshot.entry.workTitle} 等 ${group.members.length} 部作品`
        : snapshot.entry.workTitle;
    return (
      <article
        key={showWorkBadge ? group.groupKey : `${snapshot.entry.characterId}:${look.id}`}
        className="general-state-card"
        data-od-id="general-overview-look-item"
      >
        <button
          type="button"
          className="general-state-card-open"
          aria-label={`查看「${look.name}」四视图大图`}
          onClick={() => setPreviewStateTarget({ group, focusMember })}
        >
          <span className="general-state-art">
            <StateLookThumb
              projectId={workProjectId}
              stateId={look.id}
              roles={['TURNAROUND']}
              emptyLabel="暂无四视图"
              className="general-state-thumb"
            />
            {group.members.length > 1 ? (
              <span className="pf-wall-part" data-od-id="state-bound-badge">
                {showWorkBadge
                  ? `已绑定 ${group.members.length} 部`
                  : `同组 ${group.members.length} 部`}
              </span>
            ) : (
              isDefault && <span className="pf-wall-part">默认</span>
            )}
          </span>
        </button>
        <div className="general-state-overlay">
          <div className="general-state-overlay-head">
            <strong className="pf-wall-title" title={look.name}>
              {look.name}
            </strong>
            {linkedList.length > 1 && Boolean(window.hairuiboAPI.copyCharacterLookAcrossWorks) && (
              <button
                type="button"
                className="btn btn-primary sm general-state-reuse-btn"
                disabled={workReadOnly}
                data-od-id={`copy-look-across-works-${look.id}`}
                onClick={(event) => {
                  event.stopPropagation();
                  setCopyLookTarget({ snapshot, look });
                }}
              >
                复用
              </button>
            )}
          </div>
          <span className="pf-wall-meta">
            {isDefault && <span className="pf-wall-meta-pill">默认</span>}
            {group.members.length > 1 && (
              <span className="pf-wall-meta-pill">
                {showWorkBadge
                  ? `已绑定 ${group.members.length} 部`
                  : `同组 ${group.members.length} 部`}
              </span>
            )}
            {showWorkBadge && <span className="pf-wall-progress">{workSummaryLabel}</span>}
          </span>
          <span className="pf-wall-synopsis">{summary || '点击查看四视图大图'}</span>
        </div>
      </article>
    );
  };

  return (
    <div className="col general-profile-hub" data-od-id="general-works-info">
      <div className="general-works-toolbar">
        <div className="seg" role="tablist" aria-label="作品信息显示方式">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'by-work'}
            className={viewMode === 'by-work' ? 'on' : undefined}
            data-od-id="works-view-by-work"
            onClick={() => {
              setViewMode('by-work');
              setPreviewStateTarget(null);
            }}
          >
            按作品合集
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'all-states'}
            className={viewMode === 'all-states' ? 'on' : undefined}
            data-od-id="works-view-all-states"
            onClick={() => {
              setViewMode('all-states');
              setSelectedWorkCharId(null);
              setActivePackName(null);
              setPreviewStateTarget(null);
            }}
          >
            全部状态（{boundGroups.length}）
          </button>
        </div>
        <div className="general-work-section-actions">
          {(bundle?.unlinkedSameName.length ?? 0) > 0 && (
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="integrate-all-work-chars"
              disabled={syncingId !== null}
              onClick={() => setShowMergeDialog(true)}
            >
              {syncingId === 'collect-all'
                ? '整合中…'
                : `整合同名（${bundle!.unlinkedSameName.length}）`}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary sm"
            disabled={!workProjectId || workReadOnly}
            onClick={() => characters.openDialog({ kind: 'import-character', id: character.id })}
          >
            派演到作品
          </button>
        </div>
      </div>

      {bundleError ? (
        <p role="alert" className="pstate bad">
          {bundleError}
        </p>
      ) : linkedList.length === 0 && otherProjectAppearances.length === 0 ? (
        <div className="pending" style={{ padding: '28px 18px' }}>
          <b>暂无参演作品</b>
          <span>点击右上角「派演到作品」，即可将这个角色放入作品合集。</span>
        </div>
      ) : viewMode === 'all-states' ? (
        <section className="general-all-states-wall" data-od-id="general-all-states-wall">
          <div className="general-state-grid" data-od-id="general-overview-looks">
            {boundGroups.map((group) =>
              renderStateCard({ group, focusMember: group.primary, showWorkBadge: true }),
            )}
          </div>
          {boundGroups.length === 0 && (
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
              当前项目暂无作品状态。
            </p>
          )}
        </section>
      ) : selectedWork ? (
        <section className="general-work-detail" data-od-id="general-work-detail">
          <div className="general-work-detail-head">
            <div className="general-work-detail-left">
              <button
                type="button"
                className="general-back-chevron"
                data-od-id="works-back-to-grid"
                aria-label="返回作品合集"
                title="返回作品合集"
                onClick={() => setSelectedWorkCharId(null)}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="15 4 7 12 15 20" />
                </svg>
              </button>
              <div className="general-work-detail-title">
                <b>{selectedWork.entry.workTitle}</b>
                <span className="muted" style={{ fontSize: 12 }}>
                  {selectedWork.workCharacter?.name ?? selectedWork.entry.characterName}
                  {selectedWork.workCharacter?.roleLabel
                    ? ` · ${selectedWork.workCharacter.roleLabel}`
                    : ''}
                  {` · ${selectedWork.workStates.length} 个状态`}
                </span>
              </div>
            </div>
            <div className="general-work-section-actions">
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id={`quick-edit-work-${selectedWork.entry.characterId}`}
                disabled={workReadOnly || !selectedWork.workCharacter || !selectedWork.defaultState}
                onClick={() => setQuickEditTarget(selectedWork)}
              >
                快速改设定
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id={`sync-master-to-work-${selectedWork.entry.characterId}`}
                disabled={workReadOnly || !selectedWork.defaultState || syncingId !== null}
                onClick={() =>
                  setSyncDiffTarget({ direction: 'master_to_work', snapshot: selectedWork })
                }
              >
                同步骨相
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id={`pull-work-to-master-${selectedWork.entry.characterId}`}
                disabled={readOnly || !selectedWork.defaultState || syncingId !== null}
                onClick={() =>
                  setSyncDiffTarget({ direction: 'work_to_master', snapshot: selectedWork })
                }
              >
                更新母版
              </button>
              <button
                type="button"
                className="btn btn-primary sm"
                data-od-id={`open-work-appearance-${selectedWork.entry.characterId}`}
                onClick={() => characters.openIpAppearance(selectedWork.entry)}
              >
                进入作品页
              </button>
            </div>
          </div>

          <div className="general-state-grid" data-od-id="general-part-looks">
            {selectedWork.workStates.map((look) => {
              const group = findGroupForState(boundGroups, look.id);
              const member = group?.members.find((m) => m.look.id === look.id);
              if (!group || !member) return null;
              return renderStateCard({ group, focusMember: member, showWorkBadge: false });
            })}
          </div>
        </section>
      ) : (
        <section className="general-work-appearances" data-od-id="general-work-appearances">
          {packs.pack && (
            <div className="general-work-pack-head">
              <button
                type="button"
                className="general-back-chevron"
                data-od-id="works-back-to-packs"
                aria-label="返回全部作品合集"
                title="返回全部作品合集"
                onClick={() => packs.close()}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="15 4 7 12 15 20" />
                </svg>
              </button>
              <b>{packs.pack.name}</b>
              <span className="tag">共 {packs.pack.members.length} 部</span>
            </div>
          )}

          <div className="pf-wall-grid">
            {packs.rows.map((row) => {
              const packed = row.kind === 'pack';
              const lead = packed ? row.members[0]!.item : row.item;
              const coverStoryId = lead.entry.storyId ?? null;
              const part =
                !packed && packs.pack ? readWorkPackPart(row.item.entry.workTitle) : null;
              const title = packed
                ? row.name
                : part
                  ? `第${String(part.ordinal).padStart(2, '0')}部${part.subtitle ? `·${part.subtitle}` : ''}`
                  : row.label;
              const platformLabel =
                lead.platform === 'SHORT_DRAMA'
                  ? '短剧'
                  : lead.platform === 'MOVIE'
                    ? '电影'
                    : '作品';
              const totalStates = packed
                ? row.members.reduce((sum, m) => sum + m.item.workStates.length, 0)
                : row.item.workStates.length;
              const openCard = (): void => {
                if (packed) {
                  packs.open(row.name);
                } else {
                  setSelectedWorkCharId(row.item.entry.characterId);
                }
              };
              return (
                <article
                  key={packed ? `pack:${row.name}` : row.item.entry.characterId}
                  className="pf-wall-card"
                  data-pack={packed || undefined}
                  data-od-id={packed ? 'general-work-pack' : 'general-work-card'}
                >
                  <button
                    className="pf-wall-card-open"
                    type="button"
                    aria-label={title}
                    onClick={openCard}
                  >
                    <span className="pf-wall-art">
                      <WorkCover title={title} storyId={coverStoryId} projectId={workProjectId} />
                      {packed ? (
                        <span className="pf-wall-part">共 {row.members.length} 部</span>
                      ) : (
                        part && (
                          <span className="pf-wall-part">
                            第 {String(part.ordinal).padStart(2, '0')} 部
                          </span>
                        )
                      )}
                    </span>
                    <span className="pf-wall-overlay">
                      <strong className="pf-wall-title">{title}</strong>
                      <span className="pf-wall-meta">
                        <span className="pf-wall-meta-pill">{platformLabel}</span>
                        {packed ? (
                          <>
                            <span className="pf-wall-meta-pill">共 {row.members.length} 部</span>
                            <span className="pf-wall-progress">共 {totalStates} 个状态</span>
                          </>
                        ) : (
                          <>
                            {row.item.workCharacter?.roleLabel && (
                              <span className="pf-wall-meta-pill">
                                {row.item.workCharacter.roleLabel}
                              </span>
                            )}
                            <span className="pf-wall-progress">
                              {row.item.workStates.length} 个状态
                            </span>
                          </>
                        )}
                      </span>
                      <span className="pf-wall-synopsis">
                        {packed
                          ? '点击查看系列参演作品'
                          : row.item.workStates
                              .map((s) => s.name)
                              .slice(0, 4)
                              .join(' · ') || '点击查看作品内状态'}
                      </span>
                    </span>
                  </button>
                </article>
              );
            })}

            {!packs.pack &&
              otherProjectAppearances.map((entry) => (
                <article
                  key={`${entry.projectId}:${entry.characterId}`}
                  className="pf-wall-card general-pf-card-external"
                  data-od-id="general-other-project-appearance"
                >
                  <div className="pf-wall-card-open">
                    <span className="pf-wall-art">
                      <WorkCover title={entry.workTitle} storyId={null} projectId="" />
                      <span className="pf-wall-part">{entry.projectName || '其他项目'}</span>
                    </span>
                    <span className="pf-wall-overlay">
                      <strong className="pf-wall-title">{entry.workTitle}</strong>
                      <span className="pf-wall-meta">
                        <span className="pf-wall-meta-pill">{entry.projectName || '其他项目'}</span>
                        {entry.stateCount > 0 && (
                          <span className="pf-wall-progress">{entry.stateCount} 个状态</span>
                        )}
                      </span>
                    </span>
                  </div>
                </article>
              ))}
          </div>
        </section>
      )}

      {previewStateTarget && workProjectId && (
        <StateTurnaroundLightbox
          workProjectId={workProjectId}
          group={previewStateTarget.group}
          focusMember={previewStateTarget.focusMember}
          onClose={() => setPreviewStateTarget(null)}
        />
      )}

      {showMergeDialog && (bundle?.unlinkedSameName.length ?? 0) > 0 && (
        <MergeCandidatesDialog
          candidates={bundle!.unlinkedSameName}
          onConfirm={integrateSelected}
          onClose={() => setShowMergeDialog(false)}
        />
      )}

      {quickEditTarget && workProjectId && (
        <QuickEditWorkDialog
          workProjectId={workProjectId}
          snapshot={quickEditTarget}
          onSaved={() => setPreviewRevision((n) => n + 1)}
          onClose={() => setQuickEditTarget(null)}
        />
      )}

      {copyLookTarget && workProjectId && (
        <CopyLookAcrossWorksDialog
          workProjectId={workProjectId}
          sourceSnapshot={copyLookTarget.snapshot}
          sourceLook={copyLookTarget.look}
          siblingSnapshots={linkedList}
          onCopied={() => setPreviewRevision((n) => n + 1)}
          onClose={() => setCopyLookTarget(null)}
        />
      )}

      {syncDiffTarget && defaultState && (
        <AppearanceSyncDiffDialog
          direction={syncDiffTarget.direction}
          masterCharacter={character}
          masterStates={states}
          defaultStageId={
            readCharacterIpOrigin(syncDiffTarget.snapshot.defaultState?.metadata)
              ?.sourceGeneralStateId ?? defaultState.id
          }
          targetSnapshot={syncDiffTarget.snapshot}
          onConfirm={(opts) =>
            executeAppearanceSync(syncDiffTarget.direction, syncDiffTarget.snapshot, opts)
          }
          onClose={() => setSyncDiffTarget(null)}
        />
      )}
    </div>
  );
}
