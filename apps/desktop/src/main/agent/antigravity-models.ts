import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID,
  FALLBACK_ANTIGRAVITY_PLANNING_MODELS,
  type AntigravityPlanningModelOption,
} from '../../shared/prompt-planning';
import { findGeminiCommand } from './gemini-rpc';

const execFileAsync = promisify(execFile);
const CACHE_TTL_MS = 600_000;

let cached:
  | {
      readonly expiresAt: number;
      readonly models: readonly AntigravityPlanningModelOption[];
    }
  | undefined;
let inflight: Promise<readonly AntigravityPlanningModelOption[]> | null = null;

/** Parses `agy models` stdout (`<modelId>\t<label>`) into ordered deduplicated options. */
export function parseAntigravityModelsOutput(stdout: string): AntigravityPlanningModelOption[] {
  const seen = new Set<string>();
  const parsed: AntigravityPlanningModelOption[] = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9][A-Za-z0-9._-]+)\t(.+)$/.exec(rawLine.trim());
    if (!match) continue;
    const id = match[1]!;
    const label = match[2]!.trim();
    if (!label || seen.has(id)) continue;
    seen.add(id);
    parsed.push({ id, label });
  }
  const defaultIdx = parsed.findIndex((item) => item.id === DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID);
  if (defaultIdx > 0) {
    const [preferred] = parsed.splice(defaultIdx, 1);
    if (preferred) parsed.unshift(preferred);
  }
  return parsed;
}

export function readAntigravityPlanningModels(): readonly AntigravityPlanningModelOption[] {
  return cached?.models ?? FALLBACK_ANTIGRAVITY_PLANNING_MODELS;
}

/** Discovers available Antigravity CLI models with caching and fallback defaults. */
export async function listAntigravityPlanningModels(): Promise<
  readonly AntigravityPlanningModelOption[]
> {
  if (process.env['VITEST']) return [...FALLBACK_ANTIGRAVITY_PLANNING_MODELS];
  const now = Date.now();
  if (cached && now < cached.expiresAt) return cached.models;
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const cmd = findGeminiCommand();
      const { stdout } = await execFileAsync(cmd, ['models'], {
        timeout: 6000,
        windowsHide: true,
        encoding: 'utf8',
      });
      const parsed = parseAntigravityModelsOutput(stdout);
      if (parsed.length > 0) {
        cached = { expiresAt: Date.now() + CACHE_TTL_MS, models: parsed };
        return parsed;
      }
    } catch {
      /* Fall back to curated offline defaults when CLI listing fails. */
    }
    return [...FALLBACK_ANTIGRAVITY_PLANNING_MODELS];
  })().finally(() => {
    inflight = null;
  });

  return inflight;
}
