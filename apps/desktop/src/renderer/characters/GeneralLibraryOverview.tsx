import { useState } from 'react';
import { readCharacterIpAppearances, type Character } from '@hairuibo/shared-types';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { CharacterAvatar } from './CharacterAvatar';
import { statesFrom } from './character-shapes';
import { useCharacters } from './CharactersProvider';
import { summarizeIpAppearance } from './general-profile-meta';
import { SaveBadge } from './SaveBadge';

function IpActorCard({ actor }: { readonly actor: Character }): React.ReactElement {
  const { projectId, syncVersion, selectCharacter } = useCharacters();
  const { data: meta, error } = useLoaded(
    async () => {
      const states = statesFrom(
        await window.hairuiboAPI.getCharacterWithStates({ projectId, characterId: actor.id }),
      );
      const def = states.find(({ id }) => id === actor.defaultStateId);
      return {
        count: readCharacterIpAppearances(def?.metadata).length,
        summary: summarizeIpAppearance(def),
      };
    },
    JSON.stringify([projectId, actor.id, actor.defaultStateId, syncVersion]),
  );
  return (
    <button type="button" className="character-ip-card" onClick={() => selectCharacter(actor.id)}>
      <div className="character-ip-card-head">
        <CharacterAvatar
          projectId={projectId}
          id={actor.id}
          stateId={actor.defaultStateId}
          name={actor.name}
          size="md"
        />
        <div className="character-ip-card-head-text">
          <h2>{actor.name}</h2>
          <span className="character-ip-card-works">
            {error
              ? '参演履历暂不可用'
              : meta === null
                ? '读取参演履历…'
                : `参演 ${meta.count} 部作品`}
          </span>
        </div>
      </div>
      <p
        className={meta?.summary ? 'character-ip-card-intro' : 'character-ip-card-intro is-empty'}
        title={meta?.summary || undefined}
      >
        {meta?.summary || '暂无简介'}
      </p>
    </button>
  );
}

export function GeneralLibraryOverview(): React.ReactElement {
  const characters = useCharacters();
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const actors = characters.collection ? characters.charactersOf(characters.collection.id) : [];
  const visible = actors.filter(
    (actor) =>
      !query ||
      [actor.name, actor.aliases].some((value) => value?.toLocaleLowerCase().includes(query)),
  );

  return (
    <>
      <div className="u3-top">
        <h1>通用角色库</h1>
        <SaveBadge status={characters.saveStatus} />
      </div>
      <div className="u3-body character-ip-overview" data-od-id="general-library-overview">
        <div className="character-ip-toolbar">
          <input
            className="input"
            type="search"
            aria-label="搜索通用人物"
            placeholder="搜索人物姓名或别名"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              data-od-id="general-collect-from-work"
              disabled={!characters.workProjectId}
              title={!characters.workProjectId ? '请先打开一个项目' : undefined}
              onClick={() => characters.openDialog({ kind: 'collect-from-work' })}
            >
              从作品收录…
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-od-id="general-add-character"
              disabled={!characters.collection}
              onClick={() => characters.openDialog({ kind: 'add-character' })}
            >
              + 新建通用人物
            </button>
          </div>
        </div>
        <p className="muted" data-od-id="general-library-note">
          跨作品人物母版 · 点击人物卡片直接进入编辑，管理面部形象并查看参演作品。
        </p>
        {characters.phase === 'failed' ? (
          <p role="alert">{characters.message}</p>
        ) : characters.phase === 'loading' ? (
          <p role="status">正在读取通用角色库…</p>
        ) : visible.length ? (
          <div className="character-ip-grid">
            {visible.map((actor) => (
              <IpActorCard actor={actor} key={actor.id} />
            ))}
          </div>
        ) : (
          <p className="muted">
            {query ? '没有匹配的通用人物' : '还没有通用人物，可新建或直接从作品收录。'}
          </p>
        )}
      </div>
    </>
  );
}
