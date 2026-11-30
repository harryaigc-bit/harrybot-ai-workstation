/**
 * `@` → 资料库: search the reference library package (the same search as the 数据库) and reference one entry in the
 * brief. The chosen entry is inserted as `@<名称>` and added to the selection's library references, so the prompt
 * context carries its full facts whether or not its name is in the brief.
 */
import { useEffect, useState } from 'react';
import type { ReferenceSearchHit } from '@hairuibo/ipc-contracts';
import { Dialog } from '../shell/Dialog';
import { describeIpcError } from '../shell/ipc-error';
import { LIBRARY_BY_KEY } from '../database/library-meta';
import { usePrompt } from './PromptProvider';

export function LibraryReferenceDialog({
  onPick,
  onClose,
}: {
  readonly onPick: (hit: ReferenceSearchHit) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const { platform, state } = usePrompt();
  const storyId = state.draft?.selection.storyId;
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<readonly ReferenceSearchHit[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const term = query.trim();
    if (!term) {
      setHits([]);
      setMessage(null);
      return undefined;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      window.hairuiboAPI.referenceLibrary
        .SEARCH({ query: term, pageSize: 20, creativeProfile: platform, ...(storyId ? { storyId } : {}) })
        .then((result) => {
          if (!alive) return;
          setHits(result.hits);
          setMessage(result.hits.length === 0 ? '没有找到匹配的资料库条目。' : null);
        })
        .catch((error: unknown) => {
          if (alive) setMessage(describeIpcError(error));
        });
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, platform, storyId]);

  return (
    <Dialog
      title="引用资料库条目"
      lead="搜索资料库（数据库），选中的条目会写进创作需求，并作为来源事实用于生成提示词。"
      onClose={onClose}
      dataOdId="library-reference-dialog"
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          取消
        </button>
      }
    >
      <input
        className="input"
        id="library-reference-query"
        aria-label="搜索资料库"
        placeholder="输入名称或关键词，如 白鹤亮翅、黑色电影、雨声"
        value={query}
        autoFocus
        onChange={(event) => setQuery(event.target.value)}
      />
      {message && (
        <p className="muted" style={{ marginTop: 10 }}>
          {message}
        </p>
      )}
      <ul className="lib-ref-list" data-od-id="library-reference-results">
        {hits.map((hit) => (
          <li key={`${hit.table}:${hit.id}`}>
            <button
              type="button"
              className="lib-ref-item"
              data-od-id={`library-reference-${hit.table}-${hit.id}`}
              onClick={() => onPick(hit)}
            >
              <b>{hit.title}</b>
              <span className="muted">
                {LIBRARY_BY_KEY.get(hit.library)?.name ?? hit.library}
                {hit.subtitle ? ` · ${hit.subtitle}` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
