import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  formatCharacterTagSummary,
  type CharacterCollection,
} from '@hairuibo/shared-types';
import { Icon } from '../shell/Icon';
import { useCharacterListPreferences, buildCharacterSections } from './character-list-order';
import { statesFrom } from './character-shapes';
import { CharacterAvatar } from './CharacterAvatar';
import { PLATFORM_LABELS, useCharacters } from './CharactersProvider';
import { SaveBadge } from './SaveBadge';

interface CharacterWallSummary {
  readonly ageLabel: string;
  readonly gender: string;
  readonly identity: string;
  readonly biography: string;
  readonly personality: string;
}

const wallScrollMemory = new Map<string, number>();

function useCharacterWallSummaries(
  projectId: string,
  targets: readonly { readonly id: string; readonly defaultStateId: string }[],
  syncVersion: number,
): ReadonlyMap<string, CharacterWallSummary> | undefined {
  const [saved, setSaved] = useState<{
    key: string;
    values: Map<string, CharacterWallSummary>;
  }>();
  const loadKey = `${projectId}:${syncVersion}:${targets.map((t) => `${t.id}@${t.defaultStateId}`).join(',')}`;
  const targetsRef = useRef(targets);
  targetsRef.current = targets;

  useEffect(() => {
    const api = window.hairuiboAPI;
    const currentTargets = targetsRef.current;
    if (!projectId || !currentTargets.length || !api.getCharacterWithStates) return;
    let active = true;
    const queue = currentTargets.values();
    const worker = async (): Promise<void> => {
      for (const target of queue) {
        try {
          const answer = await api.getCharacterWithStates({ projectId, characterId: target.id });
          if (!active) return;
          const allStates = statesFrom(answer);
          const def = allStates.find((item) => item.id === target.defaultStateId) ?? allStates[0];
          const nextSummary: CharacterWallSummary = {
            ageLabel: def?.ageLabel?.trim() ?? '',
            gender: def?.profileFields?.['gender']?.trim() ?? '',
            identity: def?.profileFields?.['identity']?.trim() ?? '',
            biography: def?.coreBiographyOverride?.trim() ?? '',
            personality: def?.corePersonalityOverride?.trim() ?? '',
          };
          setSaved((prev) => ({
            key: loadKey,
            values: new Map(prev?.key === loadKey ? prev.values : []).set(target.id, nextSummary),
          }));
        } catch {
          if (!active) return;
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, currentTargets.length) }, worker));
    return () => {
      active = false;
    };
  }, [projectId, loadKey]);

  return saved?.key === loadKey ? saved.values : undefined;
}

