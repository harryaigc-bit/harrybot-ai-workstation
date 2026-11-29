import {
  MIN_TIMELINE_NODE_GAP_SECONDS,
  MAX_TIMELINE_SEGMENT_SECONDS,
} from '@hairuibo/portfolio-domain';
import { useState } from 'react';
import type { TimelineNode } from '@hairuibo/portfolio-domain';
import { PortfolioModal } from './portfolio-modal';
import { divisionScope, portfolioDisabled } from './portfolio-view-props';
import type { PortfolioViewProps } from './portfolio-view-props';
import { selectedPortfolioScope } from './portfolio-ui-state';
export function PortfolioNodeEditor({
  state,
  store,
  node,
  time,
  onClose,
}: PortfolioViewProps & {
  node: TimelineNode | null;
  time: number;
  onClose: () => void;
}): React.ReactElement {
  const draft = state.draft?.state.nodeId === node?.id ? state.draft?.state : null;
  const [label, setLabel] = useState(draft?.label ?? node?.label ?? '新节点');
  const [seconds, setSeconds] = useState(
    String(
      node?.order === 0 ? node.timeSeconds : (draft?.timeSeconds ?? node?.timeSeconds ?? time),
    ),
  );
  const scope = divisionScope(state),
    selected = selectedPortfolioScope(state);
  const disabled = portfolioDisabled(state);
  const value = Math.round(Number(seconds) * 10) / 10;
  const ordered =
    state.production?.state.nodes
      .filter((item) => item.actOrEpisodeId === scope?.actOrEpisodeId && item.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order) ?? [];
  const previous = node
    ? ordered.find((item) => item.order === node.order - 1)
    : ordered.filter((item) => item.timeSeconds <= value).at(-1);
  const next = node
    ? ordered.find((item) => item.order === node.order + 1)
    : ordered.find((item) => item.timeSeconds > value);
  const minimum =
    node?.order === 0
      ? node.timeSeconds
      : Math.max(
          (Math.round((previous?.timeSeconds ?? 0) * 10) + MIN_TIMELINE_NODE_GAP_SECONDS * 10) / 10,
          !node && next
            ? (Math.round(next.timeSeconds * 10) - MAX_TIMELINE_SEGMENT_SECONDS * 10) / 10
            : 0,
        );
  const maximum =
    node?.order === 0
      ? node.timeSeconds
      : Math.min(
          (Math.round((previous?.timeSeconds ?? 0) * 10) + MAX_TIMELINE_SEGMENT_SECONDS * 10) / 10,
          !node && next
            ? (Math.round(next.timeSeconds * 10) - MIN_TIMELINE_NODE_GAP_SECONDS * 10) / 10
            : node
              ? Infinity
              : 0,
        );
  const validTime = Number.isFinite(value) && value >= minimum && value <= maximum;
  const persist = async (acknowledged?: (revision: number) => void): Promise<boolean> => {
    if (node && selected && state.project && label.trim())
      return store.saveDraft(
        {
          schemaVersion: 'hairuibo-portfolio-draft/1',
          projectId: state.project.projectId,
          ...selected,
          nodeId: node.id,
          label,
          timeSeconds: Math.round(Number(seconds) * 10) / 10,
        },
        acknowledged,
      );
    return false;
  };
  const apply = async (): Promise<void> => {
    if (!scope || !validTime) return;
    const business = state.production?.state;
    if (node) {
      let draftRevision = 0;
      if (
        !(await persist((revision) => {
          draftRevision = revision;
        }))
      )
        return;
      if (
        await store.mutate({
          action: 'edit-node',
          ...scope,
          nodeId: node.id,
          patch: { label, timeSeconds: value },
          ...(draftRevision && selected
            ? {
                consumeDraft: {
                  segmentId: selected.segmentId,
                  revision: draftRevision,
                },
              }
            : {}),
        })
      )
        onClose();
      return;
    }
    const gap = business?.segments.find(
      (item) =>
        item.actOrEpisodeId === scope.actOrEpisodeId &&
        item.state === 'ACTIVE' &&
        value > (business.nodes.find((n) => n.id === item.startNodeId)?.timeSeconds ?? Infinity) &&
        value < (business.nodes.find((n) => n.id === item.endNodeId)?.timeSeconds ?? -Infinity),
    );
    if (!gap) return;
    const hasHistory =
      business?.promptBindings.some((item) => item.segmentId === gap.id) ||
      business?.characterBindings.some((item) => item.segmentId === gap.id) ||
      business?.shots.some((item) => item.segmentId === gap.id);
    if (
      hasHistory &&
      !window.confirm(
        '新增节点会归档原段及其绑定，并形成两个新段。历史保留且不会自动转移。确认继续？',
      )
    )
      return;
    if (
      await store.mutate({
        action: 'add-node',
        ...scope,
        segmentId: gap.id,
        timeSeconds: value,
        label,
        confirmArchive: Boolean(hasHistory),
      })
    )
      onClose();
  };
  const closeWithDraft = (): void => {
    void persist();
    onClose();
  };
  return (
    <PortfolioModal title={node ? '编辑节点' : '新增节点'} onClose={closeWithDraft}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void apply();
        }}
      >
        <div className="field">
          <label>
            节点名称（最多12字）
            <input
              className="input"
              aria-label="节点名称"
              value={label}
              onChange={(event) => setLabel(Array.from(event.target.value).slice(0, 12).join(''))}
              onBlur={() => void persist()}
            />
          </label>
        </div>
        <div className="field">
          <label>
            节点时间（秒）
            <input
              className="input"
              aria-label="节点时间"
              readOnly={node?.order === 0}
              type="number"
              min={minimum}
              max={maximum}
              step="0.1"
              value={seconds}
              onChange={(event) => setSeconds(event.target.value)}
              onBlur={() => void persist()}
            />
          </label>
        </div>
        <div className="foot">
          <button
            type="button"
            className="btn btn-secondary"
            aria-label="关闭对话框"
            onClick={closeWithDraft}
          >
            取消
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={disabled || !label.trim() || !validTime}
          >
            保存节点
          </button>
        </div>
      </form>
    </PortfolioModal>
  );
}
