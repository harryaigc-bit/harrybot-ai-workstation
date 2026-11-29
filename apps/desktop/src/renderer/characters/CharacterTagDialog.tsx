/**
 * Structured Tag Editor Dialog for 角色库:
 * - Field 1 (first <input> in DOM for keyboard/accessibility & backward-compatible tests): short 主标签
 * - Preset switcher (群像向 / 主角向, defaulting to Settings -> 角色库 preference) + quick pills
 * - 4-tier ranking selector (核心领衔 / 主要角色 / 配角支线 / 客串群演)
 * - Legacy compound splitter ("核心群像 / 退伍修表匠" -> "核心" + identity "退伍修表匠")
 * - Field 2: 身份短签 (synced to default state's profileFields.identity)
 * - Field 3: 阵营 / 故事线 (group, with clickable reuse chips from sibling characters)
 * - Field 4: 特征标签 (up to 5 short chips)
 */
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CHARACTER_GROUP_MAX,
  CHARACTER_ROLE_RECOMMENDED_MAX,
  CHARACTER_TAG_PRESETS,
  CHARACTER_TAG_PRESET_MODE_LABELS,
  CHARACTER_TAG_TIERS,
  CHARACTER_TAG_TIER_LABELS,
  CHARACTER_TRAITS_MAX_COUNT,
  CHARACTER_TRAIT_MAX,
  inferCharacterTagTier,
  normalizeCharacterTagMeta,
  resolveCharacterTags,
  splitLegacyRoleLabel,
  type Character,
  type CharacterTagPresetMode,
  type CharacterTagTier,
} from '@hairuibo/shared-types';
import { Dialog } from '../shell/Dialog';
import { readCharacterPrefs } from '../settings/settings-preferences';
import { useCharacters } from './CharactersProvider';
import { LABEL_MAX } from './profile-sections';

const PRESET_MODES: readonly CharacterTagPresetMode[] = ['ENSEMBLE', 'PROTAGONIST'];

export interface CharacterTagDialogProps {
  readonly character: Character;
  readonly collectionCharacters: readonly Character[];
  readonly onClose: () => void;
}

