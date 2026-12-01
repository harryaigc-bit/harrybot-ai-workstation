import { useEffect, useState } from 'react';
import type { AppUpdateApi, AppUpdateStatus } from '../../shared/app-update';
import { Dialog } from '../shell/Dialog';

const MIRROR_PREFERENCE = 'hairuibo.updates.useMirror';

export function GitHubUpdateControls(): React.ReactElement {
  const api = window.hairuiboPreferences?.updates;
  const [state, setState] = useState<AppUpdateStatus | null>(null);
  const [useMirror, setUseMirror] = useState(
    () => localStorage.getItem(MIRROR_PREFERENCE) === 'true',
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);
  const [token, setToken] = useState('');

  const phase = state?.phase;
  const inProgress = phase === 'checking' || phase === 'downloading' || phase === 'installing';
  const locked = busy || inProgress;

  useEffect(() => {
    if (!api) return;
    let active = true;
    const refresh = (): void => {
      void api
        .status()
        .then((latest) => {
          if (active) setState(latest);
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    };
    refresh();
    const timer = locked ? setInterval(refresh, 400) : undefined;
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, locked]);

  const closeAuthorization = (): void => {
    setAuthorizing(false);
    setToken('');
  };

  const run = (action: (api: AppUpdateApi) => Promise<AppUpdateStatus>): void => {
    if (!api || locked) return;
    setBusy(true);
    setFailed(false);
    void action(api)
      .then((result) => {
        setState(result);
        if (result.requiresAuthorization) setAuthorizing(true);
        else if (!result.error) closeAuthorization();
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };

  const canUpdate = state?.supported === true && (phase === 'available' || phase === 'ready');
  const label =
    phase === 'checking'
      ? '检查中…'
      : phase === 'downloading' || phase === 'installing'
        ? '更新中…'
        : canUpdate
          ? '立即更新'
          : '检查更新';
  const release = state?.release;
  const percent = release ? Math.floor((state.downloadedBytes * 100) / release.bytes) : 0;
  const mirrorUnavailable = useMirror && phase === 'available' && !state?.mirrorAvailable;
  let message: string | null = null;
  if (phase === 'current') message = '已是最新版本';
  if (phase === 'available' && release)
    message = '发现 v' + release.version + (mirrorUnavailable ? '，将从 GitHub 下载' : '');
  if (phase === 'available' && release && state.platform === 'linux')
    message = '发现 Linux x64 更新 v' + release.version + '；请手动安装对应软件包';
  if (phase === 'downloading') message = '正在下载 ' + percent + '%';
  if (phase === 'ready') message = '已下载，等待安装';
  if (state && !state.checkSupported)
    message = state.platform === 'macos' ? 'macOS 版暂未配置更新通道' : '当前版本暂不支持检查更新';

  return (
    <div className="item set-update-row">
      <span className="t">
        {message && <small role="status">{message}</small>}
        {!authorizing && (failed || state?.error) && (
          <small role="alert">{state?.error ?? '暂时无法更新，请重试。'}</small>
        )}
        {state?.platform === 'linux' && phase === 'available' && state.releaseUrl && (
          <a href={state.releaseUrl} target="_blank" rel="noreferrer">
            打开 Linux 版本下载页
          </a>
        )}
      </span>
      <div className="set-update-actions">
        <label className="set-update-mirror">
          <input
            type="checkbox"
            checked={useMirror}
            disabled={locked || !state?.supported}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              setUseMirror(checked);
              localStorage.setItem(MIRROR_PREFERENCE, String(checked));
            }}
          />
          使用国内镜像
        </label>
        <button
          type="button"
          className="btn btn-secondary sm"
          disabled={locked || !state?.checkSupported}
          onClick={() => run((api) => (canUpdate ? api.update(useMirror) : api.check()))}
        >
          {label}
        </button>
      </div>
      {authorizing && (
        <Dialog
          title="授权检查更新"
          lead="请输入对本仓库有 Contents 读取权限的 GitHub 令牌。"
          busy={locked}
          onClose={closeAuthorization}
          footer={
            <>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={locked}
                onClick={closeAuthorization}
              >
                取消
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                form="github-update-authorization"
                disabled={locked || !token.trim()}
              >
                授权并检查
              </button>
            </>
          }
        >
          <form
            id="github-update-authorization"
            onSubmit={(event) => {
              event.preventDefault();
              if (token.trim()) run((api) => api.configure(token));
            }}
          >
            <input
              className="set-update-token"
              type="password"
              aria-label="GitHub 更新令牌"
              autoComplete="off"
              value={token}
              disabled={locked}
              onChange={(event) => setToken(event.target.value)}
            />
            {(failed || state?.error) && <p role="alert">{state?.error ?? '授权失败，请重试。'}</p>}
          </form>
        </Dialog>
      )}
    </div>
  );
}
