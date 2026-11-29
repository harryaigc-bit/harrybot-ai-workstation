/**
 * 参考素材: the images (up to 9, shown 3 / 6 / 9 at a time) and videos (up to 3) the next generation
 * carries. A material is a project Asset: added from the project's assets or by importing a file
 * through the main process' own file dialog (the Renderer never sees a path). What a mode accepts is
 * the frozen design's rule (the other kind of slots are disabled, with the reason); the role of a
 * material (基础图, 首帧, 角色参考 …) is set from its context menu and kept by asset id.
 */
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnchoredPop } from '../shell/AnchoredPop';
import { AppSelect } from '../shell/AppSelect';
import { ConfirmDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { AssetMedia } from '../characters/AssetMedia';
import { DuplicateDialog } from '../writing-desk/tabs/AssetsTab';
import { ReferenceAssetPickerDialog } from './ReferenceAssetPickerDialog';
import type { DuplicateChoice, DuplicateQuestion } from '../characters/use-state-assets';
import {
  addMaterial,
  dropIncompatible,
  incompatibilities,
  kindOfMime,
  materialsOf,
  modeSwitchText,
  moveMaterial,
  otherRoles,
  removeMaterial,
  rewriteInput,
  roleKeyOf,
  setRole,
} from './materials';
import type { Incompatibility, Material } from './materials';
import {
  GENERATION_MODES,
  MODE_NAMES,
  capOf,
  reasonOf,
  rolesOf,
} from './prompt-model';
import type { GenerationMode, MaterialKind } from './prompt-model';
import { usePrompt } from './PromptProvider';

const KINDS: readonly {
  readonly kind: MaterialKind;
  readonly title: string;
  readonly add: string;
}[] = [
  { kind: 'image', title: '参考图片', add: '上传图片' },
  { kind: 'video', title: '参考视频', add: '上传视频' },
];

type RolePopState = {
  readonly kind: MaterialKind;
  readonly materialId: string;
  readonly index: number;
  readonly left: number;
  readonly top: number;
};

type Dialog =
  | {
      readonly kind: 'mode';
      readonly to: GenerationMode;
      readonly bad: readonly Incompatibility[];
      readonly pendingRole?: { readonly id: string; readonly roleKey: string | null };
    }
  | {
      readonly kind: 'picker';
      readonly materialKind: MaterialKind;
    }
  | {
      readonly kind: 'duplicate';
      readonly question: DuplicateQuestion;
      readonly answer: (choice: DuplicateChoice | null) => void;
    };

export function ReferenceMaterials({
  embedded = false,
  inComposer = false,
  children,
}: {
  readonly embedded?: boolean;
  readonly inComposer?: boolean;
  readonly children?: React.ReactNode;
} = {}): React.ReactElement | null {
  const { store, state, roles, change } = usePrompt();
  const { toast, showMenu } = useFeedback();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dragging, setDragging] = useState<{ kind: MaterialKind; id: string } | null>(null);
  const [rolePop, setRolePop] = useState<RolePopState | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpTrigger = useRef<HTMLButtonElement>(null);
  const helpClose = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!rolePop) return;
    const onMouseDown = (event: MouseEvent): void => {
      const target = event.target instanceof Element ? event.target : null;
      if (
        target?.closest('[data-od-id="grok-role-popover"]') ||
        target?.closest('[data-od-id="ref-role-trigger"]')
      ) {
        return;
      }
      setRolePop(null);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setRolePop(null);
      }
    };
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [rolePop]);
  // the popup lives outside the panel (so nothing can clip it): leaving the trigger for the popup keeps it open
  const keepHelp = (): void => {
    if (helpClose.current) clearTimeout(helpClose.current);
    helpClose.current = null;
    setHelpOpen(true);
  };
  const releaseHelp = (): void => {
    if (helpClose.current) clearTimeout(helpClose.current);
    helpClose.current = setTimeout(() => setHelpOpen(false), 120);
  };
  const importing = useRef(false);
  const draft = state.draft;
  if (draft === null) return null;
  const mode = draft.configuration.generationMode;
  const isScriptMode = !embedded && draft.input.kind === 'SCRIPT';
  const disabled = state.busy || state.project?.readOnly === true;
  const assetsOf = (
    id: string,
  ): { label: string; mimeType: string; versionId?: string | null } | undefined =>
    state.sources?.assets.find((asset) => asset.id === id);

  const fail = (error: unknown): void =>
    toast(error instanceof Error ? error.message : describeIpcError(error));

  const apply = (result: ReturnType<typeof addMaterial>): void => {
    if ('error' in result) {
      toast(result.error);
      return;
    }
    change(result.draft, result.memory);
  };

  const resolveTargetModeForAdd = (kind: MaterialKind, count: number): GenerationMode => {
    if (mode !== 't2v') return mode;
    if (kind === 'image') return 'r2v';
    return count > 1 ? 'r2v' : 'v2v';
  };

  const addMultipleFromProject = (
    assetIds: readonly string[],
    kind?: MaterialKind,
  ): void => {
    const inferredKind =
      kind ??
      (() => {
        const first = assetIds.map((id) => assetsOf(id)).find(Boolean);
        return first ? (kindOfMime(first.mimeType) ?? 'image') : 'image';
      })();
    const targetMode = resolveTargetModeForAdd(inferredKind, assetIds.length);
    let nextDraft =
      targetMode !== mode
        ? {
            ...draft,
            configuration: { ...draft.configuration, generationMode: targetMode },
          }
        : draft;
    let nextMemory = roles;
    for (const assetId of assetIds) {
      const asset = assetsOf(assetId);
      if (!asset) continue;
      const res = addMaterial(nextDraft, nextMemory, targetMode, {
        id: assetId,
        label: asset.label,
        mimeType: asset.mimeType,
      });
      if ('error' in res) {
        toast(res.error);
        break;
      }
      nextDraft = res.draft;
      nextMemory = res.memory;
    }
    if (nextDraft !== draft || nextMemory !== roles) {
      change(nextDraft, nextMemory);
    }
  };

  const importFile = async (kind: MaterialKind): Promise<void> => {
    if (importing.current || state.project === null) return;
    importing.current = true;
    try {
      const api = window.hairuiboAPI;
      const projectId = state.project.projectId;
      let result = await api.importAsset({ projectId });
      if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
        const duplicate = result;
        const choice = await new Promise<DuplicateChoice | null>((resolve) =>
          setDialog({
            kind: 'duplicate',
            question: {
              originalName: duplicate.originalName,
              existingAssetName: duplicate.duplicateInfo.existingAssetName,
            },
            answer: resolve,
          }),
        );
        if (choice === null) return;
        result = await api.importAsset({
          projectId,
          stagingId: duplicate.stagingId,
          duplicateDecision: choice,
        });
      }
      if (result.status === 'CANCELLED' || result.status === 'DUPLICATE_DECISION_REQUIRED') return;
      await store.refreshSources();
      const found = store.getState().sources?.assets.find((asset) => asset.id === result.assetId);
      if (!found) {
        toast('文件已导入，但还不能作为参考素材使用。');
        return;
      }
      if (kindOfMime(found.mimeType) !== kind) {
        toast(kind === 'image' ? '请选择图片文件。' : '请选择视频文件。');
        return;
      }
      const latest = store.getState().draft;
      if (latest) {
        const latestMode = latest.configuration.generationMode;
        const targetMode =
          latestMode === 't2v' ? (kind === 'image' ? 'r2v' : 'v2v') : latestMode;
        const baseDraft =
          targetMode !== latestMode
            ? {
                ...latest,
                configuration: { ...latest.configuration, generationMode: targetMode },
              }
            : latest;
        apply(
          addMaterial(baseDraft, roles, targetMode, {
            id: found.id,
            label: found.label,
            mimeType: found.mimeType,
          }),
        );
      }
    } catch (error) {
      fail(error);
    } finally {
      importing.current = false;
    }
  };

  const openAddPicker = (kind: MaterialKind): void => {
    setDialog({ kind: 'picker', materialKind: kind });
  };

  const openRoleMenu = (
    event: React.MouseEvent,
    kind: MaterialKind,
    material: Material,
    index: number,
  ): void => {
    event.preventDefault();
    const definitions = rolesOf(kind, mode);
    const current = roleKeyOf(roles, material.id, kind, mode);
    const list = materialsOf(draft, kind);
    const title = `${kind === 'image' ? '图' : '视频'}${index + 1} · 素材用途（${mode}）`;
    showMenu(event.clientX, event.clientY, [
      { label: title, disabled: true },
      ...(definitions.length === 0
        ? [
            {
              label: `当前模式（${mode}）下${kind === 'image' ? '图片' : '视频'}不设用途`,
              disabled: true,
            },
          ]
        : definitions.map((definition) => ({
            label: `${current === definition.key ? '✓ ' : ''}${definition.label}`,
            run: () => apply(setRole(draft, roles, mode, material.id, definition.key)),
          }))),
      { separator: true },
      {
        label: '取消用途绑定',
        disabled: current === null,
        run: () => apply(setRole(draft, roles, mode, material.id, null)),
      },
      { separator: true },
      {
        label: '前移',
        disabled: index === 0,
        run: () => apply(moveMaterial(draft, roles, mode, material.id, index - 1)),
      },
      {
        label: '后移',
        disabled: index === list.length - 1,
        run: () => apply(moveMaterial(draft, roles, mode, material.id, index + 1)),
      },
    ]);
  };

  const openGrokRolePop = (
    event: React.MouseEvent<HTMLButtonElement>,
    kind: MaterialKind,
    material: Material,
    index: number,
  ): void => {
    event.stopPropagation();
    if (rolePop?.kind === kind && rolePop.materialId === material.id) {
      setRolePop(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setRolePop({
      kind,
      materialId: material.id,
      index,
      left: Math.max(12, Math.min(Math.round(rect.left), window.innerWidth - 264)),
      top: Math.round(rect.top),
    });
  };

  const changeMode = (to: GenerationMode): void => {
    if (to === mode) return;
    const bad = incompatibilities(draft, to);
    if (bad.length > 0) {
      setDialog({ kind: 'mode', to, bad });
      return;
    }
    store.configure({ generationMode: to });
  };

  const confirmMode = (
    to: GenerationMode,
    bad: readonly Incompatibility[],
    pendingRole?: { readonly id: string; readonly roleKey: string | null },
  ): void => {
    const cleaned = dropIncompatible(draft, roles, to, bad);
    const baseDraft = {
      ...cleaned.draft,
      configuration: { ...cleaned.draft.configuration, generationMode: to },
      materialPlacements: cleaned.draft.materialPlacements,
    };
    if (pendingRole && baseDraft.assetSelections.some((item) => item.id === pendingRole.id)) {
      const updated = setRole(baseDraft, cleaned.memory, to, pendingRole.id, pendingRole.roleKey);
      change(updated.draft, updated.memory);
      return;
    }
    change(baseDraft, cleaned.memory);
  };

  const applyModeAndRole = (
    materialId: string,
    targetMode: GenerationMode,
    roleKey: string | null,
  ): void => {
    setRolePop(null);
    if (targetMode === mode) {
      apply(setRole(draft, roles, mode, materialId, roleKey));
      return;
    }
    const bad = incompatibilities(draft, targetMode);
    if (bad.length > 0) {
      setDialog({ kind: 'mode', to: targetMode, bad, pendingRole: { id: materialId, roleKey } });
      return;
    }
    const switched = {
      ...draft,
      configuration: { ...draft.configuration, generationMode: targetMode },
    };
    const updated = setRole(switched, roles, targetMode, materialId, roleKey);
    change(updated.draft, updated.memory);
  };

  const isHiddenAutoCharacterSheet = (assetId: string): boolean => {
    if (assetsOf(assetId)) return false;
    const sel = draft.assetSelections.find((item) => item.owner === 'asset' && item.id === assetId);
    return Boolean(sel?.subjectBindings?.length);
  };

  const renderGroup = ({ kind, title, add }: (typeof KINDS)[number]): React.ReactElement => {
    const list = materialsOf(draft, kind).filter((item) => !isHiddenAutoCharacterSheet(item.id));
    const cap = capOf(kind, mode);
    const why = reasonOf(mode, kind);
    if (cap === 0) {
      return (
        <div
          key={kind}
          className="rgroup off ref-dock-group-off"
          data-k={kind}
          data-od-id={`ref-${kind}`}
        >
          <span className="ref-off-pill" data-od-id={`ref-${kind}-off`} title={why}>
            {title}不可用
          </span>
        </div>
      );
    }
    return (
      <div
        key={kind}
        className="rgroup ref-dock-group"
        data-k={kind}
        data-od-id={`ref-${kind}`}
      >
        {list.map((material, index) => {
          const asset = assetsOf(material.id);
          const name = asset?.label ?? '（素材不可用）';
          const key = roleKeyOf(roles, material.id, kind, mode);
          const label = key
            ? rolesOf(kind, mode).find((item) => item.key === key)?.label
            : undefined;
          const other = key ? [] : otherRoles(roles, material.id, kind, mode);
          const order = `${kind === 'image' ? '图' : '视频'}${index + 1}`;
          const projectId = state.project?.projectId;
          const canPreviewImage = Boolean(
            inComposer &&
              kind === 'image' &&
              projectId &&
              asset?.versionId &&
              typeof window !== 'undefined' &&
              typeof window.hairuiboAPI?.readAssetVersionBytes === 'function',
          );
          const tileNode = (
            <div
              key={material.id}
              className={inComposer ? 'rtile filled grok-thumb' : 'rtile filled ref-chip'}
              draggable={!disabled}
              data-ix={index}
              data-k={kind}
              data-id={material.id}
              data-od-id={`ref-${kind}-${index + 1}`}
              onContextMenu={(event) => openRoleMenu(event, kind, material, index)}
              onDragStart={(event) => {
                event.dataTransfer.setData('text/x-ref', `${kind}:${material.id}`);
                event.dataTransfer.effectAllowed = 'move';
                setDragging({ kind, id: material.id });
              }}
              onDragOver={(event) => {
                if (dragging?.kind === kind) event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragging?.kind === kind && dragging.id !== material.id) {
                  apply(moveMaterial(draft, roles, mode, dragging.id, index));
                }
                setDragging(null);
              }}
              onDragEnd={() => setDragging(null)}
            >
              {inComposer ? (
                <>
                  {canPreviewImage ? (
                    <div className="grok-thumb-media">
                      <AssetMedia
                        projectId={projectId!}
                        asset={{
                          assetId: material.id,
                          versionId: asset!.versionId!,
                          mimeType: asset!.mimeType,
                        }}
                        label={name}
                      />
                    </div>
                  ) : (
                    <div className="grok-thumb-fallback" aria-hidden="true">
                      <Icon name={kind} size={22} />
                    </div>
                  )}
                  <button
                    type="button"
                    className="grok-thumb-more"
                    data-od-id="ref-role-trigger"
                    aria-label={`设置 ${name} 用途`}
                    disabled={disabled}
                    title="设置素材用途与顺序"
                    onClick={(event) => openGrokRolePop(event, kind, material, index)}
                  >
                    <Icon name="more" size={12} />
                  </button>
                  <button
                    type="button"
                    className="rx grok-thumb-x"
                    aria-label={`移除 ${name}`}
                    disabled={disabled}
                    onClick={() => {
                      if (rolePop?.materialId === material.id) setRolePop(null);
                      const removed = removeMaterial(draft, roles, mode, material.id);
                      const remainingImages = materialsOf(removed.draft, 'image').filter(
                        (item) => !isHiddenAutoCharacterSheet(item.id),
                      ).length;
                      const remainingVideos = materialsOf(removed.draft, 'video').filter(
                        (item) => !isHiddenAutoCharacterSheet(item.id),
                      ).length;
                      const resetToT2v =
                        inComposer &&
                        mode !== 't2v' &&
                        remainingImages === 0 &&
                        remainingVideos === 0;
                      change(
                        {
                          ...removed.draft,
                          ...(resetToT2v
                            ? {
                                configuration: {
                                  ...removed.draft.configuration,
                                  generationMode: 't2v',
                                },
                                materialPlacements: [],
                              }
                            : {}),
                          input:
                            kind === 'image'
                              ? rewriteInput(removed.draft.input, [index])
                              : removed.draft.input,
                        },
                        removed.memory,
                      );
                    }}
                  >
                    <Icon name="close" size={11} />
                  </button>
                  <div className="grok-thumb-scrim" aria-hidden="true" />
                  <span className="rname grok-thumb-name" title={name}>
                    {name}
                  </span>
                  <span
                    className="rnum grok-thumb-badge"
                    data-order={order}
                    title={`${label ? `素材用途：${label}（${mode}）；` : ''}当前顺序：${order}${kind === 'image' ? `，正文里用 @图片${index + 1} 引用` : ''}；点击 ··· 或右键设置用途`}
                  >
                    {label ?? order}
                  </span>
                </>
              ) : (
                <>
                  <span className="ref-chip-ico" aria-hidden="true">
                    <Icon name={kind} size={14} />
                  </span>
                  <span
                    className="rnum"
                    data-order={order}
                    title={`${label ? `素材用途：${label}（${mode}）；` : ''}当前顺序：${order}${kind === 'image' ? `，正文里用 @图片${index + 1} 引用` : ''}；右键设置素材用途`}
                  >
                    {label ?? order}
                  </span>
                  <span className="rname" title={name}>
                    {name}
                  </span>
                  {other.length > 0 && (
                    <span
                      className="rrole"
                      title={`${other.map((item) => `${item.mode}：${item.label}`).join('；')}（当前模式不使用，切回该模式自动恢复）`}
                    >
                      {other[0]?.label}
                    </span>
                  )}
                  <button
                    type="button"
                    className="rx"
                    aria-label={`移除 ${name}`}
                    disabled={disabled}
                    onClick={() => {
                      const removed = removeMaterial(draft, roles, mode, material.id);
                      change(
                        {
                          ...removed.draft,
                          input:
                            kind === 'image'
                              ? rewriteInput(removed.draft.input, [index])
                              : removed.draft.input,
                        },
                        removed.memory,
                      );
                    }}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </>
              )}
            </div>
          );
          if (
            inComposer &&
            mode === 'fl2v' &&
            kind === 'image' &&
            index === 0 &&
            (list.length > 1 || list.length < cap)
          ) {
            return (
              <span key={material.id} className="grok-fl-pair">
                {tileNode}
                <span className="grok-fl-arrow" aria-hidden="true">
                  <Icon name="arrowR" size={12} />
                </span>
              </span>
            );
          }
          return tileNode;
        })}
        {list.length < cap ? (
          <button
            type="button"
            className={inComposer ? 'rtile empty grok-add-tile' : 'rtile empty ref-add-chip'}
            data-add={kind}
            aria-label={add}
            disabled={disabled}
            title={disabled ? '当前不能添加素材。' : `${add}（当前 ${list.length}/${cap}）`}
            onClick={() => openAddPicker(kind)}
          >
            <Icon name={inComposer ? kind : 'plus'} size={inComposer ? 18 : 14} />
            {inComposer && (
              <span className="grok-add-label">{kind === 'image' ? '参考图' : '参考视频'}</span>
            )}
            {!inComposer && <span>{kind === 'image' ? '添加图片' : '添加视频'}</span>}
            <span className={inComposer ? 'tag cnt grok-add-count' : 'tag cnt'}>
              {list.length}/{cap}
            </span>
          </button>
        ) : (
          <span className="tag cnt ref-full-cnt" title={`已达当前模式上限（${cap}）`}>
            {list.length}/{cap}
          </span>
        )}
      </div>
    );
  };

  const headerControls = (
    <span className="row-flex" style={{ gap: 8 }}>
      <span
        className={`has-pop help${helpOpen ? ' open' : ''}`}
        data-od-id="help-popover"
        onMouseEnter={keepHelp}
        onMouseLeave={releaseHelp}
      >
        <button
          ref={helpTrigger}
          type="button"
          className="q"
          aria-label="素材规则"
          aria-haspopup="true"
          aria-expanded={helpOpen}
          onClick={() => setHelpOpen((open) => !open)}
        >
          ?
        </button>
        <AnchoredPop
          anchor={helpTrigger}
          open={helpOpen}
          className="mm"
          onPointerEnter={keepHelp}
          onPointerLeave={releaseHelp}
        >
          <div className="qhead">
            <b>素材规则</b>
          </div>
          <dl className="qd">
            {GENERATION_MODES.map((item) => (
              <MaterialRule key={item} mode={item} />
            ))}
          </dl>
          <div className="qnote">
            切换到不兼容的模式时，会先确认再清空不兼容素材。最终以所选模型的实际能力为准。
          </div>
        </AnchoredPop>
      </span>
      <span className={inComposer ? 'grok-mode-select-hidden' : undefined}>
        <AppSelect
          ariaLabel="生成模式"
          dataOdId="generation-mode"
          style={{ width: 148 }}
          maxMenuWidth={240}
          value={mode}
          disabled={disabled}
          options={GENERATION_MODES.map((item) => ({
            value: item,
            label: `${item} · ${MODE_NAMES[item]}`,
          }))}
          onChange={(value) => changeMode(value as GenerationMode)}
        />
      </span>
    </span>
  );

  const rolePopoverNode = (() => {
    if (!inComposer || !rolePop) return null;
    const list = materialsOf(draft, rolePop.kind).filter(
      (item) => !isHiddenAutoCharacterSheet(item.id),
    );
    const material = list.find((item) => item.id === rolePop.materialId);
    if (!material) return null;
    const current = roleKeyOf(roles, material.id, rolePop.kind, mode);
    const materialIndex = list.findIndex((item) => item.id === material.id);
    const openAbove = rolePop.top > 220;
    const style: React.CSSProperties = openAbove
      ? { left: rolePop.left, bottom: Math.max(16, window.innerHeight - rolePop.top + 8) }
      : { left: rolePop.left, top: Math.max(12, rolePop.top + 28) };
    const imageChoices: readonly {
      readonly targetMode: GenerationMode;
      readonly roleKey: string;
      readonly title: string;
      readonly desc: string;
    }[] = [
      { targetMode: 'fl2v', roleKey: 'first', title: '首帧', desc: '图像开始视频 · 首尾帧模式' },
      { targetMode: 'fl2v', roleKey: 'last', title: '尾帧', desc: '图像结束视频 · 首尾帧模式' },
      { targetMode: 'i2v', roleKey: 'base', title: '基础图', desc: '以该图生成视频 · 图生视频' },
      {
        targetMode: 'r2v',
        roleKey: 'subject',
        title: '主体参考',
        desc: '保持主体特征引导 · 主体参考',
      },
    ];
    const rv2vChoices: readonly { readonly roleKey: string; readonly label: string }[] = [
      { roleKey: 'char', label: '角色参考' },
      { roleKey: 'scene', label: '场景参考' },
      { roleKey: 'other', label: '其他参考' },
    ];
    const videoChoices: readonly {
      readonly targetMode: GenerationMode;
      readonly roleKey: string | null;
      readonly title: string;
      readonly desc: string;
    }[] = [
      { targetMode: 'v2v', roleKey: 'source', title: '源视频', desc: '视频重绘与转换 · 视频转视频' },
      {
        targetMode: 'rv2v',
        roleKey: 'target',
        title: '目标视频',
        desc: '图+视频综合引导 · 综合参考',
      },
      {
        targetMode: 'r2v',
        roleKey: null,
        title: '参考视频',
        desc: '主体参考附带视频 · 主体参考',
      },
    ];
    return createPortal(
      <div
        className="grok-role-pop"
        data-od-id="grok-role-popover"
        role="menu"
        aria-label="选择生成模式与素材用途"
        style={style}
      >
        <div className="grok-role-pop-head">
          {rolePop.kind === 'image'
            ? `图${materialIndex + 1} · 选择参考图片类型`
            : `视频${materialIndex + 1} · 选择参考视频类型`}
        </div>
        {rolePop.kind === 'image' ? (
          <>
            {imageChoices.map((choice) => {
              const active = mode === choice.targetMode && current === choice.roleKey;
              return (
                <button
                  key={`${choice.targetMode}:${choice.roleKey}`}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  className={`grok-role-opt${active ? ' active' : ''}`}
                  onClick={() => applyModeAndRole(material.id, choice.targetMode, choice.roleKey)}
                >
                  <span className="grok-role-opt-text">
                    <span className="grok-role-opt-title">{choice.title}</span>
                    <span className="grok-role-opt-desc">{choice.desc}</span>
                  </span>
                  {active && (
                    <span className="grok-role-opt-check" aria-hidden="true">
                      <Icon name="check" size={14} />
                    </span>
                  )}
                </button>
              );
            })}
            <div className="grok-role-subblock">
              <div className="grok-role-opt-text">
                <span className="grok-role-opt-title">综合参考</span>
                <span className="grok-role-opt-desc">图+视频联动引导</span>
              </div>
              <div className="grok-role-subrow">
                {rv2vChoices.map((sub) => {
                  const active = mode === 'rv2v' && current === sub.roleKey;
                  return (
                    <button
                      key={sub.roleKey}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      className={`grok-role-subpill${active ? ' active' : ''}`}
                      onClick={() => applyModeAndRole(material.id, 'rv2v', sub.roleKey)}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          videoChoices.map((choice) => {
            const active = mode === choice.targetMode && current === choice.roleKey;
            return (
              <button
                key={choice.targetMode}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`grok-role-opt${active ? ' active' : ''}`}
                onClick={() => applyModeAndRole(material.id, choice.targetMode, choice.roleKey)}
              >
                <span className="grok-role-opt-text">
                  <span className="grok-role-opt-title">{choice.title}</span>
                  <span className="grok-role-opt-desc">{choice.desc}</span>
                </span>
                {active && (
                  <span className="grok-role-opt-check" aria-hidden="true">
                    <Icon name="check" size={14} />
                  </span>
                )}
              </button>
            );
          })
        )}
        <div className="grok-role-pop-sep" />
        <button
          type="button"
          className="grok-role-action"
          disabled={current === null}
          onClick={() => {
            apply(setRole(draft, roles, mode, material.id, null));
            setRolePop(null);
          }}
        >
          取消用途绑定
        </button>
        <div className="grok-role-move-row">
          <button
            type="button"
            className="grok-role-move-btn"
            disabled={materialIndex <= 0}
            onClick={() => {
              apply(moveMaterial(draft, roles, mode, material.id, materialIndex - 1));
              setRolePop(null);
            }}
          >
            前移
          </button>
          <button
            type="button"
            className="grok-role-move-btn"
            disabled={materialIndex < 0 || materialIndex >= list.length - 1}
            onClick={() => {
              apply(moveMaterial(draft, roles, mode, material.id, materialIndex + 1));
              setRolePop(null);
            }}
          >
            后移
          </button>
        </div>
      </div>,
      document.body,
    );
  })();

  const dialogs = (
    <>
      {dialog?.kind === 'mode' && (
        <ConfirmDialog
          title={`切换到 ${dialog.to} · ${MODE_NAMES[dialog.to]}？`}
          body={modeSwitchText(MODE_NAMES, dialog.to, dialog.bad)}
          okLabel="清空不兼容素材并切换"
          onConfirm={() => confirmMode(dialog.to, dialog.bad, dialog.pendingRole)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'picker' && (() => {
        const pickerKind = dialog.materialKind;
        const currentList = materialsOf(draft, pickerKind).filter(
          (item) => !isHiddenAutoCharacterSheet(item.id),
        );
        const pickerCap =
          mode === 't2v' ? (pickerKind === 'image' ? 9 : 3) : capOf(pickerKind, mode);
        const alreadyAddedIds = new Set(draft.assetSelections.map((item) => item.id));
        return (
          <ReferenceAssetPickerDialog
            kind={pickerKind}
            projectId={state.project?.projectId}
            assets={state.sources?.assets ?? []}
            alreadyAddedIds={alreadyAddedIds}
            remainingCap={Math.max(0, pickerCap - currentList.length)}
            totalCap={pickerCap}
            onConfirmAdd={(ids) => addMultipleFromProject(ids, pickerKind)}
            onImportLocal={() => {
              setDialog(null);
              void importFile(pickerKind);
            }}
            onClose={() => setDialog(null)}
          />
        );
      })()}
      {dialog?.kind === 'duplicate' && (
        <DuplicateDialog
          question={dialog.question}
          onAnswer={(choice) => {
            dialog.answer(choice);
            setDialog(null);
          }}
        />
      )}
    </>
  );

  const stripContent = isScriptMode ? (
    <div className="ref-t2v-inline" data-od-id="ref-script-mode-notice" role="note">
      <span className="ref-t2v-inline-ico" aria-hidden="true">
        <Icon name="lock" size={14} />
      </span>
      <span className="ref-t2v-inline-text">
        剧本转提示词自动识别人物三视图、场景与道具，切回文字创作后使用手动参考素材
      </span>
    </div>
  ) : mode === 't2v' ? (
    inComposer ? (
      <div className="ref-t2v-inline grok-t2v-tray" data-od-id="ref-t2v-notice">
        {KINDS.map(({ kind, add }) => {
          const t2vCap = kind === 'image' ? 9 : 3;
          return (
            <div
              key={kind}
              className="rgroup ref-dock-group"
              data-k={kind}
              data-od-id={`ref-${kind}`}
            >
              <button
                type="button"
                className="rtile empty grok-add-tile"
                data-add={kind}
                aria-label={add}
                disabled={disabled}
                title={disabled ? '当前不能添加素材。' : `${add}（添加后自动切换参考模式）`}
                onClick={() => openAddPicker(kind)}
              >
                <Icon name={kind} size={18} />
                <span className="grok-add-label">{kind === 'image' ? '参考图' : '参考视频'}</span>
                <span className="tag cnt grok-add-count">0/{t2vCap}</span>
              </button>
            </div>
          );
        })}
        <span className="grok-tray-hint">
          不加素材默认文生视频；添加后点缩略图左上角 ··· 选首尾帧 / 基础图 / 参考图
        </span>
      </div>
    ) : (
      <div className="ref-t2v-inline" data-od-id="ref-t2v-notice">
        <span className="ref-t2v-inline-ico" aria-hidden="true">
          <Icon name="image" size={14} />
        </span>
        <span className="ref-t2v-inline-text">当前模式无需参考素材</span>
        {!disabled && !embedded && (
          <button
            type="button"
            className="btn btn-secondary sm ref-t2v-inline-btn"
            data-od-id="btn-switch-r2v"
            onClick={() => changeMode('r2v')}
            title="切换为 r2v · 主体参考图模式即可添加参考图片"
          >
            切换至参考图模式
            <Icon name="arrowR" size={12} />
          </button>
        )}
      </div>
    )
  ) : (
    <>
      {KINDS.map(renderGroup)}
      {inComposer &&
        KINDS.every(
          ({ kind }) =>
            materialsOf(draft, kind).filter((item) => !isHiddenAutoCharacterSheet(item.id))
              .length === 0,
        ) && (
          <span className="grok-tray-hint">
            点参考图可优先从项目素材添加，点缩略图左上角 ··· 选首尾帧 / 基础图 / 参考图
          </span>
        )}
    </>
  );

  if (embedded) {
    return (
      <div className="ref-embedded" data-od-id="ref-materials-embedded">
        <div className="ref-embedded-head">
          <span className="muted" style={{ fontSize: 12 }}>
            补充画面参考（随剧本一起作为额外参考输入）
          </span>
          {headerControls}
        </div>
        <div className="ref-dock-strip">{stripContent}</div>
        {dialogs}
      </div>
    );
  }

  if (inComposer) {
    return (
      <div className="pw-grok-composer" data-od-id="prompt-composer">
        <div className="pw-grok-card">
          <section className="grok-ref-tray" data-od-id="ref-materials" aria-label="参考素材">
            <div className="ref-dock-strip">{stripContent}</div>
            <div className="grok-tray-end">
              <span
                className="grok-mode-chip"
                data-od-id="grok-active-mode"
                title={`当前生成模式：${mode} · ${MODE_NAMES[mode]}`}
              >
                {MODE_NAMES[mode]}
              </span>
              {headerControls}
            </div>
          </section>
          {children}
        </div>
        {rolePopoverNode}
        {dialogs}
      </div>
    );
  }

  return (
    <section className="panel" data-od-id="ref-materials" aria-label="参考素材">
      <div className="panel-h">
        <h2>参考素材</h2>
        {headerControls}
      </div>
      <div className="ref-dock-strip">{stripContent}</div>
      {dialogs}
    </section>
  );
}

const RULES: Readonly<Record<GenerationMode, string>> = {
  t2v: '无素材',
  i2v: '基础图',
  fl2v: '首帧 + 尾帧',
  r2v: '主体参考图 + 参考视频',
  v2v: '源视频',
  rv2v: '图片参考 + 目标视频',
};

function MaterialRule({ mode }: { readonly mode: GenerationMode }): React.ReactElement {
  return (
    <>
      <dt>{mode}</dt>
      <dd>{RULES[mode]}</dd>
    </>
  );
}
