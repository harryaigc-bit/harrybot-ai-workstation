/**
 * 智能分段 — the API-called model decides the segmentation; the app uses it as it is.
 *
 * Nothing is estimated or split by the app. With the switch ON, one model call ("segmentation") reads the creation
 * request and returns (1) the TOTAL duration — a duration the request itself states ("1分钟") is the total and is
 * honored exactly — and (2) the segments, each boundary at the natural end of a Story Beat, each at most 15 s. That
 * plan is then used as it is:
 *   - its total becomes the plan's `targetDuration` (the Core plans `targetDuration ?? 10`, so a duration must exist
 *     before planning; here it is the model's, or the user's own target when set — which always wins), and
 *   - it is handed to the planning stages that own segment boundaries (the Core lets Quick / Director / Professional
 *     propose Story-Beat-aligned boundaries; the Core's rule engine still owns millisecond normalisation) as the
 *     segmentation to follow, with the instruction to develop the content to fill the duration.
 * The 15-second rule is a constraint given to the model; the app only checks that the answer obeys it and asks
 * once more if it does not. The Core's validation and duration rules are untouched.
 */
import type { PromptModelAdapter } from '@prompt-skills/h3-prompt-director';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import {
  recommendedMaxSegmentSecondsForModelMode,
  type PromptConfiguration,
} from '@hairuibo/prompt-domain';
import { withDirectingTrack } from './dual-track-guidance';

/** The default clip limit when a model or host does not specify one: checked on the model's answer. */
export const SMART_SEGMENT_MAX_SECONDS = 15;
/** Safety ceilings against a runaway answer (30 minutes / 180 segments); not an estimate of anything. */
const MAX_TOTAL_SECONDS = 1800;
const MAX_SEGMENTS = 180;
/** Sent to the model as the request; a script far longer than this is cut (noted to the model). */
const MAX_REQUEST_CHARS = 30_000;

export function normalizeMaxSegmentSeconds(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return SMART_SEGMENT_MAX_SECONDS;
  return Math.min(30, Math.max(5, Math.round(raw)));
}

export function resolveModelModeMaxSegmentSeconds(
  targetModel: string | undefined,
  generationMode: PromptConfiguration['generationMode'] | undefined,
  requestedMax?: number,
): number {
  const modelModeCap = recommendedMaxSegmentSecondsForModelMode(
    targetModel ?? 'minimax_h3',
    generationMode ?? 't2v',
  );
  const requested = normalizeMaxSegmentSeconds(requestedMax);
  return Math.min(requested, modelModeCap);
}

function normalizeMinSegmentSeconds(
  raw: number | undefined,
  maxSegmentSeconds: number,
): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return undefined;
  return Math.min(maxSegmentSeconds, Math.max(1, Number(raw.toFixed(3))));
}

export interface SegmentationEntityCatalog {
  readonly characters?: readonly string[];
  readonly scenes?: readonly string[];
  readonly props?: readonly string[];
}

export interface SegmentationPlan {
  readonly totalSeconds: number;
  /** The request itself stated the duration (and the model honored it). */
  readonly requestedByUser: boolean;
  readonly segments: readonly {
    readonly seconds: number;
    readonly reason: string;
    readonly characters?: readonly string[];
    readonly scenes?: readonly string[];
    readonly props?: readonly string[];
  }[];
}

export interface SmartSegmentation {
  readonly plan: SegmentationPlan;
  /** Where the total came from: the user's own target (always wins), or the model's decision. */
  readonly basis: 'user_target' | 'model';
  readonly maxSegmentSeconds: number;
  /** The planning skill (quick / director / professional / precision). */
  readonly skill: string;
}

const SYSTEM = 'You are the segmentation planner of a video prompt director. Reply with JSON only.';

