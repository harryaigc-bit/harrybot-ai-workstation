import type { PromptConfiguration } from '@hairuibo/prompt-domain';

type CreativeProfile = PromptConfiguration['creativeProfile'];

export function directingTrackGuidance(profile: CreativeProfile): string | undefined {
  switch (profile) {
    case 'MOVIE':
      return '电影台（MOVIE）：以人物选择、内外冲突和不可逆代价组织场次。按剧情决定铺垫与节奏，允许用停顿、道具和余韵承载潜台词。维持已绑定的场景空间与叙事视角。';
    case 'SHORT_DRAMA':
      return '抖音短剧台（SHORT_DRAMA）：开场尽早让处境、冲突或关键信息进入画面，随后以可拍的行动和反应推动情绪起伏。按原剧本保留反转与集尾悬念。延续已经建立的位置、人物状态和事件，后续分段不重复开场钩子。竖屏时优先利用纵深安排多人物。';
  }
}

/** Apply pacing only to stages that plan or repair narrative and shots. */
export function withDirectingTrack<T extends {
  purpose: string;
  prompt: string;
  systemPrompt?: string;
  metadata?: Readonly<Record<string, unknown>>;
}>(request: T, profile: CreativeProfile): T {
  const guidance = directingTrackGuidance(profile);
  if (!guidance || request.metadata?.['stage'] === 'semantic_envelope' ||
      !['quick_generate', 'director_plan', 'precision_plan', 'story_analyze', 'storyboard_plan', 'emotion_direct', 'repair'].includes(request.purpose)) {
    return request;
  }
  return {
    ...request,
    systemPrompt: `${request.systemPrompt ?? ''}\n\nUse the confirmed work's pacing guidance for this stage. Respect existing facts, shot timing and the stage output schema.\n${guidance}`.trim(),
    prompt: `${guidance}\n\n${request.prompt}`,
  };
}
