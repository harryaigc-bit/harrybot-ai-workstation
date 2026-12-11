import { useState } from 'react';
import {
  searchWorkstationHelp,
  workstationHelpChapters,
  workstationHelpMarkdown,
} from '../../shared/workstation-help';
import { HelpMarkdown } from '../codex/AssistantMessageBody';
import { Icon } from '../shell/Icon';
import './workstation-help.css';
export function WorkstationHelp(): React.ReactElement {
  const [query, setQuery] = useState('');
  const firstChapterId = workstationHelpChapters[0]?.id ?? null;
  const [openId, setOpenId] = useState<string | null>(firstChapterId);
  const [copyStatus, setCopyStatus] = useState('');
  const copyGuide = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(workstationHelpMarkdown);
      setCopyStatus('已复制完整指南');
    } catch {
      setCopyStatus('复制失败，请选中指南文字后复制');
    }
  };
  const chapters = searchWorkstationHelp(query);
  return (
    <section className="set-manual" aria-label="使用指南" data-od-id="set-help-manual">
      <div className="set-manual-header">
        <h3>使用指南</h3>
        <div className="set-manual-tools">
          <input
            className="input"
            type="search"
            aria-label="搜索帮助"
            placeholder="搜索帮助"
            value={query}
            onChange={(event) => {
              const next = event.target.value;
              setQuery(next);
              setOpenId(next.trim() ? null : firstChapterId);
            }}
          />
          <button className="btn" type="button" onClick={() => void copyGuide()}>
            复制完整指南
          </button>
        </div>
      </div>
      {copyStatus && <p className="set-manual-feedback" role="status">{copyStatus}</p>}
      {chapters.length === 0 && <p role="status">未找到相关章节</p>}
      <div className="set-manual-chapters">
        {chapters.map((chapter) => {
          const expanded = openId === chapter.id;
          return (
            <article key={chapter.id} id={chapter.id}>
              <h4>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={`${chapter.id}-content`}
                  onClick={() => setOpenId(expanded ? null : chapter.id)}
                >
                  <Icon name={expanded ? 'chevD' : 'chevR'} size={14} />
                  {chapter.title}
                </button>
              </h4>
              <div id={`${chapter.id}-content`} className="set-manual-content" hidden={!expanded}>
                {expanded && <HelpMarkdown text={chapter.markdown} />}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