function normalizeEntityList(raw: unknown, maxItems: number): string[] | undefined {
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

function request(
  creationText: string,
  explicitSeconds: number | undefined,
  problem: string | null,
  maxSegmentSeconds: number,
  minSegmentSeconds: number | undefined,
  entityCatalog?: SegmentationEntityCatalog,
): string {
  const cut = creationText.length > MAX_REQUEST_CHARS;
  const minClause =
    minSegmentSeconds !== undefined
      ? ` (prefer natural variable durations of ${minSegmentSeconds}-${maxSegmentSeconds} seconds matching Story Beat complexity; avoid uniform equal slices)`
      : '';
  const catalogLines: string[] = [];
  const chars = entityCatalog?.characters?.filter((s) => s.trim().length > 0).slice(0, 40) ?? [];
  const scenes = entityCatalog?.scenes?.filter((s) => s.trim().length > 0).slice(0, 40) ?? [];
  const props = entityCatalog?.props?.filter((s) => s.trim().length > 0).slice(0, 50) ?? [];
  if (chars.length > 0) catalogLines.push(`- Candidate characters: ${chars.join(', ')}`);
  if (scenes.length > 0) catalogLines.push(`- Candidate scenes: ${scenes.join(', ')}`);
  if (props.length > 0) catalogLines.push(`- Candidate props: ${props.join(', ')}`);

  return [
    'Plan the duration and the segmentation of ONE video for this creation request.',
    `Creation request (JSON; the user's own words are in userCreationText / authoredScript / userDirection)${cut ? ' — cut for length' : ''}:`,
    cut ? creationText.slice(0, MAX_REQUEST_CHARS) : creationText,
    ...(catalogLines.length > 0
      ? ['', 'Project Entity Catalog (use exact names from this catalog whenever applicable):', ...catalogLines]
      : []),
    '',
    'Decide:',
    '1. totalSeconds — the total duration of the video.',
    '   - If the request itself states a duration (for example "1分钟", "一分钟", "90秒", "2 minutes"), that is the total and MUST be honored exactly (1分钟 = 60 seconds).',
    ...(explicitSeconds !== undefined
      ? [
          `   - The user has also fixed the total at ${explicitSeconds} seconds: totalSeconds MUST be exactly ${explicitSeconds}.`,
        ]
      : []),
    '   - Otherwise choose the total that the amount of story needs.',
    `2. segments — split the total into segments by NARRATIVE RHYTHM: every boundary is the natural end of a Story Beat (a change of place or time, a turn, a completed action, an emotional beat landing), never an equal time slice. Each segment is at most ${maxSegmentSeconds} seconds${minClause}; the segment seconds add up to totalSeconds exactly; "reason" names the narrative boundary in one short sentence, in the language of the request.`,
    '3. When the total is longer than the request itself covers, plan how the story DEVELOPS to fill it (new actions, progression, new beats); never stretch one moment.',
    '4. For EACH segment (remembering each clip is short, <= 30s), identify ONLY the core entities actually visible on screen in THAT segment: "characters" (0-6 actually appearing in frame), "scenes" (1 primary setting where this segment takes place, max 2 only if a scene cut occurs), "props" (0-2 key props actively used/focused in frame; omit background clutter). Omit entities not shown in that segment.',
    'Return ONLY this JSON: {"totalSeconds": 60, "requestedByUser": true, "segments": [{"seconds": 12, "reason": "...", "characters": ["..."], "scenes": ["..."], "props": ["..."]}]}',
    ...(problem
      ? ['', `Your previous answer was refused: ${problem} Answer again, obeying every rule.`]
      : []),
  ].join('\n');
}

/** Deterministically absorbs small rounding/sum drift across eligible segments within [feasibleMin, maxSegmentSeconds]. */
function distributeExplicitDurationDrift<T extends { readonly seconds: number }>(
  planned: readonly T[],
  explicitSeconds: number,
  maxSegmentSeconds: number,
  feasibleMin: number | undefined,
): T[] {
  const minMs = Math.round((feasibleMin ?? 0.5) * 1000);
  const maxMs = Math.round(maxSegmentSeconds * 1000);
  const targetMs = Math.round(explicitSeconds * 1000);
  const items = planned.map((seg) => ({ ...seg, ms: Math.round(seg.seconds * 1000) }));
  let remaining = targetMs - items.reduce((acc, item) => acc + item.ms, 0);
  let madeProgress = true;
  while (remaining !== 0 && madeProgress) {
    madeProgress = false;
    for (let i = items.length - 1; i >= 0 && remaining !== 0; i -= 1) {
      const seg = items[i]!;
      if (remaining > 0) {
        const room = maxMs - seg.ms;
        if (room <= 0) continue;
        const delta = Math.min(remaining, 1000, room);
        seg.ms += delta;
        remaining -= delta;
        madeProgress = true;
      } else {
        const room = seg.ms - minMs;
        if (room <= 0) continue;
        const delta = Math.min(-remaining, 1000, room);
        seg.ms -= delta;
        remaining += delta;
        madeProgress = true;
      }
    }
  }
  return items.map(({ ms, ...seg }) => ({
    ...(seg as unknown as T),
    seconds: Number((ms / 1000).toFixed(3)),
  }));
}

/** The refusal reason of an answer that breaks a rule, or the plan. */
function check(
  value: unknown,
  explicitSeconds: number | undefined,
  maxSegmentSeconds: number,
  minSegmentSeconds: number | undefined,
): SegmentationPlan | string {
  const record = (item: unknown): item is Record<string, unknown> =>
    item !== null && typeof item === 'object' && !Array.isArray(item);
  if (!record(value)) return 'It is not a JSON object.';
  const total = value['totalSeconds'];
  const segments = value['segments'];
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0)
    return 'totalSeconds must be a positive number.';
  if (total > MAX_TOTAL_SECONDS) return `totalSeconds may not exceed ${MAX_TOTAL_SECONDS}.`;
  if (explicitSeconds !== undefined && Math.abs(total - explicitSeconds) > 0.001)
    return `totalSeconds must be exactly ${explicitSeconds} (the user fixed it).`;
  if (!Array.isArray(segments) || segments.length === 0 || segments.length > MAX_SEGMENTS)
    return `segments must be a list of 1 to ${MAX_SEGMENTS} items.`;
  const minCount = Math.max(1, Math.ceil(total / maxSegmentSeconds));
  const feasibleMin =
    minSegmentSeconds !== undefined
      ? Math.min(minSegmentSeconds, Math.max(1, Math.floor(total / minCount)))
      : undefined;
  const planned: {
    seconds: number;
    reason: string;
    characters?: readonly string[];
    scenes?: readonly string[];
    props?: readonly string[];
  }[] = [];
  for (const [index, item] of segments.entries()) {
    const seconds = record(item) ? item['seconds'] : undefined;
    const reason = record(item) ? item['reason'] : undefined;
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0)
      return `segment ${index + 1}: seconds must be a positive number.`;
    if (seconds > maxSegmentSeconds)
      return `segment ${index + 1} is ${seconds} seconds; every segment must be at most ${maxSegmentSeconds}.`;
    if (feasibleMin !== undefined && seconds < feasibleMin)
      return `segment ${index + 1} is ${seconds} seconds; every segment must be at least ${feasibleMin}.`;
    const chars = record(item) ? normalizeEntityList(item['characters'], 6) : undefined;
    const scenes = record(item) ? normalizeEntityList(item['scenes'], 2) : undefined;
    const props = record(item) ? normalizeEntityList(item['props'], 4) : undefined;
    planned.push({
      seconds,
      reason: typeof reason === 'string' ? reason.trim().slice(0, 300) : '',
      ...(chars !== undefined ? { characters: chars } : {}),
      ...(scenes !== undefined ? { scenes } : {}),
      ...(props !== undefined ? { props } : {}),
    });
  }
  const sum = planned.reduce((all, item) => all + item.seconds, 0);
  const maxDrift =
    explicitSeconds !== undefined
      ? Math.max(1, Math.min(15, Math.round(explicitSeconds * 0.05)))
      : 1;
  if (Math.abs(sum - total) > maxDrift)
    return `the segment seconds add up to ${sum}, not totalSeconds (${total}).`;
  let finalSegments = planned;
  if (explicitSeconds !== undefined && Math.abs(sum - explicitSeconds) > 0.001) {
    finalSegments = distributeExplicitDurationDrift(
      planned,
      explicitSeconds,
      maxSegmentSeconds,
      feasibleMin,
    );
    const adjustedSum = finalSegments.reduce((all, item) => all + item.seconds, 0);
    if (Math.abs(adjustedSum - explicitSeconds) > 0.001) {
      return `the segment seconds add up to ${sum}, not totalSeconds (${total}).`;
    }
  }
  return {
    totalSeconds: total,
    requestedByUser: value['requestedByUser'] === true,
    segments: finalSegments,
  };
}

