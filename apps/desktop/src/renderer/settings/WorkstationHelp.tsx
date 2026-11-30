import { useState } from 'react';
import { searchWorkstationHelp } from '../../shared/workstation-help';
import { HelpMarkdown } from '../codex/AssistantMessageBody';
import { Icon } from '../shell/Icon';
import './workstation-help.css';

export function WorkstationHelp(): React.ReactElement {
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const chapters = searchWorkstationHelp(query);

  return (
    <section className="set-manual" aria-label="用户使用守则" data-od-id="set-help-manual">
      <div className="set-manual-header">
        <h3>用户使用守则</h3>
        <input
          className="input"
          type="search"
          aria-label="搜索帮助"
          placeholder="搜索帮助"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpenId(null);
          }}
        />
      </div>
      <p className="set-manual-version">手册基于 v0.1.103，含已发布的新版本说明</p>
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
