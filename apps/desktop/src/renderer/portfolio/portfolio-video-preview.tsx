import type { ColabStateView, ColabVideoPresetId, ComfyVideoGenerateRequest, ComfyVideoReferenceAsset } from '@hairuibo/ipc-contracts';
import { portfolioSegmentAssetIds, type PortfolioPromptBindingView } from '@hairuibo/portfolio-domain';
import { AssetMedia } from '../characters/AssetMedia';
import { PLATFORMS } from '../prompt-workspace/prompt-model';
import type { SceneSegmentFramesMap, SegmentFrameRef } from './portfolio-segment-frames';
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

type PreviewInput = Pick<PortfolioVideoTaskDraftInput, 'segmentIds' | 'label' | 'durationSeconds' | 'note'>;
type PreviewMedia = ComfyVideoReferenceAsset & { readonly type: VideoMediaType; readonly mimeType: string | null };

export function buildVideoPreview(
  state: PortfolioUiState,
  input: PreviewInput,
  frames: SceneSegmentFramesMap,
  aspectRatio: VideoAspectRatio,
  preset: VideoPreset,
  options?: { readonly includeCharacterVoiceSeeds?: boolean },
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
  const first = resolveFrame(frames[input.segmentIds[0] ?? '']?.first, '首帧');
  const last = resolveFrame(frames[input.segmentIds.at(-1) ?? '']?.last, '尾帧');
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
  if (preset === 'wan22_5b_hd') {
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
  if (input.durationSeconds > maxSeconds)
    issues.push(`当前单条视频最多 ${maxSeconds} 秒，请缩短所选范围。`);
  const referenceAssets = referenceList.map(({ assetId, assetVersionId, label }) => ({
    assetId, label, ...(assetVersionId ? { assetVersionId } : {}),
  }));
  const request: ComfyVideoGenerateRequest = {
    projectId: state.project?.projectId ?? '',
    label: input.label || '视频任务',
    prompt,
    durationSeconds: Math.max(2, input.durationSeconds || 3),
    aspectRatio,
    ...(first ? { firstFrameAssetId: first.assetId } : {}),
    ...(first?.assetVersionId ? { firstFrameAssetVersionId: first.assetVersionId } : {}),
    ...(last ? { lastFrameAssetId: last.assetId } : {}),
    ...(last?.assetVersionId ? { lastFrameAssetVersionId: last.assetVersionId } : {}),
    ...(referenceAssets.length ? { referenceAssets } : {}),
  };
  return { request, preset, parts, referenceList, first, last, issues: [...new Set(issues)] };
}

export type VideoPreview = ReturnType<typeof buildVideoPreview>;

export function VideoRequestPreview({ preview }: { readonly preview: VideoPreview }) {
  const { request, preset, parts, referenceList, first, last, issues } = preview;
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
      {media.length === 0 ? <p>本次未绑定参考素材或首尾帧。</p> : (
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
      {issues.length > 0 && <ul className="pf-gen-preview-issues" role="status">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
    </section>
  );
}
