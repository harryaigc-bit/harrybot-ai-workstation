import { snapTelaH3Frames } from '@hairuibo/ipc-contracts';
import type {
  ColabStateView,
  ColabVideoPresetId,
  ComfyVideoGenerateRequest,
  ComfyVideoReferenceAsset,
  TelaEnqueueJobRequest,
} from '@hairuibo/ipc-contracts';
import {
  portfolioSegmentAssetIds,
  type PortfolioPromptBindingView,
} from '@hairuibo/portfolio-domain';
import { AssetMedia } from '../characters/AssetMedia';
import { PLATFORMS } from '../prompt-workspace/prompt-model';
import {
  shotFrameKey,
  type SceneSegmentFramesMap,
  type SegmentFrameRef,
} from './portfolio-segment-frames';
import type { PortfolioUiState } from './portfolio-ui-state';
import type { PortfolioVideoTaskDraftInput } from './portfolio-video-tasks';
import { displayedSegmentPrompt, partitionSegmentPromptBindings } from './portfolio-prompt-panel';
export type VideoAspectRatio = NonNullable<ComfyVideoGenerateRequest['aspectRatio']>;
type VideoPreset = ColabVideoPresetId | null;
type VideoMediaType = 'IMAGE' | 'VIDEO' | 'AUDIO';
const PRESETS: Record<ColabVideoPresetId, { label: string; upscale: boolean }> = {
  minimax_h3_turbo: { label: 'MiniMax H3 4 步预览', upscale: false },
  minimax_h3_balanced_hd: { label: 'MiniMax H3 8 步均衡', upscale: true },
  minimax_h3_quality_hd: { label: 'MiniMax H3 20 步高画质', upscale: true },
  minimax_h3_reference_hd: { label: 'MiniMax H3 多参考 · 20 步', upscale: true },
  wan22_5b_hd: { label: 'Wan 2.2 5B', upscale: true },
  minimax_h3_standard: { label: 'MiniMax H3 标准', upscale: false },
  minimax_h3_compact: { label: 'MiniMax H3 轻量', upscale: false },
  none: { label: '手动配置模型', upscale: false },
};
const MEDIA_LABELS: Record<VideoMediaType, string> = { IMAGE: '图片', VIDEO: '视频', AUDIO: '音频' };
export const activeVideoPreset = (view: ColabStateView): VideoPreset =>
  view.tunnel.active ? view.config.videoModelPreset : null;
