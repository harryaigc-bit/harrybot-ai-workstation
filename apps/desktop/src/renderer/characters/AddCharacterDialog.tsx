import { useMemo, useState } from 'react';
import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import type { CharacterIpMode } from '@hairuibo/shared-types';
import { Dialog } from '../shell/Dialog';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { CharacterAvatar } from './CharacterAvatar';
import { charactersFrom } from './character-shapes';
import { useCharacters } from './CharactersProvider';
import { IpImportModeFields } from './ImportToWorkDialog';
import { LABEL_MAX, NAME_MAX } from './profile-sections';
import {
  CHARACTER_GENDER_OPTIONS,
  normalizeCharacterGenderZh,
  validateCharacterGenderZh,
} from './character-gender';
import { IP_CASTING_FIT_PRESETS, togglePresetToken } from './general-profile-meta';
export type AddCharacterMode = 'manual' | 'import';
export interface AddCharacterDialogProps {
  readonly collectionId?: string | null;
  readonly initialMode?: AddCharacterMode;
  readonly onClose: () => void;
}
const ROLE_LABEL_PRESETS = ['男主', '女主', '主角', '配角', '反派'] as const;
export function AddCharacterDialog({
  collectionId,
  initialMode = 'manual',
  onClose,
}: AddCharacterDialogProps): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const targetCollectionId = collectionId ?? characters.collection?.id ?? null;
  const canImportFromGeneral =
    !characters.general &&
    Boolean(targetCollectionId) &&
    Boolean(window.hairuiboAPI.listCharactersByProject);
  const [mode, setMode] = useState<AddCharacterMode>(
    canImportFromGeneral ? initialMode : 'manual',
  );
  const [name, setName] = useState('');
  const [roleLabel, setRoleLabel] = useState('');
  const [gender, setGender] = useState('');
  const [ageLabel, setAgeLabel] = useState('');
  const [identity, setIdentity] = useState('');
  const [biography, setBiography] = useState('');
  const [personality, setPersonality] = useState('');
  const [face, setFace] = useState('');
  const [voiceTimbre, setVoiceTimbre] = useState('');
  const [castingFit, setCastingFit] = useState('');
  const [appearanceNotes, setAppearanceNotes] = useState('');
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [importMode, setImportMode] = useState<CharacterIpMode>('skeleton_link');
  const [imported, setImported] = useState<string[]>([]);
  const [failures, setFailures] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: actors, error: actorsError } = useLoaded(async () => {
    if (!canImportFromGeneral || !window.hairuiboAPI.listCharactersByProject) return [];
    return charactersFrom(
      await window.hairuiboAPI.listCharactersByProject({ projectId: GENERAL_LIBRARY_PROJECT_ID }),
    ).filter(({ archivedAt }) => !archivedAt);
  }, `${GENERAL_LIBRARY_PROJECT_ID}:${canImportFromGeneral ? '1' : '0'}`);
  const filteredActors = useMemo(() => {
    if (!actors) return null;
    const q = search.trim().toLocaleLowerCase();
    if (!q) return actors;
    return actors.filter((actor) =>
      [actor.name, actor.roleLabel, actor.identity].some((value) =>
        value?.toLocaleLowerCase().includes(q),
      ),
    );
  }, [actors, search]);
  const handleModeChange = (nextMode: AddCharacterMode): void => {
    if (nextMode === mode || submitting) return;
    setMode(nextMode);
    setError(null);
    setFailures([]);
  };
  const handleManualSubmit = async (): Promise<void> => {
    const cleanName = name.trim();
    if (!cleanName) {
      setError('请填写角色名称。');
      return;
    }
    if ([...cleanName].length > NAME_MAX) {
      setError(`角色名称最多 ${NAME_MAX} 个字符。`);
      return;
    }
    const cleanLabel = roleLabel.trim();
    if ([...cleanLabel].length > LABEL_MAX) {
      setError(`角色标签最多 ${LABEL_MAX} 个字符。`);
      return;
    }
    const genderError = validateCharacterGenderZh(gender);
    if (genderError) {
      setError(genderError);
      return;
    }
    const normalizedGender = normalizeCharacterGenderZh(gender);
    setSubmitting(true);
    setError(null);
    try {
      await characters.createCharacter(
        cleanName,
        characters.general
          ? {
              ...(normalizedGender ? { gender: normalizedGender } : {}),
              ...(ageLabel.trim() ? { ageLabel: ageLabel.trim() } : {}),
              ...(face.trim() ? { face: face.trim() } : {}),
              ...(voiceTimbre.trim() ? { voiceTimbre: voiceTimbre.trim() } : {}),
              ...(castingFit.trim() ? { castingFit: castingFit.trim() } : {}),
              ...(appearanceNotes.trim() ? { appearanceNotes: appearanceNotes.trim() } : {}),
            }
          : {
              ...(cleanLabel ? { roleLabel: cleanLabel } : {}),
              ...(normalizedGender ? { gender: normalizedGender } : {}),
              ...(ageLabel.trim() ? { ageLabel: ageLabel.trim() } : {}),
              ...(identity.trim() ? { identity: identity.trim() } : {}),
              ...(biography.trim() ? { biography: biography.trim() } : {}),
              ...(personality.trim() ? { personality: personality.trim() } : {}),
            },
      );
      toast(characters.general ? `已新建通用人物「${cleanName}」` : `已添加角色「${cleanName}」`);
      onClose();
    } catch (failure: unknown) {
      setError(describeIpcError(failure));
    } finally {
      setSubmitting(false);
    }
  };
  const handleImportSubmit = async (): Promise<void> => {
    if (!targetCollectionId) return;
    setSubmitting(true);
    setFailures([]);
    setError(null);
    const failed: string[] = [];
    let succeededCount = 0;
    for (const id of chosen) {
      try {
        await characters.importCharacter(id, targetCollectionId, importMode);
        succeededCount += 1;
        setImported((current) => [...current, id]);
        setChosen((current) => current.filter((item) => item !== id));
      } catch (cause: unknown) {
        const actorName = actors?.find((item) => item.id === id)?.name ?? '角色';
        failed.push(`${actorName}：${describeIpcError(cause)}`);
      }
    }
    if (failed.length === 0) {
      toast(`已从通用角色库导入 ${imported.length + succeededCount} 个角色。`);
      onClose();
    } else {
      setFailures(failed);
      setSubmitting(false);
    }
  };
  return (
    <Dialog
      title={characters.general ? '新建通用人物' : '添加角色'}
      lead={
        characters.general
          ? '创建跨作品复用的 IP 形象母版，仅维护外貌、声线与适合出演的题材方向。'
          : '自主创建新角色，或从通用角色库直接引入已有角色。'
      }
      wide
      busy={submitting}
      boxClass="char-create-dialog"
      dataOdId="add-character-dialog"
      onClose={onClose}
      footer={
        mode === 'manual' ? (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={onClose}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-od-id="char-create-submit"
              disabled={submitting || characters.readOnly}
              onClick={() => void handleManualSubmit()}
            >
              {submitting ? '创建中…' : characters.general ? '创建通用人物' : '创建角色'}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={onClose}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-od-id="char-import-submit"
              disabled={submitting || !chosen.length || characters.readOnly}
              onClick={() => void handleImportSubmit()}
            >
              {submitting
                ? '正在导入…'
                : chosen.length > 0
                  ? `导入所选角色（${chosen.length}）`
                  : '导入所选角色'}
            </button>
          </>
        )
      }
    >
      {canImportFromGeneral && (
        <div className="seg char-create-mode-seg" role="tablist" aria-label="添加角色方式">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manual'}
            className={mode === 'manual' ? 'on' : undefined}
            data-od-id="char-create-mode-manual"
            disabled={submitting}
            onClick={() => handleModeChange('manual')}
          >
            自主创建
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'import'}
            className={mode === 'import' ? 'on' : undefined}
            data-od-id="char-create-mode-import"
            disabled={submitting}
            onClick={() => handleModeChange('import')}
          >
            从通用角色库导入
          </button>
        </div>
      )}
      <div className="char-create-panel-scroll" role="tabpanel">
        {mode === 'manual' ? (
          <div className="char-create-form" data-od-id="char-manual-form">
            <div className="char-create-row-2">
              <div className="field">
                <label htmlFor="char-create-name">
                  角色名称
                  <span className="char-create-req">必填</span>
                </label>
                <input
                  id="char-create-name"
                  className="input"
                  maxLength={NAME_MAX}
                  placeholder="例如：林深"
                  disabled={submitting}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setError(null);
                  }}
                />
              </div>
              {!characters.general ? (
                <div className="field">
                  <label htmlFor="char-create-role">角色标签（选填）</label>
                  <input
                    id="char-create-role"
                    className="input"
                    maxLength={LABEL_MAX}
                    placeholder="例如：男主 / 核心反派"
                    disabled={submitting}
                    value={roleLabel}
                    onChange={(event) => {
                      setRoleLabel(event.target.value);
                      setError(null);
                    }}
                  />
                  <div className="char-create-chips" aria-label="常用角色定位快选">
                    {ROLE_LABEL_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`char-create-chip${roleLabel === preset ? ' is-active' : ''}`}
                        disabled={submitting}
                        onClick={() =>
                          setRoleLabel((current) => (current === preset ? '' : preset))
                        }
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="field">
                  <label htmlFor="char-create-age">视觉年龄（选填）</label>
                  <input
                    id="char-create-age"
                    className="input"
                    maxLength={50}
                    placeholder="例如：26 岁 / 青年"
                    disabled={submitting}
                    value={ageLabel}
                    onChange={(event) => setAgeLabel(event.target.value)}
                  />
                </div>
              )}
            </div>
            <div className="char-create-row-2">
              <div className="field">
                <label htmlFor="char-create-gender">性别（选填）</label>
                <input
                  id="char-create-gender"
                  className="input"
                  maxLength={50}
                  placeholder="例如：男 / 女"
                  disabled={submitting}
                  value={gender}
                  onChange={(event) => setGender(event.target.value)}
                />
                <div className="char-create-chips" aria-label="性别快选">
                  {CHARACTER_GENDER_OPTIONS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`char-create-chip${normalizeCharacterGenderZh(gender) === preset ? ' is-active' : ''}`}
                      disabled={submitting}
                      onClick={() =>
                        setGender((current) => (normalizeCharacterGenderZh(current) === preset ? '' : preset))
                      }
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              {characters.general ? (
                <div className="field">
                  <label htmlFor="char-create-voice">声线音色（选填）</label>
                  <input
                    id="char-create-voice"
                    className="input"
                    maxLength={200}
                    placeholder="例如：清冷低沉 / 少年感清亮"
                    disabled={submitting}
                    value={voiceTimbre}
                    onChange={(event) => setVoiceTimbre(event.target.value)}
                  />
                </div>
              ) : (
                <div className="field">
                  <label htmlFor="char-create-age">年龄（选填）</label>
                  <input
                    id="char-create-age"
                    className="input"
                    maxLength={50}
                    placeholder="例如：28 岁 / 青年"
                    disabled={submitting}
                    value={ageLabel}
                    onChange={(event) => setAgeLabel(event.target.value)}
                  />
                </div>
              )}
            </div>
            {characters.general ? (
              <>
                <div className="field">
                  <label htmlFor="char-create-face">面容五官（选填）</label>
                  <input
                    id="char-create-face"
                    className="input"
                    maxLength={200}
                    placeholder="例如：骨相清冽、下颌线锋利、左眼尾细痣"
                    disabled={submitting}
                    value={face}
                    onChange={(event) => setFace(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="char-create-casting-fit">适合出演题材 / 戏路适配（选填）</label>
                  <input
                    id="char-create-casting-fit"
                    className="input"
                    maxLength={400}
                    placeholder="例如：悬疑犯罪、都市情感（这张脸最适合演的作品类型）"
                    disabled={submitting}
                    value={castingFit}
                    onChange={(event) => setCastingFit(event.target.value)}
                  />
                  <div className="char-create-chips" aria-label="适合出演题材快选">
                    {IP_CASTING_FIT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`char-create-chip${castingFit.includes(preset) ? ' is-active' : ''}`}
                        disabled={submitting}
                        onClick={() => setCastingFit((current) => togglePresetToken(current, preset))}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="char-create-appearance-notes">外貌与体态描述（选填）</label>
                  <textarea
                    id="char-create-appearance-notes"
                    className="textarea"
                    rows={3}
                    maxLength={2000}
                    placeholder="简述身高体型、发型发色、整体视觉气质等个人外貌特征…"
                    disabled={submitting}
                    value={appearanceNotes}
                    onChange={(event) => setAppearanceNotes(event.target.value)}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="char-create-identity">身份 / 职业（选填）</label>
                  <input
                    id="char-create-identity"
                    className="input"
                    maxLength={200}
                    placeholder="例如：刑侦支队队长 / 落魄古董修复师"
                    disabled={submitting}
                    value={identity}
                    onChange={(event) => setIdentity(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="char-create-bio">角色简介（选填）</label>
                  <textarea
                    id="char-create-bio"
                    className="textarea"
                    rows={3}
                    maxLength={4000}
                    placeholder="简述角色背景经历、核心困境与在故事中的作用…"
                    disabled={submitting}
                    value={biography}
                    onChange={(event) => setBiography(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="char-create-personality">核心性格（选填）</label>
                  <textarea
                    id="char-create-personality"
                    className="textarea"
                    rows={2}
                    maxLength={4000}
                    placeholder="例如：外冷内热、观察力极强但极度不信任他人…"
                    disabled={submitting}
                    value={personality}
                    onChange={(event) => setPersonality(event.target.value)}
                  />
                </div>
              </>
            )}
            <div className="char-create-note">
              仅「角色名称」为必填项；其余基础信息均为选填，提交后会自动保存到该角色的「基础资料」，后续可随时补充修改。
            </div>
            {error && (
              <div className="char-create-error" role="alert">
                {error}
              </div>
            )}
          </div>
        ) : (
          <div className="char-create-form" data-od-id="import-ip-to-collection">
            <div className="field">
              <label htmlFor="char-import-search">筛选通用角色库角色</label>
              <input
                id="char-import-search"
                type="search"
                className="input"
                placeholder="搜索姓名、标签或身份…"
                disabled={submitting}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            {actorsError ? (
              <p role="alert">{actorsError}</p>
            ) : filteredActors === null ? (
              <p className="muted" role="status">
                正在读取通用角色库…
              </p>
            ) : !actors?.length ? (
              <p className="muted">通用角色库还没有个人 IP。</p>
            ) : !filteredActors.length ? (
              <p className="muted">没有符合条件的角色。</p>
            ) : (
              <div
                className="group character-ip-targets char-import-targets"
                role="group"
                aria-label="选择个人 IP"
              >
                {filteredActors.map((actor) => (
                  <label key={actor.id} className="item">
                    <input
                      type="checkbox"
                      checked={chosen.includes(actor.id)}
                      disabled={submitting || imported.includes(actor.id)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setChosen((current) =>
                          checked
                            ? [...current, actor.id]
                            : current.filter((id) => id !== actor.id),
                        );
                      }}
                    />
                    <CharacterAvatar
                      projectId={GENERAL_LIBRARY_PROJECT_ID}
                      id={actor.id}
                      stateId={actor.defaultStateId}
                      name={actor.name}
                    />
                    <span className="t">
                      <b>{actor.name}</b>
                      {(actor.roleLabel || actor.identity) && (
                        <small>{[actor.roleLabel, actor.identity].filter(Boolean).join(' · ')}</small>
                      )}
                    </span>
                    {imported.includes(actor.id) && <span className="tag ok">已引入</span>}
                  </label>
                ))}
              </div>
            )}
            {actors?.length ? (
              <IpImportModeFields mode={importMode} onChange={setImportMode} disabled={submitting} />
            ) : null}
            {failures.length > 0 && (
              <ul role="alert" className="pstate bad">
                {failures.map((message, index) => (
                  <li key={index}>{message}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
