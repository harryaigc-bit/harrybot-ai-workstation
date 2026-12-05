import { useEffect, useRef, useState } from 'react';
import {
  MAX_TIMELINE_SEGMENT_SECONDS,
  MIN_TIMELINE_NODE_GAP_SECONDS,
} from '@hairuibo/portfolio-domain';
import { creativeReplyPatchesSchema, type SegmentAndPromptPatchItem } from '@hairuibo/shared-types';
import { EXCHANGE_SEGMENT_NOTE_PREFIX } from '../../shared/gemini-exchange';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { scenesFromResponse, sequencesFromResponse } from '../writing-desk/legacy-story-shapes';
import { PortfolioConfirmModal } from './portfolio-modal';
import { divisionScope, portfolioDisabled, type PortfolioViewProps } from './portfolio-view-props';

interface SceneDraftGroup {
  readonly sceneId: string;
  readonly title: string;
  readonly items: { readonly noteId: string; readonly item: SegmentAndPromptPatchItem }[];
}

async function loadDrafts(
  projectId: string,
  workId: string,
  divisionId: string,
  scene: boolean,
): Promise<SceneDraftGroup[]> {
  const api = window.hairuiboAPI;
  const units = scene
    ? [{ id: divisionId, title: '' }]
    : (await Promise.all(
      sequencesFromResponse(await api.listSequences({ projectId, actId: divisionId })).map(({ id }) =>
        api.listScenes({ projectId, sequenceId: id }).then(scenesFromResponse),
      ),
    )).flat();
  const byId = new Map<string, SceneDraftGroup>(
    units.map((item) => [item.id, { sceneId: item.id, title: item.title ?? '', items: [] }]),
  );
  const result = await api.listWritingNotes({
    projectId, storyId: workId, kind: 'NOTE', ...(scene ? { sceneId: divisionId } : {}),
  });
  for (const note of result.records) {
    if (note.origin !== 'IMPORTED' || !note.title?.startsWith(EXCHANGE_SEGMENT_NOTE_PREFIX) ||
        !note.anchorId || !byId.has(note.anchorId)) continue;
    try {
      const decoded = creativeReplyPatchesSchema.safeParse({ segmentAndPromptPatches: [JSON.parse(note.body)] });
      const item = decoded.success ? decoded.data.segmentAndPromptPatches?.[0] : undefined;
      const draftGroup = byId.get(note.anchorId);
      if (item && draftGroup && item.sceneRef === note.anchorId) {
        draftGroup.items.push({ noteId: note.id, item });
      }
    } catch {
      // A manually edited note is left untouched and is not a valid proposal.
    }
  }
  const groups: SceneDraftGroup[] = [...byId.values()].filter((group) => group.items.length);
  for (const group of groups) group.items.sort((a, b) => a.item.segmentIndex - b.item.segmentIndex);
  return groups;
}

function confirmedDurations(group?: SceneDraftGroup): number[] {
  if (!group || group.items.length > 180) return [];
  const first = group.items[0]?.item.segmentIndex;
  if (first !== 0 && first !== 1) return [];
  return group.items.every(({ item: part }, index) => part.segmentIndex === first + index
      && part.durationSec >= MIN_TIMELINE_NODE_GAP_SECONDS && part.durationSec <= MAX_TIMELINE_SEGMENT_SECONDS)
    ? group.items.map(({ item: part }) => Math.round(part.durationSec * 10) / 10)
    : [];
}