/**
 * One model call: the planning model decides the total duration and the segments. An answer that breaks a rule (a
 * segment over maxSegmentSeconds, a total that is not the sum, a total that is not the user's own target) is sent back
 * once with the reason; a second refusal is reported, never patched by the app.
 */
export async function planSegmentation(
  adapter: PromptModelAdapter,
  input: {
    creationText: string;
    explicitSeconds?: number;
    maxSegmentSeconds?: number;
    minSegmentSeconds?: number;
    creativeProfile?: NonNullable<PromptConfiguration['creativeProfile']>;
    entityCatalog?: SegmentationEntityCatalog;
    signal?: globalThis.AbortSignal;
  },
): Promise<SegmentationPlan> {
  const { parseModelJson } = await import('@prompt-skills/h3-prompt-director');
  const maxSegmentSeconds = normalizeMaxSegmentSeconds(input.maxSegmentSeconds);
  const minSegmentSeconds = normalizeMinSegmentSeconds(
    input.minSegmentSeconds,
    maxSegmentSeconds,
  );
  let problem: string | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (input.signal?.aborted)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
        'Segmentation was cancelled.',
      );
    const response = await adapter.generate(withDirectingTrack({
      purpose: 'director_plan',
      systemPrompt: SYSTEM,
      prompt: request(
        input.creationText,
        input.explicitSeconds,
        problem,
        maxSegmentSeconds,
        minSegmentSeconds,
        input.entityCatalog,
      ),
      responseFormat: 'json',
      metadata: { stage: 'segmentation' },
    }, input.creativeProfile));
    let answer: SegmentationPlan | string;
    try {
      answer = check(
        parseModelJson(response),
        input.explicitSeconds,
        maxSegmentSeconds,
        minSegmentSeconds,
      );
    } catch {
      answer = 'It is not valid JSON.';
    }
    if (typeof answer !== 'string') return answer;
    problem = answer;
  }
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
    `模型两次给出的分段都不符合规则（${problem ?? ''}）。可以重试一次，或换一个模型。`,
  );
}

