/** 分析 tab: the computed overview of the work (`getWritingOverview`), never stored. */
import { useEffect } from 'react';
import type { WorkDto, WritingOverviewDto } from '@hairuibo/ipc-contracts';
import { Icon } from '../../shell/Icon';
import { useWritingDesk } from '../WritingDeskProvider';
import { unitAddLabel } from '../outline/outline-model';
import { useLoaded } from './use-loaded';

function statsOf(
  overview: WritingOverviewDto,
  unit: string,
): readonly (readonly [string, number])[] {
  return [
    [unit, overview.acts],
    ['序列', overview.sequences],
    ['场', overview.scenes],
    ['Beat', overview.beats],
    ['剧本字数', overview.scriptCharacters],
    ['人物', overview.cast],
    ['世界规则', overview.worldRules],
    ['阵营 / 组织', overview.factions],
    ['资料', overview.research],
    ['故事事件', overview.events],
  ];
}

export function AnalysisTab({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId } = useWritingDesk();
  const { data, error, reload } = useLoaded(
    () => window.hairuiboAPI.getWritingOverview({ projectId, storyId: work.storyId }),
    `${projectId}:${work.storyId}`,
  );
  useEffect(() => {
    const offWriting = window.hairuiboAgent?.onWritingChanged?.((change) => {
      if (change.projectId === projectId && (!change.storyId || change.storyId === work.storyId))
        void reload();
    });
    const offCreative = window.hairuiboAgent?.onCreativeChanged?.((change) => {
      if (
        change.projectId === projectId &&
        ['saveCreativeWork', 'importGeminiReply'].includes(change.action) &&
        (!change.storyId || change.storyId === work.storyId)
      )
        void reload();
    });
    return () => {
      offWriting?.();
      offCreative?.();
    };
  }, [projectId, work.storyId, reload]);
  const stats = data ? statsOf(data, unitAddLabel(work.category)) : [];
  return (
    <div className="col" data-od-id="analysis-tab">
      <h1 className="h-page">作品统计</h1>
      <div className="sect-head" />
      {error && (
        <div className="pstate bad" role="alert">
          <b>无法读取概览</b>
          {error}
        </div>
      )}
      {!data && !error && <p className="lead">正在读取概览…</p>}
      {data && (
        <>
          <div className="grid3">
            {stats.map(([label, value]) => (
              <div className="card" key={label}>
                <div className="muted" style={{ fontSize: 12.5 }}>
                  {label}
                </div>
                <div style={{ font: '600 28px/1.14 var(--font-display)', marginTop: 4 }}>
                  {value}
                </div>
              </div>
            ))}
          </div>
          {stats.every(([, value]) => value === 0) && (
            <div style={{ marginTop: 20 }}>
              <div className="pending">
                <Icon name="chart" size={28} />
                <b>当前数据为 0</b>
                <span>这部作品还没有可统计的内容。</span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
