import { useEffect, useState } from 'react';
import {
  readCharacterIpAppearances,
  type CharacterIpMode,
  type CharacterIpSameNameStrategy,
  type CharacterState,
} from '@hairuibo/shared-types';
import { Dialog } from '../shell/Dialog';
import { describeIpcError } from '../shell/ipc-error';
import { useFeedback } from '../shell/FeedbackProvider';
import { PLATFORM_LABELS, useCharacters, type CharacterWorkTarget } from './CharactersProvider';
import { statesFrom } from './character-shapes';
import { isArchivedLegacyLook, readIpGrowthStage, sortGrowthStates } from './general-profile-meta';
import { StateLookThumb } from './StateLookThumb';

export function IpImportModeFields({ mode, onChange, disabled }: {
  readonly mode: CharacterIpMode;
  readonly onChange: (mode: CharacterIpMode) => void;
  readonly disabled: boolean;
}): React.ReactElement {
  return <fieldset className="group character-ip-fieldset" disabled={disabled}>
    <legend>导入方式</legend>
    <label className="item"><input type="radio" name="ip-mode" checked={mode === 'skeleton_link'}
      onChange={() => onChange('skeleton_link')} /><span className="t"><b>外貌与视觉参考复用（推荐）</b><small>姓名、脸型外貌描述与视觉参考图（不带入其他作品标签与剧情）</small></span></label>
    <label className="item"><input type="radio" name="ip-mode" checked={mode === 'full_copy'}
      onChange={() => onChange('full_copy')} /><span className="t"><b>完整复制</b><small>同步复制全部形象状态、视觉资产与声纹</small></span></label>
  </fieldset>;
}

