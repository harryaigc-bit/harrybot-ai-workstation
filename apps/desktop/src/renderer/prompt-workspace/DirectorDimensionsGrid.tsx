import type { PromptOutputLanguage } from '@hairuibo/prompt-domain';
import type { DirectorDimension } from './director-dimensions';

const DIMENSION_PLAIN_HINT: Readonly<
  Record<string, { readonly zh: string; readonly en: string }>
> = {
  narrative: { zh: '讲什么', en: 'Story' },
  space: { zh: '在哪拍', en: 'Place' },
  subject: { zh: '拍谁', en: 'Who' },
  rhythm: { zh: '快慢感', en: 'Tempo' },
  cinematography: { zh: '怎么拍', en: 'Camera' },
  lighting: { zh: '什么光', en: 'Light' },
  performance: { zh: '怎么演', en: 'Acting' },
  audio: { zh: '听什么', en: 'Sound' },
};

export interface DirectorDimensionsGridProps {
  readonly dimensions: readonly DirectorDimension[];
  readonly language?: PromptOutputLanguage;
  readonly compact?: boolean;
  /** Keep all 8 dimension elements in DOM (`false` for prompt OutputPanel, `true` in compact reference). */
  readonly hideEmptyCards?: boolean;
}

/**
 * Renders the 8 Director Formula dimensions with plain-language subtitles and dense key-value
 * rows so every authored field stays visible without vertical bloat.
 */
export function DirectorDimensionsGrid({
  dimensions,
  language = 'zh',
  compact = false,
  hideEmptyCards = false,
}: DirectorDimensionsGridProps): React.ReactElement {
  const filled = dimensions.filter((item) => item.fields.length > 0);
  const empty = dimensions.filter((item) => item.fields.length === 0);
  const shown = hideEmptyCards ? filled : dimensions;
  const emptyText = language === 'en' ? 'Not set' : '未填写';

  return (
    <div className={`dir-dims-wrap${compact ? ' is-compact' : ''}`}>
      <div className="dir-dims-grid">
        {shown.map((dimension) => {
          const hint = DIMENSION_PLAIN_HINT[dimension.id]?.[language];
          const isEmpty = dimension.fields.length === 0;
          return (
            <section
              key={dimension.id}
              className={`dir-dim-card${isEmpty ? ' is-empty' : ''}`}
              data-dimension={dimension.id}
            >
              <header className="dir-dim-head">
                <div className="dir-dim-title-group">
                  <h3>{dimension.title}</h3>
                  {hint && <span className="dir-dim-sub">{hint}</span>}
                </div>
                {isEmpty ? (
                  <span className="dir-dim-empty-tag">{emptyText}</span>
                ) : (
                  <span className="dir-dim-count">{dimension.fields.length}项</span>
                )}
              </header>
              {!isEmpty && (
                <div className="dir-dim-rows">
                  {dimension.fields.map((field) => (
                    <div key={field.label} className="dir-dim-row">
                      <span className="dir-dim-k">{field.label}</span>
                      <span className="dir-dim-v">{field.values.join('；')}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {hideEmptyCards && empty.length > 0 && (
        <p className="dir-dim-omitted" data-od-id="dir-dims-omitted">
          未单独设定：{empty.map((item) => item.title).join('、')}
        </p>
      )}
    </div>
  );
}
