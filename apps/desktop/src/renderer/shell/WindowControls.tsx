/**
 * Minimise / maximise-restore / close, drawn by the shell (the main window is frameless).
 * Buttons act on the real window through the `hairuiboWindow` preload bridge; without the bridge
 * (a plain browser, component tests) nothing is rendered rather than showing buttons that do nothing.
 */
import { useCallback, useEffect, useState } from 'react';
import { Icon } from './Icon';
import { describeIpcError } from './ipc-error';
import { useFeedback } from './FeedbackProvider';

function RestoreGlyph(): React.ReactElement {
  return (
    <svg
      width={13}
      height={13}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4.5" y="9" width="10.5" height="10.5" rx="1.5" />
      <path d="M9 9V6.5A1.5 1.5 0 0 1 10.5 5H17.5A1.5 1.5 0 0 1 19 6.5V13.5A1.5 1.5 0 0 1 17.5 15H15" />
    </svg>
  );
}

export function WindowControls(): React.ReactElement | null {
  const bridge = window.hairuiboWindow;
  const { toast } = useFeedback();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!bridge) return undefined;
    let alive = true;
    const stop = bridge.onStateChanged((state) => setMaximized(state.maximized));
    bridge
      .getState()
      .then((state) => {
        if (alive) setMaximized(state.maximized);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      stop();
    };
  }, [bridge]);

  const run = useCallback(
    (action: () => Promise<unknown>): void => {
      action().catch((reason: unknown) => toast(describeIpcError(reason)));
    },
    [toast],
  );

  if (!bridge) return null;
  return (
    <div className="ctl" data-od-id="window-controls">
      <button
        type="button"
        aria-label="最小化"
        data-window-min
        onClick={() => run(bridge.minimize)}
      >
        <Icon name="minus" size={14} />
      </button>
      <button
        type="button"
        aria-label={maximized ? '还原' : '最大化'}
        data-window-max
        data-maximized={maximized}
        onClick={() => run(bridge.toggleMaximize)}
      >
        {maximized ? <RestoreGlyph /> : <Icon name="max" size={13} />}
      </button>
      <button
        type="button"
        className="close"
        aria-label="关闭"
        data-window-close
        onClick={() => run(bridge.close)}
      >
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}
