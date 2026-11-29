import { useState } from 'react';
import type { PortfolioViewProps } from './portfolio-view-props';
import { portfolioDisabled } from './portfolio-view-props';
import { selectedPortfolioScope } from './portfolio-ui-state';
import { PortfolioModal } from './portfolio-modal';
export function PortfolioVideoAttach({
  state,
  store,
  onClose,
}: PortfolioViewProps & { onClose: () => void }): React.ReactElement {
  const [packageId, setPackageId] = useState(''),
    [assetId, setAssetId] = useState(''),
    [versionId, setVersionId] = useState('');
  const [status, setStatus] = useState<'SUCCEEDED' | 'FAILED'>('SUCCEEDED'),
    [failure, setFailure] = useState('');
  const selection = selectedPortfolioScope(state),
    pkg = state.segmentView?.packages.find((item) => item.binding.id === packageId);
  const assets = state.sources?.assets.filter((item) => item.type === 'VIDEO') ?? [];
  const asset = assets.find((item) => item.id === assetId);
  return (
    <PortfolioModal title="关联已有视频结果" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!selection || !pkg) return;
          void store
            .mutate({
              action: 'attach-result',
              ...selection,
              shotId: pkg.binding.shotId,
              generationSegmentId: pkg.binding.generationSegmentId,
              packageBindingId: packageId,
              input:
                status === 'SUCCEEDED'
                  ? { status, assetId, assetVersionId: versionId }
                  : { status, failure },
            })
            .then((saved) => {
              if (saved) onClose();
            });
        }}
      >
        <label>
          来源执行包
          <select
            aria-label="结果来源执行包"
            value={packageId}
            onChange={(event) => setPackageId(event.target.value)}
          >
            <option value="">选择已验证执行包</option>
            {state.segmentView?.packages.map((item) => (
              <option
                key={item.binding.id}
                value={item.binding.id}
                disabled={item.sourceGap || item.binding.status !== 'PREPARED'}
              >
                {item.binding.targetModel} · {item.binding.id}
              </option>
            ))}
          </select>
        </label>
        <label>
          结果状态
          <select
            aria-label="结果状态"
            value={status}
            onChange={(event) =>
              setStatus(event.target.value === 'FAILED' ? 'FAILED' : 'SUCCEEDED')
            }
          >
            <option value="SUCCEEDED">已有视频</option>
            <option value="FAILED">失败记录</option>
          </select>
        </label>
        {status === 'SUCCEEDED' ? (
          <>
            <label>
              正式视频资产
              <select
                aria-label="正式视频资产"
                value={assetId}
                onChange={(event) => {
                  setAssetId(event.target.value);
                  setVersionId('');
                }}
              >
                <option value="">选择项目已有视频</option>
                {assets.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              准确资产版本
              <select
                aria-label="准确资产版本"
                value={versionId}
                onChange={(event) => setVersionId(event.target.value)}
              >
                <option value="">选择版本</option>
                {asset?.versionIds.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <label>
            失败原因
            <input
              aria-label="失败原因"
              value={failure}
              onChange={(event) => setFailure(event.target.value)}
            />
          </label>
        )}
        <div className="foot">
          <button
            type="button"
            className="btn btn-secondary"
            aria-label="关闭对话框"
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={
              portfolioDisabled(state) ||
              !pkg ||
              (status === 'SUCCEEDED' ? !assetId || !versionId : !failure.trim())
            }
          >
            保存结果引用
          </button>
        </div>
      </form>
    </PortfolioModal>
  );
}
