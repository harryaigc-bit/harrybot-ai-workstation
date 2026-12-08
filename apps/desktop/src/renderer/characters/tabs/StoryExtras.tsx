import { useEffect, useMemo, useState } from 'react';
import type { CharacterRelationDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog } from '../../shell/DialogKit';
import { Icon } from '../../shell/Icon';
import { CharacterAvatar } from '../CharacterAvatar';
import { useCharacters } from '../CharactersProvider';
import { useLoaded } from '../../writing-desk/tabs/use-loaded';
import { eventsFrom } from '../character-shapes';
import { RelationEditorDialog } from '../../portfolio/overview/RelationEditorDialog';
const TONE_CLASS: Readonly<Record<string, string>> = { POSITIVE: 'b', NEGATIVE: 'r', NEUTRAL: 'w' };
interface GroupedPersonRelation {
  readonly otherId: string;
  readonly otherName: string;
  readonly hasOut: boolean;
  readonly hasIn: boolean;
  readonly edges: readonly {
    readonly relation: CharacterRelationDto;
    readonly outgoing: boolean;
  }[];
}
export function StoryExtras({ characterId }: { readonly characterId: string }): React.ReactElement {
  const { projectId, character, characters, readOnly, trackSave, setSection, selectCharacter } =
    useCharacters();
  const currentName = character?.name ?? '当前角色';
  const [dialog, setDialog] = useState<
    { kind: 'add' } | { kind: 'edit' | 'remove'; relation: CharacterRelationDto } | null
  >(null);
  const relations = useLoaded(async () => {
    const answer = await window.hairuiboAPI.listCharacterRelations({ projectId, characterId });
    return answer.records;
  }, `${projectId}:${characterId}:relations`);
  const nodes = useLoaded(
    async () => eventsFrom(await window.hairuiboAPI.listTimelineEvents({ projectId, characterId })),
    `${projectId}:${characterId}:nodes`,
  );
  const candidates = characters.filter((item) => item.id !== characterId);
  const characterById = useMemo(
    () => new Map(characters.map((item) => [item.id, item])),
    [characters],
  );
  const groupedRelations = useMemo<readonly GroupedPersonRelation[]>(() => {
    const groups = new Map<
      string,
      {
        otherId: string;
        otherName: string;
        hasOut: boolean;
        hasIn: boolean;
        edges: { relation: CharacterRelationDto; outgoing: boolean }[];
      }
    >();
    for (const relation of relations.data ?? []) {
      const outgoing = relation.fromCharacterId === characterId;
      const otherId = outgoing ? relation.toCharacterId : relation.fromCharacterId;
      const otherName = outgoing ? relation.toName : relation.fromName;
      const existing = groups.get(otherId);
      if (existing) {
        existing.hasOut = existing.hasOut || outgoing;
        existing.hasIn = existing.hasIn || !outgoing;
        existing.edges.push({ relation, outgoing });
      } else {
        groups.set(otherId, {
          otherId,
          otherName,
          hasOut: outgoing,
          hasIn: !outgoing,
          edges: [{ relation, outgoing }],
        });
      }
    }
    return [...groups.values()];
  }, [relations.data, characterId]);
  const totalRelationCount = relations.data?.length ?? 0;
  const close = (): void => setDialog(null);
  const reloadRelations = relations.reload;
  useEffect(() => {
    const refresh = (event: Event): void => {
      if ((event as CustomEvent<string>).detail === projectId) void reloadRelations();
    };
    window.addEventListener('hairuibo:character-relations-changed', refresh);
    const unsubAgent = window.hairuiboAgent?.onCreativeChanged?.((change) => {
      if (change.projectId === projectId && ['characters', 'writing'].includes(change.module)) {
        void reloadRelations();
      }
    });
    return () => {
      window.removeEventListener('hairuibo:character-relations-changed', refresh);
      unsubAgent?.();
    };
  }, [projectId, reloadRelations]);
  const changed = (): void => {
    window.dispatchEvent(
      new CustomEvent('hairuibo:character-relations-changed', { detail: projectId }),
    );
  };
  return (
    <>
      <div className="character-extras-grid">
        <section className="character-extra-col">
          <div className="character-extra-head">
            <h3 className="h-sect">
              人物关系
              <span className="character-link-count">{groupedRelations.length}</span>
              {totalRelationCount > groupedRelations.length && (
                <small className="character-extra-subcount">共 {totalRelationCount} 条</small>
              )}
            </h3>
            {!readOnly && (
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={!candidates.length}
                title={candidates.length ? undefined : '请先在本项目创建另一位角色'}
                onClick={() => setDialog({ kind: 'add' })}
              >
                <Icon name="plus" size={14} />
                新增关系
              </button>
            )}
          </div>
          <div data-od-id="character-relations">
            {relations.error !== null && (
              <div className="group character-extra-card">
                <div className="item muted" role="alert">
                  {relations.error}
                </div>
              </div>
            )}
            {relations.data?.length === 0 && (
              <div className="group character-extra-card">
                <div className="item muted character-extra-empty">暂无人物关系</div>
              </div>
            )}
            {groupedRelations.length > 0 && (
              <div className="character-rel-grid">
                {groupedRelations.map((group) => {
                  const otherChar = characterById.get(group.otherId);
                  const pairArrow =
                    group.hasOut && group.hasIn ? '↔' : group.hasOut ? '→' : '←';
                  return (
                    <article className="character-rel-person-card" key={group.otherId}>
                      <div className="character-rel-person-head">
                        <div className="character-rel-person-who">
                          {otherChar && (
                            <CharacterAvatar
                              projectId={projectId}
                              id={otherChar.id}
                              stateId={otherChar.defaultStateId}
                              name={otherChar.name}
                            />
                          )}
                          {otherChar ? (
                            <button
                              type="button"
                              className="character-rel-person-name"
                              title={`查看「${group.otherName}」档案`}
                              onClick={() => selectCharacter(otherChar.id)}
                            >
                              {group.otherName}
                            </button>
                          ) : (
                            <b className="character-rel-person-name">{group.otherName}</b>
                          )}
                          {otherChar?.roleLabel && (
                            <span className="tag">{otherChar.roleLabel}</span>
                          )}
                        </div>
                        <span
                          className="character-rel-pair-badge"
                          title={`${currentName} 与 ${group.otherName} 的关系`}
                        >
                          {currentName} {pairArrow} {group.otherName}
                        </span>
                      </div>
                      <div className="character-rel-edges">
                        {group.edges.map(({ relation, outgoing }) => {
                          const toneClass =
                            relation.tone === 'POSITIVE'
                              ? 'tag ok'
                              : relation.tone === 'NEGATIVE'
                                ? 'tag char-tone-neg'
                                : 'tag';
                          return (
                            <div className="character-rel-edge" key={relation.id}>
                              <div className="character-rel-edge-top">
                                <i className={`rel ${TONE_CLASS[relation.tone] ?? 'w'}`} />
                                <span className={toneClass}>{relation.label}</span>
                                <span className="character-rel-dir">
                                  {outgoing
                                    ? `${currentName} → ${group.otherName}`
                                    : `${group.otherName} → ${currentName}`}
                                </span>
                                {!readOnly && (
                                  <span className="character-extra-actions">
                                    <button
                                      type="button"
                                      className="icon-btn"
                                      aria-label={`编辑与${group.otherName}的关系 ${relation.label}`}
                                      title="编辑关系"
                                      onClick={() => setDialog({ kind: 'edit', relation })}
                                    >
                                      <Icon name="edit" size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-btn danger"
                                      aria-label={`删除与${group.otherName}的关系 ${relation.label}`}
                                      title="删除关系"
                                      onClick={() => setDialog({ kind: 'remove', relation })}
                                    >
                                      <Icon name="trash" size={13} />
                                    </button>
                                  </span>
                                )}
                              </div>
                              {relation.note && (
                                <p className="character-rel-note">{relation.note}</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
        <section className="character-extra-col">
          <div className="character-extra-head">
            <h3 className="h-sect">
              状态节点
              <span className="character-link-count">{nodes.data?.length ?? 0}</span>
            </h3>
            <button
              type="button"
              className="btn btn-secondary sm"
              onClick={() => setSection('tl')}
            >
              管理时间线
            </button>
          </div>
          <div data-od-id="character-state-nodes">
            {nodes.error !== null && (
              <div className="group character-extra-card">
                <div className="item muted" role="alert">
                  {nodes.error}
                </div>
              </div>
            )}
            {nodes.data?.length === 0 && (
              <div className="group character-extra-card">
                <div className="item muted character-extra-empty">暂无状态节点</div>
              </div>
            )}
            {(nodes.data?.length ?? 0) > 0 && (
              <div className="character-nodes-grid">
                {nodes.data?.map((event) => (
                  <article className="character-node-card" key={event.id}>
                    <div className="character-node-head">
                      <span className="tag solid">{event.storyTimeLabel ?? '未标注时间'}</span>
                      <b className="character-node-title">{event.title}</b>
                    </div>
                    {event.description && (
                      <p className="character-node-desc">{event.description}</p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
      {!readOnly && (dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <RelationEditorDialog
          projectId={projectId}
          candidates={characters.map((c) => ({ id: c.id, name: c.name }))}
          initial={dialog.kind === 'edit' ? dialog.relation : null}
          existingRelations={relations.data ?? []}
          defaultFromId={characterId}
          lockFromCharacter
          wrapSave={trackSave}
          onSaved={changed}
          onClose={close}
        />
      )}
      {!readOnly && dialog?.kind === 'remove' && (
        <ConfirmDialog
          title="删除人物关系"
          body={`删除“${dialog.relation.fromName} → ${dialog.relation.toName}”的「${dialog.relation.label}」关系？`}
          okLabel="删除"
          danger
          onClose={close}
          onConfirm={async () => {
            await trackSave(
              window.hairuiboAPI.deleteCharacterRelation({
                projectId,
                relationId: dialog.relation.id,
              }),
            );
            changed();
          }}
        />
      )}
    </>
  );
}
