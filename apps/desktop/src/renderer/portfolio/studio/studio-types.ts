import type { SceneDpLockAspectRatio, SceneDpLockDofStyle } from '@hairuibo/ipc-contracts';
import {
  SEGMENT_MAX_CAP_PRESETS,
} from '../../settings/settings-preferences';
export interface CleanSceneHeaderProps {
  readonly sceneIndex: number;
  readonly totalScenes: number;
  readonly sceneTitle: string;
  readonly sceneFacts?: string;
  readonly previousSceneId?: string | null;
  readonly saveStatusText?: string;
  readonly unitLabel?: string;
  readonly onStepScene?: (offset: number) => void;
  readonly onOpenWriting?: () => void;
}
export interface UnifiedShotTake {
  readonly id: string;
  readonly takeId?: string;
  readonly shotId?: string | null;
  readonly scope?: string;
  readonly assetId: string;
  readonly assetVersionId?: string | null;
  readonly label: string;
  readonly isCircleTake: boolean;
  readonly durationMs: number | null;
}
export interface SceneCoverageSummaryStats {
  readonly beatCount: number;
  readonly setupCount: number;
  readonly readySetupPrompts: number;
  readonly filmedSetups: number;
  readonly editSec: number;
  readonly rawSec: number;
  readonly ratio: number;
}
export interface ScenePipelineStats {
  readonly totalShots: number;
  readonly promptReadyShots: number;
  readonly videoReadyShots: number;
  readonly hasFinalCut: boolean;
  readonly voiceReadyShots?: number;
  readonly coverageSummary?: SceneCoverageSummaryStats;
}
export interface SceneScriptStats {
  readonly charCount: number | null;
  readonly performableCharCount: number | null;
  readonly castCount: number;
  readonly estimatedDurationSeconds: number | null;
  readonly performableEstimatedSeconds: number | null;
}
export type TargetDurationMode = 'auto' | 'fixed';
export type ShotMaxCapChoice = '5' | '10' | '15' | '30';
export const SHOT_MAX_CAP_OPTIONS: readonly ShotMaxCapChoice[] = SEGMENT_MAX_CAP_PRESETS.map(
  (sec) => String(sec) as ShotMaxCapChoice,
);
export const SHOT_MAX_CAP_STORAGE_KEY = 'hairuibo.cleanStudio.maxShotSeconds';
export function loadSavedShotMaxCapChoice(): ShotMaxCapChoice {
  try {
    const raw = globalThis.localStorage.getItem(SHOT_MAX_CAP_STORAGE_KEY);
    if (raw === '5' || raw === '10' || raw === '15' || raw === '30') {
      return raw;
    }
  } catch {
    /* localStorage may be unavailable */
  }
  return '15';
}
export function saveShotMaxCapChoice(choice: ShotMaxCapChoice): void {
  try {
    globalThis.localStorage.setItem(SHOT_MAX_CAP_STORAGE_KEY, choice);
  } catch {
    /* localStorage may be unavailable */
  }
}
export interface ShotDurationRangePreset {
  readonly id: string;
  readonly label: string;
  readonly minSec: number;
  readonly maxSec: number;
}
export const SHOT_DURATION_RANGES: readonly ShotDurationRangePreset[] = [
  { id: '3-5', label: '3–5s', minSec: 3, maxSec: 5 },
  { id: '4-8', label: '4–8s', minSec: 4, maxSec: 8 },
  { id: '5-10', label: '5–10s', minSec: 5, maxSec: 10 },
  { id: '5-15', label: '5–15s', minSec: 5, maxSec: 15 },
];
export interface MoodQuickPreset {
  readonly id: string;
  readonly label: string;
  readonly keyLightDirection: string;
  readonly contrastRatio: string;
  readonly colorTempKelvin: number;
  readonly lutPresetId: string;
  readonly defaultFocalMm: number;
  readonly dofStyle: SceneDpLockDofStyle;
}
export const MOOD_QUICK_PRESETS: readonly MoodQuickPreset[] = [
  {
    id: 'noir-realism',
    label: '冷峻写实 4800K',
    keyLightDirection: '侧逆冷光 45°',
    contrastRatio: '1:4',
    colorTempKelvin: 4800,
    lutPresetId: 'teal-orange-noir',
    defaultFocalMm: 35,
    dofStyle: 'SHALLOW',
  },
  {
    id: 'warm-film',
    label: '温暖胶片 3600K',
    keyLightDirection: '窗户柔顺光',
    contrastRatio: '1:2',
    colorTempKelvin: 3600,
    lutPresetId: 'kodak-2383-warm',
    defaultFocalMm: 50,
    dofStyle: 'SHALLOW',
  },
  {
    id: 'cyber-suspense',
    label: '赛博悬疑 5600K',
    keyLightDirection: '霓虹双色轮廓光',
    contrastRatio: '1:8',
    colorTempKelvin: 5600,
    lutPresetId: 'cyber-cyan-magenta',
    defaultFocalMm: 28,
    dofStyle: 'MEDIUM',
  },
  {
    id: 'mono-arthouse',
    label: '黑白高反差',
    keyLightDirection: '硬质顶侧光',
    contrastRatio: '1:8',
    colorTempKelvin: 5500,
    lutPresetId: 'monochrome-silver',
    defaultFocalMm: 50,
    dofStyle: 'DEEP',
  },
];
export const ASPECT_RATIO_OPTIONS: readonly SceneDpLockAspectRatio[] = [
  '21:9',
  '2.39:1',
  '16:9',
  '1.85:1',
  '9:16',
];
export const FOCAL_OPTIONS: readonly number[] = [24, 35, 50, 85];
export const MODEL_PRESET_LABELS: Readonly<Record<string, string>> = {
  minimax_h3_reference_hd: 'MiniMax H3 多参考',
  minimax_h3_quality_hd: 'MiniMax H3 高画质',
  minimax_h3_balanced_hd: 'MiniMax H3 均衡',
  minimax_h3_turbo: 'MiniMax H3 极速',
  wan22_5b_hd: 'Wan 2.2 5B',
  minimax_h3_standard: 'MiniMax H3 标准',
  minimax_h3_compact: 'MiniMax H3 轻量',
};
export function formatTimecodeSeconds(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}
