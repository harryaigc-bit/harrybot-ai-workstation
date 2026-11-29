/** The two panes of 世界观: 世界规则 and 阵营 / 组织. */
import type { WorldEntryDto } from '@hairuibo/ipc-contracts';
import { useState } from 'react';
import { Icon } from '../../shell/Icon';
import { LinkChips } from './LinkChips';
import { RowText } from './RowText';
import type { WorldApi } from './use-world';
import { WorldBibleCards } from './WorldBible';
import { worldSection } from '../../../shared/world-bible';
import type { WorldSection } from '../../../shared/world-bible';

interface PaneProps {
  readonly world: WorldApi;
  readonly readOnly: boolean;
  readonly onAdd: () => void;
  readonly onRemove: (entry: WorldEntryDto) => void;
}

function DraftTag({ entry }: { readonly entry: WorldEntryDto }): React.ReactElement | null {
  return entry.status === 'CANONICAL' ? null : <span className="tag">草稿</span>;
}

function RemoveButton({
  label,
  disabled,
  onClick,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="icon-btn danger"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name="trash" size={16} />
    </button>
  );
}

function AddButton({
  label,
  disabled,
  onClick,
  odId,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
  readonly odId: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="btn btn-secondary sm"
      data-od-id={odId}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name="plus" size={15} />
      {label}
    </button>
  );
}

export function RulesPane({
  world,
  readOnly,
  onAdd,
  onRemove,
  onOpenSetting,
}: PaneProps & {
  readonly onOpenSetting: (section: WorldSection, entry?: WorldEntryDto) => void;
}): React.ReactElement {
  return (
    <div className="col">
      <h1 className="h-page">世界设定</h1>
      <WorldBibleCards world={world} onOpen={onOpenSetting} />
      {world.settings.some((entry) => !worldSection(entry.subtype)) && (
        <section className="world-legacy">
          <h2 className="h-sect">其他设定</h2>
          {world.settings
            .filter((entry) => !worldSection(entry.subtype))
            .map((entry) => (
              <div className="rowed" data-entry={entry.id} key={entry.id}>
                <b>{entry.title}</b>
                <RowText
                  name={`setting-${entry.id}-body`}
                  label="设定内容"
                  placeholder="设定内容"
                  value={entry.body ?? ''}
                  maxLength={20000}
                  textarea
                  readOnly={readOnly}
                  revision={entry.revision}
                  save={(body, revision) =>
                    world.update(entry.id, { body: body || null }, revision)
                  }
                />
              </div>
            ))}
        </section>
      )}
      <div className="sect-head">
        <h2 className="h-sect">
          世界规则 <span className="muted">{world.rules.length}</span>
        </h2>
        <AddButton label="添加规则" disabled={readOnly} onClick={onAdd} odId="world-add-rule" />
      </div>
      {world.rules.length > 0 ? (
        <div className="group">
          {world.rules.map((entry) => (
            <div className="rowed" key={entry.id} data-entry={entry.id}>
              <div>
                <RowText
                  name={`rule-${entry.id}-title`}
                  label="规则名称"
                  placeholder="规则名称"
                  value={entry.title}
                  maxLength={200}
                  required
                  readOnly={readOnly}
                  revision={entry.revision}
                  save={(text, revision) => world.update(entry.id, { title: text }, revision)}
                />
                <DraftTag entry={entry} />
              </div>
              <RowText
                name={`rule-${entry.id}-body`}
                label="规则内容"
                placeholder="成立条件 → 允许与禁止 → 代价与后果 → 例外与剧情影响"
                value={entry.body ?? ''}
                maxLength={20000}
                textarea
                readOnly={readOnly}
                revision={entry.revision}
                save={(text, revision) =>
                  world.update(entry.id, { body: text === '' ? null : text }, revision)
                }
              />
              <RemoveButton label="删除规则" disabled={readOnly} onClick={() => onRemove(entry)} />
            </div>
          ))}
        </div>
      ) : (
        <div className="pending">
          <Icon name="globe" size={28} />
          <b>还没有世界规则</b>
          <span>点击“添加规则”开始编辑。</span>
        </div>
      )}
    </div>
  );
}

