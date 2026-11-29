import { useEffect, useRef, useState } from 'react';
import type { AgentStatus } from '../../shared/agent';
import { Dialog } from '../shell/Dialog';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { AssetMedia } from './AssetMedia';
import { emitCharacterAssetsChanged } from './asset-events';
import type { SlotAsset } from './use-state-assets';
import './three-view-control.css';
export function ThreeViewControl({
  projectId,
  stateId,
  characterId,
  characterName,
  stateName,
  isDefaultState,
  referenceAsset,
  readOnly,
}: {
  projectId: string;
  stateId: string;
  characterId?: string;
  characterName?: string;
  stateName?: string;
  isDefaultState?: boolean;
  referenceAsset?: SlotAsset | null;
  readOnly: boolean;
}): React.ReactElement | null {
  const api = window.hairuiboAgent;
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [image, setImage] = useState<AgentStatus['image'] | null>(null);
  const pending = useRef(false);
  useEffect(() => {
    if (!open || !api?.status) return;
    let current = true;
    void api.status().then(
      (status) => {
        if (current) setImage(status.image);
      },
      () => {
        if (current) setImage(null);
      },
    );
    return () => {
      current = false;
    };
  }, [api, open]);
  if (!api) return null;
  const unconfigured = image?.configured === false;
  const configurationError = '请先配置四视图生图接口。';
  const sendToCodex = (): void => {
    if (busy || readOnly) return;
    const who = characterName
      ? `角色 ${characterName}${characterId ? `（characterId=${characterId}）` : ''}`
      : '当前角色';
    const look = stateName
      ? `的「${stateName}」形象（stateId=${stateId}）`
      : `的当前状态（stateId=${stateId}）`;
    const guidance =
      isDefaultState === false
        ? '先读取该状态适用场次的正文、默认形象面部参考和当前状态外貌服装；保留同一张脸与体型，只改变剧本明确要求的年龄、发型、衣着、妆容和伤病状态；生成一张完整四视图总图并裁切保存到这个 stateId，保留其他形象的资产。'
        : '先读取角色基础资料与相关剧本场次，确认外貌、发型、服饰与年龄特征后，生成一张完整四视图总图并裁切保存到这个 stateId，保留其他形象的资产。';
    const extra = description.trim() ? `补充要求：${description.trim()}。` : '';
    const refLine = referenceAsset
      ? reference
        ? `参考图：使用「${referenceAsset.name}」（assetId=${referenceAsset.assetId}）作为参考。`
        : '参考图：本次不使用已有角色参考图，按角色资料与补充要求生成。'
      : '';
    const text = [`为${who}${look}生成并保存四视图。${guidance}`, extra, refLine]
      .filter(Boolean)
      .join(' ');
    window.dispatchEvent(
      new CustomEvent('hairuibo:assistant:compose', {
        detail: { projectId, text, provider: 'codex' },
      }),
    );
    setOpen(false);
  };
  const generate = async (): Promise<void> => {
    if (pending.current || readOnly) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await api.generate({
        projectId,
        stateId,
        requestId: crypto.randomUUID(),
        description: description.trim(),
        useExistingReference: reference && !!referenceAsset,
        ...(reference && referenceAsset ? { referenceAssetId: referenceAsset.assetId } : {}),
      });
      if (!result.sheetAssetId) throw new Error('未返回完整四视图总图。');
      emitCharacterAssetsChanged(projectId, stateId);
      setOpen(false);
      toast(
        result.upscale?.status === 'pending'
          ? `四视图已保存；超分未完成：${result.upscale.reason ?? '服务暂不可用'}`
          : '四视图已保存',
      );
    } catch (failure: unknown) {
      const message = failure instanceof Error ? failure.message : describeIpcError(failure);
      setError(message.includes('IMAGE_NOT_CONFIGURED') ? configurationError : message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="btn btn-primary sm"
        data-od-id="four-view-generate"
        disabled={readOnly}
        onClick={() => {
          setImage(null);
          setError(null);
          setOpen(true);
        }}
      >
        <Icon name="image" size={15} />
        一键生成四视图
      </button>
      {open && (
        <Dialog
          title="生成四视图"
          boxClass="three-view-dialog"
          dataOdId="four-view-dialog"
          busy={busy}
          onClose={() => setOpen(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || readOnly || unconfigured}
                onClick={() => void generate()}
              >
                {busy ? '生成中…' : error ? '重新生成' : '开始生成'}
              </button>
            </>
          }
        >
          {image?.configured && (
            <div className="rowline">
              <b>生图模型</b>
              <span>{image.model}</span>
            </div>
          )}
          {(unconfigured || error === configurationError) && (
            <div className="rowline">
              <span>四视图生图接口未配置</span>
              <a
                className="btn btn-secondary sm"
                href="#settings/s-agent"
                onClick={() => setOpen(false)}
              >
                配置生图接口
              </a>
            </div>
          )}
          <label className="three-view-description">
            补充要求
            <textarea
              className="input"
              aria-label="补充要求"
              value={description}
              maxLength={4000}
              onChange={(e) => setDescription(e.target.value)}
              disabled={busy || readOnly}
            />
          </label>
          {referenceAsset && (
            <label className="three-view-reference">
              <span className="three-view-reference-image">
                <AssetMedia projectId={projectId} asset={referenceAsset} label="角色参考图" />
              </span>
              <span className="three-view-reference-name">
                <b>使用角色参考图</b>
                <span title={referenceAsset.name}>{referenceAsset.name}</span>
              </span>
              <input
                type="checkbox"
                checked={reference}
                aria-label="使用角色参考图"
                disabled={busy || readOnly}
                onChange={(e) => setReference(e.target.checked)}
              />
            </label>
          )}
          <div className="three-view-codex">
            <span className="three-view-codex-icon" aria-hidden="true">
              <Icon name="prompt" size={16} />
            </span>
            <div className="three-view-codex-info">
              <b>Codex 助手</b>
              <span>带入上方要求与参考图设置，由 Codex 协同生图并裁切</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="four-view-codex"
              disabled={busy || readOnly}
              onClick={sendToCodex}
            >
              交给 Codex
            </button>
          </div>
          {busy && (
            <div className="three-view-progress" role="status" aria-live="polite">
              <span className="three-view-spinner" aria-hidden="true" />
              正在生成四视图…
            </div>
          )}
          {error && (
            <div className="pstate bad" role="alert">
              {error}
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
