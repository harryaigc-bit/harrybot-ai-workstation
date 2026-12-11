import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import { Icon } from '../shell/Icon';
import { useShellRadialOpen } from '../shell/shell-radial-context';
import type { ShellProject } from '../shell/shell-types';
import { TelaStudioPage } from '../tela/TelaStudioPage';
import { peekPendingTelaShot } from '../tela/tela-shot-handoff';
import './comfyui.css';
function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && /\p{Script=Han}/u.test(error.message) ? error.message : fallback;
}
type Engine = 'COMFYUI' | 'TELA';

export function ComfyUiPage({
  project = null,
  engine = 'COMFYUI',
  layoutOwned = false,
  onOpenPortfolioShot,
  onOpenColab,
}: {
  readonly project?: ShellProject | null;
  readonly engine?: Engine;
  readonly layoutOwned?: boolean;
  readonly onOpenPortfolioShot?: (
    workId: string,
    divisionId: string,
    segmentId: string,
    shotId?: string,
  ) => void;
  readonly onOpenColab?: () => void;
} = {}): React.ReactElement {
  const tela = window.hairuiboAPI.tela;
  const pendingShot = peekPendingTelaShot();
  const hasMatchingPending = Boolean(
    tela &&
      pendingShot &&
      (!project || pendingShot.projectId === project.projectId),
  );
  const active: Engine = tela ? (hasMatchingPending ? 'TELA' : engine) : 'COMFYUI';

  return (
    <div className="comfy-engine-page" data-engine={active}>
      {tela && active === 'TELA' ? (
        <TelaCanvas
          api={tela}
          project={project}
          {...(onOpenPortfolioShot ? { onOpenPortfolioShot } : {})}
        />
      ) : (
        <ComfyCanvas layoutOwned={layoutOwned} onOpenColab={onOpenColab} />
      )}
    </div>
  );
}

function TelaCanvas(props: Parameters<typeof TelaStudioPage>[0]): React.ReactElement {
  const comfy = window.hairuiboAPI.comfyui;
  useLayoutEffect(() => {
    void comfy.LAYOUT({ visible: false, rect: null }).catch(() => undefined);
  }, [comfy]);
  return <TelaStudioPage {...props} />;
}

function ComfyCanvas({
  layoutOwned = false,
  onOpenColab,
}: {
  layoutOwned?: boolean;
  onOpenColab?: () => void;
} = {}): React.ReactElement {
  const api = window.hairuiboAPI.comfyui;
  const radialOpen = useShellRadialOpen();
  const hostRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ComfyConnectionView | null>(null);
  const [frozenBackdrop, setFrozenBackdrop] = useState<string | null>(null);
  const [address, setAddress] = useState('');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const layoutCallIdRef = useRef(0);
  const syncLayoutRef = useRef<(() => void) | null>(null);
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
  const status = view?.status ?? 'CONNECTING';
  const suspendMirror = radialOpen && status === 'CONNECTED';
  const suspendMirrorRef = useRef(suspendMirror);
  suspendMirrorRef.current = suspendMirror;
  useLayoutEffect(() => {
    if (layoutOwned) {
      syncLayoutRef.current = null;
      return undefined;
    }
    const element = hostRef.current;
    if (!element) {
      syncLayoutRef.current = null;
      return undefined;
    }
    let alive = true;
    let frame = 0;
    let last = '';
    const syncLayout = (): void => {
      const rect = element.getBoundingClientRect();
      const next = {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
      const theme = document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light';
      const suspended = suspendMirrorRef.current;
      const key = `${next.x},${next.y},${next.width},${next.height},${theme},${suspended ? '1' : '0'}`;
      if (key !== last) {
        last = key;
        const callId = ++layoutCallIdRef.current;
        if (suspended) {
          void api
            .LAYOUT({ visible: true, rect: next, theme, overlayOnly: true })
            .then((res) => {
              if (
                alive &&
                layoutCallIdRef.current === callId &&
                suspendMirrorRef.current &&
                res.snapshotDataUrl
              ) {
                setFrozenBackdrop(res.snapshotDataUrl);
              }
            })
            .catch(() => undefined);
        } else {
          setFrozenBackdrop(null);
          void api.LAYOUT({ visible: true, rect: next, theme }).catch(() => undefined);
        }
      }
    };
    syncLayoutRef.current = syncLayout;
    const track = (): void => {
      syncLayout();
      frame = requestAnimationFrame(track);
    };
    track();
    return () => {
      alive = false;
      syncLayoutRef.current = null;
      layoutCallIdRef.current += 1;
      cancelAnimationFrame(frame);
      void api.LAYOUT({ visible: false, rect: null }).catch(() => undefined);
    };
  }, [api, layoutOwned]);
  useLayoutEffect(() => {
    if (!suspendMirror) {
      setFrozenBackdrop(null);
    }
    syncLayoutRef.current?.();
  }, [suspendMirror, api]);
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
      {suspendMirror && frozenBackdrop && (
        <img className="comfy-frozen-backdrop" src={frozenBackdrop} alt="" aria-hidden="true" />
      )}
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
