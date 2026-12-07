import { useMemo, useState } from 'react';
import { Icon } from '../../../shell/Icon';
import { computeShortestCharacterPath } from '../presets';
import type { GalaxyConnectTwoPath, GalaxyLink, GalaxyNode, GalaxyThemeMode } from '../types';

interface Props {
  readonly nodes: readonly GalaxyNode[];
  readonly links: readonly GalaxyLink[];
  readonly connectPath: GalaxyConnectTwoPath | null;
  readonly focusedChainNodeId: string | null;
  readonly themeMode: GalaxyThemeMode;
  readonly onToggleTheme: () => void;
  readonly onFlyToNode: (id: string) => void;
  readonly onResetOverview: () => void;
  readonly onStartConnect: (path: GalaxyConnectTwoPath) => void;
  readonly onReframeConnect: () => void;
  readonly onClearConnect: () => void;
}

export function GalaxySearchAndTourBar({
  nodes,
  links,
  connectPath,
  focusedChainNodeId,
  themeMode,
  onToggleTheme,
  onFlyToNode,
  onResetOverview,
  onStartConnect,
  onReframeConnect,
  onClearConnect,
}: Props): React.ReactElement {
  const [searchText, setSearchText] = useState('');
  const [connectOpen, setConnectOpen] = useState(false);
  const [fromId, setFromId] = useState<string>(() => nodes[0]?.id ?? '');
  const [toId, setToId] = useState<string>(() => nodes[1]?.id ?? nodes[0]?.id ?? '');
  const [noPathHint, setNoPathHint] = useState(false);

  const sortedNodes = useMemo(
    () => [...nodes].sort((a, b) => b.degree - a.degree || a.name.localeCompare(b.name, 'zh-CN')),
    [nodes],
  );

  const matched = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [];
    return sortedNodes
      .filter(
        (n) => n.name.toLowerCase().includes(q) || (n.roleLabel ?? '').toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [searchText, sortedNodes]);

  const handleSearchSubmit = (event: React.FormEvent): void => {
    event.preventDefault();
    const first = matched[0];
    if (first) {
      onFlyToNode(first.id);
      setSearchText('');
    }
  };

  const handleLaunchConnect = (): void => {
    const startId = fromId || sortedNodes[0]?.id || '';
    const endId = toId || sortedNodes[1]?.id || '';
    const path = computeShortestCharacterPath(nodes, links, startId, endId);
    if (!path) {
      setNoPathHint(true);
      return;
    }
    setNoPathHint(false);
    setConnectOpen(false);
    onStartConnect(path);
  };

  return (
    <>
      <div className="gx-tour-bar" data-od-id="gx-tour-bar">
        <form className="gx-tour-search" onSubmit={handleSearchSubmit}>
          <Icon name="search" size={13} />
          <input
            type="search"
            aria-label="定位角色"
            placeholder="输入角色名定位…"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          {matched.length > 0 && (
            <div className="gx-search-hits" role="listbox">
              {matched.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  onClick={() => {
                    onFlyToNode(item.id);
                    setSearchText('');
                  }}
                >
                  <span>{item.name}</span>
                  {item.roleLabel && <small>{item.roleLabel}</small>}
                </button>
              ))}
            </div>
          )}
        </form>

        <span className="gx-tour-sep" aria-hidden="true" />

        {nodes.length >= 2 && links.length >= 1 && (
          <div className="gx-connect-wrap">
            <button
              type="button"
              className={`gx-tour-btn${connectPath || connectOpen ? ' is-active' : ''}`}
              title="直接聚焦并查看任意两位角色之间的关系（或选中角色后 Ctrl+点击另一角色）"
              onClick={() => {
                setNoPathHint(false);
                if (!fromId && sortedNodes[0]) setFromId(sortedNodes[0].id);
                if (!toId && sortedNodes[1]) setToId(sortedNodes[1].id);
                setConnectOpen((v) => !v);
              }}
            >
              查两人关系
            </button>
            {connectOpen && (
              <div className="gx-connect-pop" role="dialog" aria-label="双角色关系寻路">
                <label>
                  <span>角色 A</span>
                  <select value={fromId} onChange={(e) => setFromId(e.target.value)}>
                    {sortedNodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>角色 B</span>
                  <select value={toId} onChange={(e) => setToId(e.target.value)}>
                    {sortedNodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                </label>
                {noPathHint && <p className="gx-connect-warn">两位角色间暂无可达关系链。</p>}
                <div className="gx-connect-foot">
                  {connectPath && (
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() => {
                        onClearConnect();
                        setConnectOpen(false);
                      }}
                    >
                      退出聚焦
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary sm"
                    onClick={handleLaunchConnect}
                  >
                    查看关系
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          className="gx-tour-btn"
          title="切换深色 / 浅色背景"
          onClick={onToggleTheme}
        >
          {themeMode === 'ink-paper' ? '深色底板' : '浅色底板'}
        </button>

        <button
          type="button"
          className="gx-tour-btn"
          title="全景复位 (R)"
          onClick={onResetOverview}
        >
          全景复位
        </button>
      </div>

      {connectPath && connectPath.steps.length > 0 && (
        <div className="gx-connect-subtitle" role="status" aria-label="宿命关系路径">
          <div className="gx-connect-chain">
            {connectPath.steps.map((step, i) => {
              const pairSummary =
                connectPath.steps.length === 1
                  ? links
                      .filter(
                        (l) =>
                          (l.source === step.fromId && l.target === step.toId) ||
                          (l.source === step.toId && l.target === step.fromId),
                      )
                      .flatMap((l) => {
                        const arr: string[] = [];
                        if (l.source === step.fromId) {
                          arr.push(l.label);
                          if (l.reciprocalLabel && l.reciprocalLabel !== l.label) {
                            arr.push(`⇄ ${l.reciprocalLabel}`);
                          } else if (l.reciprocalLabel === l.label) {
                            return [`${l.label} ⇄`];
                          }
                        } else {
                          arr.push(
                            l.reciprocalLabel
                              ? `${l.reciprocalLabel} / ←${l.label}`
                              : `← ${l.label}`,
                          );
                        }
                        return arr;
                      })
                      .join(' · ')
                  : step.label;

              return (
                <span key={`${step.fromId}-${step.toId}`} className="gx-chain-step">
                  {i === 0 && (
                    <button
                      type="button"
                      className={`gx-chain-node-btn${focusedChainNodeId === step.fromId ? ' is-cur' : ''}`}
                      title={`聚焦 ${step.fromName}`}
                      onClick={() => onFlyToNode(step.fromId)}
                    >
                      {step.fromName}
                    </button>
                  )}
                  <em className="gx-chain-edge">──[{pairSummary || step.label}]──▶</em>
                  <button
                    type="button"
                    className={`gx-chain-node-btn${focusedChainNodeId === step.toId ? ' is-cur' : ''}`}
                    title={`聚焦 ${step.toName}`}
                    onClick={() => onFlyToNode(step.toId)}
                  >
                    {step.toName}
                  </button>
                </span>
              );
            })}
          </div>
          <button
            type="button"
            className="gx-chain-overview-btn"
            title="正侧面居中展示两人或整条关系链"
            onClick={onReframeConnect}
          >
            全览路径
          </button>
          <button
            type="button"
            className="gx-icon-btn"
            aria-label="退出关系寻路"
            onClick={onClearConnect}
          >
            <Icon name="close" size={13} />
          </button>
        </div>
      )}
    </>
  );
}
