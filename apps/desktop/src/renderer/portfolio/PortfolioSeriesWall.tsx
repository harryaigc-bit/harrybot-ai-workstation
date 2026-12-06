import { useEffect, useMemo, useState } from 'react';
import { readWorkPackPart } from '../../shared/work-pack';
import { TextPromptDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import type { ModuleSlotProps } from '../shell/shell-types';
import { useWorkPackNavigation } from '../work-intro/work-pack-navigation';
import { WorkCover } from '../work-intro/WorkCover';
import { storyFromResponse } from '../writing-desk/legacy-story-shapes';
import { openInWritingDesk } from './overview/jump-to-writing';
import { usePortfolio } from './PortfolioProvider';
import { portfolioDisabled } from './portfolio-view-props';

const filters = [
  ['all', '全部'], ['started', '已开工'], ['pending', '待开始'],
] as const;
const emptyStoryIds: readonly string[] = [];

function useSynopses(projectId: string, storyIds: readonly string[]) {
  const [saved, setSaved] = useState<{ projectId: string; values: Map<string, string> }>();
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
            projectId, values: new Map(old?.projectId === projectId ? old.values : [])
              .set(storyId, story.synopsis?.trim() || story.logline?.trim() || ''),
          }));
        } catch { if (!active) return; }
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, storyIds.length) }, read));
    return () => { active = false; };
  }, [projectId, storyIds]);
  return saved?.projectId === projectId ? saved?.values : undefined;
}

export function PortfolioSeriesWall({ navigate }: Pick<ModuleSlotProps, 'navigate'>): React.ReactElement {
  const { state, store, activePackName, setActivePackName } = usePortfolio();
  const { toast } = useFeedback();
  const projectId = state.project?.projectId ?? '';
  const kind = state.navigation?.platform === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
  const label = kind === 'MOVIE' ? '电影台' : '短剧台';
  const production = state.production?.state;
  const titles = new Map(state.sources?.works.map(({ id, title }) => [id, title]));
  const works = production?.works.filter((work) => work.kind === kind) ?? [];
  const storyIds = useMemo(() => production?.works.filter((work) => work.kind === kind).map(({ id }) => id)
    ?? emptyStoryIds, [production?.works, kind]);
  const synopses = useSynopses(projectId, storyIds);
  const packs = useWorkPackNavigation(projectId, works, ({ id }) => titles.get(id) ?? '来源缺失',
    { name: activePackName, setName: setActivePackName });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<(typeof filters)[number][0]>('all');
  const [adding, setAdding] = useState(false);
  useEffect(() => { setSearch(''); setFilter('all'); }, [kind, packs.pack?.name]);
  const counts = useMemo(() => {
    const result = new Map<string, { units: number; scenes: number; started: number }>();
    function entry(id: string) {
      const existing = result.get(id);
      if (existing) return existing;
      const created = { units: 0, scenes: 0, started: 0 };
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
      if (segment.state === 'ACTIVE' && !detachedUnits.has(segment.actOrEpisodeId)) entry(segment.workId).started++;
    }
    return result;
  }, [production?.divisions, production?.segments]);
  const begin = (id: string) => void store.navigate({
    workId: id, actOrEpisodeId: null, selectedSegmentId: null, selectedNodeId: null, route: 'WORK_CONTENT',
  });
  const query = search.trim().toLocaleLowerCase();
  const matches = (id: string, name: string, ordinal?: number): boolean => {
    const started = Boolean(counts.get(id)?.started);
    return (filter === 'all' || started === (filter === 'started')) &&
      (!query || [name, titles.get(id), synopses?.get(id), ordinal, ordinal?.toString().padStart(2, '0')]
        .some((value) => String(value ?? '').toLocaleLowerCase().includes(query)));
  };
  const visible = packs.rows.filter((row) => row.kind === 'pack'
    ? row.members.some((member) => matches(member.item.id, row.name, member.ordinal))
    : matches(row.item.id, row.label, 'ordinal' in row ? row.ordinal as number : undefined));
  const create = async (name: string) => {
    const input = name.trim();
    const part = readWorkPackPart(input);
    const ordinal = (packs.pack?.members.at(-1)?.ordinal ?? 0) + 1;
    const title = packs.pack && part?.name !== packs.pack.name
      ? `${packs.pack.name}：第${String(ordinal).padStart(2, '0')}部·${input}` : input;
    const existing = new Set(works.map((work) => work.id));
    if (!(await store.createWork(kind, title))) throw new Error(store.getState().error ?? '作品创建失败。');
    const added = store.getState().production?.state.works.find(({ id }) => !existing.has(id));
    if (added) begin(added.id);
  };
  const add = <button type="button" className="btn btn-primary" disabled={portfolioDisabled(state)}
    onClick={() => setAdding(true)}>{packs.pack ? '+ 添加新一部' : '+ 添加作品'}</button>;

  return <div className="u3-body pf-series-wall" data-od-id="portfolio-series-wall">
    <header className="pf-wall-header">
      <div><h1>{packs.pack?.name ?? label}</h1>
        <span className="tag">共 {packs.pack?.members.length ?? works.length} 部</span>
        {packs.pack && <span className="tag">{label}</span>}
      </div>
      <label className="pf-wall-search"><input type="search" aria-label="搜索作品"
        placeholder="搜索部次、标题或简介" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <div className="pf-wall-filters" role="group" aria-label="制作进度">
        {filters.map(([value, text]) => <button type="button" className={filter === value ? 'btn btn-primary sm' : 'btn btn-secondary sm'}
          key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{text}</button>)}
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
        const open = () => packed ? packs.open(row.name) : begin(id);
        return <article key={packed ? 'pack:' + name : id} className="pf-wall-card" data-pack={packed || undefined}
          data-od-id={packed ? 'pf-wall-pack' : 'pf-wall-work-' + id}>
          <button className="pf-wall-card-open" type="button" onClick={open}>
            <span className="pf-wall-art"><WorkCover title={name} storyId={id} projectId={projectId} />
              {packed ? <span className="pf-wall-part">共 {row.members.length} 部</span>
                : part && <span className="pf-wall-part">第 {String(part.ordinal).padStart(2, '0')} 部</span>}
            </span>
            <strong>{name}</strong>
            {!packed && <span className="pf-wall-synopsis">{synopses?.get(id) || '暂无简介'}</span>}
          </button>
          <footer>
            {!packed && <span>{count?.units ?? 0} {kind === 'MOVIE' ? '幕' : '集'} · {count?.scenes ?? 0} 场 · 已开工 {count?.started ?? 0} 段</span>}
            <div><button type="button" className="btn btn-secondary sm" onClick={open}>{packed ? '进入系列' : '进入作品'}</button>
              {!packed && <button type="button" className="btn btn-ghost sm" onClick={() => {
                void openInWritingDesk(projectId, id, undefined, 'story').then((route) => navigate('writing', route),
                  () => toast('暂时无法打开写作台。'));
              }}>去写作台</button>}</div>
          </footer>
        </article>;
      })}
    </div> : <div className="pending"><b>{works.length ? '没有符合条件的作品' : '还没有作品'}</b>
      {!works.length && add}</div>}
    {adding && <TextPromptDialog title={packs.pack ? '添加新一部' : '添加作品'}
      label={packs.pack ? '副标题' : '作品名称'} okLabel="添加" maxLength={1000} onSubmit={create} onClose={() => setAdding(false)} />}
  </div>;
}
