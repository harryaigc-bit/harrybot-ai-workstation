import { useEffect, useState } from 'react';
import { APP_UPDATE_RELEASES_URL } from '../../shared/app-update';
import type { AppUpdateApi, AppUpdateStatus } from '../../shared/app-update';
import { formatBytes } from './StorageCacheSections';

export function GitHubUpdateControls(): React.ReactElement {
  const api = window.hairuiboPreferences?.updates;
  const [state, setState] = useState<AppUpdateStatus | null>(null);
  const [token, setToken] = useState('');
  const [mirrorDraft, setMirrorDraft] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!api) return;
    let active = true;
    const refresh = (): void => {
      void api
        .status()
        .then((value) => {
          if (active) setState(value);
        })
        .catch(() => {
          if (active) setError(true);
        });
    };
    refresh();
    const timer =
      busy || state?.phase === 'installing' || state?.phase === 'downloading'
        ? setInterval(refresh, 500)
        : undefined;
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, busy, state?.phase]);

  const run = (
    action: (api: AppUpdateApi) => Promise<AppUpdateStatus>,
    credential = false,
  ): void => {
    if (!api || busy) return;
    setBusy(true);
    setError(false);
    void action(api)
      .then((value) => {
        setState(value);
        if (credential && value.configured && !value.error) {
          setToken('');
          setEditing(false);
        }
      })
      .catch(() => setError(true))
      .finally(() => setBusy(false));
  };

  if (!api)
    return (
      <div className="item">
        <a href={APP_UPDATE_RELEASES_URL} target="_blank" rel="noreferrer">
          在 GitHub 查看发行版
        </a>
      </div>
    );
  const phase = state?.phase ?? 'idle';
  const release = state?.release;
  const locked = busy || phase === 'checking' || phase === 'downloading' || phase === 'installing';
  const percent = release
    ? Math.min(100, Math.floor(((state?.downloadedBytes ?? 0) * 100) / release.bytes))
    : 0;
  const message =
    phase === 'checking'
      ? '正在检查 GitHub 发布…'
      : phase === 'current'
        ? '当前已是最新版本。'
        : phase === 'downloading'
          ? '下载中 ' + percent + '%'
          : phase === 'ready'
            ? '已下载并通过 SHA-256 校验。'
            : phase === 'installing'
              ? '正在准备退出并安装…'
              : release
                ? '发现新版本 v' + release.version
                : state?.configured
                  ? '已授权读取私有发布。'
                  : state?.supported
                    ? '从 GitHub Releases 检查可用版本。'
                    : state
                      ? '可在 Windows x64 安装版内覆盖更新。'
                      : '正在读取更新状态…';

  return (
    <>
      <div className="item">
        <span className="t">
          <b>软件更新</b>
          <small aria-live="polite">
            {message}
            {release ? ' · ' + formatBytes(release.bytes) : ''}
          </small>
          {(error || state?.error) && (
            <small role="alert">{state?.error ?? '无法读取更新状态，请重试。'}</small>
          )}
        </span>
        <div className="set-inline-actions">
          {state?.supported &&
            (phase === 'available' ? (
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={locked}
                onClick={() => run((api) => api.download())}
              >
                下载更新
              </button>
            ) : phase === 'ready' || phase === 'installing' ? (
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={locked}
                onClick={() => run((api) => api.install())}
              >
                退出并安装
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={locked}
                onClick={() => run((api) => api.check())}
              >
                检查更新
              </button>
            ))}
          <a
            className="btn btn-ghost sm"
            href={APP_UPDATE_RELEASES_URL}
            target="_blank"
            rel="noreferrer"
          >
            发行版
          </a>
        </div>
      </div>
      {release && (
        <div className="item">
          {phase === 'downloading' ? (
            <progress max={100} value={percent} aria-label="安装包下载进度" />
          ) : (
            <details className="set-update-notes">
              <summary>v{release.version} 更新说明</summary>
              <p>{release.notes || '本次发布未填写更新说明。'}</p>
            </details>
          )}
        </div>
      )}
      {state?.supported && (
        <div className="item">
          <details className="set-update-options">
            <summary>GitHub 私有仓库授权</summary>
            <div className="set-update-credential">
              <span className="t">
                <small>
                  {state.configured
                    ? '令牌已加密保存在此电脑。'
                    : '使用仅对本仓库有 Contents 读取权限的细粒度令牌。'}
                </small>
              </span>
              {!state.configured || editing ? (
                <form
                  className="set-inline-actions"
                  onSubmit={(event) => {
                    event.preventDefault();
                    run((api) => api.configure(token), true);
                  }}
                >
                  <input
                    className="set-update-token"
                    aria-label="GitHub 更新令牌"
                    type="password"
                    autoComplete="off"
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    disabled={locked}
                  />
                  <button
                    type="submit"
                    className="btn btn-secondary sm"
                    disabled={locked || !token.trim()}
                  >
                    保存并检查
                  </button>
                  <a
                    className="btn btn-ghost sm"
                    href="https://github.com/settings/personal-access-tokens/new"
                    target="_blank"
                    rel="noreferrer"
                  >
                    创建令牌
                  </a>
                  {state.configured && (
                    <button
                      type="button"
                      className="btn btn-ghost sm"
                      disabled={locked}
                      onClick={() => {
                        setToken('');
                        setEditing(false);
                      }}
                    >
                      取消
                    </button>
                  )}
                </form>
              ) : (
                <div className="set-inline-actions">
                  <button
                    type="button"
                    className="btn btn-ghost sm"
                    disabled={locked}
                    onClick={() => setEditing(true)}
                  >
                    更换令牌
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost sm"
                    disabled={locked}
                    onClick={() => run((api) => api.forget())}
                  >
                    清除授权
                  </button>
                </div>
              )}
            </div>
          </details>
        </div>
      )}
      {state?.supported && (
        <div className="item">
          <details className="set-update-options">
            <summary>国内下载镜像</summary>
            <small>
              公开发布可优先从镜像下载。校验或连接失败时使用 GitHub。留空则直接从 GitHub 下载。
            </small>
            <form
              className="set-inline-actions"
              onSubmit={(event) => {
                event.preventDefault();
                run((api) => api.setMirror(mirrorDraft ?? state.mirror ?? ''));
                setMirrorDraft(null);
              }}
            >
              <input
                type="url"
                className="set-update-token"
                aria-label="国内镜像下载目录"
                placeholder="https://镜像域名/下载目录/"
                value={mirrorDraft ?? state.mirror ?? ''}
                onChange={(event) => setMirrorDraft(event.target.value)}
                disabled={locked}
              />
              <button type="submit" className="btn btn-secondary sm" disabled={locked}>
                保存镜像
              </button>
            </form>
          </details>
        </div>
      )}
    </>
  );
}
