import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { WorkCategoryDto, WorkDto } from '@hairuibo/ipc-contracts';
import { readWorkPackPart } from '../../shared/work-pack';
import { Icon } from '../shell/Icon';
import type { ModuleSlotProps } from '../shell/shell-types';
import { useWorkPackNavigation } from '../work-intro/work-pack-navigation';
import { WorkCover } from '../work-intro/WorkCover';
import { CreateWorkDialog } from '../writing-desk/CreateWorkDialog';
import { storyFromResponse } from '../writing-desk/legacy-story-shapes';
import { usePortfolio } from './PortfolioProvider';
import { portfolioDisabled } from './portfolio-view-props';
const filters = [
  ['all', '全部'], ['started', '已开工'], ['pending', '待开始'],
] as const;
const emptyStoryIds: readonly string[] = [];
interface WorkWallSummary {
  readonly synopsis: string;
  readonly genre: string;
  readonly tone: string;
}
function useWorkSummaries(projectId: string, storyIds: readonly string[]) {
  const [saved, setSaved] = useState<{ projectId: string; values: Map<string, WorkWallSummary> }>();
  useEffect(() => {
    const api = window.hairuiboAPI;
    if (!projectId || !storyIds.length || !api.getStory) return;
    let active = true;
    const ids = storyIds.values();
    const read = async () => {
      for (const storyId of ids) {
        try {
          const story = storyFromResponse(await api.getStory({ projectId, storyId }));
          if (!active) return;
          setSaved((old) => ({
            projectId,
            values: new Map(old?.projectId === projectId ? old.values : []).set(storyId, {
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
    void Promise.all(Array.from({ length: Math.min(4, storyIds.length) }, read));
    return () => {
      active = false;
    };
  }, [projectId, storyIds]);
  return saved?.projectId === projectId ? saved?.values : undefined;
}
export function PortfolioSeriesWall(_props: Pick<ModuleSlotProps, 'navigate'>): React.ReactElement {
  const { state, store, activePackName, setActivePackName, listMemory } = usePortfolio();
  const projectId = state.project?.projectId ?? '';
  const kind: WorkCategoryDto = state.navigation?.platform === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
  const label = kind === 'MOVIE' ? '电影台' : '短剧台';
  const production = state.production?.state;
  const titles = new Map(state.sources?.works.map(({ id, title }) => [id, title]));
  const works = production?.works.filter((work) => work.kind === kind) ?? [];
  const storyIds = useMemo(
    () => production?.works.filter((work) => work.kind === kind).map(({ id }) => id) ?? emptyStoryIds,
    [production?.works, kind],
  );
  const summaries = useWorkSummaries(projectId, storyIds);
  const packs = useWorkPackNavigation(projectId, works, ({ id }) => titles.get(id) ?? '来源缺失',
    { name: activePackName, setName: setActivePackName });
  const memoryScope = `${projectId}:${kind}:${packs.pack?.name ?? ''}`;
  const wallRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState(() => listMemory.get(memoryScope).search);
  const [filter, setFilter] = useState<(typeof filters)[number][0]>(
    () => listMemory.get(memoryScope).filter,
  );
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const saved = listMemory.get(memoryScope);
    setSearch(saved.search);
    setFilter(saved.filter);
  }, [memoryScope, listMemory]);
  const counts = useMemo(() => {
    const result = new Map<
      string,
      { units: number; scenes: number; started: number; startedSceneIds: Set<string>; shots: number; readyShots: number }
    >();
    function entry(id: string) {
      const existing = result.get(id);
      if (existing) return existing;
      const created = {
        units: 0,
        scenes: 0,
        started: 0,
        startedSceneIds: new Set<string>(),
        shots: 0,
        readyShots: 0,
      };
      result.set(id, created);
      return created;
    }
    const detachedUnits = new Set<string>();
    for (const unit of production?.divisions ?? []) {
      if (unit.detachedAt) {
        detachedUnits.add(unit.id);
        continue;
      }
      if (unit.kind === 'SCENE') entry(unit.workId).scenes++;
      else entry(unit.workId).units++;
    }
    for (const segment of production?.segments ?? []) {
      if (segment.state === 'ACTIVE' && !detachedUnits.has(segment.actOrEpisodeId)) {
        const e = entry(segment.workId);
        e.started++;
        e.shots++;
        if (segment.adoptedPromptBindingId) e.readyShots++;
        e.startedSceneIds.add(segment.actOrEpisodeId);
      }
    }
    return result;
  }, [production?.divisions, production?.segments]);
  const begin = (id: string) => {
    listMemory.patch(memoryScope, {
      wallScrollTop: wallRef.current?.scrollTop ?? 0,
      lastWorkId: id,
    });
    void store.navigate({
      workId: id, actOrEpisodeId: null, selectedSegmentId: null, selectedNodeId: null, route: 'WORK_CONTENT',
    });
  };
  const query = search.trim().toLocaleLowerCase();
  const matches = (id: string, name: string, ordinal?: number): boolean => {
    const started = Boolean(counts.get(id)?.started);
    const summary = summaries?.get(id);
    return (filter === 'all' || started === (filter === 'started')) &&
      (!query || [
        name,
        titles.get(id),
        summary?.synopsis,
        summary?.genre,
        summary?.tone,
        ordinal,
        ordinal?.toString().padStart(2, '0'),
      ].some((value) => String(value ?? '').toLocaleLowerCase().includes(query)));
  };
  const visible = packs.rows.filter((row) => row.kind === 'pack'
    ? row.members.some((member) => matches(member.item.id, row.name, member.ordinal))
    : matches(row.item.id, row.label, 'ordinal' in row ? row.ordinal as number : undefined));
  useLayoutEffect(() => {
    const restore = (): void => {
      const el = wallRef.current;
      if (!el) return;
      const saved = listMemory.get(memoryScope);
      if (saved.wallScrollTop > 0) {
        el.scrollTop = saved.wallScrollTop;
        return;
      }
      if (saved.lastWorkId) {
        const target = Array.from(el.querySelectorAll<HTMLElement>('[data-od-id]')).find(
          (node) => node.dataset['odId'] === `pf-wall-work-${saved.lastWorkId}`,
        );
        target?.scrollIntoView?.({ block: 'center' });
      }
    };
    restore();
    const frame = window.requestAnimationFrame(restore);
    return () => window.cancelAnimationFrame(frame);
  }, [memoryScope, listMemory, visible.length]);
  const createWorkForDialog = async (
    title: string,
    selectedCategory?: WorkCategoryDto,
  ): Promise<WorkDto> => {
    const targetKind = selectedCategory ?? kind;
    const made = await store.createWorkWithResult(targetKind, title);
    if (!made) throw new Error(store.getState().error ?? '作品创建失败。');
    await store.navigate({
      workId: made.storyId,
      actOrEpisodeId: null,
      selectedSegmentId: null,
      selectedNodeId: null,
      route: 'WORK_CONTENT',
      platform: targetKind,
    });
    return made;
  };
  const nextOrdinal = (packs.pack?.members.at(-1)?.ordinal ?? 0) + 1;
  const activePack = packs.pack
    ? { name: packs.pack.name, nextOrdinal, category: kind }
    : undefined;
  const titlePlaceholder = packs.pack
    ? `例如：${packs.pack.name}：第${String(nextOrdinal).padStart(2, '0')}部·副标题`
    : undefined;
  const add = (
    <button
      type="button"
      className="pf-wall-add-btn"
      data-od-id="pf-wall-add-work"
      disabled={portfolioDisabled(state)}
      aria-label={activePack ? `向「${activePack.name}」添加作品` : '新建作品或 AI 创作'}
      title={
        state.project?.readOnly
          ? '当前项目以只读方式打开，不能修改。'
          : activePack
            ? `向「${activePack.name}」添加第 ${activePack.nextOrdinal} 部`
            : '新建作品 / AI 创作'
      }
      onClick={() => setAdding(true)}
    >
      <Icon name="plus" size={16} />
    </button>
  );
  return <div
    className="u3-body pf-series-wall"
    ref={wallRef}
    data-od-id="portfolio-series-wall"
    onScroll={(event) => listMemory.patch(memoryScope, { wallScrollTop: event.currentTarget.scrollTop })}
  >
    <header className="pf-wall-header">
      <div><h1>{packs.pack?.name ?? label}</h1>
        <span className="tag">共 {packs.pack?.members.length ?? works.length} 部</span>
        {packs.pack && <span className="tag">{label}</span>}
      </div>
      <label className="pf-wall-search"><input type="search" aria-label="搜索作品"
        placeholder="搜索部次、标题或简介" value={search} onChange={(event) => {
          const next = event.target.value;
          setSearch(next);
          listMemory.patch(memoryScope, { search: next });
        }} /></label>
      <div className="pf-wall-filters" role="group" aria-label="制作进度">
        {filters.map(([value, text]) => <button type="button" className={filter === value ? 'btn btn-primary sm' : 'btn btn-secondary sm'}
          key={value} aria-pressed={filter === value} onClick={() => {
            setFilter(value);
            listMemory.patch(memoryScope, { filter: value });
          }}>{text}</button>)}
      </div>
      {add}
    </header>
    {visible.length > 0 ? <div className="pf-wall-grid">
      {visible.map((row) => {
        const packed = row.kind === 'pack';
        const id = packed ? row.members[0]!.item.id : row.item.id;
        const part = !packed && packs.pack ? readWorkPackPart(titles.get(id) ?? '') : null;
        const name = packed ? row.name : part ? `第${String(part.ordinal).padStart(2, '0')}部${part.subtitle ? '·' + part.subtitle : ''}` : row.label;
        const count = counts.get(id);
        const summary = !packed ? summaries?.get(id) : undefined;
        const totalUnitsForPct = count ? (count.scenes > 0 ? count.scenes : count.units) : 0;
        const pct = !packed && totalUnitsForPct > 0
          ? Math.min(100, Math.round(((count?.startedSceneIds.size ?? 0) / totalUnitsForPct) * 100))
          : 0;
        const open = () => {
          if (packed) {
            listMemory.patch(memoryScope, { wallScrollTop: wallRef.current?.scrollTop ?? 0 });
            packs.open(row.name);
          } else {
            begin(id);
          }
        };
        return <article key={packed ? 'pack:' + name : id} className="pf-wall-card" data-pack={packed || undefined}
          data-od-id={packed ? 'pf-wall-pack' : 'pf-wall-work-' + id}>
          <button className="pf-wall-card-open" type="button" aria-label={name} onClick={open}>
            <span className="pf-wall-art">
              <WorkCover title={name} storyId={id} projectId={projectId} />
              {packed ? <span className="pf-wall-part">共 {row.members.length} 部</span>
                : part && <span className="pf-wall-part">第 {String(part.ordinal).padStart(2, '0')} 部</span>}
            </span>
            {!packed && pct > 0 && (
              <span className="pf-wall-meter" aria-hidden="true">
                <span className="pf-wall-meter-fill" style={{ width: `${pct}%` }} />
              </span>
            )}
            <span className="pf-wall-overlay">
              <strong className="pf-wall-title">{name}</strong>
              <span className="pf-wall-meta">
                {packed ? (
                  <>
                    <span className="pf-wall-meta-pill">{label}</span>
                    <span className="pf-wall-meta-pill">共 {row.members.length} 部</span>
                  </>
                ) : (
                  <>
                    {summary?.genre && <span className="pf-wall-meta-pill">{summary.genre}</span>}
                    {summary?.tone && <span className="pf-wall-meta-pill">{summary.tone}</span>}
                    <span className="pf-wall-progress">
                      {count?.units ?? 0} {kind === 'MOVIE' ? '幕' : '集'} · {count?.scenes ?? 0} 场 · {count?.shots ?? 0} 镜
                    </span>
                    <span className="pf-wall-continue">继续制作 →</span>
                  </>
                )}
              </span>
              <span className="pf-wall-synopsis">
                {packed ? '点击查看系列全部作品' : (summary?.synopsis || '暂无简介')}
              </span>
            </span>
          </button>
        </article>;
      })}
    </div> : <div className="pending"><b>{works.length ? '没有符合条件的作品' : '还没有作品'}</b>
      {!works.length && add}</div>}
    {adding && (
      <CreateWorkDialog
        key={activePack ? `pack:${activePack.name}:${activePack.nextOrdinal}` : 'root'}
        projectId={projectId}
        defaultCategory={kind}
        activePack={activePack}
        titlePlaceholder={titlePlaceholder}
        createWork={createWorkForDialog}
        onClose={() => setAdding(false)}
      />
    )}
  </div>;
}
