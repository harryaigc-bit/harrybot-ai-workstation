import { useEffect, useState } from 'react';
import type { CharacterRelationDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog, FormDialog } from '../../shell/DialogKit';
import { Icon } from '../../shell/Icon';
import { useCharacters } from '../CharactersProvider';
import { useLoaded } from '../../writing-desk/tabs/use-loaded';
import { eventsFrom } from '../character-shapes';

const TONE_CLASS: Readonly<Record<string, string>> = { POSITIVE: 'b', NEGATIVE: 'r', NEUTRAL: 'w' };
const TONES = [
  { value: 'NEUTRAL', label: '中性' },
  { value: 'POSITIVE', label: '正向' },
  { value: 'NEGATIVE', label: '对立' },
] as const;

export function StoryExtras({ characterId }: { readonly characterId: string }): React.ReactElement {
  const { projectId, characters, readOnly, trackSave, setSection } = useCharacters();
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
  const candidates = characters.filter((character) => character.id !== characterId);
  const initial = dialog?.kind === 'edit' ? dialog.relation : undefined;
  const close = (): void => setDialog(null);
  const reloadRelations = relations.reload;
  useEffect(() => {
    const refresh = (event: Event): void => {
      if ((event as CustomEvent<string>).detail === projectId) void reloadRelations();
    };
    window.addEventListener('hairuibo:character-relations-changed', refresh);
    return () => window.removeEventListener('hairuibo:character-relations-changed', refresh);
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
              <span className="character-link-count">{relations.data?.length ?? 0}</span>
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
          <div className="group character-extra-card" data-od-id="character-relations">
            {relations.error !== null && (
              <div className="item muted" role="alert">
                {relations.error}
              </div>
            )}
            {relations.data?.length === 0 && (
              <div className="item muted character-extra-empty">暂无人物关系</div>
            )}
            {relations.data?.map((relation) => {
              const other =
                relation.fromCharacterId === characterId ? relation.toName : relation.fromName;
              const toneClass =
                relation.tone === 'POSITIVE'
                  ? 'tag ok'
                  : relation.tone === 'NEGATIVE'
                    ? 'tag char-tone-neg'
                    : 'tag';
              return (
                <div className="item character-extra-row" key={relation.id}>
                  <i className={`rel ${TONE_CLASS[relation.tone] ?? 'w'}`} />
                  <span className="t">
                    <b>{other}</b>
                    {relation.note && <small>{relation.note}</small>}
                  </span>
                  <span className={toneClass}>{relation.label}</span>
                  {!readOnly && (
                    <span className="character-extra-actions">
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`编辑与${other}的关系 ${relation.label}`}
                        title="编辑关系"
                        onClick={() => setDialog({ kind: 'edit', relation })}
                      >
                        <Icon name="edit" size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        aria-label={`删除与${other}的关系 ${relation.label}`}
                        title="删除关系"
                        onClick={() => setDialog({ kind: 'remove', relation })}
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    </span>
                  )}
                </div>
              );
            })}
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
          <div className="group character-extra-card" data-od-id="character-state-nodes">
            {nodes.error !== null && (
              <div className="item muted" role="alert">
                {nodes.error}
              </div>
            )}
            {nodes.data?.length === 0 && (
              <div className="item muted character-extra-empty">暂无状态节点</div>
            )}
            {nodes.data?.map((event) => (
              <div className="item character-extra-row" key={event.id}>
                <span className="tag solid">{event.storyTimeLabel ?? '未标注时间'}</span>
                <span className="t">
                  <b>{event.title}</b>
                  {event.description && <small>{event.description}</small>}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
      {!readOnly && (dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <FormDialog
          title={initial ? '编辑人物关系' : '新增人物关系'}
          okLabel={initial ? '保存' : '添加'}
          onClose={close}
          fields={[
            ...(!initial
              ? [
                  {
                    id: 'character',
                    label: '关联角色',
                    type: 'select' as const,
                    options: candidates.map((character) => ({
                      value: character.id,
                      label: character.name,
                    })),
                  },
                ]
              : []),
            { id: 'label', label: '关系名称', value: initial?.label, placeholder: '例如：旧识' },
            {
              id: 'tone',
              label: '倾向',
              type: 'select',
              value: initial?.tone ?? 'NEUTRAL',
              options: TONES,
            },
            { id: 'note', label: '备注', type: 'textarea', value: initial?.note ?? '' },
          ]}
          errorField="label"
          check={(values) => (!values['label']?.trim() ? '请填写关系名称。' : null)}
          onSubmit={async (values) => {
            const tone = TONES.find((entry) => entry.value === values['tone'])?.value ?? 'NEUTRAL';
            const fields = {
              label: values['label']?.trim() ?? '',
              tone,
              note: values['note']?.trim() || null,
            };
            const api = window.hairuiboAPI;
            await trackSave(
              initial
                ? api.updateCharacterRelation({ projectId, relationId: initial.id, ...fields })
                : api.createCharacterRelation({
                    projectId,
                    fromCharacterId: characterId,
                    toCharacterId: values['character'] ?? '',
                    ...fields,
                  }),
            );
            changed();
          }}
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