export function ExchangeSegmentDrafts({ state, store }: PortfolioViewProps): React.ReactElement | null {
  const feedback = useOptionalFeedback();
  const projectId = state.project?.projectId;
  const sessionId = state.project?.sessionId;
  const { actOrEpisodeId, workId } = divisionScope(state) ?? {};
  const division = state.production?.state.divisions.find((item) => item.id === actOrEpisodeId);
  const kind = division?.kind;
  const scene = kind === 'SCENE';
  const [groups, setGroups] = useState<SceneDraftGroup[]>([]);
  const [reviewedPlan, setReviewedPlan] = useState<number[] | null>(null);
  const [problem, setProblem] = useState('');
  const liveRef = useRef(true);
  useEffect(() => {
    liveRef.current = true;
    setGroups([]);
    setReviewedPlan(null);
    setProblem('');
    if (!projectId || !actOrEpisodeId || !workId || (kind !== 'SCENE' && kind !== 'EPISODE') ||
        !window.hairuiboAPI?.listWritingNotes) {
      return () => { liveRef.current = false; };
    }
    let live = true;
    let sequence = 0;
    const reload = (): void => {
      const ticket = ++sequence;
      void loadDrafts(projectId, workId, actOrEpisodeId, kind === 'SCENE').then((drafts) => {
        if (live && ticket === sequence) {
          setGroups(drafts);
          setReviewedPlan(null);
        }
      }).catch((failure: unknown) => {
        if (live && ticket === sequence) setProblem(describeIpcError(failure));
      });
    };
    reload();
    const unsubscribe = window.hairuiboAgent?.onCreativeChanged?.((change) => {
      if (change.projectId === projectId && ['importGeminiReply', 'saveCreativeWork'].includes(change.action)) {
        reload();
      }
    });
    return () => { live = false; liveRef.current = false; unsubscribe?.(); };
  }, [projectId, sessionId, actOrEpisodeId, workId, kind]);

  if (!groups.length && !problem) return null;
  const durations = scene && groups[0]?.sceneId === actOrEpisodeId
    ? confirmedDurations(groups[0])
    : [];
  const hasActiveSegment = Boolean(
    state.production?.state.segments.some(
      (segment) => segment.actOrEpisodeId === actOrEpisodeId && segment.state === 'ACTIVE',
    ),
  );
  const canApply = (current: PortfolioViewProps['state']): boolean =>
    !portfolioDisabled(current) && current.project?.sessionId === sessionId
    && current.navigation?.workId === workId && current.navigation?.actOrEpisodeId === actOrEpisodeId
    && !current.production?.state.segments.some(
      (segment) => segment.actOrEpisodeId === actOrEpisodeId && segment.state === 'ACTIVE',
    );
  const apply = async (): Promise<void> => {
    const scope = divisionScope(store.getState());
    if (!scope || !reviewedPlan || !canApply(store.getState())) return;
    setReviewedPlan(null);
    setProblem('');
    const ok = await store.mutate({
      action: 'align-scene-duration', ...scope,
      targetDurationSeconds: reviewedPlan.reduce((sum, duration) => sum + duration, 0),
      maxSegmentSeconds: Math.max(...reviewedPlan),
      replaceEmptySegments: false,
      segmentDurations: reviewedPlan,
    }, { retryOnRevision: false });
    if (!liveRef.current) return;
    if (!ok) {
      setProblem(store.getState().error ?? '分段确认失败，请刷新后再试。');
      return;
    }
    feedback?.toast('已创建分段，可继续绑定素材和角色。');
  };

  return (
    <section className="pf-scene-outline pf-exchange-drafts" aria-label="Gemini 分段草稿">
      <details>
        <summary>Gemini 分段草稿（{groups.reduce((count, group) => count + group.items.length, 0)} 段）</summary>
        {groups.map((group) => (
          <section key={group.sceneId} className="pf-exchange-draft-group" aria-label={group.title || '本场建议'}>
            {group.title && <h4>{group.title}</h4>}
            {group.items.map(({ noteId, item: proposal }) => (
              <details key={noteId + ':' + proposal.segmentIndex} className="pf-exchange-draft-item">
                <summary>
                  <span>分段 {proposal.segmentIndex}</span>
                  <span className="pf-exchange-pill">{proposal.durationSec} 秒</span>
                  <span className="pf-exchange-pill">{proposal.targetVideoModel}</span>
                </summary>
                <div className="pf-exchange-draft-body">
                  <p className="pf-exchange-prompt">{proposal.finalCompiledPromptZh}</p>
                  {proposal.referenceBindings.sceneAndPropsFirst.length > 0 && (
                    <div className="pf-exchange-meta">场景与道具：{proposal.referenceBindings.sceneAndPropsFirst.join('、')}</div>
                  )}
                  {proposal.referenceBindings.charactersAndLooksSecond.length > 0 && (
                    <div className="pf-exchange-meta">角色与造型：{proposal.referenceBindings.charactersAndLooksSecond.join('、')}</div>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() => void navigator.clipboard.writeText(proposal.finalCompiledPromptZh)
                      .then(() => feedback?.toast('已复制草稿提示词。'))
                      .catch(() => setProblem('复制失败，请选中正文手动复制。'))}
                  >
                    复制草稿提示词
                  </button>
                </div>
              </details>
            ))}
          </section>
        ))}
        {durations.length > 0 && canApply(state) && (
          <button type="button" className="btn btn-primary sm" onClick={() => setReviewedPlan(durations)}>
            审阅并确认分段
          </button>
        )}
        {groups.length > 0 && (durations.length === 0 || hasActiveSegment) && (
          <div className="pf-exchange-hint">
            {hasActiveSegment
              ? '当前场次已有生效分段，可直接复制上方提示词用于对应分段。'
              : !scene
                ? '请在左侧切换到具体分场后执行「审阅并确认分段」。'
                : '草稿分段序号或单段时长未连续覆盖，可先按各段提示词手动创建分段。'}
          </div>
        )}
        {problem && <div className="pf-exchange-error" role="alert">{problem}</div>}
      </details>
      {reviewedPlan && (
        <PortfolioConfirmModal
          title="确认创建分段"
          body={<p>创建 {reviewedPlan.length} 段，时长为 {reviewedPlan.join('、')} 秒。素材、角色和提示词在段间管理中确认。</p>}
          okLabel="创建分段"
          onConfirm={() => void apply()}
          onClose={() => setReviewedPlan(null)}
        />
      )}
    </section>
  );
}
