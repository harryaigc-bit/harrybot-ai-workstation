/** U3 of the Writing Desk: work header, the eight tabs with the real save indicator, and the tab body. */
import { Icon } from '../shell/Icon';
import { useRef } from 'react';
import { OutlineTab } from './outline/OutlineTab';
import { WorkIntroTab } from './WorkIntroTab';
import { AnalysisTab } from './tabs/AnalysisTab';
import { AssetsTab } from './tabs/AssetsTab';
import { ScriptTab } from './script/ScriptTab';
import { CastTab } from './tabs/CastTab';
import { TimelineTab } from './tabs/TimelineTab';
import { WorldTab } from './tabs/WorldTab';
import { useScrollMemory } from './use-scroll-memory';
import { WorkHeader } from './WorkHeader';
import { useWritingDesk } from './WritingDeskProvider';
import type { SaveStatus } from './WritingDeskProvider';
import { WRITING_TABS } from './writing-tabs';
import './writing-desk.css';

const SAVE_TEXT: Readonly<Record<SaveStatus, string>> = {
  saved: '已自动保存',
  saving: '保存中…',
  failed: '保存失败，请重试',
};

const SAVE_COLOR: Readonly<Record<SaveStatus, string | undefined>> = {
  saved: undefined,
  saving: 'var(--warn)',
  failed: 'var(--danger)',
};

export function SaveIndicator({ status }: { readonly status: SaveStatus }): React.ReactElement {
  return (
    <span className="save-state" id="save" role="status">
      <i style={{ background: SAVE_COLOR[status] }} />
      {SAVE_TEXT[status]}
    </span>
  );
}

export function WritingU3(): React.ReactElement {
  const { projectId, work, tab, setTab, saveStatus, phase, workspace, patchWorkspace } = useWritingDesk();
  const split = useRef<HTMLDivElement>(null);
  useScrollMemory(split, tab, work?.storyId ?? null);
  const focusMode = workspace.focusMode === true;

  return (
    <>
      {work && <WorkHeader work={work} />}
      <div className="u3-top">
        <div className="tabs" role="tablist" data-od-id="writing-tabs" aria-label="写作页签">
          {WRITING_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="tab"
              role="tab"
              data-v={item.id}
              data-od-id={`tab-${item.id}`}
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="row-flex" style={{ gap: 10 }}>
          <button
            type="button"
            className={`icon-btn${focusMode ? ' on' : ''}`}
            id="focusbtn"
            data-od-id="focus-mode"
            aria-pressed={focusMode}
            title={focusMode ? '恢复侧边栏' : '收起侧边栏（专注模式）'}
            aria-label={focusMode ? '恢复侧边栏，退出专注模式' : '收起侧边栏，进入专注模式'}
            onClick={() => patchWorkspace({ focusMode: !focusMode })}
          >
            <Icon name="sidebar" size={17} />
          </button>
          <SaveIndicator status={saveStatus} />
        </span>
      </div>
      <div key={JSON.stringify([projectId, work?.storyId])} className="wsplit" ref={split}>
        {!work ? (
          <div className="u3-body" id="body">
            <div className="col">
              <div className="pending" style={{ marginTop: 40 }}>
                <Icon name="book" size={30} />
                <b>{phase === 'loading' ? '正在读取作品…' : '请选择或新建一个作品'}</b>
                <span>在左侧作品列表中选择一部作品，或点击左上角“+”新建作品。</span>
              </div>
            </div>
          </div>
        ) : tab === 'outline' ? (
          <OutlineTab work={work} />
        ) : tab === 'script' ? (
          <ScriptTab key={JSON.stringify([projectId, work.storyId])} work={work} />
        ) : tab === 'cast' ? (
          <CastTab work={work} />
        ) : tab === 'world' ? (
          <WorldTab work={work} />
        ) : tab === 'assets' ? (
          <AssetsTab work={work} />
        ) : tab === 'timeline' ? (
          <TimelineTab work={work} />
        ) : (
          <div className="u3-body" id="body">
            {tab === 'story' && <WorkIntroTab work={work} />}
            {tab === 'analysis' && <AnalysisTab work={work} />}
          </div>
        )}
      </div>
    </>
  );
}
