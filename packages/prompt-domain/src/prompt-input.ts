export type PromptSegmentationMode = 'story_beat' | 'fixed_duration';
export type PromptInput =
  | { kind: 'NATURAL_LANGUAGE'; text: string }
  | {
      kind: 'SCRIPT';
      direction?: string;
      sceneHeadingBlockId?: string;
      portfolioUnit?: { id: string; kind: 'SCENE' | 'EPISODE' };
      portfolioSegmentId?: string;
      portfolioSegmentIds?: string[];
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
  smartSegmentation?: boolean;
  maxSegmentSeconds?: number;
  segmentPlan?: PromptSegmentPlanItem[];
  segmentationMode?: PromptSegmentationMode;
  overwriteExistingSegments?: boolean;
  autoImportPortfolio?: boolean;
  resumeFromBreakpoint?: boolean;
}
