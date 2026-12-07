import { useEffect, useMemo, useRef, useState } from 'react';
import type { CharacterPlatform } from '@hairuibo/shared-types';
import { readWorkPackPart } from '../../shared/work-pack';
import { Icon } from '../shell/Icon';
import { useFeedback } from '../shell/FeedbackProvider';
import { WorkCover } from '../work-intro/WorkCover';
import { CreateWorkDialog } from '../writing-desk/CreateWorkDialog';
import { storyFromResponse } from '../writing-desk/legacy-story-shapes';
import { CharacterPackGraphView } from './CharacterPackGraphView';
import { PLATFORM_LABELS, useCharacters } from './CharactersProvider';
import { SaveBadge } from './SaveBadge';
import '../portfolio/portfolio-overview.css';

interface PackWorkSummary {
  readonly synopsis: string;
  readonly genre: string;
  readonly tone: string;
}

const EMPTY_IDS: readonly string[] = [];

function usePackWorkSummaries(
  projectId: string,
  storyIds: readonly string[],
): ReadonlyMap<string, PackWorkSummary> | undefined {
  const [saved, setSaved] = useState<{
    key: string;
    values: Map<string, PackWorkSummary>;
  }>();
  const loadKey = `${projectId}:${storyIds.join(',')}`;
  const idsRef = useRef(storyIds);
  idsRef.current = storyIds;

  useEffect(() => {
    const api = window.hairuiboAPI;
    const targets = idsRef.current;
    if (!projectId || !targets.length || typeof api.getStory !== 'function') return;
    let active = true;
    const queue = targets.values();
    const read = async (): Promise<void> => {
      for (const storyId of queue) {
        try {
          const story = storyFromResponse(await api.getStory({ projectId, storyId }));
          if (!active) return;
          setSaved((old) => ({
            key: loadKey,
            values: new Map(old?.key === loadKey ? old.values : []).set(storyId, {
              synopsis: story.synopsis?.trim() || story.logline?.trim() || '',
              genre: story.genre?.trim() || '',
              tone: story.tone?.trim() || '',
            }),
          }));
        } catch {
          if (!active) return;
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, targets.length) }, read));
    return () => {
      active = false;
    };
  }, [projectId, loadKey]);

  return saved?.key === loadKey ? saved.values : undefined;
}

