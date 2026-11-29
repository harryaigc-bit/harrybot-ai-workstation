/**
 * 资料 tab: the work's research files in a grid, filtered by 图片 / 音频 / 视频 / 参考资料. Files are
 * project Assets imported through the main process' file dialog; a card is the work's reference to
 * one file. Removing a card removes the reference only — the file stays in the project's assets.
 */
import { useRef, useState } from 'react';
import { AssetMedia, readMedia } from '../../characters/AssetMedia';
import type { WorkDto } from '@hairuibo/ipc-contracts';
import { Dialog } from '../../shell/Dialog';
import { ConfirmDialog, FormDialog } from '../../shell/DialogKit';
import { useFeedback } from '../../shell/FeedbackProvider';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';
import { useWritingDesk } from '../WritingDeskProvider';
import { ASSET_FILTERS, ICON_OF_KIND, formatSize } from './assets-model';
import type { AssetCard, AssetFilter } from './assets-model';
import { NavRow, TabNav } from './TabNav';
import { useResearch } from './use-research';
import type { DuplicateChoice, DuplicateQuestion } from './use-research';
import { useLoaded } from './use-loaded';

function ResearchPreview({
  card,
  projectId,
}: {
  card: AssetCard;
  projectId: string;
}): React.ReactElement {
  const { toast } = useFeedback();
  const { data, error } = useLoaded(async () => {
    if (!card.assetId) return null;
    const asset = await window.hairuiboAPI.getAsset({ projectId, assetId: card.assetId });
    return { assetId: card.assetId, versionId: asset.currentVersionId, mimeType: card.mimeType };
  }, `${projectId}:${card.key}`);
  if (!card.assetId) return <p className="research-note-content">{card.body}</p>;
  if (error) return <div role="alert">{error}</div>;
  if (!data) return <div role="status">正在读取资料…</div>;
  if (card.kind !== '参考资料') {
    return (
      <div className="research-preview">
        <AssetMedia projectId={projectId} asset={data} label={card.name} controls />
      </div>
    );
  }
  return (
    <button
      type="button"
      className="btn btn-secondary sm"
      onClick={() => {
        void readMedia(projectId, data.assetId, data.versionId)
          .then((blob) => {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = card.name;
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          })
          .catch((reason: unknown) => toast(describeIpcError(reason)));
      }}
    >
      下载原文件
    </button>
  );
}

type AssetsDialog =
  | { readonly kind: 'info'; readonly card: AssetCard }
  | { readonly kind: 'remove'; readonly card: AssetCard }
  | {
      readonly kind: 'duplicate';
      readonly question: DuplicateQuestion;
      readonly answer: (choice: DuplicateChoice | null) => void;
    };

function isFilter(value: string | undefined): value is AssetFilter {
  return ASSET_FILTERS.some((filter) => filter.id === value);
}

