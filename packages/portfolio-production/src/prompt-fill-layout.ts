import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
import { conflict } from './production-mutations';

export interface PortfolioFillTarget {
  segmentId: string;
  sourceRevision: number;
  durationSeconds: number;
  startSeconds: number;
}
export function selectPortfolioFillTargets(
  targets: readonly PortfolioFillTarget[],
  seconds?: number,
): PortfolioFillTarget[] {
  if (seconds === undefined) return [...targets];
  let ticks = 0;
  for (let index = 0; index < targets.length; index++) {
    ticks += Math.round((targets[index]?.durationSeconds ?? 0) * 1000);
    if (ticks === Math.round(seconds * 1000)) return targets.slice(0, index + 1);
    if (ticks > Math.round(seconds * 1000)) break;
  }
  conflict('本次填充范围与现有空白段不一致，请重新选择范围；段和时长均未修改。');
}
export function portfolioSegmentIsEmpty(
  state: PortfolioProductionState,
  segmentId: string,
): boolean {
  const segment = state.segments.find((item) => item.id === segmentId && item.state === 'ACTIVE');
  return (
    !!segment &&
    !segment.adoptedPromptBindingId &&
    !segment.linkedAssetIds?.length &&
    ![
      ...state.promptBindings,
      ...state.characterBindings,
      ...state.shots,
      ...state.generationSegments,
      ...state.packageBindings,
      ...state.results,
    ].some((item) => item.segmentId === segmentId)
  );
}
export function planEmptyPortfolioSegments(
  state: PortfolioProductionState,
  workId: string,
  actOrEpisodeId: string,
): PortfolioFillTarget[] {
  const unit = state.divisions.find(
    (item) => item.id === actOrEpisodeId && item.workId === workId && !item.detachedAt,
  );
  if (!unit) conflict('所选作品集场次已不可用，请重新选择。');
  return state.segments
    .filter(
      (item) =>
        item.workId === workId &&
        item.actOrEpisodeId === actOrEpisodeId &&
        portfolioSegmentIsEmpty(state, item.id),
    )
    .sort((a, b) => a.order - b.order)
    .map((item) => ({
      segmentId: item.id,
      sourceRevision: item.sourceRevision,
      durationSeconds: item.durationSeconds,
      startSeconds: state.nodes.find((node) => node.id === item.startNodeId)?.timeSeconds ?? 0,
    }));
}
/** Every clip stays inside its existing production segment; allow several clips per segment. */
export function assignPortfolioClips<T extends PortfolioFillTarget>(
  targets: readonly T[],
  clips: readonly { id: string; durationSeconds: number }[],
): (T & { coreSegmentIds: string[] })[] {
  let index = 0;
  const result = targets.map((target) => {
    let ticks = 0;
    const required = Math.round(target.durationSeconds * 1000);
    const ids: string[] = [];
    while (ticks < required - 2) {
      const clip = clips[index++];
      if (!clip || clip.durationSeconds <= 0 || clip.durationSeconds > 15)
        conflict('模型生成片段缺失或超出 H3 Skill 的 15 秒上限。');
      ticks += Math.round(clip.durationSeconds * 1000);
      if (ticks > required + 2) conflict('模型片段跨越了已有制作段边界，未保存，请重新生成。');
      ids.push(clip.id);
    }
    if (Math.abs(ticks - required) > 2) conflict('模型返回的时长与已有制作段不一致，未保存。');
    return { ...target, coreSegmentIds: ids };
  });
  if (index !== clips.length) conflict('模型返回了目标制作段以外的内容，未保存。');
  return result;
}

/**
 * Maps planned Core clips onto host Portfolio target segments.
 * Uses exact boundary matching first (`assignPortfolioClips`) and falls back to order-preserving
 * proportional grouping when the model slightly drifts clip timings while still covering every slot.
 */
export function mapClipsToPortfolioTargets<T extends PortfolioFillTarget>(
  targets: readonly T[],
  clips: readonly { id: string; durationSeconds: number }[],
): {
  targets: (T & { coreSegmentIds: string[] })[];
  mode: 'exact' | 'proportional';
} {
  try {
    return {
      targets: assignPortfolioClips(targets, clips),
      mode: 'exact',
    };
  } catch {
    if (targets.length === 0) {
      if (clips.length > 0) conflict('模型返回了目标制作段以外的内容，未保存。');
      return { targets: [], mode: 'exact' };
    }
    const validClips = clips.filter((clip) => Number.isFinite(clip.durationSeconds) && clip.durationSeconds > 0);
    if (validClips.length < targets.length || validClips.length !== clips.length) {
      conflict(
        `模型生成片段（${clips.length} 个）不足或无效，无法对齐当前批次的 ${targets.length} 个制作段，未保存，请重试。`,
      );
    }
    if (clips.length === targets.length) {
      return {
        targets: targets.map((target, index) => ({
          ...target,
          coreSegmentIds: [clips[index]!.id],
        })),
        mode: 'proportional',
      };
    }
    const totalTargetTicks = Math.max(
      1,
      targets.reduce((sum, item) => sum + Math.max(1, Math.round(item.durationSeconds * 1000)), 0),
    );
    const totalClipTicks = Math.max(
      1,
      clips.reduce((sum, item) => sum + Math.max(1, Math.round(item.durationSeconds * 1000)), 0),
    );
    let cursor = 0;
    let accTargetTicks = 0;
    let accClipTicks = 0;
    const mapped = targets.map((target, index) => {
      accTargetTicks += Math.max(1, Math.round(target.durationSeconds * 1000));
      if (index === targets.length - 1) {
        const rest = clips.slice(cursor).map((clip) => clip.id);
        cursor = clips.length;
        return { ...target, coreSegmentIds: rest };
      }
      const targetRatio = accTargetTicks / totalTargetTicks;
      const remainingTargets = targets.length - 1 - index;
      const coreSegmentIds: string[] = [];
      const first = clips[cursor++]!;
      coreSegmentIds.push(first.id);
      accClipTicks += Math.max(1, Math.round(first.durationSeconds * 1000));
      while (clips.length - cursor > remainingTargets) {
        const nextClip = clips[cursor]!;
        const nextTicks = Math.max(1, Math.round(nextClip.durationSeconds * 1000));
        const curDiff = Math.abs(accClipTicks / totalClipTicks - targetRatio);
        const nextDiff = Math.abs((accClipTicks + nextTicks) / totalClipTicks - targetRatio);
        if (nextDiff <= curDiff) {
          coreSegmentIds.push(nextClip.id);
          accClipTicks += nextTicks;
          cursor++;
        } else {
          break;
        }
      }
      return { ...target, coreSegmentIds };
    });
    return { targets: mapped, mode: 'proportional' };
  }
}
