import type { PromptModelAdapter } from '@prompt-skills/h3-prompt-director';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import {
  recommendedMaxSegmentSecondsForModelMode,
  type PromptConfiguration,
  type PromptSceneDpLockSummary,
} from '@hairuibo/prompt-domain';
import { withDirectingTrack } from './dual-track-guidance';
import type { SegmentationEntityCatalog } from './smart-segmentation';
export type CoverageSetupRole =
  | 'MASTER'
  | 'OTS'
  | 'CU'
  | 'MCU'
  | 'WIDE'
  | 'INSERT'
  | 'REACTION'
  | 'CUSTOM';
export type CoverageAxisSide = 'LEFT' | 'RIGHT' | 'NEUTRAL';
const VALID_ROLES: ReadonlySet<CoverageSetupRole> = new Set([
  'MASTER',
  'OTS',
  'CU',
  'MCU',
  'WIDE',
  'INSERT',
  'REACTION',
  'CUSTOM',
]);
const VALID_AXES: ReadonlySet<CoverageAxisSide> = new Set(['LEFT', 'RIGHT', 'NEUTRAL']);
const MAX_TOTAL_SECONDS = 1800;
const MAX_BEATS = 120;
const MAX_REQUEST_CHARS = 30_000;
export interface CoveragePlanSetup {
  readonly label: string;
  readonly coverageRole: CoverageSetupRole;
  readonly cameraSlot?: string;
  readonly blockingCameraSetupId?: string;
  readonly lensMm?: number;
  readonly axisSide?: CoverageAxisSide;
  readonly targetCharacterNames?: readonly string[];
  readonly coverageStartOffsetSec: number;
  readonly coverageDurationSec: number;
  readonly notes?: string;
}
export interface CoveragePlanBeat {
  readonly sourceBeatId?: string;
  readonly durationSeconds: number;
  readonly reason: string;
  readonly characters?: readonly string[];
  readonly scenes?: readonly string[];
  readonly props?: readonly string[];
  readonly setups: readonly CoveragePlanSetup[];
}
export interface CoverageSheetPlan {
  readonly totalSeconds: number;
  readonly maxSetupSeconds: number;
  readonly beats: readonly CoveragePlanBeat[];
}
export interface BlockingCameraHint {
  readonly id: string;
  readonly cameraSlot: string;
  readonly shotSize: string | null;
  readonly lensRef: string | null;
}
export interface PlanCoverageInput {
  readonly creationText: string;
  readonly targetModel: string;
  readonly generationMode: PromptConfiguration['generationMode'];
  readonly creativeProfile?: PromptConfiguration['creativeProfile'];
  readonly maxSegmentSeconds?: number;
  readonly explicitSeconds?: number;
  readonly dpLock?: PromptSceneDpLockSummary;
  readonly blockingCameraSetups?: readonly BlockingCameraHint[];
  readonly entityCatalog?: SegmentationEntityCatalog;
  readonly signal?: globalThis.AbortSignal;
}
const SYSTEM =
  'You are the film coverage & cinematography planner for an AI director studio. Reply with JSON only.';
