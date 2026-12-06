/**
 * The selected person of 人物: the story-side notes (故事定位, 在故事中的目标) autosave to the Work's
 * cast; name and 身份标签 belong to the 角色库 and are shown, not edited; 关联场次 comes from the
 * scenes that reference the character and leads to them in the 大纲.
 */
import { formatCharacterTagSummary, resolveCharacterTags } from '@hairuibo/shared-types';
import type { CastMemberDto } from '@hairuibo/ipc-contracts';
import { characterWorkRoute } from '../../characters/selection-store';
import { Icon } from '../../shell/Icon';
import { formatShellRoute } from '../../shell/shell-route';
import { AutosaveField } from '../AutosaveField';
import { useAutosaveText } from '../use-autosave-text';
import { stripNumber } from '../outline/outline-model';
import { Avatar } from './Avatar';
import type { CastApi } from './use-cast';

const nullable = (value: string): string | null => (value.trim() === '' ? null : value.trim());
const tooLong = (value: string): string | null =>
  value.trim().length > 2000 ? '最多 2000 个字符。' : null;

export interface CastDetailProps {
  readonly member: CastMemberDto;
  readonly cast: CastApi;
  readonly readOnly: boolean;
  readonly onOpenScene: (sceneId: string) => void;
}

export function CastDetail({
  member,
  cast,
  readOnly,
  onOpenScene,
}: CastDetailProps): React.ReactElement {
  const resolved = resolveCharacterTags(member);
  const fullTagSummary = formatCharacterTagSummary(resolved);
  const positioning = useAutosaveText(member.positioning ?? '', (value) =>
    cast.update(member.id, { positioning: nullable(value) }),
  );
  const goal = useAutosaveText(member.goal ?? '', (value) =>
    cast.update(member.id, { goal: nullable(value) }),
  );

  return (
    <div className="col" data-od-id="cast-detail">
      <div className="row-flex" style={{ gap: 16 }}>
        <Avatar id={member.characterId} name={member.name} size="lg" />
        <div className="grow">
          <h1 className="h-page" style={{ margin: 0 }}>
            {member.name}
          </h1>
          <div className="cast-detail-tags">
            <span className="tag" data-tier={resolved.tier ?? undefined}>
              {resolved.roleLabel ?? '未设置'}
            </span>
            {resolved.identity && <span className="cast-detail-id">{resolved.identity}</span>}
            {resolved.group && <span className="tag">{resolved.group}</span>}
            {resolved.traits.map((trait) => (
              <span key={trait} className="tag cast-detail-trait">
                {trait}
              </span>
            ))}
          </div>
        </div>
        <a href={formatShellRoute({ module: 'characters', subRoute: characterWorkRoute(member.storyId, member.characterId) })} className="btn btn-secondary">
          在角色库打开
        </a>
      </div>
      <div className="note" style={{ marginTop: 22 }}>
        <Icon name="info" size={16} />
        <span>此页仅编辑人物在故事中的信息；姓名、外貌、资产等正式角色资料由角色库管理。</span>
      </div>
      <div className="sect-head">
        <h2 className="h-sect">故事侧信息</h2>
      </div>
      <div className="grid2">
        <div className="field">
          <label htmlFor={`cast-${member.id}-name`}>姓名</label>
          <input
            className="input"
            id={`cast-${member.id}-name`}
            value={member.name}
            readOnly
            title="姓名由角色库管理"
          />
        </div>
        <div className="field">
          <label htmlFor={`cast-${member.id}-label`}>身份标签</label>
          <input
            className="input"
            id={`cast-${member.id}-label`}
            value={fullTagSummary || (member.roleLabel ?? '')}
            placeholder="未设置"
            readOnly
            title="身份标签由角色库管理"
          />
        </div>
        <AutosaveField
          name={`cast-${member.id}-positioning`}
          label="故事定位"
          kind="textarea"
          text={positioning}
          readOnly={readOnly}
          validate={tooLong}
          span2
        />
        <AutosaveField
          name={`cast-${member.id}-goal`}
          label="在故事中的目标"
          kind="textarea"
          text={goal}
          readOnly={readOnly}
          validate={tooLong}
          span2
        />
      </div>
      <div className="sect-head">
        <h2 className="h-sect">关联场次</h2>
        <span className="muted">{member.scenes.length} 场</span>
      </div>
      {member.scenes.length > 0 ? (
        <div className="group">
          {member.scenes.map((scene) => (
            <button
              type="button"
              className="item"
              key={scene.sceneId}
              data-goto-scene={scene.sceneId}
              style={{ cursor: 'pointer', width: '100%', textAlign: 'left' }}
              onClick={() => onOpenScene(scene.sceneId)}
            >
              <span className="tag solid">{scene.order}</span>
              <span className="t">
                {stripNumber(scene.title) || '（未命名场景）'}
                <small>
                  {scene.location ?? ''}
                  {scene.timeOfDay ? ` · ${scene.timeOfDay}` : ''}
                </small>
              </span>
              <Icon name="chevR" size={16} />
            </button>
          ))}
        </div>
      ) : (
        <div className="muted" style={{ fontSize: 13 }}>
          在大纲的场里添加此人物为出场角色后，会自动出现在这里。
        </div>
      )}
    </div>
  );
}
