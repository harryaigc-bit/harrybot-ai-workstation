import { useRef, useState } from 'react';
import { Dialog } from '../shell/Dialog';
import { ConfirmDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { DuplicateDialog } from '../writing-desk/tabs/AssetsTab';
import { AssetMedia } from './AssetMedia';
import {
  useStateAssets,
  type DuplicateChoice,
  type DuplicateQuestion,
  type SlotAsset,
} from './use-state-assets';

interface GeneralFaceSlot {
  readonly role: string;
  readonly fallbackRole?: string;
  readonly label: string;
  readonly hint: string;
}

const GENERAL_FACE_SLOTS: readonly GeneralFaceSlot[] = [
  { role: 'FACE_CLOSEUP', fallbackRole: 'PORTRAIT', label: '面部特写', hint: '正脸五官参考' },
  { role: 'HALF_BODY', fallbackRole: 'SIDE_VIEW', label: '细节图', hint: '局部与轮廓细节' },
  { role: 'FULL_BODY', label: '全身体态图', hint: '身高比例与体态' },
];

type FaceAssetDialog =
  | { readonly kind: 'preview'; readonly slot: GeneralFaceSlot; readonly asset: SlotAsset }
  | { readonly kind: 'remove'; readonly slot: GeneralFaceSlot; readonly asset: SlotAsset }
  | {
      readonly kind: 'duplicate';
      readonly question: DuplicateQuestion;
      readonly answer: (choice: DuplicateChoice | null) => void;
    };

export function GeneralFaceAssetsPanel({
  projectId,
  stateId,
  readOnly,
  trackSave,
}: {
  readonly projectId: string;
  readonly stateId: string;
  readonly readOnly: boolean;
  readonly trackSave: <T>(write: Promise<T>) => Promise<T>;
}): React.ReactElement {
  const assets = useStateAssets(projectId, stateId, trackSave);
  const { toast } = useFeedback();
  const [dialog, setDialog] = useState<FaceAssetDialog | null>(null);
  const busy = useRef(false);

  const upload = (role: string): void => {
    if (busy.current || readOnly) return;
    busy.current = true;
    void assets
      .attach(
        role,
        (question) =>
          new Promise<DuplicateChoice | null>((resolve) =>
            setDialog({ kind: 'duplicate', question, answer: resolve }),
          ),
        true,
      )
      .catch((error: unknown) =>
        toast(error instanceof Error ? error.message : describeIpcError(error)),
      )
      .finally(() => {
        busy.current = false;
      });
  };

  return (
    <div className="general-face-assets" data-od-id="general-face-assets">
      <div className="general-face-assets-head">
        <span>参考图</span>
        <small className="muted">供作品生成参考（仅保留面部特写、细节与全身体态）</small>
      </div>
      <div className="general-face-assets-grid">
        {GENERAL_FACE_SLOTS.map((slot) => {
          const item =
            assets.bySlot(slot.role) ??
            (slot.fallbackRole ? assets.bySlot(slot.fallbackRole) : null);
          const activeRole = item?.role ?? slot.role;
          return (
            <div
              key={slot.role}
              className="general-face-slot"
              data-od-id={`general-face-slot-${slot.role}`}
            >
              {item ? (
                <button
                  type="button"
                  className="general-face-stage has-media"
                  onClick={() => setDialog({ kind: 'preview', slot, asset: item })}
                  title={`点击查看大图 · ${item.name}`}
                >
                  <AssetMedia projectId={projectId} asset={item} label={slot.label} />
                </button>
              ) : (
                <button
                  type="button"
                  className="general-face-stage is-empty"
                  disabled={readOnly}
                  onClick={() => upload(slot.role)}
                >
                  <Icon name="plus" size={18} />
                  <span>上传{slot.label}</span>
                </button>
              )}
              <div className="general-face-foot">
                <div className="general-face-label">
                  <b>{slot.label}</b>
                  <small>{slot.hint}</small>
                </div>
                {item && (
                  <div className="general-face-actions">
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={readOnly}
                      onClick={() => upload(activeRole)}
                    >
                      替换
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={readOnly}
                      onClick={() => setDialog({ kind: 'remove', slot, asset: item })}
                    >
                      移除
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {dialog?.kind === 'preview' && (
        <Dialog
          title={`${dialog.slot.label} · ${dialog.asset.name}`}
          wide
          onClose={() => setDialog(null)}
          footer={
            <button type="button" className="btn btn-secondary" onClick={() => setDialog(null)}>
              关闭
            </button>
          }
        >
          <div className="general-face-lightbox">
            <AssetMedia
              projectId={projectId}
              asset={dialog.asset}
              label={dialog.slot.label}
              controls
            />
          </div>
        </Dialog>
      )}

      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title={`移除${dialog.slot.label}「${dialog.asset.name}」`}
          body="仅解除当前阶段的引用，原图仍保留在通用库素材中。"
          okLabel="移除"
          danger
          onConfirm={async () => {
            await assets.detach(dialog.asset.role, dialog.asset.referenceId);
          }}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.kind === 'duplicate' && (
        <DuplicateDialog
          question={dialog.question}
          onAnswer={(choice) => {
            dialog.answer(choice);
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}