export function FactionsPane({
  world,
  readOnly,
  onAdd,
  onRemove,
  onAddMember,
  onRemoveMember,
}: PaneProps & {
  readonly onAddMember: (entry: WorldEntryDto) => void;
  readonly onRemoveMember: (linkId: string) => void;
}): React.ReactElement {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="col">
      <h1 className="h-page">阵营 / 组织</h1>
      <div className="sect-head">
        <span className="muted">{world.factions.length} 个</span>
        <AddButton
          label="添加阵营 / 组织"
          disabled={readOnly}
          onClick={onAdd}
          odId="world-add-faction"
        />
      </div>
      {world.factions.length > 0 ? (
        <div className="world-faction-grid">
          {world.factions.map((entry) => {
            const open = openId === entry.id;
            const members = entry.links.filter((link) => link.characterId !== null);
            // Older agent-created entries used subtype as a technical slug, not a readable type.
            const subtype = entry.subtype?.trim() ?? '';
            const organizationType = /^faction:/i.test(subtype) ? '' : subtype;
            return (
              <article
                className={`world-faction-card${open ? ' is-open' : ''}`}
                key={entry.id}
                data-entry={entry.id}
              >
                <div className="world-faction-heading">
                  <button
                    type="button"
                    className="world-faction-toggle"
                    aria-expanded={open}
                    aria-controls={`faction-edit-${entry.id}`}
                    onClick={() => setOpenId(open ? null : entry.id)}
                  >
                    <span className="world-faction-avatar" aria-hidden="true">
                      {[...entry.title][0]}
                    </span>
                    <span className="world-faction-name">
                      <strong title={entry.title}>{entry.title}</strong>
                      <span className="world-faction-meta">
                        {organizationType || '未设置'}
                        <DraftTag entry={entry} />
                      </span>
                    </span>
                    <span className="world-faction-count">{members.length} 名成员</span>
                    <span className={`world-faction-chevron${open ? ' open' : ''}`}>
                      <Icon name="chevR" size={16} />
                    </span>
                  </button>
                  <RemoveButton
                    label="删除阵营 / 组织"
                    disabled={readOnly}
                    onClick={() => onRemove(entry)}
                  />
                </div>
                <div id={`faction-edit-${entry.id}`} className="world-faction-edit" hidden={!open}>
                  <div className="world-faction-edit-grid">
                    <label className="field">
                      <span>名称</span>
                      <RowText
                        name={`fac-${entry.id}-title`}
                        label="名称"
                        placeholder="名称"
                        value={entry.title}
                        maxLength={200}
                        required
                        readOnly={readOnly}
                        revision={entry.revision}
                        save={(text, revision) => world.update(entry.id, { title: text }, revision)}
                      />
                    </label>
                    <label className="field">
                      <span>组织类型</span>
                      <RowText
                        name={`fac-${entry.id}-kind`}
                        label="组织类型"
                        placeholder="未设置"
                        value={organizationType}
                        maxLength={100}
                        readOnly={readOnly}
                        revision={entry.revision}
                        save={(text, revision) =>
                          world.update(entry.id, { subtype: text === '' ? null : text }, revision)
                        }
                      />
                    </label>
                    <label className="field world-faction-wide">
                      <span>目标、资源与冲突</span>
                      <RowText
                        name={`fac-${entry.id}-body`}
                        label="组织目标、资源与冲突"
                        placeholder="目标与利益 → 资源与手段 → 权力边界 → 盟友对手 → 剧情作用"
                        value={entry.body ?? ''}
                        maxLength={20000}
                        textarea
                        readOnly={readOnly}
                        revision={entry.revision}
                        save={(body, revision) =>
                          world.update(entry.id, { body: body || null }, revision)
                        }
                      />
                    </label>
                    <div className="field world-faction-wide" role="group" aria-label="成员">
                      <span>成员</span>
                      <LinkChips
                        entries={entry.links
                          .filter((link) => link.characterId !== null)
                          .map((link) => ({
                            id: link.id,
                            name: link.characterName ?? '（角色已删除）',
                          }))}
                        readOnly={readOnly}
                        addLabel="成员"
                        emptyLabel="核心成员"
                        onAdd={() => onAddMember(entry)}
                        onRemove={onRemoveMember}
                      />
                    </div>
                  </div>
                  <div className="world-faction-actions">
                    <button
                      type="button"
                      className="btn btn-ghost sm"
                      onClick={(event) => {
                        event.currentTarget
                          .closest('article')
                          ?.querySelector<HTMLButtonElement>('.world-faction-toggle')
                          ?.focus();
                        setOpenId(null);
                      }}
                    >
                      收起
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="pending">
          <Icon name="users" size={28} />
          <b>还没有阵营 / 组织</b>
          <span>点击“添加阵营 / 组织”开始编辑。</span>
        </div>
      )}
    </div>
  );
}
