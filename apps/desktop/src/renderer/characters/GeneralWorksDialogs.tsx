import { characterStateScope } from './character-state-scope';
import { useMemo, useState } from 'react';
import {
  characterLookNotes,
  type Character,
  type CharacterIpAppearance,
  type CharacterState,
} from '@hairuibo/shared-types';
import { Dialog } from '../shell/Dialog';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { useCharacters } from './CharactersProvider';
import {
  IP_INNATE_PHYSIQUE_KEYS,
  IP_OPTIONAL_STYLING_KEYS,
  isArchivedLegacyLook,
  sortGrowthStates,
  summarizeIpAppearance,
} from './general-profile-meta';
const PROFILE_FIELD_LABELS: Readonly<Record<string, string>> = {
  gender: '性别',
  height: '身高',
  bodyType: '体型',
  skinTone: '肤色',
  face: '面容五官',
  features: '标志特征',
  bodyTraits: '体态特征',
  voiceTimbre: '声线音色',
  hairStyle: '发型',
  hairColor: '发色',
  topWear: '上装',
  bottomWear: '下装',
  shoes: '鞋履',
  accessories: '配饰',
  props: '随身道具',
  ageLabel: '年龄阶段',
  baseVoiceReferenceOverride: '声线参考',
  appearanceNotes: '外貌总述',
};
export interface LinkedWorkCardSnapshot {
  readonly entry: CharacterIpAppearance;
  readonly workCharacter: Character | null;
  readonly workStates: readonly CharacterState[];
  readonly defaultState: CharacterState | null;
  readonly platform: string | null;
  readonly seriesName: string | null;
  readonly ordinal: number | null;
}
export function MergeCandidatesDialog({
  candidates,
  onConfirm,
  onClose,
}: {
  readonly candidates: readonly { readonly character: Character; readonly workTitle: string }[];
  readonly onConfirm: (characterIds: readonly string[]) => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [selected, setSelected] = useState<string[]>(() => candidates.map((c) => c.character.id));
  const [busy, setBusy] = useState(false);
  const toggle = (id: string, checked: boolean) => {
    setSelected((prev) =>
      checked ? [...new Set([...prev, id])] : prev.filter((item) => item !== id),
    );
  };
  const submit = async () => {
    if (!selected.length || busy) return;
    setBusy(true);
    try {
      await onConfirm(selected);
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="核对并整合同名角色"
      lead="请确认以下未收录参演的同名作品角色是否确属同一位原创 IP 演员（默认全部勾选，可剔除无关同名路人）。"
      busy={busy}
      wide
      dataOdId="general-merge-candidates-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selected.length || busy}
            data-od-id="confirm-merge-candidates"
            onClick={() => void submit()}
          >
            {busy ? '整合中…' : `确认整合所选（${selected.length} 部）`}
          </button>
        </>
      }
    >
      <div className="general-merge-list">
        {candidates.map((item) => {
          const checked = selected.includes(item.character.id);
          return (
            <label key={item.character.id} className="item general-merge-row">
              <input
                type="checkbox"
                checked={checked}
                disabled={busy}
                onChange={(e) => toggle(item.character.id, e.target.checked)}
              />
              <span className="t">
                <b>
                  《{item.workTitle}》 · {item.character.name}
                  {item.character.roleLabel ? `（${item.character.roleLabel}）` : ''}
                </b>
                <small>
                  {item.character.identity || '尚未填写剧中身份，整合后将保留该部原有设定与场次'}
                </small>
              </span>
            </label>
          );
        })}
      </div>
    </Dialog>
  );
}
export function QuickEditWorkDialog({
  workProjectId,
  snapshot,
  onSaved,
  onClose,
}: {
  readonly workProjectId: string;
  readonly snapshot: LinkedWorkCardSnapshot;
  readonly onSaved: () => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const wc = snapshot.workCharacter;
  const def = snapshot.defaultState;
  const [name, setName] = useState(wc?.name ?? snapshot.entry.characterName);
  const [roleLabel, setRoleLabel] = useState(wc?.roleLabel ?? '');
  const [identity, setIdentity] = useState(def?.profileFields?.['identity'] ?? wc?.identity ?? '');
  const [bio, setBio] = useState(def?.coreBiographyOverride ?? '');
  const [personality, setPersonality] = useState(def?.corePersonalityOverride ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = async () => {
    if (!wc || !def || busy) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setProblem('请填写剧中角色名称。');
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const api = window.hairuiboAPI;
      if (cleanName !== wc.name) {
        await characters.trackSave(
          api.renameCharacter({ projectId: workProjectId, characterId: wc.id, newName: cleanName }),
        );
      }
      if ((roleLabel.trim() || null) !== (wc.roleLabel ?? null)) {
        await characters.trackSave(
          api.updateCharacter({
            projectId: workProjectId,
            characterId: wc.id,
            roleLabel: roleLabel.trim() || null,
          }),
        );
      }
      await characters.trackSave(
        api.updateCharacterState({
          storyId: await characterStateScope(workProjectId, { stateId: def.id }),
          projectId: workProjectId,
          stateId:def.id,
          coreBiographyOverride: bio.trim() || null,
          corePersonalityOverride: personality.trim() || null,
          profileFields: {
            ...(def.profileFields ?? {}),
            identity: identity.trim() || null,
          },
        }),
      );
      onSaved();
      toast(`已更新《${snapshot.entry.workTitle}》中的角色设定`);
      onClose();
    } catch (error: unknown) {
      setProblem(describeIpcError(error));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`快速改设定 · 《${snapshot.entry.workTitle}》`}
      lead="仅修改该作品内的剧中定位、番位与小传，绝不污染通用库母版及其他作品。"
      busy={busy}
      wide
      dataOdId="general-quick-edit-work-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !wc || !def}
            data-od-id="quick-edit-work-save"
            onClick={() => void submit()}
          >
            {busy ? '保存中…' : '保存剧中设定'}
          </button>
        </>
      }
    >
      <div className="general-quick-edit-form">
        <div className="char-create-row-2">
          <label className="field">
            <span>剧中角色名</span>
            <input
              type="text"
              className="input"
              maxLength={100}
              value={name}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="field">
            <span>剧中番位标签</span>
            <input
              type="text"
              className="input"
              maxLength={32}
              value={roleLabel}
              disabled={busy}
              placeholder="例如：男主 / 女二 / 反派"
              onChange={(e) => setRoleLabel(e.target.value)}
            />
          </label>
        </div>
        <label className="field">
          <span>剧中身份 / 职业定位</span>
          <input
            type="text"
            className="input"
            maxLength={120}
            value={identity}
            disabled={busy}
            placeholder="例如：电讯科长 / 失忆侦探"
            onChange={(e) => setIdentity(e.target.value)}
          />
        </label>
        <label className="field">
          <span>作品小传 / 剧情简介</span>
          <textarea
            className="input"
            rows={3}
            value={bio}
            disabled={busy}
            onChange={(e) => setBio(e.target.value)}
          />
        </label>
        <label className="field">
          <span>剧中性格核心</span>
          <textarea
            className="input"
            rows={2}
            value={personality}
            disabled={busy}
            onChange={(e) => setPersonality(e.target.value)}
          />
        </label>
        {problem && (
          <p className="pstate bad" role="alert">
            {problem}
          </p>
        )}
      </div>
    </Dialog>
  );
}
export function CopyLookAcrossWorksDialog({
  workProjectId,
  sourceSnapshot,
  sourceLook,
  siblingSnapshots,
  onCopied,
  onClose,
}: {
  readonly workProjectId: string;
  readonly sourceSnapshot: LinkedWorkCardSnapshot;
  readonly sourceLook: CharacterState;
  readonly siblingSnapshots: readonly LinkedWorkCardSnapshot[];
  readonly onCopied: () => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const characters = useCharacters();
  const { toast } = useFeedback();
  const candidates = siblingSnapshots.filter(
    (s) => s.workCharacter && s.workCharacter.id !== sourceSnapshot.workCharacter?.id,
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    candidates.map((c) => c.workCharacter!.id),
  );
  const [newStateName, setNewStateName] = useState(sourceLook.name);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const toggle = (charId: string, checked: boolean) => {
    setSelectedIds((prev) =>
      checked ? [...new Set([...prev, charId])] : prev.filter((id) => id !== charId),
    );
  };
  const submit = async () => {
    const fn = window.hairuiboAPI.copyCharacterLookAcrossWorks;
    if (!fn || !sourceSnapshot.workCharacter || !selectedIds.length || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await characters.trackSave(
        fn({
          projectId: workProjectId,
          sourceWorkCharacterId: sourceSnapshot.workCharacter.id,
          sourceStateId: sourceLook.id,
          targetWorkCharacterIds: selectedIds,
          ...(newStateName.trim() && newStateName.trim() !== sourceLook.name
            ? { newStateName: newStateName.trim() }
            : {}),
        }),
      );
      onCopied();
      toast(`已将「${sourceLook.name}」连同参考图复用到 ${res.createdStates.length} 部作品`);
      onClose();
    } catch (error: unknown) {
      setProblem(describeIpcError(error));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={`跨分部复用造型 · ${sourceLook.name}`}
      lead={`将《${sourceSnapshot.entry.workTitle}》的该套造型文本与四视图参考图复制到其他参演分部。`}
      busy={busy}
      wide
      dataOdId="general-copy-look-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selectedIds.length || busy}
            onClick={() => void submit()}
          >
            {busy ? '复用中…' : `复用到所选（${selectedIds.length} 部）`}
          </button>
        </>
      }
    >
      <div className="general-quick-edit-form">
        <label className="field">
          <span>目标分部中的造型名称</span>
          <input
            type="text"
            className="input"
            maxLength={100}
            value={newStateName}
            disabled={busy}
            onChange={(e) => setNewStateName(e.target.value)}
          />
        </label>
        <div className="general-merge-list">
          {candidates.map((item) => {
            const charId = item.workCharacter!.id;
            return (
              <label key={charId} className="item general-merge-row">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(charId)}
                  disabled={busy}
                  onChange={(e) => toggle(charId, e.target.checked)}
                />
                <span className="t">
                  <b>{item.entry.workTitle}</b>
                  <small>剧中角色：{item.workCharacter!.name}</small>
                </span>
              </label>
            );
          })}
          {candidates.length === 0 && (
            <p className="muted" style={{ margin: 0 }}>
              暂无其他可复用的参演作品。
            </p>
          )}
        </div>
        {problem && (
          <p className="pstate bad" role="alert">
            {problem}
          </p>
        )}
      </div>
    </Dialog>
  );
}
export function AppearanceSyncDiffDialog({
  direction,
  masterCharacter,
  masterStates,
  defaultStageId,
  targetSnapshot,
  onConfirm,
  onClose,
}: {
  readonly direction: 'master_to_work' | 'work_to_master';
  readonly masterCharacter: Character;
  readonly masterStates: readonly CharacterState[];
  readonly defaultStageId: string;
  readonly targetSnapshot: LinkedWorkCardSnapshot;
  readonly onConfirm: (opts: {
    readonly generalStateId: string;
    readonly includeStyling: boolean;
    readonly includeAssets: boolean;
  }) => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const availableStages = useMemo(
    () =>
      sortGrowthStates(
        masterStates.filter(
          (s) => s.id === masterCharacter.defaultStateId || !isArchivedLegacyLook(s),
        ),
        masterCharacter.defaultStateId,
      ),
    [masterStates, masterCharacter.defaultStateId],
  );
  const [selectedStageId, setSelectedStageId] = useState(() =>
    availableStages.some((s) => s.id === defaultStageId)
      ? defaultStageId
      : masterCharacter.defaultStateId,
  );
  const [includeStyling, setIncludeStyling] = useState(false);
  const [includeAssets, setIncludeAssets] = useState(true);
  const [busy, setBusy] = useState(false);
  const selectedMasterState =
    availableStages.find((s) => s.id === selectedStageId) ?? availableStages[0] ?? null;
  const workState = targetSnapshot.defaultState;
  const diffRows = useMemo(() => {
    if (!selectedMasterState || !workState) return [];
    const from = direction === 'master_to_work' ? selectedMasterState : workState;
    const to = direction === 'master_to_work' ? workState : selectedMasterState;
    const keys: readonly string[] = includeStyling
      ? [...IP_INNATE_PHYSIQUE_KEYS, ...IP_OPTIONAL_STYLING_KEYS]
      : [...IP_INNATE_PHYSIQUE_KEYS];
    const rows: Array<{ label: string; before: string; after: string }> = [];
    for (const key of keys) {
      const nextVal = from.profileFields?.[key]?.trim() ?? '';
      const curVal = to.profileFields?.[key]?.trim() ?? '';
      if (nextVal && nextVal !== curVal) {
        rows.push({
          label: PROFILE_FIELD_LABELS[key] ?? key,
          before: curVal || '（空）',
          after: nextVal,
        });
      }
    }
    const nextAge = from.ageLabel?.trim() ?? '';
    const curAge = to.ageLabel?.trim() ?? '';
    if (nextAge && nextAge !== curAge) {
      rows.push({ label: '年龄阶段', before: curAge || '（空）', after: nextAge });
    }
    const nextNotes = characterLookNotes(from.metadata)?.trim() ?? '';
    const curNotes = characterLookNotes(to.metadata)?.trim() ?? '';
    if (nextNotes && nextNotes !== curNotes) {
      rows.push({ label: '外貌总述', before: curNotes || '（空）', after: nextNotes });
    }
    return rows;
  }, [direction, includeStyling, selectedMasterState, workState]);
  const submit = async () => {
    if (busy || !selectedMasterState) return;
    setBusy(true);
    try {
      await onConfirm({
        generalStateId: selectedMasterState.id,
        includeStyling,
        includeAssets,
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };
  const title =
    direction === 'master_to_work'
      ? `同步母版外貌 → 《${targetSnapshot.entry.workTitle}》`
      : `从《${targetSnapshot.entry.workTitle}》更新母版外貌`;
  return (
    <Dialog
      title={title}
      lead="默认仅同步先天骨相、五官、肤色与声线，不覆盖剧中服装、发型与战损妆造。"
      busy={busy}
      wide
      dataOdId="general-sync-diff-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !selectedMasterState || !workState}
            data-od-id="confirm-sync-diff"
            onClick={() => void submit()}
          >
            {busy ? '同步中…' : '确认同步'}
          </button>
        </>
      }
    >
      <div className="general-quick-edit-form">
        {availableStages.length > 1 && (
          <label className="field">
            <span>对应母版成长阶段</span>
            <select
              className="input"
              value={selectedStageId}
              disabled={busy}
              onChange={(e) => setSelectedStageId(e.target.value)}
            >
              {availableStages.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                  {st.ageLabel ? `（${st.ageLabel}）` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="general-sync-options">
          <label className="item">
            <input
              type="checkbox"
              checked={includeStyling}
              disabled={busy}
              onChange={(e) => setIncludeStyling(e.target.checked)}
            />
            <span className="t">
              <b>同时覆盖发型与服装造型</b>
              <small>默认关闭，防止把剧组服化道带入母版或洗白该部服装</small>
            </span>
          </label>
          <label className="item">
            <input
              type="checkbox"
              checked={includeAssets}
              disabled={busy}
              onChange={(e) => setIncludeAssets(e.target.checked)}
            />
            <span className="t">
              <b>同时同步四视图与声纹参考资产</b>
              <small>将来源方已上传的立绘、四视图与声纹复制到目标方对应位置</small>
            </span>
          </label>
        </div>
        <div className="general-diff-box">
          <b>变更字段预览（{diffRows.length} 项）</b>
          {diffRows.length === 0 ? (
            <p className="muted" style={{ margin: '6px 0 0', fontSize: 12.5 }}>
              {selectedMasterState && workState
                ? `文本字段已一致（${summarizeIpAppearance(direction === 'master_to_work' ? selectedMasterState : workState) || '无差异'}）${includeAssets ? '，确认后仍可同步参考图与声纹资产。' : '。'}`
                : '暂无可对比字段。'}
            </p>
          ) : (
            <table className="general-diff-table">
              <thead>
                <tr>
                  <th>字段</th>
                  <th>当前值</th>
                  <th>同步后</th>
                </tr>
              </thead>
              <tbody>
                {diffRows.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td className="muted">{row.before}</td>
                    <td>{row.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Dialog>
  );
}
