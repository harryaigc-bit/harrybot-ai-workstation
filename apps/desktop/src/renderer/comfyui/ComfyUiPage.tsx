/**
 * M12 ComfyUI page (U3). The real ComfyUI site is a native view placed by Main over this element's
 * rectangle; this component only reports that rectangle and, when not connected, shows the minimal
 * connection card. It never reads files or ComfyUI JSON.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import { Icon } from '../shell/Icon';
import './comfyui.css';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && /\p{Script=Han}/u.test(error.message) ? error.message : fallback;
}

export function ComfyUiPage({
  layoutOwned = false,
  onOpenColab,
}: {
  layoutOwned?: boolean;
  onOpenColab?: () => void;
} = {}): React.ReactElement {
  const api = window.hairuiboAPI.comfyui;
  const hostRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ComfyConnectionView | null>(null);
  const [address, setAddress] = useState('');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .STATE({})
      .then((next) => {
        if (alive) setView(next);
      })
      .catch(() => {
        if (alive) setError('读取 ComfyUI 状态失败，请重试。');
      });
    const unsubscribe = api.onStateChanged((next) => {
      if (alive) setView(next);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [api]);

  useEffect(() => {
    if (view?.endpoint && !editing) {
      setAddress(view.endpoint);
    }
  }, [view?.endpoint, editing]);

  useLayoutEffect(() => {
    if (layoutOwned) return undefined;
    const element = hostRef.current;
    if (!element) return undefined;
    // The native mirror must follow U3 exactly. Position can change without a size change (for
    // example when the shell above or beside U3 reflows), so the rectangle is compared every
    // animation frame and sent to Main only when it actually changed.
    let frame = 0;
    let last = '';
    const track = (): void => {
      const rect = element.getBoundingClientRect();
      const next = {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
      const theme = document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light';
      const key = `${next.x},${next.y},${next.width},${next.height},${theme}`;
      if (key !== last) {
        last = key;
        void api.LAYOUT({ visible: true, rect: next, theme }).catch(() => undefined);
      }
      frame = requestAnimationFrame(track);
    };
    track();
    return () => {
      cancelAnimationFrame(frame);
      void api.LAYOUT({ visible: false, rect: null }).catch(() => undefined);
    };
  }, [api, layoutOwned]);

  const connect = (event: FormEvent): void => {
    event.preventDefault();
    setPending(true);
    setError(null);
    api
      .CONNECT({ address })
      .then((next) => {
        setView(next);
        setEditing(false);
      })
      .catch((reason: unknown) => setError(errorMessage(reason, '连接 ComfyUI 失败，请检查地址。')))
      .finally(() => setPending(false));
  };
  const reconnect = (): void => {
    setError(null);
    api
      .RECONNECT({})
      .then(setView)
      .catch((reason: unknown) => setError(errorMessage(reason, '重新连接失败，请重试。')));
  };

  const status = view?.status ?? 'CONNECTING';
  const showForm = status === 'UNCONFIGURED' || editing;
  const addressForm = (
    <form className="comfy-form" onSubmit={connect}>
      <label htmlFor="comfy-address">ComfyUI 地址</label>
      <div className="comfy-form-row">
        <input
          id="comfy-address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="例如 127.0.0.1:8188"
          autoComplete="off"
          spellCheck={false}
          disabled={pending}
        />
        <button type="submit" className="btn btn-primary" disabled={pending || !address.trim()}>
          连接 ComfyUI
        </button>
      </div>
      <p className="comfy-note">
        地址只在本次运行中使用，不会保存。登录与访问权限由 ComfyUI 自身管理。
      </p>
    </form>
  );

  return (
    <div ref={hostRef} className="comfy-page" data-status={status} data-od-id="comfyui-mirror">
      {status !== 'CONNECTED' && (
        <section
          className="comfy-card"
          aria-live="polite"
          data-od-id={`comfyui-state-${status.toLowerCase()}`}
        >
          {status === 'CONNECTING' ? (
            <>
              <span className="comfy-ico">
                <span className="comfy-spinner" aria-hidden="true" />
              </span>
              <h2>正在连接 ComfyUI…</h2>
              {view?.endpoint && <p className="comfy-endpoint">{view.endpoint}</p>}
            </>
          ) : (
            <>
              <span className={`comfy-ico${status === 'UNCONFIGURED' ? '' : ' bad'}`}>
                <Icon
                  name={
                    status === 'UNCONFIGURED'
                      ? 'monitor'
                      : status === 'ACCESS_DENIED'
                        ? 'lock'
                        : 'alert'
                  }
                  size={24}
                />
              </span>
              <h2>{view?.message ?? '尚未配置 ComfyUI'}</h2>
              {view?.endpoint && <p className="comfy-endpoint">{view.endpoint}</p>}
              {status === 'UNREACHABLE' && (
                <p className="comfy-hint">请确认 ComfyUI 已启动且地址可访问，然后重新连接。</p>
              )}
              {status === 'ACCESS_DENIED' && (
                <p className="comfy-hint">
                  请确认该地址允许访问，或完成 ComfyUI 要求的登录后重新连接。
                </p>
              )}
              {status !== 'UNCONFIGURED' && !editing && (
                <div className="comfy-actions">
                  <button type="button" className="btn btn-secondary" onClick={reconnect}>
                    重新连接
                  </button>
                  <button type="button" className="link-btn" onClick={() => setEditing(true)}>
                    更换地址
                  </button>
                </div>
              )}
              {showForm && addressForm}
              {status === 'UNCONFIGURED' && (
                <p className="comfy-colab-cue" data-od-id="comfyui-colab-cue">
                  使用云端 GPU 算力？请在工作流侧栏的「Colab 算力」中登录并一键自动连接。
                  {onOpenColab && (
                    <>
                      {' '}
                      <button type="button" className="link-btn" onClick={onOpenColab}>
                        前往 Colab 算力
                      </button>
                    </>
                  )}
                </p>
              )}
            </>
          )}
          {error && (
            <p className="comfy-error" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