export function ImportToWorkDialog({
  characterId,
  initialSourceStateId,
  onClose,
}: {
  readonly characterId: string;
  readonly initialSourceStateId?: string;
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const [options, setOptions] = useState<readonly CharacterWorkTarget[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [mode, setMode] = useState<CharacterIpMode>('skeleton_link');
  const [stages, setStages] = useState<readonly CharacterState[]>([]);
  const [selectedStageId, setSelectedStageId] = useState<string>(initialSourceStateId ?? '');
  const [inWorkName, setInWorkName] = useState('');
  const [inWorkRoleLabel, setInWorkRoleLabel] = useState('');
  const [onExistingSameName, setOnExistingSameName] = useState<CharacterIpSameNameStrategy>('LINK_AND_SYNC');
  const [linkedCollectionIds, setLinkedCollectionIds] = useState<ReadonlySet<string>>(new Set());
  const supportsIp = Boolean(window.hairuiboAPI.transferCharacterBetweenProjects);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const source = characters.characters.find((item) => item.id === characterId);
  const groups = new Map<string | null, CharacterWorkTarget[]>();
  for (const item of options ?? []) {
    const batch = groups.get(item.packName);
    if (batch) batch.push(item);
    else groups.set(item.packName, [item]);
  }

  const toggle = (ids: readonly string[], checked: boolean) => {
    setChosen((current) => checked ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.includes(id)));
  };

  useEffect(() => {
    let alive = true;
    characters
      .workCollections()
      .then((list) => {
        if (!alive) return;
        setOptions(list);
        setChosen(list[0] ? [list[0].id] : []);
      })
      .catch((error: unknown) => {
        if (alive) setProblem(describeIpcError(error));
      });
    if (source) {
      void window.hairuiboAPI
        .getCharacterWithStates({ projectId: characters.projectId, characterId: source.id })
        .then((res) => {
          if (!alive) return;
          const allStates = statesFrom(res);
          const visible = allStates.filter(
            (s) => s.id === source.defaultStateId || s.id === initialSourceStateId || !isArchivedLegacyLook(s),
          );
          const ordered = sortGrowthStates(visible, source.defaultStateId);
          setStages(ordered);
          setSelectedStageId(
            initialSourceStateId && ordered.some((s) => s.id === initialSourceStateId)
              ? initialSourceStateId
              : source.defaultStateId,
          );
          const def = allStates.find((s) => s.id === source.defaultStateId);
          const ids = new Set(
            readCharacterIpAppearances(def?.metadata)
              .filter((entry) => entry.projectId === characters.workProjectId)
              .map((entry) => entry.collectionId),
          );
          setLinkedCollectionIds(ids);
        })
        .catch(() => undefined);
    }
    return () => {
      alive = false;
    };
    // the list is read once when the dialog opens
  }, []);

  const submit = (): void => {
    if (!chosen.length || busy) return;
    setBusy(true);
    setProblem(null);
    const hasStageOverride = Boolean(
      selectedStageId && source && selectedStageId !== source.defaultStateId,
    );
    const hasExtraOptions =
      hasStageOverride ||
      inWorkName.trim() !== '' ||
      inWorkRoleLabel.trim() !== '' ||
      onExistingSameName !== 'LINK_AND_SYNC';
    characters
      .importCharacter(
        characterId,
        supportsIp ? chosen : chosen[0]!,
        mode,
        hasExtraOptions
          ? {
              ...(hasStageOverride ? { sourceGeneralStateId: selectedStageId } : {}),
              ...(inWorkName.trim() ? { inWorkName: inWorkName.trim() } : {}),
              ...(inWorkRoleLabel.trim() ? { inWorkRoleLabel: inWorkRoleLabel.trim() } : {}),
              ...(onExistingSameName !== 'LINK_AND_SYNC' ? { onExistingSameName } : {}),
            }
          : undefined,
      )
      .then((name) => {
        const target = options?.find((item) => item.id === chosen[0]);
        toast(chosen.length === 1 ? `已把「${name}」导入到合集「${target?.name ?? ''}」` : `已创建 ${chosen.length} 个作品角色副本。`);
        onClose();
      })
      .catch((error: unknown) => {
        setProblem(describeIpcError(error));
        setBusy(false);
      });
  };

  return (
    <Dialog
      title="导入到作品"
      lead={`为「${source?.name ?? '角色'}」创建作品内独立档案，并在母版保留参演记录。`}
      busy={busy}
      onClose={onClose}
      dataOdId="import-to-work-dialog"
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!chosen.length || busy}
            onClick={submit}
          >
            导入
          </button>
        </>
      }
    >
      {options === null && problem === null && <p className="muted">正在读取作品的合集……</p>}
      {options !== null && options.length === 0 && (
        <p className="muted" data-od-id="import-no-collection">
          当前作品还没有角色合集。先在角色库的电影台或短剧台里为作品创建合集，再来导入。
        </p>
      )}
      {options !== null && options.length > 0 && (
        <div role={supportsIp ? 'group' : 'radiogroup'} aria-label="导入到的合集" className="group character-ip-targets">
          {[...groups].map(([packName, members]) => (
            <fieldset className="character-ip-fieldset" key={packName ?? ''} disabled={busy}>
              <legend>{packName ?? '单部作品与独立合集'}</legend>
              {supportsIp && packName && <label className="item">
                <input type="checkbox" aria-label={`全选本系列 ${packName}`}
                  checked={members.every(({ id }) => chosen.includes(id))}
                  ref={(element) => {
                    if (element) element.indeterminate = members.some(({ id }) => chosen.includes(id)) &&
                      !members.every(({ id }) => chosen.includes(id));
                  }}
                  onChange={(event) => toggle(members.map(({ id }) => id), event.target.checked)} />
                <span className="t"><b>全选本系列</b></span>
              </label>}
              {members.map((item) => (
                <label key={item.id} className="item" data-od-id={`import-target-${item.id}`}>
                  <input
                    type={supportsIp ? 'checkbox' : 'radio'}
                    name="import-target"
                    checked={chosen.includes(item.id)}
                    onChange={(event) => supportsIp ? toggle([item.id], event.target.checked) : setChosen([item.id])}
                  />
                  <span className="t">
                    <b>{item.displayName}</b>
                    <small>{item.platform === undefined ? '' : PLATFORM_LABELS[item.platform]}</small>
                  </span>
                  {linkedCollectionIds.has(item.id) && <span className="tag ok">已关联</span>}
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      )}
      {supportsIp && options?.length ? <IpImportModeFields mode={mode} onChange={setMode} disabled={busy} /> : null}
      {supportsIp && options?.length && (stages.length > 1 || Boolean(initialSourceStateId)) ? (
        <fieldset className="group character-ip-fieldset" disabled={busy} data-od-id="import-stage-selector">
          <legend>派演成长阶段</legend>
          <div className="general-cast-stage-pills">
            {stages.map((st) => {
              const stageMeta = readIpGrowthStage(st.metadata);
              const isDefault = st.id === source?.defaultStateId;
              const checked = selectedStageId === st.id;
              return (
                <label
                  key={st.id}
                  className={`general-cast-stage-pill${checked ? ' is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="cast-source-stage"
                    checked={checked}
                    onChange={() => setSelectedStageId(st.id)}
                  />
                  <StateLookThumb
                    projectId={characters.projectId}
                    stateId={st.id}
                    className="general-cast-stage-thumb"
                  />
                  <span>
                    <b>{st.name}</b>
                    <small>
                      {stageMeta?.stageLabel ?? (isDefault ? '默认基准' : '成长阶段')}
                      {st.ageLabel ? ` · ${st.ageLabel}` : ''}
                    </small>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      {supportsIp && options?.length ? (
        <details className="general-cast-advanced" data-od-id="import-advanced-options">
          <summary>剧中建档选项（可选改名、初始番位与同名策略）</summary>
          <div className="general-cast-advanced-body">
            <label className="field">
              <span>剧中角色名（留空沿用「{source?.name ?? '母版名'}」）</span>
              <input
                type="text"
                className="input"
                maxLength={100}
                value={inWorkName}
                disabled={busy}
                placeholder={`例如：少年${source?.name ?? ''}`}
                onChange={(e) => setInWorkName(e.target.value)}
              />
            </label>
            <label className="field">
              <span>目标作品内初始番位标签（仅写入作品，不污染通用库）</span>
              <input
                type="text"
                className="input"
                maxLength={32}
                value={inWorkRoleLabel}
                disabled={busy}
                placeholder="例如：男主 / 反派 / 客串"
                onChange={(e) => setInWorkRoleLabel(e.target.value)}
              />
            </label>
            <label className="field">
              <span>目标作品已存在同名骨架角色时</span>
              <select
                className="input"
                value={onExistingSameName}
                disabled={busy}
                onChange={(e) => setOnExistingSameName(e.target.value as CharacterIpSameNameStrategy)}
              >
                <option value="LINK_AND_SYNC">关联已有同名角色并补全骨相/四视图（推荐 · 保留原剧情）</option>
                <option value="CREATE_COPY">保留原角色并创建新副本</option>
                <option value="SKIP">跳过已有同名角色的作品</option>
              </select>
            </label>
          </div>
        </details>
      ) : null}
      {problem !== null && (
        <div className="pstate bad" role="alert">
          {problem}
        </div>
      )}
    </Dialog>
  );
}
