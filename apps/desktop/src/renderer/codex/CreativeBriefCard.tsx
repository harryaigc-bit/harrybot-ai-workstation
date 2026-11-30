import { useId, useState } from 'react';
import { Icon } from '../shell/Icon';

const FIELDS = [
  {
    key: 'story',
    label: '想创作什么',
    guide: '可以说说故事围绕谁、发生了什么，也可以粘贴需要改编的梗概。',
    example: '例如，一名夜班保安发现失踪多年的住户回来了。',
    defaultOpen: true,
  },
  {
    key: 'world',
    label: '人物、场景、道具',
    guide: '写下已经想好的角色、地点或关键物件，助手会在剧本中梳理它们的关系。',
    example: '例如，姐弟俩、旧邮局、一封没寄出的信。',
    defaultOpen: false,
  },
  {
    key: 'style',
    label: '风格与篇幅',
    guide: '可以指定题材、观众、叙事基调，以及目标集数或时长。',
    example: '例如，都市悬疑，24 集，每集约 2 分钟。',
    defaultOpen: false,
  },
  {
    key: 'reuse',
    label: '通用角色库复用',
    guide: '填角色库里的名字，或请助手先列出候选供你挑选。',
    example: '例如，复用角色「林舟」，保留现有人设和造型。',
    defaultOpen: false,
  },
  {
    key: 'limits',
    label: '其他要求',
    guide: '写下必留情节、参考素材，或你希望避开的内容。',
    example: '例如，保留原结尾，夜景参考我上传的街巷照片。',
    defaultOpen: false,
  },
] as const;

/**
 * In-panel / in-drawer 创作需求 sub-view (replaces the modal Dialog so it never interleaves with the
 * assistant container's z-index layer).
 */
export function CreativeBriefCard({
  initialBrief,
  onClose,
  onStart,
  canSend,
}: {
  readonly initialBrief: string;
  readonly onClose: () => void;
  readonly onStart: (brief: string) => void;
  readonly canSend: boolean;
}) {
  const formId = useId();
  const [fields, setFields] = useState<Partial<Record<(typeof FIELDS)[number]['key'], string>>>({
    story: initialBrief,
  });
  const brief = FIELDS.flatMap(({ key, label }) => {
    const value = fields[key]?.trim();
    return value
      ? [
          `【${label}】
${value}`,
        ]
      : [];
  }).join('\n\n');

  return (
    <div className="hrb-brief-view" data-od-id="assistant-creative-brief" role="region" aria-label="创作需求">
      <div className="hrb-brief-head">
        <button
          type="button"
          className="hrb-brief-back"
          data-od-id="assistant-brief-back"
          onClick={onClose}
        >
          ← 返回对话
        </button>
        <div className="hrb-brief-title-wrap">
          <div className="hrb-brief-title">
            <span className="hrb-brief-icon" aria-hidden="true"><Icon name="prompt" size={18} /></span>
            <h2>创作需求</h2>
          </div>
          <p>有一个故事念头就可以开始。填一项即可，其余可以留空。</p>
          <small>助手会先梳理简介、大纲和分场剧本，再按剧本完善角色、场景和道具。</small>
        </div>
      </div>
      <form
        id={formId}
        className="hrb-creative-brief"
        onSubmit={(event) => {
          event.preventDefault();
          if (!brief || brief.length > 11_840) return;
          onStart(
            `以我填写的内容为优先要求。先拆解并保存作品简介、大纲、剧本、人物设定和世界观，再完善角色、场景图及道具图。到新场需要制作提示词时，请先确认分段方式。\n\n${brief}`,
          );
        }}
      >
        {brief.length > 11_840 && (
          <p className="hrb-brief-warn" role="status">
            需求内容太长，请删减到 11,840 字以内。
          </p>
        )}
        {FIELDS.map(({ key, label, guide, example, defaultOpen }) => {
          const val = fields[key] ?? '';
          const filled = val.trim().length > 0;
          const guideId = `${formId}-${key}-guide`;
          if (defaultOpen) {
            return (
              <div key={key} className="hrb-brief-block is-open">
                <label className="hrb-brief-label">
                  <span>
                    {label}
                    {filled && <em className="hrb-brief-filled">已填</em>}
                  </span>
                  <small id={guideId} className="hrb-brief-guide">{guide}</small>
                  <textarea
                    rows={3}
                    aria-label={label}
                    aria-describedby={guideId}
                    value={val}
                    maxLength={11_840}
                    placeholder={example}
                    onChange={(event) =>
                      setFields((current) => ({ ...current, [key]: event.target.value }))
                    }
                  />
                </label>
              </div>
            );
          }
          return (
            <details key={key} className="hrb-brief-fold" open={filled || undefined}>
              <summary>
                <span className="hrb-brief-field-guide">
                  <span>{label}</span>
                  <small id={guideId} className="hrb-brief-guide">{guide}</small>
                </span>
                {filled && <em className="hrb-brief-filled">已填</em>}
              </summary>
              <textarea
                rows={2}
                aria-label={label}
                aria-describedby={guideId}
                value={val}
                maxLength={1_200}
                placeholder={example}
                onChange={(event) =>
                  setFields((current) => ({ ...current, [key]: event.target.value }))
                }
              />
            </details>
          );
        })}
      </form>
      <div className="hrb-brief-foot">
        <button
          type="submit"
          form={formId}
          className="hrb-brief-btn is-primary"
          disabled={!brief || brief.length > 11_840}
        >
          {canSend ? '提交创作需求' : '填入对话'}
        </button>
      </div>
    </div>
  );
}