/** The stages that own segment boundaries; analysis-only / emotion / repair / precision stages are left alone. */
const BOUNDARY_STAGES: ReadonlySet<string> = new Set([
  'story_analyze',
  'storyboard_plan',
  'quick_generate',
  'director_plan',
]);

function guidance(seg: SmartSegmentation): string {
  const list = seg.plan.segments
    .map((item, index) => {
      const entityParts: string[] = [];
      if (item.characters?.length) entityParts.push(`characters: ${item.characters.join(', ')}`);
      if (item.scenes?.length) entityParts.push(`scenes: ${item.scenes.join(', ')}`);
      if (item.props?.length) entityParts.push(`props: ${item.props.join(', ')}`);
      const suffix = entityParts.length > 0 ? ` [${entityParts.join('; ')}]` : '';
      return `  ${index + 1}. ${item.seconds}s — ${item.reason}${suffix}`;
    })
    .join('\n');
  return [
    'HOST SEGMENTATION (智能分段 is ON; the planning model already decided the segmentation below. It does not change the schema or the rules above).',
    `- Plan the whole ${seg.plan.totalSeconds} seconds with exactly these segments, in this order, with these durations (each at most ${seg.maxSegmentSeconds} seconds):`,
    list,
    '- Return segmentProposal [{duration, storyBeatIds, reason}] that follows this list; each boundary is the natural end of a Story Beat.',
    '- DEVELOP the content to fill the duration: every segment is a distinct narrative unit that advances the story with its own actions and beats; never stretch one moment or repeat an earlier one.',
    '- Keep subjects, positions, costumes and props continuous across segments: the end state of one segment is the start state of the next.',
  ].join('\n');
}

/** The Core's planning request for one stage, with the segmentation guidance appended where the stage owns boundaries. */
export function withSegmentationGuidance<T extends { purpose: string; prompt: string }>(
  request: T,
  segmentation: SmartSegmentation | undefined,
): T {
  if (segmentation === undefined || !BOUNDARY_STAGES.has(request.purpose)) return request;
  return { ...request, prompt: `${request.prompt}\n\n${guidance(segmentation)}` };
}
