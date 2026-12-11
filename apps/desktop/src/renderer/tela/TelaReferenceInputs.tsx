import { useRef, useState } from 'react';
import type { PortfolioAssetCategoryKind, TelaGenerationMode } from '@hairuibo/ipc-contracts';
import { AssetMedia } from '../characters/AssetMedia';
import { Icon } from '../shell/Icon';
import { TelaReferencePickerModal } from './TelaReferencePickerModal';

export interface TelaImage {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly label: string;
  readonly mimeType: string | null;
  readonly kind?: PortfolioAssetCategoryKind;
  readonly ownerName?: string;
  readonly stateName?: string;
  readonly roleLabel?: string;
  readonly entryId?: string;
  readonly sceneNumbers?: readonly number[];
  readonly stateNote?: string;
}

const KIND_LABELS: Readonly<Record<PortfolioAssetCategoryKind, string>> = {
  CHARACTER: '角色',
  SCENE: '场景',
  PROP: '道具',
  COSTUME: '服装',
  OTHER: '素材',
};

type PickerTarget =
  | { readonly slot: 'reference'; readonly replaceIndex: number | null }
  | { readonly slot: 'first' | 'last'; readonly replaceIndex: null };

export function TelaReferenceInputs({
  projectId,
  readOnly,
  mode,
  choices,
  references,
  first,
  last,
  onChange,
  onAssetImported,
}: {
  readonly projectId: string;
  readonly readOnly: boolean;
  readonly mode: TelaGenerationMode;
  readonly choices: readonly TelaImage[];
  readonly references: readonly TelaImage[];
  readonly first: TelaImage | null;
  readonly last: TelaImage | null;
  readonly onChange: (value: {
    references?: readonly TelaImage[];
    first?: TelaImage | null;
    last?: TelaImage | null;
  }) => void;
  readonly onAssetImported?: () => void;
}): React.ReactElement | null {
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dragged = useRef<number | null>(null);

  const applySelection = (target: PickerTarget, image: TelaImage): void => {
    setError(null);
    if (target.slot === 'reference') {
      if (target.replaceIndex !== null && target.replaceIndex >= 0 && target.replaceIndex < references.length) {
        onChange({
          references: references.map((item, idx) => (idx === target.replaceIndex ? image : item)),
        });
      } else if (references.length < 9) {
        onChange({ references: [...references, image] });
      }
      return;
    }
    onChange({ [target.slot]: image });
  };

  const importExternalImage = async (): Promise<TelaImage | null> => {
    setError(null);
    const api = window.hairuiboAPI;
    let result = await api.importAsset({ projectId, accept: 'IMAGE' });
    if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
      result = await api.importAsset({
        projectId,
        stagingId: result.stagingId,
        duplicateDecision: 'SKIP',
      });
    }
    if (result.status === 'IMPORTED' || result.status === 'REPLACED_DUPLICATE') {
      onAssetImported?.();
      return {
        assetId: result.assetId,
        assetVersionId: result.storedFile.versionId,
        label: result.name,
        mimeType: result.storedFile.mimeType,
        kind: 'OTHER',
      };
    }
    if (result.status === 'SKIPPED_DUPLICATE') {
      const found = await api.getAsset({ projectId, assetId: result.assetId });
      if (found.currentVersionId && found.type === 'IMAGE') {
        onAssetImported?.();
        return {
          assetId: found.assetId,
          assetVersionId: found.currentVersionId,
          label: found.name,
          mimeType: found.mimeType,
          kind: 'OTHER',
        };
      }
      setError('此项目图片缺少可用的素材版本。');
    }
    return null;
  };

  const move = (source: number, destination: number): void => {
    const picked = references[source];
    if (!picked || source === destination || destination < 0 || destination >= references.length) {
      return;
    }
    const ordered = [...references];
    ordered.splice(source, 1);
    ordered.splice(destination, 0, picked);
    onChange({ references: ordered });
  };

  const thumb = (image: TelaImage, label: string): React.ReactElement => (
    <AssetMedia
      projectId={projectId}
      asset={{ assetId: image.assetId, versionId: image.assetVersionId, mimeType: image.mimeType }}
      label={label}
    />
  );

  const slots: readonly { readonly slot: 'first' | 'last'; readonly label: string; readonly image: TelaImage | null }[] = [
    { slot: 'first', label: '首帧', image: first },
    { slot: 'last', label: '尾帧', image: last },
  ];

  if (mode === 't2v') {
    return null;
  }

  const placeholderCount =
    references.length === 0 ? 3 : references.length < 9 ? 1 : 0;

  const currentReplaceImage =
    pickerTarget?.slot === 'reference' && pickerTarget.replaceIndex !== null
      ? references[pickerTarget.replaceIndex] ?? null
      : pickerTarget?.slot === 'first'
        ? first
        : pickerTarget?.slot === 'last'
          ? last
          : null;

  const pickerTitle =
    pickerTarget?.slot === 'first'
      ? '选择首帧参考图片'
      : pickerTarget?.slot === 'last'
        ? '选择尾帧参考图片'
        : pickerTarget?.replaceIndex !== null && pickerTarget?.replaceIndex !== undefined
          ? `更换 <Picture ${pickerTarget.replaceIndex + 1}> 参考图片`
          : `选择 <Picture ${references.length + 1}> 参考图片`;

  return (
    <div className="tela-references">
      {mode === 'r2v' ? (
        <>
          <p className="tela-muted">
            点击图片框选择参考图与绑定状态，拖动可排序。请核对提示词中的 &lt;Picture N&gt;。
          </p>
          <ol className="tela-reference-grid">
            {references.map((image, index) => {
              const displayName = image.ownerName?.trim() || image.label;
              const stateBadge = image.stateName?.trim() || null;
              const kindBadge = image.kind ? KIND_LABELS[image.kind] : null;
              return (
                <li
                  key={`${image.assetId}:${image.assetVersionId}:${index}`}
                  draggable={!readOnly}
                  onDragStart={(event) => {
                    dragged.current = index;
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(index));
                  }}
                  onDragEnd={() => {
                    dragged.current = null;
                  }}
                  onDragOver={(event) => {
                    if (dragged.current !== null) {
                      event.preventDefault();
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragged.current !== null && !readOnly) {
                      move(dragged.current, index);
                      dragged.current = null;
                    }
                  }}
                >
                  <button
                    type="button"
                    className="tela-ref-thumb-btn"
                    aria-label={`更换参考图片 ${index + 1}`}
                    title="点击更换图片或切换绑定状态"
                    disabled={readOnly}
                    onClick={() => setPickerTarget({ slot: 'reference', replaceIndex: index })}
                  >
                    {thumb(image, displayName)}
                    {(kindBadge || stateBadge) && (
                      <span className="tela-ref-badges">
                        {kindBadge && (
                          <span className={`tela-ref-kind-chip is-${(image.kind ?? 'OTHER').toLowerCase()}`}>
                            {kindBadge}
                          </span>
                        )}
                        {stateBadge && (
                          <span className="tela-ref-state-chip">{stateBadge}</span>
                        )}
                      </span>
                    )}
                  </button>
                  <span className="tela-reference-number">{`<Picture ${index + 1}>`}</span>
                  <span className="tela-reference-name" title={image.label}>
                    {displayName}
                  </span>
                  <div className="tela-reference-buttons">
                    <button
                      type="button"
                      aria-label={`将图片 ${index + 1} 前移`}
                      disabled={readOnly || index === 0}
                      onClick={() => move(index, index - 1)}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      aria-label={`将图片 ${index + 1} 后移`}
                      disabled={readOnly || index === references.length - 1}
                      onClick={() => move(index, index + 1)}
                    >
                      →
                    </button>
                    <button
                      type="button"
                      aria-label={`移除图片 ${index + 1}`}
                      disabled={readOnly}
                      onClick={() =>
                        onChange({ references: references.filter((_, at) => at !== index) })
                      }
                    >
                      ×
                    </button>
                  </div>
                </li>
              );
            })}

            {Array.from({ length: placeholderCount }, (_, offset) => {
              const slotNum = references.length + offset + 1;
              return (
                <li key={`placeholder-${slotNum}`} className="tela-ref-placeholder-cell">
                  <button
                    type="button"
                    className="tela-ref-placeholder"
                    data-testid={offset === 0 ? 'tela-ref-add-placeholder' : `tela-ref-placeholder-${offset}`}
                    aria-label={offset === 0 ? '选择参考图片' : `添加参考图片 ${slotNum}`}
                    disabled={readOnly}
                    onClick={() => setPickerTarget({ slot: 'reference', replaceIndex: null })}
                  >
                    <span className="tela-ref-placeholder-plus" aria-hidden="true">
                      <Icon name="plus" size={14} />
                    </span>
                    <span className="tela-reference-number">{`<Picture ${slotNum}>`}</span>
                    <span className="tela-ref-placeholder-text">选择参考图</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <div className="tela-keyframes-grid">
          {slots.map(({ slot, label, image }) => (
            <div className="tela-keyframe-slot" key={slot}>
              <div className="tela-keyframe-head">
                <strong>{label}</strong>
                {image && (
                  <button
                    type="button"
                    className="tela-link-btn"
                    disabled={readOnly}
                    onClick={() => onChange({ [slot]: null })}
                  >
                    清空
                  </button>
                )}
              </div>
              {image ? (
                <button
                  type="button"
                  className="tela-keyframe-filled"
                  aria-label={`更换${label}图片`}
                  disabled={readOnly}
                  onClick={() => setPickerTarget({ slot, replaceIndex: null })}
                >
                  <div className="tela-keyframe-thumb">{thumb(image, image.label)}</div>
                  <span className="tela-reference-name" title={image.label}>
                    {image.ownerName?.trim() || image.label}
                    {image.stateName ? ` · ${image.stateName}` : ''}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  className="tela-keyframe-placeholder"
                  data-testid={`tela-keyframe-placeholder-${slot}`}
                  aria-label={`选择${label}图片`}
                  disabled={readOnly}
                  onClick={() => setPickerTarget({ slot, replaceIndex: null })}
                >
                  <Icon name="plus" size={14} />
                  <span>{`选择${label}`}</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {error && (
        <p className="tela-error" role="alert">
          {error}
        </p>
      )}

      <TelaReferencePickerModal
        open={pickerTarget !== null}
        projectId={projectId}
        readOnly={readOnly}
        title={pickerTitle}
        choices={choices}
        alreadySelectedIds={references.map((r) => r.assetId)}
        initialSelectedAssetId={currentReplaceImage?.assetId ?? null}
        onConfirm={(img) => {
          if (pickerTarget) {
            applySelection(pickerTarget, img);
          }
        }}
        onImportExternal={importExternalImage}
        onClose={() => setPickerTarget(null)}
      />
    </div>
  );
}
