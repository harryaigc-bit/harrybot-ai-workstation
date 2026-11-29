import { useId, useState } from 'react';

const FIELDS = [
  { key: 'story', label: '想创作什么', example: '故事点子、主题，或想改编的现有剧本', defaultOpen: true },
  {
    key: 'world',
    label: '人物、场景、道具',
    example: '想保留的人物、关键地点或重要物件',
    defaultOpen: false,
  },
  {
    key: 'style',
    label: '风格与篇幅',
    example: '类型、受众、基调、集数或时长',
    defaultOpen: false,
  },
  {
    key: 'reuse',
    label: '通用角色库复用',
    example: '如需复用，请填写想用的角色名或先让助手列出候选',
    defaultOpen: false,
  },
  {
    key: 'limits',
    label: '其他要求',
    example: '必须保留的内容、参考素材或生成限制',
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
          <strong>创作需求</strong>
          <small>选填你已确定的内容，提交后助手会自动拆解并推进创作。</small>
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
        {FIELDS.map(({ key, label, example, defaultOpen }) => {
          const val = fields[key] ?? '';
          const filled = val.trim().length > 0;
          if (defaultOpen) {
            return (
              <div key={key} className="hrb-brief-block is-open">
                <label className="hrb-brief-label">
                  <span>
                    {label}
                    {filled && <em className="hrb-brief-filled">已填</em>}
                  </span>
                  <textarea
                    rows={3}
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
                <span>{label}</span>
                {filled && <em className="hrb-brief-filled">已填</em>}
              </summary>
              <textarea
                rows={2}
                aria-label={label}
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
        <button type="button" className="hrb-brief-btn is-secondary" onClick={onClose}>
          返回对话
        </button>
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