export function defaultVideoAspectRatio(state: PortfolioUiState): VideoAspectRatio {
  const work = state.production?.state.works.find((item) => item.id === state.navigation?.workId);
  return work ? PLATFORMS[work.kind].ratio : '16:9';
}
type PreviewInput = Pick<PortfolioVideoTaskDraftInput, 'segmentIds' | 'label' | 'durationSeconds' | 'note' | 'shotId'>;
type PreviewMedia = ComfyVideoReferenceAsset & { readonly type: VideoMediaType; readonly mimeType: string | null };
export function buildVideoPreview(
  state: PortfolioUiState,
  input: PreviewInput,
  frames: SceneSegmentFramesMap,
  aspectRatio: VideoAspectRatio,
  preset: VideoPreset,
  options?: { readonly includeCharacterVoiceSeeds?: boolean; readonly engine?: 'COMFYUI' | 'TELA' },
) {
  const production = state.production?.state;
  const segmentById = new Map(production?.segments.map((segment) => [segment.id, segment]));
  const history = state.sources?.promptHistory;
  const versions = new Map(history?.core.versions.map((version) => [version.id, version]));
  const shotPromptById = new Map(production?.shotPromptBindings.map((binding) => [binding.id, binding]));
  const assets = new Map(state.sources?.assets.map((asset) => [asset.id, asset]));
  const issues: string[] = [];
  const references = new Map<string, PreviewMedia>();
  const castCharacterIds = new Set<string>();
  const parts = input.segmentIds.map((id) => {
    const segment = segmentById.get(id);
    const label = segment ? `第 ${segment.order + 1} 段` : '所选分段';
    const selectedView = state.segmentView?.prompt.segmentId === id ? state.segmentView : null;
    const cast = production?.characterBindings.filter((item) => item.segmentId === id && item.state !== 'ARCHIVED') ?? [];
    for (const item of cast) {
      if (item.characterId) castCharacterIds.add(item.characterId);
    }
    const boundNames = (selectedView
      ? selectedView.characters.map(({ snapshot }) => snapshot?.name)
      : cast.map((item) => state.sources?.characterSnapshotNames?.[item.workCharacterSnapshotId ?? ''])
    ).flatMap((name) => name?.trim() ? [name.trim()] : []);
    const promptBindings: readonly PortfolioPromptBindingView[] = selectedView?.prompt.bindings.length
      ? selectedView.prompt.bindings
      : (production?.promptBindings ?? []).filter((binding) => binding.segmentId === id && binding.state !== 'ARCHIVED')
          .map((binding) => {
            const version = versions.get(binding.promptVersionId) ?? null;
            const stale = binding.stale || version?.stale === true ||
              binding.provenance?.sourceRevision !== String(segment?.sourceRevision);
            return {
              binding,
              version,
              adopted: binding.id === segment?.adoptedPromptBindingId,
              stale,
              needsRegeneration: binding.needsRegeneration || stale,
              configuration: history?.origins?.[binding.promptVersionId]?.configuration ?? null,
              active: false,
              sourceGap: !version,
            };
          });
    const shots = selectedView?.shots.length ? selectedView.shots : (production?.shots ?? [])
      .filter((shot) => shot.segmentId === id && shot.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order)
      .map((shot) => ({ shot, promptBinding: shotPromptById.get(shot.adoptedShotPromptBindingId ?? '') ?? null }));
    const targetShot =
      input.shotId && input.segmentIds.length === 1
        ? shots.find((row) => row.shot.shotId === input.shotId)
        : undefined;
    if (targetShot) {
      const spb = targetShot.promptBinding
        ? promptBindings.find((b) => b.binding.id === targetShot.promptBinding?.promptBindingId)
        : undefined;
      const setupDuration = targetShot.shot.coverageDurationSec ?? segment?.durationSeconds;
      const setupPrompt = spb?.version?.prompt.trim() ?? '';
      const fallbackPrompt = promptBindings.find((item) => item.adopted)?.version?.prompt.trim()
        ? displayedSegmentPrompt(
            partitionSegmentPromptBindings(promptBindings, shots, history?.origins).currentBindings,
            boundNames.length ? boundNames : segment?.plannedCharacters,
            setupDuration,
          ).trim()
        : '';
      const prompt = setupPrompt || fallbackPrompt;
      if (!segment || segment.state !== 'ACTIVE') issues.push(`${label}已不可用，请重新选择。`);
      else if (!prompt) issues.push(`机位「${targetShot.shot.label}」缺已采用的提示词，请生成或补充后再拍。`);
      const targetChars = targetShot.shot.targetCharacterIds;
      const scopedCast = targetChars?.length
        ? cast.filter((item) => targetChars.includes(item.characterId))
        : targetShot.shot.coverageRole === 'INSERT' && targetShot.shot.linkedAssetIds.length > 0
          ? []
          : cast;
      for (const item of scopedCast) {
        if (item.characterId) castCharacterIds.add(item.characterId);
      }
      if (production && segment) {
        const assetPool = targetShot.shot.linkedAssetIds.length > 0
          ? targetShot.shot.linkedAssetIds
          : portfolioSegmentAssetIds(production, id);
        const ids = new Set(assetPool);
        for (const item of scopedCast) {
          for (const assetId of [...item.selectedAssetIds, ...(item.costumeAssetIds ?? []), ...(item.propAssetIds ?? [])]) {
            ids.add(assetId);
          }
        }
        for (const assetId of ids) {
          if (references.has(assetId)) continue;
          const asset = assets.get(assetId);
          if (!asset || (asset.type !== 'IMAGE' && asset.type !== 'VIDEO' && asset.type !== 'AUDIO')) {
            issues.push(`机位「${targetShot.shot.label}」有不可用的参考素材，请检查资产绑定。`);
            continue;
          }
          references.set(assetId, {
            assetId,
            label: asset.label.slice(0, 160),
            type: asset.type,
            mimeType: asset.mimeType ?? null,
            ...(asset.versionId ? { assetVersionId: asset.versionId } : {}),
          });
        }
      }
      return {
        id,
        label: targetShot.shot.label,
        prompt,
        versionIds: spb?.version?.id ? [spb.version.id] : [],
        stale: Boolean(spb?.stale || spb?.needsRegeneration),
      };
    }
    const { currentBindings } = partitionSegmentPromptBindings(promptBindings, shots, history?.origins);
    const adopted = promptBindings.find((item) => item.adopted);
    const prompt = adopted?.version?.prompt.trim()
      ? displayedSegmentPrompt(currentBindings, boundNames.length ? boundNames : segment?.plannedCharacters, segment?.durationSeconds).trim()
      : '';
    if (!segment || segment.state !== 'ACTIVE') issues.push(`${label}已不可用，请重新选择。`);
    else if (!prompt) issues.push(`${label}缺已采用的提示词，请在左侧采用后再生成。`);
    if (production && segment) {
      const ids = new Set(portfolioSegmentAssetIds(production, id));
      for (const item of cast) {
        for (const assetId of [...item.selectedAssetIds, ...(item.costumeAssetIds ?? []), ...(item.propAssetIds ?? [])]) {
          ids.add(assetId);
        }
      }
      for (const assetId of ids) {
        if (references.has(assetId)) continue;
        const asset = assets.get(assetId);
        if (!asset || (asset.type !== 'IMAGE' && asset.type !== 'VIDEO' && asset.type !== 'AUDIO')) {
          issues.push(`${label}有不可用的参考素材，请检查左侧素材绑定。`);
          continue;
        }
        references.set(assetId, {
          assetId,
          label: asset.label.slice(0, 160),
          type: asset.type,
          mimeType: asset.mimeType ?? null,
          ...(asset.versionId ? { assetVersionId: asset.versionId } : {}),
        });
      }
    }
    return {
      id, label, prompt,
      versionIds: currentBindings.flatMap((item) => item.version?.id ? [item.version.id] : []),
      stale: currentBindings.some((item) => item.stale || item.needsRegeneration),
    };
  });
  const resolveFrame = (ref: SegmentFrameRef | undefined, slot: string): PreviewMedia | undefined => {
    if (!ref) return undefined;
    const asset = assets.get(ref.assetId);
    if (!asset || asset.type !== 'IMAGE') {
      issues.push(`${slot}引用的图片已不可用，请重新选择。`);
      return undefined;
    }
    const versionId = ref.assetVersionId ?? asset.versionId;
    return {
      assetId: ref.assetId,
      label: ref.label,
      type: 'IMAGE',
      mimeType: asset?.mimeType ?? null,
      ...(versionId ? { assetVersionId: versionId } : {}),
    };
  };
  const firstSegId = input.segmentIds[0] ?? '';
  const lastSegId = input.segmentIds.at(-1) ?? '';
  let firstPair = frames[firstSegId];
  let lastPair = frames[lastSegId];
  if (input.shotId && input.segmentIds.length === 1) {
    const setupPair = frames[shotFrameKey(firstSegId, input.shotId)];
    const segShots = (production?.shots ?? []).filter(
      (sh) => sh.segmentId === firstSegId && sh.state === 'ACTIVE',
    );
    const segObj = segmentById.get(firstSegId);
    const isMultiSetupCoverage = segObj?.productionMode === 'COVERAGE' || segShots.length > 1;
    firstPair = isMultiSetupCoverage ? setupPair : (setupPair ?? frames[firstSegId]);
    lastPair = firstPair;
  }
  const first = resolveFrame(firstPair?.first, '首帧');
  const last = resolveFrame(lastPair?.last, '尾帧');
  if (preset === 'minimax_h3_reference_hd' && options?.includeCharacterVoiceSeeds !== false) {
    const voiceSeeds = state.sources?.characterVoiceSeeds;
    if (voiceSeeds) {
      let audioCount = [...references.values()].filter((ref) => ref.type === 'AUDIO').length;
      for (const characterId of castCharacterIds) {
        if (audioCount >= 3) break;
        const seed = voiceSeeds[characterId];
        if (!seed?.assetId || references.has(seed.assetId)) continue;
        const asset = assets.get(seed.assetId);
        if (!asset || asset.type !== 'AUDIO') continue;
        references.set(seed.assetId, {
          assetId: seed.assetId,
          label: `${seed.label}（专属声纹）`.slice(0, 160),
          type: 'AUDIO',
          mimeType: asset.mimeType ?? 'audio/wav',
          ...(asset.versionId ? { assetVersionId: asset.versionId } : {}),
        });
        audioCount += 1;
      }
    }
  }
  const referenceList = [...references.values()];
  if (options?.engine === 'TELA') {
    if (referenceList.some((ref) => ref.type !== 'IMAGE')) {
      issues.push('Tela 仅接收参考图片，请在左侧移除非图片素材或在 Tela 操作台重选。');
    }
    if (referenceList.length > 9) {
      issues.push('Tela 最多接收 9 张参考图。');
    }
  } else if (preset === 'wan22_5b_hd') {
    const uniqueImages = new Set([first?.assetId, ...references.keys()].filter(Boolean));
    if (last || uniqueImages.size > 1 || referenceList.some((ref) => ref.type !== 'IMAGE'))
      issues.push('Wan 2.2 5B 仅支持文本或单张首帧图。请在 Colab 切换到 H3 多参考套餐。');
  } else if (preset === 'minimax_h3_reference_hd') {
    if (referenceList.filter((ref) => ref.type === 'IMAGE').length > 9 ||
        referenceList.filter((ref) => ref.type === 'VIDEO').length > 3 ||
        referenceList.filter((ref) => ref.type === 'AUDIO').length > 3)
      issues.push('H3 多参考最多支持 9 张图片、3 段视频和 3 段音频。请精简左侧绑定。');
  } else if (referenceList.length) {
    issues.push('提交左侧参考素材需要在 Colab 连接 H3 多参考套餐。');
  }
  const promptText = parts
    .filter((part) => part.prompt)
    .map((part) => parts.length > 1 ? `[${part.label}] ${part.prompt}` : part.prompt)
    .join('\n');
  const prompt = [promptText, input.note?.trim()].filter(Boolean).join('\n\n');
  if (prompt.length > 8000) issues.push('提交内容超过 8000 字，请缩短提示词或减少合并段数。');
  const maxSeconds = preset === 'wan22_5b_hd' ? 10 : 15;
  if (options?.engine === 'TELA' && (aspectRatio === '4:3' || aspectRatio === '3:4')) {
    issues.push('Tela 支持 16:9、9:16、21:9 和 1:1。请在 Tela 操作台选择画幅。');
  }
  const windowedFrames = options?.engine === 'TELA' ? snapTelaH3Frames(input.durationSeconds) : 0;
  if (options?.engine !== 'TELA' && input.durationSeconds > maxSeconds)
    issues.push('当前单条视频最多 ' + maxSeconds + ' 秒，请缩短所选范围。');
  if (options?.engine === 'TELA' && input.durationSeconds > 30)
    issues.push('当前 Tela 单条视频最多 30 秒。');
  const referenceAssets = referenceList.map(({ assetId, assetVersionId, label }) => ({
    assetId, label, ...(assetVersionId ? { assetVersionId } : {}),
  }));
  const request: ComfyVideoGenerateRequest = {
    projectId: state.project?.projectId ?? '',
    label: input.label || '视频任务',
    prompt,
    durationSeconds: Math.max(options?.engine === 'TELA' ? 1 : 2, input.durationSeconds || 3),
    aspectRatio,
    ...(first ? { firstFrameAssetId: first.assetId } : {}),
    ...(first?.assetVersionId ? { firstFrameAssetVersionId: first.assetVersionId } : {}),
    ...(last ? { lastFrameAssetId: last.assetId } : {}),
    ...(last?.assetVersionId ? { lastFrameAssetVersionId: last.assetVersionId } : {}),
    ...(referenceAssets.length ? { referenceAssets } : {}),
  };
  return { request, preset, parts, referenceList, first, last, windowedFrames, issues: [...new Set(issues)] };
}
export type VideoPreview = ReturnType<typeof buildVideoPreview>;

