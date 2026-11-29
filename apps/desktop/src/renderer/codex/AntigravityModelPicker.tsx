import type { CodexView } from '../../shared/codex';

const EFFORTS = [
  { id: 'low', label: '低' },
  { id: 'medium', label: '中' },
  { id: 'high', label: '高' },
  { id: 'xhigh', label: '超高' },
  { id: 'max', label: '最高' },
];
type Variant = CodexView['models'][number] & { effort: string };
type Family = { key: string; label: string; provider: string; variants: Variant[] };

function families(models: CodexView['models']): Family[] {
  const groups = new Map<string, Family>();
  for (const model of models) {
    const match = /\s*\((Low|Medium|High|XHigh|Max)\)$/i.exec(model.label);
    const label = match ? model.label.slice(0, match.index).trim() : model.label;
    const provider = model.id.startsWith('gemini-')
      ? 'Gemini'
      : model.id.startsWith('claude-')
        ? 'Claude'
        : model.id.startsWith('gpt-')
          ? 'OpenAI'
          : '其他';
    const key = `${provider}:${label}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, label, provider, variants: [] };
      groups.set(key, group);
    }
    group.variants.push({ ...model, effort: match?.[1]?.toLowerCase() ?? '' });
  }
  return [...groups.values()];
}

export function AntigravityModelPicker({
  models,
  selectedId,
  currentId,
  disabled,
  onChange,
}: {
  models: CodexView['models'];
  selectedId: string;
  currentId: string | null;
  disabled: boolean;
  onChange(id: string): void;
}): React.ReactElement {
  const groups = families(models);
  const selected = models.some((model) => model.id === selectedId) ? selectedId : currentId;
  const family =
    groups.find((group) => group.variants.some((model) => model.id === selected)) ?? groups[0];
  const variant = family?.variants.find((model) => model.id === selected) ?? family?.variants[0];
  const variants = [...(family?.variants ?? [])].sort(
    (a, b) =>
      EFFORTS.findIndex((item) => item.id === a.effort) -
      EFFORTS.findIndex((item) => item.id === b.effort),
  );
  return (
    <div className="hrb-antigravity-models">
      <label className="hrb-antigravity-model-field">
        <span>模型</span>
        <select
          aria-label="Antigravity 模型"
          title={family?.label}
          value={family?.key ?? ''}
          disabled={disabled || !family}
          onChange={(event) => {
            const next = groups.find((group) => group.key === event.target.value);
            const choice =
              next?.variants.find((model) => model.effort === variant?.effort) ??
              next?.variants.find((model) => model.effort === 'medium') ??
              next?.variants[0];
            if (choice) onChange(choice.id);
          }}
        >
          {!groups.length && <option value="">暂无模型</option>}
          {[...new Set(groups.map((group) => group.provider))].map((provider) => (
            <optgroup label={provider} key={provider}>
              {groups
                .filter((group) => group.provider === provider)
                .map((group) => (
                  <option key={group.key} value={group.key}>
                    {group.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      {variants.some((model) => model.effort) && (
        <label className="hrb-antigravity-model-field is-effort">
          <span>思考强度</span>
          <select
            aria-label="Antigravity 思考强度"
            value={variant?.id ?? ''}
            disabled={disabled || variants.length < 2}
            onChange={(event) => onChange(event.target.value)}
          >
            {variants.map((model) => (
              <option key={model.id} value={model.id}>
                {EFFORTS.find((item) => item.id === model.effort)?.label ?? model.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