export function AssetsTab({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId, readOnly, workspace, patchWorkspace } = useWritingDesk();
  const { toast, showMenu } = useFeedback();
  const research = useResearch(work.storyId);
  const saved = workspace.subView?.assets;
  const [filter, setFilter] = useState<AssetFilter>(isFilter(saved) ? saved : 'all');
  const [dialog, setDialog] = useState<AssetsDialog | null>(null);
  const [busy, setBusy] = useState(false);
  const adding = useRef(false);

  const fail = (error: unknown): void =>
    toast(error instanceof Error ? error.message : describeIpcError(error));
  const pick = (next: AssetFilter): void => {
    setFilter(next);
    patchWorkspace({ subView: { assets: next } });
  };

  const addFile = (): void => {
    if (adding.current) return;
    adding.current = true;
    setBusy(true);
    research
      .addFile(
        (question) =>
          new Promise<DuplicateChoice | null>((resolve) => {
            setDialog({ kind: 'duplicate', question, answer: resolve });
          }),
      )
      .then((added) => {
        if (added) toast('已添加资料');
      })
      .catch(fail)
      .finally(() => {
        adding.current = false;
        setBusy(false);
      });
  };

  const shown = research.cards.filter((card) => filter === 'all' || card.kind === filter);
  const countOf = (id: AssetFilter): number =>
    id === 'all' ? research.cards.length : research.cards.filter((card) => card.kind === id).length;
  const close = (): void => setDialog(null);

  const addButton = (
    <button
      type="button"
      className="btn btn-secondary sm"
      data-od-id="assets-add"
      disabled={readOnly || busy}
      onClick={addFile}
    >
      <Icon name="plus" size={15} />
      添加资料
    </button>
  );

  return (
    <>
      <TabNav title="资料">
        {ASSET_FILTERS.map((item) => (
          <NavRow
            key={item.id}
            icon={item.icon}
            label={item.label}
            count={countOf(item.id)}
            selected={filter === item.id}
            pick={item.id}
            onClick={() => pick(item.id)}
          />
        ))}
      </TabNav>
      <div className="u3-body" id="body" data-od-id="assets-tab">
        {research.error && (
          <div className="col">
            <div className="pstate bad" role="alert">
              <b>无法读取资料</b>
              {research.error}
            </div>
          </div>
        )}
        {!research.error && !research.loaded && (
          <div className="col">
            <p className="lead">正在读取资料…</p>
          </div>
        )}
        {research.loaded && (
          <div className="col">
            <h1 className="h-page">资料</h1>
            <div className="sect-head">
              <span className="muted">{shown.length} 项</span>
              {addButton}
            </div>
            {shown.length > 0 ? (
              <div className="grid3">
                {shown.map((card) => (
                  <button
                    type="button"
                    className="asset"
                    key={card.key}
                    data-card={card.key}
                    style={{ textAlign: 'left', border: 0 }}
                    onClick={() => setDialog({ kind: 'info', card })}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      showMenu(event.clientX, event.clientY, [
                        {
                          label: '查看文件信息',
                          run: () => setDialog({ kind: 'info', card }),
                        },
                        { separator: true },
                        {
                          label: '移除引用',
                          danger: true,
                          disabled: readOnly,
                          run: () => setDialog({ kind: 'remove', card }),
                        },
                      ]);
                    }}
                  >
                    <div className="ico">
                      <Icon name={ICON_OF_KIND[card.kind]} size={22} />
                    </div>
                    <div>
                      <b style={{ display: 'block', wordBreak: 'break-all' }}>{card.name}</b>
                      <span className="muted" style={{ fontSize: 12.5 }}>
                        {card.kind}
                        {card.sizeBytes === null
                          ? ' · 文字资料'
                          : ` · ${formatSize(card.sizeBytes)}`}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="pending">
                <Icon name="file" size={28} />
                <b>还没有资料</b>
                <span>添加图片、音频、视频或参考资料。</span>
                {addButton}
              </div>
            )}
          </div>
        )}
      </div>
      {dialog?.kind === 'info' && (
        <Dialog
          title={dialog.card.name}
          wide
          dataOdId="asset-info"
          onClose={close}
          footer={
            <button type="button" className="btn btn-primary" onClick={close}>
              关闭
            </button>
          }
        >
          <ResearchPreview key={dialog.card.key} card={dialog.card} projectId={projectId} />
          <dl className="asset-info">
            <dt>名称</dt>
            <dd>{dialog.card.name}</dd>
            <dt>类型</dt>
            <dd>{dialog.card.kind}</dd>
            <dt>格式</dt>
            <dd>{dialog.card.mimeType ?? '文字资料'}</dd>
            <dt>大小</dt>
            <dd>{dialog.card.sizeBytes === null ? '—' : formatSize(dialog.card.sizeBytes)}</dd>
          </dl>
        </Dialog>
      )}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title="移除资料引用"
          body={`将把“${dialog.card.name}”从这部作品的资料中移除。文件本身仍保留在项目素材中，不会被删除。`}
          okLabel="移除"
          danger
          onConfirm={() => research.remove(dialog.card)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'duplicate' && (
        <DuplicateDialog
          question={dialog.question}
          onAnswer={(choice) => {
            dialog.answer(choice);
            close();
          }}
        />
      )}
    </>
  );
}

export function DuplicateDialog({
  question,
  onAnswer,
}: {
  readonly question: DuplicateQuestion;
  readonly onAnswer: (choice: DuplicateChoice | null) => void;
}): React.ReactElement {
  return (
    <FormDialog
      title="已有相同的文件"
      lead={`“${question.originalName}”与项目素材中的“${question.existingAssetName}”内容完全相同。`}
      fields={[
        {
          id: 'choice',
          label: '处理方式',
          type: 'select',
          options: [
            { value: 'SKIP', label: '使用已有文件（不再保存一份）' },
            { value: 'KEEP_BOTH', label: '两份都保留' },
          ],
        },
      ]}
      okLabel="继续"
      onSubmit={(values) => onAnswer(values['choice'] === 'KEEP_BOTH' ? 'KEEP_BOTH' : 'SKIP')}
      onClose={() => onAnswer(null)}
    />
  );
}