export function telaPayloadForPreview(preview: VideoPreview): TelaEnqueueJobRequest {
  const { projectId, label, durationSeconds, prompt, aspectRatio } = preview.request;
  const base = {
    projectId,
    label,
    durationSeconds,
    prompt,
    ...(aspectRatio ? { aspectRatio } : {}),
  };
  const images = preview.referenceList.filter((reference) => reference.type === 'IMAGE');
  const { first, last } = preview;
  if ((first || last) && images.length === 0) {
    return {
      ...base, mode: 'fl2v',
      ...(first ? { firstFrameAssetId: first.assetId, firstFrameAssetVersionId: first.assetVersionId } : {}),
      ...(last ? { lastFrameAssetId: last.assetId, lastFrameAssetVersionId: last.assetVersionId } : {}),
    };
  }
  const singleFrame = first && !last ? first : last && !first ? last : undefined;
  if (singleFrame && !images.some((image) => image.assetId === singleFrame.assetId)) images.push(singleFrame);
  return images.length
    ? {
        ...base,
        mode: 'r2v',
        referenceAssets: images.map(({ assetId, assetVersionId, label }) => ({
          assetId,
          assetVersionId,
          label,
        })),
      }
    : { ...base, mode: 't2v' };
}
export function VideoRequestPreview({ preview }: { readonly preview: VideoPreview }) {
  const { request, preset, parts, referenceList, first, last, issues, windowedFrames } = preview;
  const model = preset ? PRESETS[preset] : null;
  const media = [
    ...(first ? [{ ...first, slot: '首帧' }] : []),
    ...(last ? [{ ...last, slot: '尾帧' }] : []),
    ...referenceList.map((ref) => ({ ...ref, slot: MEDIA_LABELS[ref.type] })),
  ];
  return (
    <section className="pf-gen-preview" aria-label="云端提交预览" data-od-id="pf-video-request-preview">
      <h4>云端提交预览</h4>
      <p>{model?.label ?? '未检测到 Colab 套餐'} · {model ? (model.upscale ? '云端超分后入库' : '此套餐未启用超分') : '超分未确认'} · {request.aspectRatio} · {request.durationSeconds}s</p>
      {parts.map((part) => (
        <div key={part.id} className="pf-gen-preview-version" title={part.versionIds.join('、')}>
          {part.label} · {part.prompt ? `使用中 ${part.versionIds.join('、')}` : '缺已采用的提示词'}
          {part.stale ? ' · 来源有更新，请核对采用的版本' : ''}
        </div>
      ))}
      {request.prompt && <pre data-od-id="pf-video-request-prompt">{request.prompt}</pre>}
      <h5>参考素材与首尾帧</h5>
      {media.length === 0 ? (
        <p>本次未绑定参考素材或首尾帧。</p>
      ) : (
        <ul className="pf-gen-preview-media" data-od-id="pf-video-request-media">
          {media.map((item) => (
            <li key={`${item.slot}:${item.assetId}`} title={item.assetVersionId}>
              {item.type === 'IMAGE' && item.assetVersionId && (
                <AssetMedia projectId={request.projectId}
                  asset={{ assetId: item.assetId, versionId: item.assetVersionId, mimeType: item.mimeType }}
                  label={item.label} />
              )}
              <span>{item.slot} · {item.label}</span>
            </li>
          ))}
        </ul>
      )}
      {windowedFrames > 362 && <small>滑窗无缝长镜 · {windowedFrames}帧</small>}
      {issues.length > 0 && <ul className="pf-gen-preview-issues" role="status">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
    </section>
  );
}
