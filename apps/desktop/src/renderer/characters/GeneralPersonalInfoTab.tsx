import { useState } from 'react';
import {
  characterLookNotes,
  withCharacterLookNotes,
  type Character,
  type CharacterState,
} from '@hairuibo/shared-types';
import { Dialog } from '../shell/Dialog';
import { ConfirmDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { useCharacters } from './CharactersProvider';
import { parseJsonRecord } from './character-visual-meta';
import { stateFrom } from './character-shapes';
import {
  IP_CASTING_FIT_MAX,
  IP_CASTING_FIT_PRESETS,
  IP_LIFE_STAGE_PRESETS,
  readIpCastingFit,
  readIpGrowthStage,
  sortGrowthStates,
  summarizeIpAppearance,
  togglePresetToken,
  withIpCastingFit,
  withIpGrowthStage,
  type IpLifeStageKey,
} from './general-profile-meta';
import { AssetsTab } from './tabs/AssetsTab';

type MasterEditKind = 'identity' | 'appearance' | null;
type GrowthDialogMode =
  | { readonly kind: 'create'; readonly presetKey: IpLifeStageKey }
  | { readonly kind: 'edit'; readonly stageState: CharacterState }
  | null;

function mergeMetadata(
  targetMetadata: string | null,
  patch: { readonly appearanceNotes?: string; readonly ipCastingFit?: string },
): string {
  let next = targetMetadata ?? '{}';
  if (patch.appearanceNotes !== undefined) {
    next = withCharacterLookNotes(next, patch.appearanceNotes);
  }
  if (patch.ipCastingFit !== undefined) {
    next = withIpCastingFit(next, patch.ipCastingFit);
  }
  return next;
}

export function GeneralPersonalInfoTab(): React.ReactElement | null {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const { character, states, state, readOnly, projectId } = characters;
  const defaultState =
    (character ? states.find((item) => item.id === character.defaultStateId) : undefined) ?? state;

  const [editing, setEditing] = useState<MasterEditKind>(null);
  const [growthDialog, setGrowthDialog] = useState<GrowthDialogMode>(null);
  const [deletingStage, setDeletingStage] = useState<CharacterState | null>(null);

  if (!character) return null;

  const profile = defaultState?.profileFields ?? {};
  const castingFit = readIpCastingFit(defaultState?.metadata);
  const appearanceNotes = characterLookNotes(defaultState?.metadata ?? null) ?? '';

  const sortedStages = sortGrowthStates(states, character.defaultStateId);
  const activeStage = state ?? defaultState ?? sortedStages[0] ?? null;
  const activeStageMeta = activeStage ? readIpGrowthStage(activeStage.metadata) : null;
  const activeStageProfile = activeStage?.profileFields ?? {};
  const activeStageNotes = activeStage
    ? characterLookNotes(activeStage.metadata ?? null) ?? ''
    : '';
  const activeIsDefault = activeStage?.id === character.defaultStateId;

  const renderCardItems = (
    items: readonly { readonly label: string; readonly value: string; readonly long?: boolean }[],
  ): React.ReactElement => {
    const filled = items.filter((item) => item.value.trim() !== '');
    if (filled.length === 0) {
      return (
        <span className="character-profile-empty-chips">
          {items.map((item) => (
            <span className="character-profile-field-chip" key={item.label}>
              {item.label}
            </span>
          ))}
        </span>
      );
    }
    return (
      <span className="character-profile-values">
        {filled.map((item) => (
          <span
            key={item.label}
            className={`character-profile-value${item.long ? ' is-long' : ''}`}
          >
            <span className="character-profile-label">{item.label}</span>
            <span title={item.value}>{item.value}</span>
          </span>
        ))}
      </span>
    );
  };

  const identityItems = [
    { label: '姓名', value: character.name },
    { label: '艺名 / 别名', value: defaultState?.aliasesOverride ?? character.aliases ?? '' },
    { label: '性别', value: profile['gender'] ?? '' },
    { label: '基准年龄', value: defaultState?.ageLabel ?? '' },
    { label: '适合出演题材', value: castingFit, long: true },
    { label: '声线音色', value: profile['voiceTimbre'] ?? '' },
    { label: '声线参考', value: defaultState?.baseVoiceReferenceOverride ?? '', long: true },
  ];

  const appearanceItems = [
    { label: '面容五官', value: profile['face'] ?? '' },
    { label: '标志特征', value: profile['features'] ?? '' },
    { label: '身高', value: profile['height'] ?? '' },
    { label: '体型', value: profile['bodyType'] ?? '' },
    { label: '体态特征', value: profile['bodyTraits'] ?? '' },
    { label: '肤色', value: profile['skinTone'] ?? '' },
    { label: '发型', value: profile['hairStyle'] ?? '' },
    { label: '发色', value: profile['hairColor'] ?? '' },
    { label: '外貌总述', value: appearanceNotes, long: true },
  ];

  const confirmDeleteStage = async (): Promise<void> => {
    const deleteFn = window.hairuiboAPI.deleteCharacterState;
    if (!deletingStage || !deleteFn) return;
    await characters.trackSave(
      deleteFn({
        projectId,
        stateId: deletingStage.id,
      }),
    );
    if (activeStage?.id === deletingStage.id) {
      characters.selectState(character.defaultStateId);
    }
    characters.refreshStates();
    toast(`已移除阶段「${deletingStage.name}」`);
    setDeletingStage(null);
  };

  return (
    <div className="col general-profile-hub" data-od-id="general-personal-info">
      <div className="general-profile-grid">
        <button
          type="button"
          className="character-profile-card"
          data-od-id="general-card-identity"
          onClick={() => setEditing('identity')}
        >
          <span className="character-profile-card-head">
            <span className="character-profile-card-title">IP 基础与戏路定位</span>
            <span className="character-profile-edit-cue">
              <Icon name="edit" size={12} />
              编辑
            </span>
          </span>
          {renderCardItems(identityItems)}
        </button>

        <button
          type="button"
          className="character-profile-card"
          data-od-id="general-card-appearance"
          onClick={() => setEditing('appearance')}
        >
          <span className="character-profile-card-head">
            <span className="character-profile-card-title">核心脸部外貌与体态</span>
            <span className="character-profile-edit-cue">
              <Icon name="edit" size={12} />
              编辑
            </span>
          </span>
          {renderCardItems(appearanceItems)}
        </button>
      </div>

      <section className="general-growth-section" data-od-id="general-growth-timeline">
        <div className="general-work-section-head">
          <div>
            <h2>个人成长时间线（幼年 → 老年形象）</h2>
            <p className="muted">
              为该 IP 维护童年、少年、青年、中年、老年等不同年龄阶段的容貌变化与专属参考图，方便跨年代剧集复用。
            </p>
          </div>
          <div className="general-work-section-actions">
            {IP_LIFE_STAGE_PRESETS.filter((item) => item.key !== 'custom').map((preset) => (
              <button
                key={preset.key}
                type="button"
                className="btn btn-secondary sm"
                disabled={readOnly}
                data-od-id={`quick-stage-${preset.key}`}
                onClick={() => setGrowthDialog({ kind: 'create', presetKey: preset.key })}
              >
                + {preset.label}
              </button>
            ))}
            <button
              type="button"
              className="btn btn-primary sm"
              disabled={readOnly}
              data-od-id="add-growth-stage"
              onClick={() => setGrowthDialog({ kind: 'create', presetKey: 'custom' })}
            >
              + 添加成长阶段
            </button>
          </div>
        </div>

        <div className="general-growth-track" role="tablist" aria-label="个人成长阶段">
          {sortedStages.map((stage) => {
            const meta = readIpGrowthStage(stage.metadata);
            const selected = activeStage?.id === stage.id;
            const isBase = stage.id === character.defaultStateId;
            const brief = summarizeIpAppearance(stage);
            return (
              <button
                key={stage.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`general-growth-node${selected ? ' is-active' : ''}`}
                data-od-id="growth-stage-node"
                data-stage-id={stage.id}
                onClick={() => characters.selectState(stage.id)}
              >
                <div className="general-growth-node-top">
                  <span className={`tag${isBase ? ' ok' : ''}`}>
                    {meta?.stageLabel ?? (isBase ? '基准形象' : '阶段形象')}
                  </span>
                  {stage.ageLabel && <span className="general-growth-age">{stage.ageLabel}</span>}
                </div>
                <b className="general-growth-name">{stage.name}</b>
                <span className="general-growth-brief muted">
                  {meta?.stageSummary || brief || '点击补充该年龄阶段外貌'}
                </span>
              </button>
            );
          })}
        </div>

        {activeStage && (
          <div className="general-growth-detail" data-od-id="growth-stage-detail">
            <div className="general-growth-detail-head">
              <div className="general-work-card-title">
                <b>{activeStage.name}</b>
                <span className={`tag${activeIsDefault ? ' ok' : ''}`}>
                  {activeStageMeta?.stageLabel ?? (activeIsDefault ? '基准形象' : '阶段形象')}
                </span>
                {activeStage.ageLabel && <span className="tag">年龄：{activeStage.ageLabel}</span>}
              </div>
              <div className="general-work-section-actions">
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="edit-growth-stage"
                  disabled={readOnly}
                  onClick={() => setGrowthDialog({ kind: 'edit', stageState: activeStage })}
                >
                  <Icon name="edit" size={13} />
                  编辑本阶段形象
                </button>
                {!activeIsDefault && window.hairuiboAPI.deleteCharacterState && (
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    data-od-id="delete-growth-stage"
                    disabled={readOnly}
                    onClick={() => setDeletingStage(activeStage)}
                  >
                    删除阶段
                  </button>
                )}
              </div>
            </div>

            {activeStageMeta?.stageSummary && (
              <p className="general-work-snippet" style={{ WebkitLineClamp: 'unset' }}>
                <b>阶段说明：</b>
                {activeStageMeta.stageSummary}
              </p>
            )}

            {renderCardItems([
              { label: '身高', value: activeStageProfile['height'] ?? '' },
              { label: '体型', value: activeStageProfile['bodyType'] ?? '' },
              { label: '面容五官', value: activeStageProfile['face'] ?? '' },
              { label: '标志特征', value: activeStageProfile['features'] ?? '' },
              { label: '发型', value: activeStageProfile['hairStyle'] ?? '' },
              { label: '发色', value: activeStageProfile['hairColor'] ?? '' },
              { label: '肤色', value: activeStageProfile['skinTone'] ?? '' },
              { label: '体态特征', value: activeStageProfile['bodyTraits'] ?? '' },
              { label: '声线音色', value: activeStageProfile['voiceTimbre'] ?? '' },
              { label: '阶段外貌描述', value: activeStageNotes, long: true },
            ])}

            <div className="general-stage-assets">
              <div className="general-stage-assets-head">
                <b>本阶段视觉形象与声纹参考（当前阶段：{activeStage.name}）</b>
                <span className="muted" style={{ fontSize: 12 }}>
                  切换上方成长阶段即可分别上传对应年龄段的四视图、面部特写与配音样本
                </span>
              </div>
              <AssetsTab />
            </div>
          </div>
        )}
      </section>

      {editing && defaultState && (
        <GeneralMasterEditDialog
          key={`${character.id}:${editing}:${defaultState.id}`}
          kind={editing}
          character={character}
          defaultState={defaultState}
          onClose={() => setEditing(null)}
        />
      )}

      {growthDialog && (
        <GrowthStageDialog
          key={
            growthDialog.kind === 'edit'
              ? `edit:${growthDialog.stageState.id}`
              : `create:${growthDialog.presetKey}`
          }
          mode={growthDialog}
          character={character}
          defaultState={defaultState}
          onSaved={(stateId) => {
            characters.refreshStates();
            characters.selectState(stateId);
          }}
          onClose={() => setGrowthDialog(null)}
        />
      )}

      {deletingStage && (
        <ConfirmDialog
          title="删除成长阶段形象"
          body={`确定移除成长阶段「${deletingStage.name}」吗？该阶段下独有的视觉参考引用也会一并解除。`}
          okLabel="确认删除"
          danger
          onClose={() => setDeletingStage(null)}
          onConfirm={() => confirmDeleteStage()}
        />
      )}
    </div>
  );
}

function GeneralMasterEditDialog({
  kind,
  character,
  defaultState,
  onClose,
}: {
  readonly kind: 'identity' | 'appearance';
  readonly character: Character;
  readonly defaultState: CharacterState;
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const profile = defaultState.profileFields ?? {};
  void parseJsonRecord(defaultState.metadata);

  const [name, setName] = useState(character.name);
  const [aliases, setAliases] = useState(defaultState.aliasesOverride ?? character.aliases ?? '');
  const [gender, setGender] = useState(profile['gender'] ?? '');
  const [ageLabel, setAgeLabel] = useState(defaultState.ageLabel ?? '');
  const [castingFit, setCastingFit] = useState(() => readIpCastingFit(defaultState.metadata));
  const [voiceTimbre, setVoiceTimbre] = useState(profile['voiceTimbre'] ?? '');
  const [voiceRef, setVoiceRef] = useState(defaultState.baseVoiceReferenceOverride ?? '');

  const [face, setFace] = useState(profile['face'] ?? '');
  const [features, setFeatures] = useState(profile['features'] ?? '');
  const [height, setHeight] = useState(profile['height'] ?? '');
  const [bodyType, setBodyType] = useState(profile['bodyType'] ?? '');
  const [bodyTraits, setBodyTraits] = useState(profile['bodyTraits'] ?? '');
  const [skinTone, setSkinTone] = useState(profile['skinTone'] ?? '');
  const [hairStyle, setHairStyle] = useState(profile['hairStyle'] ?? '');
  const [hairColor, setHairColor] = useState(profile['hairColor'] ?? '');
  const [appearanceNotes, setAppearanceNotes] = useState(
    () => characterLookNotes(defaultState.metadata) ?? '',
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event?: React.FormEvent): Promise<void> => {
    event?.preventDefault();
    if (saving) return;
    if (kind === 'identity' && !name.trim()) {
      setError('姓名不能为空。');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const api = window.hairuiboAPI;
      if (kind === 'identity') {
        const cleanName = name.trim();
        if (cleanName !== character.name) {
          await characters.renameCharacter(character.id, cleanName);
        }
        const nextProfile = {
          ...(defaultState.profileFields ?? {}),
          gender: gender.trim() || null,
          voiceTimbre: voiceTimbre.trim() || null,
        };
        const nextMeta = mergeMetadata(defaultState.metadata, {
          ipCastingFit: castingFit.slice(0, IP_CASTING_FIT_MAX),
        });
        await characters.trackSave(
          api.updateCharacterState({
            projectId: characters.projectId,
            stateId: defaultState.id,
            aliasesOverride: aliases.trim() || null,
            ageLabel: ageLabel.trim() || null,
            baseVoiceReferenceOverride: voiceRef.trim() || null,
            profileFields: nextProfile,
            metadata: nextMeta,
          }),
        );
      } else {
        const nextProfile = {
          ...(defaultState.profileFields ?? {}),
          face: face.trim() || null,
          features: features.trim() || null,
          height: height.trim() || null,
          bodyType: bodyType.trim() || null,
          bodyTraits: bodyTraits.trim() || null,
          skinTone: skinTone.trim() || null,
          hairStyle: hairStyle.trim() || null,
          hairColor: hairColor.trim() || null,
        };
        const nextMeta = mergeMetadata(defaultState.metadata, {
          appearanceNotes: appearanceNotes.trim(),
        });
        await characters.trackSave(
          api.updateCharacterState({
            projectId: characters.projectId,
            stateId: defaultState.id,
            profileFields: nextProfile,
            metadata: nextMeta,
          }),
        );
      }
      characters.refreshStates();
      toast('已保存通用 IP 档案');
      onClose();
    } catch (failure: unknown) {
      setError(describeIpcError(failure));
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={kind === 'identity' ? '编辑 IP 基础与戏路定位' : '编辑核心脸部外貌与体态'}
      wide
      busy={saving}
      boxClass="character-profile-dialog"
      dataOdId={`general-edit-${kind}-dialog`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>
            取消
          </button>
          <button type="submit" form="general-master-edit-form" className="btn btn-primary" disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <form id="general-master-edit-form" className="char-create-form" onSubmit={(e) => void submit(e)}>
        {kind === 'identity' ? (
          <>
            <div className="char-create-row-2">
              <div className="field">
                <label htmlFor="gm-name">姓名</label>
                <input
                  id="gm-name"
                  className="input"
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="gm-aliases">艺名 / 别名</label>
                <input
                  id="gm-aliases"
                  className="input"
                  maxLength={200}
                  value={aliases}
                  onChange={(e) => setAliases(e.target.value)}
                />
              </div>
            </div>
            <div className="char-create-row-2">
              <div className="field">
                <label htmlFor="gm-gender">性别</label>
                <input
                  id="gm-gender"
                  className="input"
                  maxLength={50}
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="gm-age">基准年龄</label>
                <input
                  id="gm-age"
                  className="input"
                  maxLength={50}
                  value={ageLabel}
                  onChange={(e) => setAgeLabel(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="gm-casting-fit">适合出演题材 / 戏路适配</label>
              <input
                id="gm-casting-fit"
                className="input"
                maxLength={IP_CASTING_FIT_MAX}
                placeholder="例如：悬疑犯罪、都市情感（该长相和气质适合出演的作品方向）"
                value={castingFit}
                onChange={(e) => setCastingFit(e.target.value)}
              />
              <div className="char-create-chips" aria-label="适合题材快选">
                {IP_CASTING_FIT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`char-create-chip${castingFit.includes(preset) ? ' is-active' : ''}`}
                    onClick={() => setCastingFit((curr) => togglePresetToken(curr, preset))}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
            <div className="char-create-row-2">
              <div className="field">
                <label htmlFor="gm-timbre">声线音色</label>
                <input
                  id="gm-timbre"
                  className="input"
                  maxLength={200}
                  placeholder="例如：低沉冷冽、略带沙哑"
                  value={voiceTimbre}
                  onChange={(e) => setVoiceTimbre(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="gm-voice-ref">声线参考说明</label>
                <input
                  id="gm-voice-ref"
                  className="input"
                  maxLength={500}
                  placeholder="参考音色风格或配音样本备注"
                  value={voiceRef}
                  onChange={(e) => setVoiceRef(e.target.value)}
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="char-create-row-2">
              <div className="field">
                <label htmlFor="gm-face">面容五官</label>
                <input id="gm-face" className="input" maxLength={200} value={face} onChange={(e) => setFace(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="gm-features">标志特征</label>
                <input id="gm-features" className="input" maxLength={200} value={features} onChange={(e) => setFeatures(e.target.value)} />
              </div>
            </div>
            <div className="char-create-row-2">
              <div className="field">
                <label htmlFor="gm-height">身高</label>
                <input id="gm-height" className="input" maxLength={100} value={height} onChange={(e) => setHeight(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="gm-body-type">体型</label>
                <input id="gm-body-type" className="input" maxLength={100} value={bodyType} onChange={(e) => setBodyType(e.target.value)} />
              </div>
            </div>
            <div className="char-create-row-2">
              <div className="field">
                <label htmlFor="gm-body-traits">体态特征</label>
                <input id="gm-body-traits" className="input" maxLength={200} value={bodyTraits} onChange={(e) => setBodyTraits(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="gm-skin">肤色</label>
                <input id="gm-skin" className="input" maxLength={100} value={skinTone} onChange={(e) => setSkinTone(e.target.value)} />
              </div>
            </div>
            <div className="char-create-row-2">
              <div className="field">
                <label htmlFor="gm-hair-style">发型</label>
                <input id="gm-hair-style" className="input" maxLength={100} value={hairStyle} onChange={(e) => setHairStyle(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="gm-hair-color">发色</label>
                <input id="gm-hair-color" className="input" maxLength={100} value={hairColor} onChange={(e) => setHairColor(e.target.value)} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="gm-appearance-notes">外貌总述</label>
              <textarea
                id="gm-appearance-notes"
                className="textarea"
                rows={3}
                maxLength={2000}
                placeholder="总体外貌气质与五官特征总结…"
                value={appearanceNotes}
                onChange={(e) => setAppearanceNotes(e.target.value)}
              />
            </div>
          </>
        )}
        {error && (
          <p className="character-profile-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function GrowthStageDialog({
  mode,
  character,
  defaultState,
  onSaved,
  onClose,
}: {
  readonly mode: Exclude<GrowthDialogMode, null>;
  readonly character: Character;
  readonly defaultState: CharacterState | null;
  readonly onSaved: (stateId: string) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const isEdit = mode.kind === 'edit';
  const existing = isEdit ? mode.stageState : null;
  const existingStage = existing ? readIpGrowthStage(existing.metadata) : null;
  const initialPresetKey: IpLifeStageKey =
    existingStage?.stageKey ?? (mode.kind === 'create' ? mode.presetKey : 'custom');
  const initialPreset =
    IP_LIFE_STAGE_PRESETS.find((item) => item.key === initialPresetKey) ?? IP_LIFE_STAGE_PRESETS[5];
  const baseProfile = (existing ?? defaultState)?.profileFields ?? {};

  const [stageKey, setStageKey] = useState<IpLifeStageKey>(initialPresetKey);
  const [stageName, setStageName] = useState(
    existing?.name ?? (initialPresetKey === 'custom' ? '' : `${initialPreset.label}期形象`),
  );
  const [stageLabel, setStageLabel] = useState(
    existingStage?.stageLabel ?? (initialPresetKey === 'custom' ? '成长阶段' : initialPreset.label),
  );
  const [ageLabel, setAgeLabel] = useState(existing?.ageLabel ?? initialPreset.defaultAge);
  const [stageSummary, setStageSummary] = useState(existingStage?.stageSummary ?? '');
  const [height, setHeight] = useState(baseProfile['height'] ?? '');
  const [bodyType, setBodyType] = useState(baseProfile['bodyType'] ?? '');
  const [face, setFace] = useState(baseProfile['face'] ?? '');
  const [features, setFeatures] = useState(baseProfile['features'] ?? '');
  const [hairStyle, setHairStyle] = useState(baseProfile['hairStyle'] ?? '');
  const [hairColor, setHairColor] = useState(baseProfile['hairColor'] ?? '');
  const [skinTone, setSkinTone] = useState(baseProfile['skinTone'] ?? '');
  const [bodyTraits, setBodyTraits] = useState(baseProfile['bodyTraits'] ?? '');
  const [voiceTimbre, setVoiceTimbre] = useState(baseProfile['voiceTimbre'] ?? '');
  const [appearanceNotes, setAppearanceNotes] = useState(() =>
    existing ? characterLookNotes(existing.metadata) ?? '' : '',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choosePreset = (key: IpLifeStageKey): void => {
    setStageKey(key);
    const preset = IP_LIFE_STAGE_PRESETS.find((item) => item.key === key) ?? IP_LIFE_STAGE_PRESETS[5];
    if (!isEdit) {
      if (key !== 'custom') {
        setStageName(`${preset.label}期形象`);
        setStageLabel(preset.label);
        setAgeLabel(preset.defaultAge);
      } else {
        setStageLabel('成长阶段');
      }
    } else if (key !== 'custom') {
      setStageLabel(preset.label);
    }
  };

  const submit = async (event?: React.FormEvent): Promise<void> => {
    event?.preventDefault();
    if (saving) return;
    const cleanName = stageName.trim();
    if (!cleanName) {
      setError('阶段名称不能为空。');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const api = window.hairuiboAPI;
      const preset = IP_LIFE_STAGE_PRESETS.find((item) => item.key === stageKey) ?? IP_LIFE_STAGE_PRESETS[5];
      const nextMeta = withCharacterLookNotes(
        withIpGrowthStage(existing?.metadata ?? null, {
          stageKey,
          stageLabel: stageLabel.trim() || preset.label,
          stageOrder: preset.order,
          stageSummary: stageSummary.trim(),
        }),
        appearanceNotes.trim(),
      );
      const profileFields: Record<string, string | null> = {
        ...(existing?.profileFields ?? {}),
        height: height.trim() || null,
        bodyType: bodyType.trim() || null,
        face: face.trim() || null,
        features: features.trim() || null,
        hairStyle: hairStyle.trim() || null,
        hairColor: hairColor.trim() || null,
        skinTone: skinTone.trim() || null,
        bodyTraits: bodyTraits.trim() || null,
        voiceTimbre: voiceTimbre.trim() || null,
      };
      if (isEdit && existing) {
        await characters.trackSave(
          api.updateCharacterState({
            projectId: characters.projectId,
            stateId: existing.id,
            name: cleanName,
            ageLabel: ageLabel.trim() || null,
            profileFields,
            metadata: nextMeta,
          }),
        );
        toast(`已更新成长阶段「${cleanName}」`);
        onSaved(existing.id);
      } else {
        const created = stateFrom(
          await characters.trackSave(
            api.createCharacterState({
              projectId: characters.projectId,
              characterId: character.id,
              name: cleanName,
              ...(ageLabel.trim() ? { ageLabel: ageLabel.trim() } : {}),
              profileFields,
              metadata: nextMeta,
            }),
          ),
        );
        toast(`已添加成长阶段「${cleanName}」`);
        onSaved(created.id);
      }
      onClose();
    } catch (failure: unknown) {
      setError(describeIpcError(failure));
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={isEdit ? `编辑成长阶段 · ${existing?.name ?? ''}` : '添加个人成长阶段形象'}
      wide
      busy={saving}
      boxClass="character-profile-dialog"
      dataOdId="growth-stage-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-od-id="growth-stage-submit"
            disabled={saving}
            onClick={() => void submit()}
          >
            {saving ? '保存中…' : isEdit ? '保存阶段' : '添加阶段'}
          </button>
        </>
      }
    >
      <form id="growth-stage-form" className="char-create-form" onSubmit={(e) => void submit(e)}>
        <div className="field">
          <label>人生阶段</label>
          <div className="char-create-chips" role="group" aria-label="人生阶段快选">
            {IP_LIFE_STAGE_PRESETS.map((preset) => (
              <button
                key={preset.key}
                type="button"
                className={`char-create-chip${stageKey === preset.key ? ' is-active' : ''}`}
                onClick={() => choosePreset(preset.key)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gs-name">阶段名称</label>
            <input
              id="gs-name"
              className="input"
              maxLength={80}
              placeholder="例如：童年期 / 青年峰期 / 暮年态"
              value={stageName}
              onChange={(e) => setStageName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="gs-age">对应年龄</label>
            <input
              id="gs-age"
              className="input"
              maxLength={50}
              placeholder="例如：8岁 / 17岁 / 65岁"
              value={ageLabel}
              onChange={(e) => setAgeLabel(e.target.value)}
            />
          </div>
        </div>
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gs-label">时间线阶段标记</label>
            <input
              id="gs-label"
              className="input"
              maxLength={40}
              placeholder="例如：童年 / 少年 / 老年"
              value={stageLabel}
              onChange={(e) => setStageLabel(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="gs-timbre">该阶段声线音色</label>
            <input
              id="gs-timbre"
              className="input"
              maxLength={200}
              placeholder="例如：清亮童声 / 变声期沙哑 / 苍老沉稳"
              value={voiceTimbre}
              onChange={(e) => setVoiceTimbre(e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="gs-summary">阶段成长节点说明（选填）</label>
          <input
            id="gs-summary"
            className="input"
            maxLength={300}
            placeholder="例如：经历家庭变故前的纯真状态 / 老年鬓角斑白眼神仍锐利"
            value={stageSummary}
            onChange={(e) => setStageSummary(e.target.value)}
          />
        </div>
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gs-height">身高</label>
            <input id="gs-height" className="input" maxLength={100} value={height} onChange={(e) => setHeight(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="gs-body-type">体型</label>
            <input id="gs-body-type" className="input" maxLength={100} value={bodyType} onChange={(e) => setBodyType(e.target.value)} />
          </div>
        </div>
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gs-face">面容五官</label>
            <input id="gs-face" className="input" maxLength={200} value={face} onChange={(e) => setFace(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="gs-features">标志特征（疤痕/皱纹/胎记等）</label>
            <input id="gs-features" className="input" maxLength={200} value={features} onChange={(e) => setFeatures(e.target.value)} />
          </div>
        </div>
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gs-hair-style">发型</label>
            <input id="gs-hair-style" className="input" maxLength={100} value={hairStyle} onChange={(e) => setHairStyle(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="gs-hair-color">发色</label>
            <input id="gs-hair-color" className="input" maxLength={100} value={hairColor} onChange={(e) => setHairColor(e.target.value)} />
          </div>
        </div>
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gs-skin">肤色</label>
            <input id="gs-skin" className="input" maxLength={100} value={skinTone} onChange={(e) => setSkinTone(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="gs-body-traits">体态特征</label>
            <input id="gs-body-traits" className="input" maxLength={200} value={bodyTraits} onChange={(e) => setBodyTraits(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="gs-notes">阶段外貌描述</label>
          <textarea
            id="gs-notes"
            className="textarea"
            rows={3}
            maxLength={2000}
            placeholder="描述该年龄阶段的容貌轮廓、神态变化、皱纹/发色/体态细节…"
            value={appearanceNotes}
            onChange={(e) => setAppearanceNotes(e.target.value)}
          />
        </div>
        {error && (
          <p className="character-profile-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