export function CharacterPackWall({
  packName,
  platform,
}: {
  readonly packName: string;
  readonly platform: CharacterPlatform;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const { workProjectId, workReadOnly } = characters;
  const [subView, setSubView] = useState<'cards' | 'graph'>('cards');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);

  const members = useMemo(() => {
    const collections = characters.collectionsOf(platform);
    const unbound = characters.unboundWorksOf(platform);
    const list: {
      readonly key: string;
      readonly collectionId: string | null;
      readonly storyId: string | null;
      readonly ordinal: number;
      readonly subtitle: string;
      readonly rawTitle: string;
    }[] = [];

    for (const col of collections) {
      const boundWork = characters.workOf(col.id);
      const rawTitle = boundWork?.title ?? col.name;
      const part = readWorkPackPart(rawTitle);
      if (part?.name !== packName) continue;
      list.push({
        key: `col:${col.id}`,
        collectionId: col.id,
        storyId: boundWork?.storyId ?? null,
        ordinal: part.ordinal,
        subtitle: part.subtitle,
        rawTitle,
      });
    }

    for (const work of unbound) {
      const part = readWorkPackPart(work.title);
      if (part?.name !== packName) continue;
      list.push({
        key: `work:${work.storyId}`,
        collectionId: null,
        storyId: work.storyId,
        ordinal: part.ordinal,
        subtitle: part.subtitle,
        rawTitle: work.title,
      });
    }

    return list.sort(
      (a, b) =>
        a.ordinal - b.ordinal || a.rawTitle.localeCompare(b.rawTitle, 'zh-CN', { numeric: true }),
    );
  }, [characters, platform, packName]);

  const storyIds = useMemo(() => {
    const ids = members.map((m) => m.storyId).filter((id): id is string => id !== null);
    return ids.length > 0 ? ids : EMPTY_IDS;
  }, [members]);

  const summaries = usePackWorkSummaries(workProjectId, storyIds);

  if (subView === 'graph') {
    return (
      <CharacterPackGraphView
        packName={packName}
        platform={platform}
        onSwitchToCards={() => setSubView('cards')}
      />
    );
  }

  const query = search.trim().toLocaleLowerCase();
  const visible = members.filter((member) => {
    if (!query) return true;
    const summary = member.storyId ? summaries?.get(member.storyId) : undefined;
    const chars = member.collectionId ? characters.workCharactersOf(member.collectionId) : [];
    return [
      packName,
      member.rawTitle,
      member.subtitle,
      member.ordinal,
      member.ordinal.toString().padStart(2, '0'),
      summary?.synopsis,
      summary?.genre,
      summary?.tone,
      ...chars.map((c) => c.name),
    ].some((value) =>
      String(value ?? '')
        .toLocaleLowerCase()
        .includes(query),
    );
  });

  const totalCharacters = members.reduce(
    (sum, m) => sum + (m.collectionId ? characters.workCharactersOf(m.collectionId).length : 0),
    0,
  );
  const nextOrdinal = (members.at(-1)?.ordinal ?? 0) + 1;
  const activePack = { name: packName, nextOrdinal, category: platform };

  const addWorkBtn = (
    <button
      type="button"
      className="pf-wall-add-btn"
      data-od-id="char-pack-add-work"
      disabled={workReadOnly}
      aria-label={`向「${packName}」添加第 ${nextOrdinal} 部`}
      title={
        workReadOnly
          ? '当前项目以只读方式打开，无法修改角色库。'
          : `向「${packName}」添加第 ${nextOrdinal} 部`
      }
      onClick={() => setAdding(true)}
    >
      <Icon name="plus" size={16} />
    </button>
  );

  return (
    <div className="u3-body pf-series-wall char-pack-wall" data-od-id="char-pack-wall">
      <header className="pf-wall-header">
        <div>
          <h1>{packName}</h1>
          <span className="tag">共 {members.length} 部</span>
          <span className="tag">{PLATFORM_LABELS[platform]}</span>
          <span className="tag">{totalCharacters} 位角色</span>
        </div>

        <label className="pf-wall-search">
          <input
            type="search"
            aria-label="搜索系列影片"
            placeholder="搜索部次、标题、角色或简介"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>

        <div className="seg" role="tablist" aria-label="合集视图切换">
          <button
            type="button"
            role="tab"
            className="on"
            aria-selected={true}
            data-od-id="char-pack-view-cards"
            onClick={() => setSubView('cards')}
          >
            影片卡片
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={false}
            data-od-id="char-pack-view-graph"
            onClick={() => setSubView('graph')}
          >
            系列关系图
          </button>
        </div>

        {addWorkBtn}
        <SaveBadge status={characters.saveStatus} />
      </header>

      {visible.length > 0 ? (
        <div className="pf-wall-grid">
          {visible.map((member) => {
            const cardTitle = `第${String(member.ordinal).padStart(2, '0')}部${member.subtitle ? `·${member.subtitle}` : ''}`;
            const partChars = member.collectionId
              ? characters.workCharactersOf(member.collectionId)
              : [];
            const summary = member.storyId ? summaries?.get(member.storyId) : undefined;
            const charNamesPreview = partChars
              .slice(0, 4)
              .map((c) => c.name)
              .join('、');

            const handleOpen = (): void => {
              if (member.collectionId) {
                characters.selectCollection(member.collectionId, packName);
                return;
              }
              if (!member.storyId || workReadOnly) return;
              void characters
                .bindWork(member.storyId)
                .then((newColId) => {
                  toast(`已为《${cardTitle}》创建角色合集`);
                  if (newColId) characters.selectCollection(newColId, packName);
                })
                .catch((err: unknown) =>
                  toast(err instanceof Error ? err.message : '创建合集失败，请重试。'),
                );
            };

            return (
              <article
                key={member.key}
                className="pf-wall-card"
                data-od-id={`char-pack-work-${member.collectionId ?? member.storyId ?? member.ordinal}`}
              >
                <button
                  type="button"
                  className="pf-wall-card-open"
                  aria-label={cardTitle}
                  onClick={handleOpen}
                >
                  <span className="pf-wall-art">
                    <WorkCover
                      title={cardTitle}
                      storyId={member.storyId}
                      tintId={member.collectionId ?? member.storyId ?? member.rawTitle}
                      projectId={workProjectId}
                    />
                    <span className="pf-wall-part">
                      第 {String(member.ordinal).padStart(2, '0')} 部
                    </span>
                  </span>

                  <span className="pf-wall-overlay">
                    <strong className="pf-wall-title">{cardTitle}</strong>
                    <span className="pf-wall-meta">
                      {summary?.genre && <span className="pf-wall-meta-pill">{summary.genre}</span>}
                      {summary?.tone && <span className="pf-wall-meta-pill">{summary.tone}</span>}
                      <span className="pf-wall-meta-pill">
                        {member.collectionId ? `${partChars.length} 位角色` : '待建角色合集'}
                      </span>
                    </span>
                    <span className="pf-wall-synopsis">
                      {summary?.synopsis ||
                        (charNamesPreview
                          ? `主要角色：${charNamesPreview}`
                          : '点击进入管理本片角色')}
                    </span>
                  </span>
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="pending">
          <b>{members.length ? '没有符合条件的影片' : '合集内还没有影片'}</b>
          {!members.length && addWorkBtn}
        </div>
      )}

      {adding && (
        <CreateWorkDialog
          key={`pack:${packName}:${nextOrdinal}`}
          projectId={workProjectId}
          defaultCategory={platform}
          activePack={activePack}
          titlePlaceholder={`例如：${packName}：第${String(nextOrdinal).padStart(2, '0')}部·副标题`}
          createWork={async (title) => characters.createWorkForPlatform(title, platform)}
          onSelectWork={(storyId) => {
            const createdCol = characters
              .collectionsOf(platform)
              .find((c) => characters.workOf(c.id)?.storyId === storyId);
            if (createdCol) {
              characters.selectCollection(createdCol.id, packName);
            }
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}