export function CharacterCollectionWall({
  collection,
}: {
  readonly collection: CharacterCollection;
}): React.ReactElement {
  const characters = useCharacters();
  const { projectId, platform, readOnly, syncVersion } = characters;
  const prefs = useCharacterListPreferences();
  const [search, setSearch] = useState('');
  const wallRef = useRef<HTMLDivElement>(null);
  const scopeKey = `${projectId}:${collection.id}`;

  const inCollection = useMemo(
    () => characters.characters.filter((item) => item.collectionId === collection.id),
    [characters.characters, collection.id],
  );
  const orderedRows = useMemo(() => {
    const sections = buildCharacterSections(inCollection, prefs.listGroupMode);
    return sections.flatMap((section) => section.rows);
  }, [inCollection, prefs.listGroupMode]);

  const summaryTargets = useMemo(
    () => orderedRows.map((row) => ({ id: row.item.id, defaultStateId: row.item.defaultStateId })),
    [orderedRows],
  );
  const summaries = useCharacterWallSummaries(projectId, summaryTargets, syncVersion);

  const query = search.trim().toLocaleLowerCase();
  const visibleRows = orderedRows.filter(({ item, resolved }) => {
    if (!query) return true;
    const summary = summaries?.get(item.id);
    return [
      item.name,
      resolved.roleLabel,
      resolved.identity,
      resolved.group,
      ...resolved.traits,
      summary?.ageLabel,
      summary?.gender,
      summary?.identity,
      summary?.biography,
      summary?.personality,
    ].some((value) => value?.toLocaleLowerCase().includes(query));
  });

  useLayoutEffect(() => {
    const restore = (): void => {
      const el = wallRef.current;
      if (!el) return;
      const savedTop = wallScrollMemory.get(scopeKey) ?? 0;
      if (savedTop > 0) el.scrollTop = savedTop;
    };
    restore();
    const frame = window.requestAnimationFrame(restore);
    return () => window.cancelAnimationFrame(frame);
  }, [scopeKey, visibleRows.length]);

  const addButton = (
    <button
      type="button"
      className="btn btn-primary char-wall-add-btn"
      data-od-id="char-wall-add"
      disabled={readOnly}
      title={readOnly ? '当前项目以只读方式打开，无法修改角色库。' : '新建角色或从通用角色库导入'}
      onClick={() => characters.openDialog({ kind: 'add-character' })}
    >
      <Icon name="plus" size={15} />
      <span>添加角色</span>
    </button>
  );

  return (
    <>
      <div className="u3-top char-wall-topbar">
        <div className="char-wall-top-title">
          <h1 style={{ fontSize: 17 }}>{collection.name}</h1>
          <span className="tag">共 {inCollection.length} 个角色</span>
          {platform && <span className="tag">{PLATFORM_LABELS[platform]}</span>}
        </div>
        <div className="char-wall-top-actions">
          <SaveBadge status={characters.saveStatus} />
          {addButton}
        </div>
      </div>

      <div
        className="u3-body char-wall"
        ref={wallRef}
        data-od-id="character-collection-wall"
        onScroll={(event) => wallScrollMemory.set(scopeKey, event.currentTarget.scrollTop)}
      >
        <div className="char-wall-toolbar">
          <label className="char-wall-search">
            <input
              type="search"
              className="input"
              aria-label="搜索角色"
              placeholder="搜索姓名、标签、身份或简介"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>

        {visibleRows.length > 0 ? (
          <div className="char-wall-grid">
            {visibleRows.map(({ item, resolved }) => {
              const summary = summaries?.get(item.id);
              const effectiveIdentity = resolved.identity ?? (summary?.identity || null);
              const tagSummary = formatCharacterTagSummary(resolved);
              const bioText =
                summary?.biography ||
                summary?.personality ||
                tagSummary ||
                '点击查看并编辑角色档案';

              return (
                <article
                  key={item.id}
                  className="char-wall-card"
                  data-od-id={`char-wall-card-${item.id}`}
                >
                  <button
                    type="button"
                    className="char-wall-card-open"
                    aria-label={item.name}
                    onClick={() => {
                      wallScrollMemory.set(scopeKey, wallRef.current?.scrollTop ?? 0);
                      characters.selectCharacter(item.id);
                    }}
                  >
                    <span className="char-wall-art">
                      <CharacterAvatar
                        projectId={projectId}
                        id={item.id}
                        stateId={item.defaultStateId}
                        name={item.name}
                        size="lg"
                      />
                      {resolved.roleLabel && (
                        <span
                          className="char-wall-badge"
                          data-tier={resolved.tier ?? undefined}
                        >
                          {resolved.roleLabel}
                        </span>
                      )}
                    </span>

                    <span className="char-wall-overlay">
                      <strong className="char-wall-title">{item.name}</strong>
                      {(effectiveIdentity ||
                        resolved.group ||
                        summary?.gender ||
                        summary?.ageLabel) && (
                        <span className="char-wall-meta">
                          {effectiveIdentity && (
                            <span className="char-wall-meta-pill">{effectiveIdentity}</span>
                          )}
                          {resolved.group && (
                            <span className="char-wall-meta-pill">{resolved.group}</span>
                          )}
                          {summary?.gender && (
                            <span className="char-wall-meta-pill">{summary.gender}</span>
                          )}
                          {summary?.ageLabel && (
                            <span className="char-wall-meta-pill">{summary.ageLabel}</span>
                          )}
                        </span>
                      )}
                      <span className="char-wall-bio">{bioText}</span>
                    </span>
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="pending">
            <b>{inCollection.length ? '没有符合条件的角色' : '合集内还没有角色'}</b>
            {!inCollection.length && addButton}
          </div>
        )}
      </div>
    </>
  );
}
