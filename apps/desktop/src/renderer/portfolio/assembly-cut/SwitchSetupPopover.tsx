import type { DailiesTakeDto } from '@hairuibo/ipc-contracts';

export interface SwitchSetupPopoverProps {
  readonly clipLabel: string;
  readonly segmentId: string | null;
  readonly currentTakeId: string | null;
  readonly takes: readonly DailiesTakeDto[];
  readonly disabled?: boolean;
  readonly onSwitch: (take: DailiesTakeDto, mode: 'REPLACE_V1' | 'OVERLAY_V2') => void;
  readonly onClose: () => void;
}

export function SwitchSetupPopover({
  clipLabel,
  segmentId,
  currentTakeId,
  takes,
  disabled = false,
  onSwitch,
  onClose,
}: SwitchSetupPopoverProps): React.ReactElement {
  const candidates = takes.filter((t) => {
    if (!segmentId) return true;
    return t.segmentId === segmentId || t.segmentIds.includes(segmentId);
  });

  return (
    <div className="ac-card" data-testid="switch-setup-popover" role="region" aria-label="多机位热切换">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong>机位热切换：{clipLabel}</strong>
        <button type="button" className="btn btn-secondary sm" onClick={onClose}>
          关闭
        </button>
      </div>
      {candidates.length === 0 ? (
        <span style={{ opacity: 0.75 }}>当前 Beat 暂无其他已入库机位 Take。</span>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
          {candidates.map((take) => (
            <li
              key={take.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 6,
                padding: 6,
                borderRadius: 6,
                border: '1px solid var(--line, #2a2f3a)',
              }}
            >
              <div>
                <div>
                  {take.isCircleTake ? '★ ' : ''}
                  {take.label} (T{take.takeNumber})
                </div>
                {take.id === currentTakeId && (
                  <small style={{ opacity: 0.7 }}>当前 V1 使用中</small>
                )}
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={disabled || take.id === currentTakeId}
                  onClick={() => onSwitch(take, 'REPLACE_V1')}
                >
                  替换 V1
                </button>
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={disabled}
                  onClick={() => onSwitch(take, 'OVERLAY_V2')}
                >
                  叠放 V2
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
