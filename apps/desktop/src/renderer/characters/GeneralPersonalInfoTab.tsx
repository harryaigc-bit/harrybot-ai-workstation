import { characterStateScope } from './character-state-scope';
import { useState } from 'react';
import {
  characterLookNotes,
  withArchivedLegacyLook,
  type Character,
  type CharacterState,
} from '@hairuibo/shared-types';
import { Dialog } from '../shell/Dialog';
import { ConfirmDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { useCharacters } from './CharactersProvider';
import { stateFrom } from './character-shapes';
import {
  CHARACTER_GENDER_OPTIONS,
  normalizeCharacterGenderZh,
  validateCharacterGenderZh,
} from './character-gender';
import { GeneralFaceAssetsPanel } from './GeneralFaceAssetsPanel';
import {
  IP_LIFE_STAGE_PRESETS,
  isArchivedLegacyLook,
  readIpGrowthStage,
  sortGrowthStates,
  summarizeIpAppearance,
  withIpGrowthStage,
  type IpLifeStageKey,
} from './general-profile-meta';
import { StateLookThumb } from './StateLookThumb';
type GrowthDialogMode =
  | { readonly kind: 'create'; readonly presetKey: IpLifeStageKey }
  | { readonly kind: 'edit'; readonly stageState: CharacterState }
  | null;
export function GeneralPersonalInfoTab(): React.ReactElement | null {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const { character, states, state, readOnly, projectId } = characters;
  const defaultState =
    (character ? states.find((item) => item.id === character.defaultStateId) : undefined) ?? state;
  const [editingMaster, setEditingMaster] = useState(false);
  const [growthDialog, setGrowthDialog] = useState<GrowthDialogMode>(null);
  const [deletingStage, setDeletingStage] = useState<CharacterState | null>(null);
  if (!character) return null;
  const profile = defaultState?.profileFields ?? {};
  const archivedLegacyLooks = states.filter(
    (item) => item.id !== character.defaultStateId && isArchivedLegacyLook(item),
  );
  const growthCandidates = states.filter(
    (item) => item.id === character.defaultStateId || !isArchivedLegacyLook(item),
  );
  const sortedStages = sortGrowthStates(growthCandidates, character.defaultStateId);
  const activeStage =
    (state && !isArchivedLegacyLook(state) ? state : null) ??
    defaultState ??
    sortedStages[0] ??
    null;
  const activeStageMeta = activeStage ? readIpGrowthStage(activeStage.metadata) : null;
  const activeStageProfile = activeStage?.profileFields ?? {};
  const activeIsDefault = activeStage?.id === character.defaultStateId;
  const basicItems = [
    { label: '姓名', value: character.name },
    { label: '别名', value: defaultState?.aliasesOverride ?? character.aliases ?? '' },
    { label: '性别', value: normalizeCharacterGenderZh(profile['gender']) },
    { label: '基准年龄', value: defaultState?.ageLabel ?? '' },
    { label: '声线', value: profile['voiceTimbre'] ?? '' },
    { label: '面容五官', value: profile['face'] ?? '' },
    { label: '肤色', value: profile['skinTone'] ?? '' },
    { label: '身高', value: profile['height'] ?? '' },
    { label: '体型', value: profile['bodyType'] ?? '' },
    { label: '体态', value: profile['bodyTraits'] ?? '' },
  ];
  const activeStageItems = [
    { label: '面容五官', value: activeStageProfile['face'] ?? '' },
    { label: '肤色', value: activeStageProfile['skinTone'] ?? '' },
    { label: '身高', value: activeStageProfile['height'] ?? '' },
    { label: '体型', value: activeStageProfile['bodyType'] ?? '' },
    { label: '体态', value: activeStageProfile['bodyTraits'] ?? '' },
    { label: '声线', value: activeStageProfile['voiceTimbre'] ?? '' },
  ].filter((item) => item.value.trim() !== '');
  const confirmDeleteStage = async (): Promise<void> => {
    const deleteFn = window.hairuiboAPI.deleteCharacterState;
    if (!deletingStage || !deleteFn) return;
    await characters.trackSave(deleteFn({ storyId: await characterStateScope(projectId, { stateId: deletingStage.id  }), projectId, stateId:deletingStage.id }));
    if (activeStage?.id === deletingStage.id) {
      characters.selectState(character.defaultStateId);
    }
    characters.refreshStates();
    toast(`已移除阶段「${deletingStage.name}」`);
    setDeletingStage(null);
  };
  const promoteArchivedLookToStage = async (legacyState: CharacterState): Promise<void> => {
    if (readOnly) return;
    try {
      const updated = stateFrom(
        await characters.trackSave(
          window.hairuiboAPI.updateCharacterState({
            storyId: await characterStateScope(projectId, { stateId: legacyState.id }),
            projectId,
            stateId:legacyState.id,
            metadata: withArchivedLegacyLook(legacyState.metadata, false),
          }),
        ),
      );
      characters.refreshStates();
      characters.selectState(updated.id);
      setGrowthDialog({ kind: 'edit', stageState: updated });
    } catch (failure: unknown) {
      toast(describeIpcError(failure));
    }
  };
  const filledBasicItems = basicItems.filter((item) => item.value.trim() !== '');
  return (
    <div className="col general-profile-hub" data-od-id="general-personal-info">
      <button
        type="button"
        className="character-profile-card general-basic-card"
        data-od-id="general-card-basic"
        disabled={readOnly}
        onClick={() => setEditingMaster(true)}
      >
        <span className="character-profile-card-head">
          <span className="character-profile-card-title">基础资料</span>
          <span className="character-profile-edit-cue">
            <Icon name="edit" size={12} />
            编辑
          </span>
        </span>
        <span className="general-basic-grid">
          {filledBasicItems.map((item) => (
            <span key={item.label} className="general-basic-item">
              <span className="general-basic-label">{item.label}</span>
              <span className="general-basic-value" title={item.value}>
                {item.value}
              </span>
            </span>
          ))}
        </span>
      </button>
      <section className="general-growth-section" data-od-id="general-growth-timeline">
        <div className="general-section-bar">
          <div className="general-section-title">
            <h2>个人成长时间线</h2>
          </div>
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={readOnly}
            data-od-id="add-growth-stage"
            onClick={() => setGrowthDialog({ kind: 'create', presetKey: 'youth' })}
          >
            + 添加阶段
          </button>
        </div>
        <div className="general-stage-pills" role="tablist" aria-label="个人成长阶段">
          {sortedStages.map((stage) => {
            const meta = readIpGrowthStage(stage.metadata);
            const selected = activeStage?.id === stage.id;
            const isBase = stage.id === character.defaultStateId;
            return (
              <button
                key={stage.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`general-stage-pill${selected ? ' is-active' : ''}`}
                data-od-id="growth-stage-node"
                data-stage-id={stage.id}
                onClick={() => characters.selectState(stage.id)}
              >
                <span className="general-stage-pill-name">{stage.name}</span>
                {(stage.ageLabel || meta?.stageLabel || isBase) && (
                  <span className="general-stage-pill-sub">
                    {stage.ageLabel || meta?.stageLabel || '基准'}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {activeStage && (
          <div className="general-stage-panel" data-od-id="growth-stage-detail">
            <div className="general-stage-panel-head">
              <div className="general-stage-panel-title">
                <b>{activeStage.name}</b>
                {activeStage.ageLabel && <span className="tag">{activeStage.ageLabel}</span>}
                {activeStageMeta?.stageSummary && (
                  <span className="muted" style={{ fontSize: 12.5 }}>
                    {activeStageMeta.stageSummary}
                  </span>
                )}
              </div>
              <div className="general-work-section-actions">
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="cast-growth-stage"
                  disabled={!characters.workProjectId || characters.workReadOnly}
                  onClick={() =>
                    characters.openDialog({
                      kind: 'import-character',
                      id: character.id,
                      sourceStateId: activeStage.id,
                    })
                  }
                >
                  派演到作品
                </button>
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="edit-growth-stage"
                  disabled={readOnly}
                  onClick={() =>
                    activeIsDefault
                      ? setEditingMaster(true)
                      : setGrowthDialog({ kind: 'edit', stageState: activeStage })
                  }
                >
                  编辑
                </button>
                {!activeIsDefault && window.hairuiboAPI.deleteCharacterState && (
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    data-od-id="delete-growth-stage"
                    disabled={readOnly}
                    onClick={() => setDeletingStage(activeStage)}
                  >
                    删除
                  </button>
                )}
              </div>
            </div>
            {!activeIsDefault && (
              activeStageItems.length > 0 ? (
                <div className="general-basic-grid is-compact">
                  {activeStageItems.map((item) => (
                    <div key={item.label} className="general-basic-item">
                      <span className="general-basic-label">{item.label}</span>
                      <span className="general-basic-value" title={item.value}>
                        {item.value}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                  该阶段暂未填写差异外貌，可点右上角「编辑」补充。
                </p>
              )
            )}
            <GeneralFaceAssetsPanel
              key={`${projectId}:${activeStage.id}`}
              projectId={projectId}
              stateId={activeStage.id}
              readOnly={readOnly}
              trackSave={characters.trackSave}
            />
          </div>
        )}
      </section>
      {archivedLegacyLooks.length > 0 && (
        <details className="general-legacy-archive" data-od-id="general-legacy-archive">
          <summary>
            <span>历史导入造型归档（{archivedLegacyLooks.length}）</span>
            <small className="muted">旧版造型已隔离保留，可转为成长阶段、派演或删除</small>
          </summary>
          <div className="general-legacy-archive-list">
            {archivedLegacyLooks.map((legacy) => (
              <div
                key={legacy.id}
                className="general-legacy-archive-row"
                data-od-id="general-legacy-archive-item"
              >
                <StateLookThumb projectId={projectId} stateId={legacy.id} />
                <div className="general-legacy-archive-info">
                  <b>{legacy.name}</b>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {summarizeIpAppearance(legacy) || characterLookNotes(legacy.metadata) || '已保留原状态与参考图'}
                  </span>
                </div>
                <div className="general-work-section-actions">
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    disabled={readOnly}
                    onClick={() => void promoteArchivedLookToStage(legacy)}
                  >
                    转为成长阶段
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    disabled={!characters.workProjectId || characters.workReadOnly}
                    onClick={() =>
                      characters.openDialog({
                        kind: 'import-character',
                        id: character.id,
                        sourceStateId: legacy.id,
                      })
                    }
                  >
                    以此派演
                  </button>
                  {window.hairuiboAPI.deleteCharacterState && (
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={readOnly}
                      onClick={() => setDeletingStage(legacy)}
                    >
                      删除
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
      {editingMaster && defaultState && (
        <GeneralMasterEditDialog
          key={`${character.id}:${defaultState.id}`}
          character={character}
          defaultState={defaultState}
          onClose={() => setEditingMaster(false)}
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
          title="删除成长阶段"
          body={`确定移除成长阶段「${deletingStage.name}」吗？`}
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
  character,
  defaultState,
  onClose,
}: {
  readonly character: Character;
  readonly defaultState: CharacterState;
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const profile = defaultState.profileFields ?? {};
  const [name, setName] = useState(character.name);
  const [aliases, setAliases] = useState(defaultState.aliasesOverride ?? character.aliases ?? '');
  const [gender, setGender] = useState(normalizeCharacterGenderZh(profile['gender']));
  const [ageLabel, setAgeLabel] = useState(defaultState.ageLabel ?? '');
  const [voiceTimbre, setVoiceTimbre] = useState(profile['voiceTimbre'] ?? '');
  const [face, setFace] = useState(profile['face'] ?? '');
  const [skinTone, setSkinTone] = useState(profile['skinTone'] ?? '');
  const [height, setHeight] = useState(profile['height'] ?? '');
  const [bodyType, setBodyType] = useState(profile['bodyType'] ?? '');
  const [bodyTraits, setBodyTraits] = useState(profile['bodyTraits'] ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event?: React.FormEvent): Promise<void> => {
    event?.preventDefault();
    if (saving) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setError('姓名不能为空。');
      return;
    }
    const genderError = validateCharacterGenderZh(gender);
    if (genderError) {
      setError(genderError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const api = window.hairuiboAPI;
      if (cleanName !== character.name) {
        await characters.renameCharacter(character.id, cleanName);
      }
      const nextAliases = aliases.trim() || null;
      if (nextAliases !== (character.aliases ?? null)) {
        await characters.trackSave(
          api.updateCharacter({
            projectId: characters.projectId,
            characterId: character.id,
            aliases: nextAliases,
          }),
        );
      }
      const normalizedGender = normalizeCharacterGenderZh(gender);
      const nextProfile: Record<string, string | null> = {
        ...(defaultState.profileFields ?? {}),
        gender: normalizedGender || null,
        voiceTimbre: voiceTimbre.trim() || null,
        face: face.trim() || null,
        skinTone: skinTone.trim() || null,
        height: height.trim() || null,
        bodyType: bodyType.trim() || null,
        bodyTraits: bodyTraits.trim() || null,
      };
      await characters.trackSave(
        api.updateCharacterState({
          storyId: await characterStateScope(characters.projectId, { stateId: defaultState.id }),
          projectId: characters.projectId,
          stateId:defaultState.id,
          aliasesOverride: nextAliases,
          ageLabel: ageLabel.trim() || null,
          profileFields: nextProfile,
        }),
      );
      await characters.reload();
      characters.refreshStates();
      toast('已保存基础资料');
      onClose();
    } catch (failure: unknown) {
      setError(describeIpcError(failure));
      setSaving(false);
    }
  };
  return (
    <Dialog
      title="编辑基础资料"
      wide
      busy={saving}
      boxClass="character-profile-dialog"
      dataOdId="general-edit-basic-dialog"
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
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gm-name">姓名</label>
            <input id="gm-name" className="input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="gm-aliases">别名</label>
            <input id="gm-aliases" className="input" maxLength={200} value={aliases} onChange={(e) => setAliases(e.target.value)} />
          </div>
        </div>
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gm-gender">性别</label>
            <input
              id="gm-gender"
              className="input"
              maxLength={50}
              placeholder="请选择或输入，如：男 / 女"
              value={gender}
              onChange={(e) => setGender(e.target.value)}
            />
            <div className="char-create-chips" aria-label="性别快选">
              {CHARACTER_GENDER_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={`char-create-chip${normalizeCharacterGenderZh(gender) === option ? ' is-active' : ''}`}
                  disabled={saving}
                  onClick={() =>
                    setGender((current) => (normalizeCharacterGenderZh(current) === option ? '' : option))
                  }
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="gm-age">基准年龄</label>
            <input id="gm-age" className="input" maxLength={50} value={ageLabel} onChange={(e) => setAgeLabel(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="gm-face">面容五官</label>
          <input id="gm-face" className="input" maxLength={240} placeholder="脸型轮廓、眉眼、鼻唇与神态" value={face} onChange={(e) => setFace(e.target.value)} />
        </div>
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gm-skin">肤色</label>
            <input id="gm-skin" className="input" maxLength={100} value={skinTone} onChange={(e) => setSkinTone(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="gm-timbre">声线</label>
            <input id="gm-timbre" className="input" maxLength={200} value={voiceTimbre} onChange={(e) => setVoiceTimbre(e.target.value)} />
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
        <div className="field">
          <label htmlFor="gm-body-traits">体态</label>
          <input id="gm-body-traits" className="input" maxLength={200} placeholder="肩背比例、站姿与身形气质（不填饰品/服装）" value={bodyTraits} onChange={(e) => setBodyTraits(e.target.value)} />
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
    existing?.name ?? (initialPresetKey === 'custom' ? '' : `${initialPreset.label}期`),
  );
  const [stageLabel, setStageLabel] = useState(
    existingStage?.stageLabel ?? (initialPresetKey === 'custom' ? '阶段' : initialPreset.label),
  );
  const [ageLabel, setAgeLabel] = useState(existing?.ageLabel ?? initialPreset.defaultAge);
  const [stageSummary, setStageSummary] = useState(existingStage?.stageSummary ?? '');
  const [face, setFace] = useState(baseProfile['face'] ?? '');
  const [skinTone, setSkinTone] = useState(baseProfile['skinTone'] ?? '');
  const [height, setHeight] = useState(baseProfile['height'] ?? '');
  const [bodyType, setBodyType] = useState(baseProfile['bodyType'] ?? '');
  const [bodyTraits, setBodyTraits] = useState(baseProfile['bodyTraits'] ?? '');
  const [voiceTimbre, setVoiceTimbre] = useState(baseProfile['voiceTimbre'] ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choosePreset = (key: IpLifeStageKey): void => {
    setStageKey(key);
    const preset = IP_LIFE_STAGE_PRESETS.find((item) => item.key === key) ?? IP_LIFE_STAGE_PRESETS[5];
    if (!isEdit) {
      if (key !== 'custom') {
        setStageName(`${preset.label}期`);
        setStageLabel(preset.label);
        setAgeLabel(preset.defaultAge);
      } else {
        setStageLabel('阶段');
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
      const nextMeta = withIpGrowthStage(existing?.metadata ?? null, {
        stageKey,
        stageLabel: stageLabel.trim() || preset.label,
        stageOrder: preset.order,
        stageSummary: stageSummary.trim(),
      });
      const profileFields: Record<string, string | null> = {
        ...(existing?.profileFields ?? {}),
        face: face.trim() || null,
        skinTone: skinTone.trim() || null,
        height: height.trim() || null,
        bodyType: bodyType.trim() || null,
        bodyTraits: bodyTraits.trim() || null,
        voiceTimbre: voiceTimbre.trim() || null,
      };
      if (isEdit && existing) {
        await characters.trackSave(
          api.updateCharacterState({
            storyId: await characterStateScope(characters.projectId, { stateId: existing.id }),
            projectId: characters.projectId,
            stateId:existing.id,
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
              storyId: await characterStateScope(characters.projectId, { characterId: character.id }),
              projectId: characters.projectId,
              characterId:character.id,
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
      title={isEdit ? `编辑阶段 · ${existing?.name ?? ''}` : '添加成长阶段'}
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
          <label>阶段预设</label>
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
              value={stageName}
              onChange={(e) => setStageName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="gs-age">年龄</label>
            <input
              id="gs-age"
              className="input"
              maxLength={40}
              placeholder="例如：16岁 / 35岁"
              value={ageLabel}
              onChange={(e) => setAgeLabel(e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="gs-face">面容五官</label>
          <input id="gs-face" className="input" maxLength={240} value={face} onChange={(e) => setFace(e.target.value)} />
        </div>
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gs-skin">肤色</label>
            <input id="gs-skin" className="input" maxLength={100} value={skinTone} onChange={(e) => setSkinTone(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="gs-voice">声线</label>
            <input id="gs-voice" className="input" maxLength={120} value={voiceTimbre} onChange={(e) => setVoiceTimbre(e.target.value)} />
          </div>
        </div>
        <div className="char-create-row-2">
          <div className="field">
            <label htmlFor="gs-height">身高</label>
            <input id="gs-height" className="input" maxLength={100} value={height} onChange={(e) => setHeight(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="gs-body">体型</label>
            <input id="gs-body" className="input" maxLength={100} value={bodyType} onChange={(e) => setBodyType(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="gs-traits">体态</label>
          <input id="gs-traits" className="input" maxLength={200} value={bodyTraits} onChange={(e) => setBodyTraits(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="gs-summary">简注（可选）</label>
          <input id="gs-summary" className="input" maxLength={120} value={stageSummary} onChange={(e) => setStageSummary(e.target.value)} />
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
