import { useState } from 'react';
import type { SegmentShotBinding } from '@hairuibo/portfolio-domain';
import type { PortfolioViewProps } from './portfolio-view-props';
import { portfolioDisabled } from './portfolio-view-props';
import { selectedPortfolioScope } from './portfolio-ui-state';
import { PortfolioModal } from './portfolio-modal';
import { PortfolioAssetSelect } from './portfolio-asset-select';
export function PortfolioShotEditor({
  state,
  store,
  shot,
  onClose,
}: PortfolioViewProps & {
  shot: SegmentShotBinding | null;
  onClose: () => void;
}): React.ReactElement {
  const [label, setLabel] = useState(shot?.label ?? ''),
    [notes, setNotes] = useState(shot?.notes ?? '');
  const [assets, setAssets] = useState(shot?.linkedAssetIds ?? []);
  const selection = selectedPortfolioScope(state);
  return (
    <PortfolioModal title={shot ? '管理镜头资产' : '添加镜头'} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!selection) return;
          void store
            .mutate(
              shot
                ? {
                    action: 'edit-shot',
                    ...selection,
                    shotId: shot.shotId,
                    patch: { label, notes, linkedAssetIds: assets, manualConfirmed: true },
                  }
                : { action: 'create-shot', ...selection, label },
            )
            .then((saved) => {
              if (saved) onClose();
            });
        }}
      >
        <label>
          镜头名称
          <input
            aria-label="镜头名称"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        {shot && (
          <>
            <label>
              镜头备注
              <textarea
                aria-label="镜头备注"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
            <PortfolioAssetSelect
              state={state}
              label="镜头关联资产"
              selected={assets}
              onChange={setAssets}
            />
          </>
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
            disabled={portfolioDisabled(state) || !label.trim()}
          >
            保存镜头
          </button>
        </div>
      </form>
    </PortfolioModal>
  );
}
