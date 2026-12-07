export type PromptSegmentationMode = 'story_beat' | 'fixed_duration';

export type PromptInput =
  | { kind: 'NATURAL_LANGUAGE'; text: string }
  | {
      kind: 'SCRIPT';
      direction?: string;
      sceneHeadingBlockId?: string;
      portfolioUnit?: { id: string; kind: 'SCENE' | 'EPISODE' };
      /** Target a specific segment inside the chosen Portfolio scene/episode for single-segment regeneration. */
      portfolioSegmentId?: string;
      /** Target a contiguous range/subset of segments inside the chosen Portfolio scene/episode. */
      portfolioSegmentIds?: string[];
      /** Target a specific coverage Setup shot inside `portfolioSegmentId`. */
      portfolioShotId?: string;
    };

export interface PromptSegmentPlanItem {
  seconds: number;
  reason?: string;
  characters?: string[];
  scenes?: string[];
  props?: string[];
}

export interface PromptInputControls {
  targetDuration?: number;
  required?: string[];
  forbidden?: string[];
  /**
   * 智能分段: long content is split into segments by narrative rhythm, by the Director skill (the host gives it a
   * total duration that fits the content and asks it for Story-Beat-aligned boundaries). Off when omitted.
   */
  smartSegmentation?: boolean;
  /** Per-segment duration cap in seconds chosen from active model defaults or user settings (range 5..30). */
  maxSegmentSeconds?: number;
  /** Confirmed uneven narrative segment plan reused directly during prompt generation. */
  segmentPlan?: PromptSegmentPlanItem[];
  /** Automatic segmentation mode driven by settings (`story_beat` vs `fixed_duration`). */
  segmentationMode?: PromptSegmentationMode;
  /** When true on whole-scene generation, snapshot & overwrite existing Portfolio segments instead of reusing them. */
  overwriteExistingSegments?: boolean;
  /** When false in 专注模式, disables per-batch realtime / post-generation auto-import into Portfolio. Default on when omitted. */
  autoImportPortfolio?: boolean;
  /** When true on whole-scene generation, keep segments that already have prompts and generate only remaining empty segments from the breakpoint. */
  resumeFromBreakpoint?: boolean;
}