function resolveEffectiveSetupMaxSeconds(input: PlanCoverageInput): number {
  const modelCap = recommendedMaxSegmentSecondsForModelMode(
    input.targetModel,
    input.generationMode,
  );
  if (typeof input.maxSegmentSeconds === 'number' && Number.isFinite(input.maxSegmentSeconds)) {
    const clampedReq = Math.min(30, Math.max(4, Number(input.maxSegmentSeconds.toFixed(1))));
    return Math.min(clampedReq, modelCap);
  }
  return modelCap;
}
function normalizeStringList(raw: unknown, maxItems: number): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 80);
    if (!trimmed || out.includes(trimmed)) continue;
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}
function buildCoveragePrompt(
  input: PlanCoverageInput,
  effectiveMaxSeconds: number,
  problem: string | null,
): string {
  const body =
    input.creationText.length > MAX_REQUEST_CHARS
      ? input.creationText.slice(0, MAX_REQUEST_CHARS)
      : input.creationText;
  const lines: string[] = [
    'Plan a multi-camera Coverage Sheet (Beat -> Setups[]) for this MOVIE scene.',
    `Scene source:\n${body}`,
    '',
    'Hard Rules:',
    `1. Split the scene into dramatic Beats ("beats"). Each Beat has "durationSeconds" (4..${effectiveMaxSeconds}s, MUST NOT exceed ${effectiveMaxSeconds}s so the MASTER camera covers 100% of the Beat). If a dialogue block exceeds ${effectiveMaxSeconds}s, split it into consecutive Beats.`,
    `2. Each Beat has 2 to 4 overlapping camera Setups ("setups"). Every Setup's "coverageDurationSec" MUST be > 0 and <= ${effectiveMaxSeconds} seconds (hard cap for model ${input.targetModel} / ${input.generationMode}).`,
    '3. Each Beat MUST include at least one "MASTER" or "WIDE" Setup (e.g. CAM_A, 28-35mm) starting at coverageStartOffsetSec=0 with coverageDurationSec EQUAL to beat.durationSeconds (100% full Beat coverage as editing spine and continuous sync audio).',
    '4. Add 1 to 3 sub-setups per Beat (e.g. CAM_B/CAM_C/CAM_D with coverageRole OTS / MCU / CU / REACTION / INSERT) covering key dialogue exchanges, reaction beats, or prop details at [coverageStartOffsetSec, coverageDurationSec] (coverageStartOffsetSec >= 0 and coverageStartOffsetSec + coverageDurationSec <= beat.durationSeconds), with lensMm and targetCharacterNames so total raw footage SUM(setup.coverageDurationSec) is roughly 2.2x to 3.8x of totalSeconds.',
    '5. Respect 180-degree axis continuity: "axisSide" represents WHICH SIDE OF THE 180-DEGREE LINE THE CAMERA IS PLACED ON (NOT which direction a character faces). For shot/reverse-shot (正反打 / OTS / CU / REACTION) setups inside the SAME Beat, all cameras stay on the SAME side of the line and MUST share the same axisSide (all "LEFT" or all "RIGHT", or "NEUTRAL" for neutral/insert angles). NEVER mix "LEFT" and "RIGHT" within the same Beat.',
    '6. Optional "lensMm" must be an integer/number between 12 and 300.',
  ];
  if (input.explicitSeconds !== undefined) {
    lines.push(`7. totalSeconds MUST be ${input.explicitSeconds}s and beat durations must sum to ${input.explicitSeconds}s.`);
  }
  if (input.dpLock?.enabled) {
    lines.push(
      `Scene DP Lock: aspectRatio=${input.dpLock.aspectRatio}, defaultFocalMm=${input.dpLock.defaultFocalMm ?? 'unspecified'}, axisRule="${input.dpLock.axisRuleNote ?? 'maintain 180-degree line'}".`,
    );
  }
  if (input.blockingCameraSetups?.length) {
    const cameras = input.blockingCameraSetups
      .slice(0, 12)
      .map(
        (c) =>
          `${c.id}: slot=${c.cameraSlot}, size=${c.shotSize ?? 'any'}, lens=${c.lensRef ?? 'any'}`,
      )
      .join(' | ');
    lines.push(`Existing Blocking Camera Setups (reuse matching id/cameraSlot where fitting): ${cameras}`);
  }
  if (input.entityCatalog?.characters?.length) {
    lines.push(`Candidate characters: ${input.entityCatalog.characters.slice(0, 30).join(', ')}`);
  }
  lines.push(
    '',
    'Return ONLY JSON matching:',
    '{"totalSeconds": 16, "beats": [{"durationSeconds": 8, "reason": "...", "characters": ["..."], "setups": [{"label": "Master 全景", "coverageRole": "MASTER", "cameraSlot": "CAM_A", "lensMm": 35, "axisSide": "LEFT", "coverageStartOffsetSec": 0, "coverageDurationSec": 8}]}]}',
  );
  if (problem) {
    lines.push('', `Your previous reply failed validation: ${problem}. Fix every issue and reply with JSON only.`);
  }
  return lines.join('\n');
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function validateCoverageReply(
  value: unknown,
  effectiveMaxSeconds: number,
  explicitSeconds: number | undefined,
): CoverageSheetPlan | string {
  if (!isRecord(value)) return 'Reply is not a JSON object.';
  const total = value['totalSeconds'];
  const rawBeats = value['beats'];
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0 || total > MAX_TOTAL_SECONDS) {
    return 'totalSeconds must be a positive number within 1..1800.';
  }
  if (explicitSeconds !== undefined && Math.abs(total - explicitSeconds) > 0.01) {
    return `totalSeconds must be exactly ${explicitSeconds}.`;
  }
  if (!Array.isArray(rawBeats) || rawBeats.length === 0 || rawBeats.length > MAX_BEATS) {
    return `beats must be an array of 1..${MAX_BEATS} items.`;
  }
  const beats: CoveragePlanBeat[] = [];
  for (const [beatIdx, item] of rawBeats.entries()) {
    if (!isRecord(item)) return `beat ${beatIdx + 1} must be an object.`;
    const duration = item['durationSeconds'];
    if (
      typeof duration !== 'number' ||
      !Number.isFinite(duration) ||
      duration < 4 ||
      duration > effectiveMaxSeconds + 1e-6
    ) {
      return `beat ${beatIdx + 1}: durationSeconds must be between 4 and ${effectiveMaxSeconds}.`;
    }
    const rawSetups = item['setups'];
    if (!Array.isArray(rawSetups) || rawSetups.length < 2 || rawSetups.length > 4) {
      return `beat ${beatIdx + 1}: must contain 2 to 4 setups.`;
    }
    const setups: CoveragePlanSetup[] = [];
    const seenAxes = new Set<'LEFT' | 'RIGHT'>();
    let hasMasterCoverage = false;
    for (const [setupIdx, rawSetup] of rawSetups.entries()) {
      if (!isRecord(rawSetup)) return `beat ${beatIdx + 1} setup ${setupIdx + 1} must be an object.`;
      const label = typeof rawSetup['label'] === 'string' ? rawSetup['label'].trim() : '';
      const role = rawSetup['coverageRole'] as CoverageSetupRole;
      const offset = rawSetup['coverageStartOffsetSec'];
      const dur = rawSetup['coverageDurationSec'];
      if (!label) return `beat ${beatIdx + 1} setup ${setupIdx + 1}: label is required.`;
      if (!VALID_ROLES.has(role)) {
        return `beat ${beatIdx + 1} setup ${setupIdx + 1}: invalid coverageRole.`;
      }
      if (typeof offset !== 'number' || !Number.isFinite(offset) || offset < 0) {
        return `beat ${beatIdx + 1} setup ${setupIdx + 1}: invalid coverageStartOffsetSec.`;
      }
      if (typeof dur !== 'number' || !Number.isFinite(dur) || dur <= 0) {
        return `beat ${beatIdx + 1} setup ${setupIdx + 1}: invalid coverageDurationSec.`;
      }
      if (dur > effectiveMaxSeconds + 1e-6) {
        return `beat ${beatIdx + 1} setup ${setupIdx + 1}: coverageDurationSec ${dur}s exceeds model limit ${effectiveMaxSeconds}s.`;
      }
      if (offset + dur > duration + 1e-6) {
        return `beat ${beatIdx + 1} setup ${setupIdx + 1}: offset+duration exceeds beat duration ${duration}s.`;
      }
      const lensMm = rawSetup['lensMm'];
      if (lensMm !== undefined) {
        if (typeof lensMm !== 'number' || !Number.isFinite(lensMm) || lensMm < 12 || lensMm > 300) {
          return `beat ${beatIdx + 1} setup ${setupIdx + 1}: lensMm must be between 12 and 300.`;
        }
      }
      const axisSide = rawSetup['axisSide'] as CoverageAxisSide | undefined;
      if (axisSide !== undefined) {
        if (!VALID_AXES.has(axisSide)) {
          return `beat ${beatIdx + 1} setup ${setupIdx + 1}: invalid axisSide.`;
        }
        if (axisSide === 'LEFT' || axisSide === 'RIGHT') {
          seenAxes.add(axisSide);
        }
      }
      if (
        (role === 'MASTER' || role === 'WIDE') &&
        offset <= 0.01 &&
        Math.abs(dur - duration) <= 0.1
      ) {
        hasMasterCoverage = true;
      }
      const targetCharacterNames = normalizeStringList(rawSetup['targetCharacterNames'], 6);
      setups.push({
        label: label.slice(0, 120),
        coverageRole: role,
        ...(typeof rawSetup['cameraSlot'] === 'string' && rawSetup['cameraSlot'].trim()
          ? { cameraSlot: rawSetup['cameraSlot'].trim().slice(0, 64) }
          : {}),
        ...(typeof rawSetup['blockingCameraSetupId'] === 'string' &&
        rawSetup['blockingCameraSetupId'].trim()
          ? { blockingCameraSetupId: rawSetup['blockingCameraSetupId'].trim() }
          : {}),
        ...(lensMm !== undefined ? { lensMm } : {}),
        ...(axisSide !== undefined ? { axisSide } : {}),
        ...(targetCharacterNames ? { targetCharacterNames } : {}),
        coverageStartOffsetSec: Number(offset.toFixed(3)),
        coverageDurationSec: Number(dur.toFixed(3)),
        ...(typeof rawSetup['notes'] === 'string' && rawSetup['notes'].trim()
          ? { notes: rawSetup['notes'].trim().slice(0, 500) }
          : {}),
      });
    }
    if (!hasMasterCoverage) {
      return `beat ${beatIdx + 1}: missing full-beat MASTER or WIDE setup starting at 0s.`;
    }
    if (seenAxes.has('LEFT') && seenAxes.has('RIGHT')) {
      return `beat ${beatIdx + 1}: setups violate 180-degree axis rule by mixing LEFT and RIGHT.`;
    }
    const chars = normalizeStringList(item['characters'], 6);
    const scenes = normalizeStringList(item['scenes'], 2);
    const props = normalizeStringList(item['props'], 4);
    beats.push({
      ...(typeof item['sourceBeatId'] === 'string' && item['sourceBeatId'].trim()
        ? { sourceBeatId: item['sourceBeatId'].trim() }
        : {}),
      durationSeconds: Number(duration.toFixed(3)),
      reason: typeof item['reason'] === 'string' ? item['reason'].trim().slice(0, 300) : '',
      ...(chars ? { characters: chars } : {}),
      ...(scenes ? { scenes: scenes } : {}),
      ...(props ? { props: props } : {}),
      setups,
    });
  }
  const sum = beats.reduce((acc, b) => acc + b.durationSeconds, 0);
  if (Math.abs(sum - total) > 0.5) {
    return `beat durations sum to ${sum}, expected ${total}.`;
  }
  const rawTotal = beats.reduce(
    (acc, b) => acc + b.setups.reduce((sAcc, st) => sAcc + st.coverageDurationSec, 0),
    0,
  );
  const ratio = sum > 0 ? rawTotal / sum : 0;
  if (ratio < 1.8 - 1e-6 || ratio > 4.2 + 1e-6) {
    return `total raw coverage duration ratio is ${ratio.toFixed(2)}x, expected between 2.0x and 4.0x (adjust sub-setup durations).`;
  }
  return {
    totalSeconds: Number(total.toFixed(3)),
    maxSetupSeconds: effectiveMaxSeconds,
    beats,
  };
}
export async function planCoverageSheet(
  adapter: PromptModelAdapter,
  input: PlanCoverageInput,
): Promise<CoverageSheetPlan> {
  const { parseModelJson } = await import('@prompt-skills/h3-prompt-director');
  const effectiveMaxSeconds = resolveEffectiveSetupMaxSeconds(input);
  let problem: string | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (input.signal?.aborted) {
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
        'Coverage planning was cancelled.',
      );
    }
    const response = await adapter.generate(
      withDirectingTrack(
        {
          purpose: 'director_plan',
          systemPrompt: SYSTEM,
          prompt: buildCoveragePrompt(input, effectiveMaxSeconds, problem),
          responseFormat: 'json',
          metadata: { stage: 'coverage_planning' },
        },
        input.creativeProfile ?? 'MOVIE',
      ),
    );
    let answer: CoverageSheetPlan | string;
    try {
      answer = validateCoverageReply(
        parseModelJson(response),
        effectiveMaxSeconds,
        input.explicitSeconds,
      );
    } catch {
      answer = 'Reply was not valid JSON.';
    }
    if (typeof answer !== 'string') return answer;
    problem = answer;
  }
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
    `多机位拆表未通过规则校验（${problem ?? ''}）。请重试或调整参数。`,
  );
}