export function CharacterTagDialog({
  character,
  collectionCharacters,
  onClose,
}: CharacterTagDialogProps): React.ReactElement {
  const characters = useCharacters();
  const initial = useMemo(() => resolveCharacterTags(character), [character]);
  const [presetMode, setPresetMode] = useState<CharacterTagPresetMode>(
    () => readCharacterPrefs().tagPresetMode,
  );
  const [roleText, setRoleText] = useState<string>(initial.roleLabel ?? '');
  const [tierPinned, setTierPinned] = useState<boolean>(Boolean(character.tagMeta?.tier));
  const [tier, setTier] = useState<CharacterTagTier | null>(initial.tier);
  const [identity, setIdentity] = useState<string>(initial.identity ?? '');
  const [group, setGroup] = useState<string>(initial.group ?? '');
  const [traits, setTraits] = useState<readonly string[]>(initial.traits);
  const [traitDraft, setTraitDraft] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  const existingGroups = useMemo(() => {
    const names = new Set<string>();
    for (const sibling of collectionCharacters) {
      const g = sibling.tagMeta?.group?.trim();
      if (g) names.add(g);
    }
    return [...names].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [collectionCharacters]);

  const legacySplit = useMemo(
    () => (identity.trim() === '' ? splitLegacyRoleLabel(roleText) : null),
    [identity, roleText],
  );

  const handleRoleInput = (nextValue: string): void => {
    setRoleText(nextValue);
    if (nextValue.trim() === '') {
      setTierPinned(false);
      setTier(null);
      return;
    }
    if (!tierPinned) {
      setTier(inferCharacterTagTier(nextValue));
    }
  };

  const applySplit = (): void => {
    if (!legacySplit) return;
    setRoleText(legacySplit.roleText);
    setIdentity(legacySplit.identity);
    if (legacySplit.tier) {
      setTier(legacySplit.tier);
      setTierPinned(true);
    }
  };

  const appendTrait = (): void => {
    const clean = Array.from(traitDraft.trim()).slice(0, CHARACTER_TRAIT_MAX).join('');
    if (!clean) return;
    if (traits.includes(clean)) {
      setTraitDraft('');
      return;
    }
    if (traits.length >= CHARACTER_TRAITS_MAX_COUNT) {
      setError(`特征标签最多添加 ${CHARACTER_TRAITS_MAX_COUNT} 个。`);
      return;
    }
    setError('');
    setTraits([...traits, clean]);
    setTraitDraft('');
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const trimmedRole = roleText.trim();
    if ([...trimmedRole].length > LABEL_MAX) {
      setError(`角色标签最多 ${LABEL_MAX} 个字符。`);
      return;
    }
    if ([...group.trim()].length > CHARACTER_GROUP_MAX) {
      setError(`阵营 / 故事线最多 ${CHARACTER_GROUP_MAX} 个字符。`);
      return;
    }

    const effectiveTier = tierPinned ? tier : inferCharacterTagTier(trimmedRole);
    const nextIdentity = identity.trim();
    const nextMeta = normalizeCharacterTagMeta({
      tier: effectiveTier,
      group,
      traits,
    });

    const identityChanged = nextIdentity !== (initial.identity ?? '');
    const initialStoredMeta = normalizeCharacterTagMeta(character.tagMeta ?? null);
    const metaChanged = JSON.stringify(nextMeta) !== JSON.stringify(initialStoredMeta);

    setError('');
    setBusy(true);
    Promise.resolve()
      .then(() =>
        characters.updateCharacterTags(character.id, {
          roleLabel: trimmedRole,
          ...(identityChanged ? { identity: nextIdentity } : {}),
          ...(metaChanged ? { tagMeta: nextMeta } : {}),
        }),
      )
      .then(onClose)
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : '操作没有完成，请重试。');
        setBusy(false);
      });
  };

  return (
    <Dialog
      title={`角色标签 · ${character.name}`}
      lead="把「番位主标」「职业身份」「阵营/故事线」拆开填写，左侧列表双行可完整展示。"
      wide
      busy={busy}
      onClose={onClose}
      dataOdId="character-tag-dialog"
      boxClass="char-tag-dialog"
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button type="submit" form="char-tag-form" className="btn btn-primary" disabled={busy}>
            保存
          </button>
        </>
      }
    >
      <form id="char-tag-form" className="char-tag-form" onSubmit={submit}>
        <div className="field">
          <div className="char-tag-row-head">
            <label htmlFor="character-tag-role">主标签（戏份番位）</label>
            <span className="char-tag-hint">建议 2–4 字，用作列表右侧短徽章</span>
          </div>
          <input
            className="input"
            id="character-tag-role"
            value={roleText}
            maxLength={LABEL_MAX}
            placeholder="例如：核心 / 领衔 / 男主 / 反派 / 配角"
            disabled={busy}
            onChange={(event) => handleRoleInput(event.target.value)}
          />
          {[...roleText.trim()].length > CHARACTER_ROLE_RECOMMENDED_MAX && !legacySplit && (
            <div className="char-tag-soft-warn">
              当前主标签超过 {CHARACTER_ROLE_RECOMMENDED_MAX} 字，建议把职业或称谓填到下方“身份短签”，列表显示更清楚。
            </div>
          )}
          {legacySplit && (
            <button
              type="button"
              className="char-tag-split-btn"
              disabled={busy}
              onClick={applySplit}
            >
              一键拆分为：主标签「{legacySplit.roleText}」+ 身份「{legacySplit.identity}」
            </button>
          )}
        </div>

        <div className="char-tag-block">
          <div className="char-tag-row-head">
            <span className="char-tag-label">快捷预设</span>
            <div className="seg char-tag-preset-seg" role="group" aria-label="快捷预设类型">
              {PRESET_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={presetMode === mode}
                  disabled={busy}
                  onClick={() => setPresetMode(mode)}
                >
                  {CHARACTER_TAG_PRESET_MODE_LABELS[mode]}
                </button>
              ))}
            </div>
          </div>
          <div className="char-tag-chips">
            {CHARACTER_TAG_PRESETS[presetMode].map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="char-filter-pill"
                aria-pressed={roleText.trim() === preset.label}
                disabled={busy}
                onClick={() => {
                  setRoleText(preset.label);
                  setTier(preset.tier);
                  setTierPinned(true);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="char-tag-block">
          <div className="char-tag-row-head">
            <span className="char-tag-label">番位档位（用于列表分组与色标）</span>
            {tierPinned && (
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                onClick={() => {
                  setTierPinned(false);
                  setTier(inferCharacterTagTier(roleText));
                }}
              >
                恢复自动识别
              </button>
            )}
          </div>
          <div className="char-tag-chips">
            {CHARACTER_TAG_TIERS.map((item) => (
              <button
                key={item}
                type="button"
                className="char-filter-pill char-tier-pill"
                data-tier={item}
                aria-pressed={tier === item}
                disabled={busy}
                onClick={() => {
                  const next = tier === item && tierPinned ? null : item;
                  setTier(next);
                  setTierPinned(next !== null);
                }}
              >
                {CHARACTER_TAG_TIER_LABELS[item]}
              </button>
            ))}
          </div>
        </div>

        <div className="char-tag-grid2">
          <div className="field">
            <label htmlFor="character-tag-identity">身份短签（同步基础资料「身份」）</label>
            <input
              className="input"
              id="character-tag-identity"
              value={identity}
              maxLength={200}
              placeholder="如：房东大厨、退伍修表匠、外卖骑手"
              disabled={busy}
              onChange={(event) => setIdentity(event.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="character-tag-group">阵营 / 故事线（群像分组用）</label>
            <input
              className="input"
              id="character-tag-group"
              value={group}
              maxLength={CHARACTER_GROUP_MAX}
              placeholder="如：栖霞里19号、乐团线"
              disabled={busy}
              onChange={(event) => setGroup(event.target.value)}
            />
          </div>
        </div>

        {existingGroups.length > 0 && (
          <div className="char-tag-block">
            <span className="char-tag-label">本合集已有阵营 / 故事线</span>
            <div className="char-tag-chips">
              {existingGroups.map((existingGroup) => (
                <button
                  key={existingGroup}
                  type="button"
                  className="char-filter-pill"
                  aria-pressed={group.trim() === existingGroup}
                  disabled={busy}
                  onClick={() =>
                    setGroup((cur) => (cur.trim() === existingGroup ? '' : existingGroup))
                  }
                >
                  {existingGroup}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="char-tag-block">
          <div className="char-tag-row-head">
            <label htmlFor="character-tag-trait-input">
              特征标签（可选，最多 {CHARACTER_TRAITS_MAX_COUNT} 个）
            </label>
          </div>
          {traits.length > 0 && (
            <div className="char-tag-chips" style={{ marginBottom: 6 }}>
              {traits.map((item) => (
                <span key={item} className="tag char-trait-chip">
                  {item}
                  <button
                    type="button"
                    aria-label={`移除特征标签 ${item}`}
                    disabled={busy}
                    onClick={() => setTraits(traits.filter((t) => t !== item))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="char-trait-adder">
            <input
              className="input"
              id="character-tag-trait-input"
              value={traitDraft}
              maxLength={CHARACTER_TRAIT_MAX}
              placeholder="输入短标签后点添加或按回车，如：叙事者、粘合剂"
              disabled={busy || traits.length >= CHARACTER_TRAITS_MAX_COUNT}
              onChange={(event) => setTraitDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  appendTrait();
                }
              }}
            />
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={busy || !traitDraft.trim() || traits.length >= CHARACTER_TRAITS_MAX_COUNT}
              onClick={appendTrait}
            >
              添加
            </button>
          </div>
        </div>

        {error && (
          <div className="dlg-note" role="alert" style={{ color: 'var(--danger)' }}>
            {error}
          </div>
        )}
      </form>
    </Dialog>
  );
}
