import { describe, expect, it } from 'vitest';
import { DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID } from '../../shared/prompt-planning';
import { parseAntigravityModelsOutput } from './antigravity-models';

describe('parseAntigravityModelsOutput', () => {
  it('parses agy models output and puts Gemini 4 Neon (Medium) first', () => {
    const raw = `Fetching available models...
gemini-4-neon-high\tGemini 4 Neon (High)
gemini-pro-orchestrator-neon\tOrchestrator (Neon)
gemini-4-neon-medium\tGemini 4 Neon (Medium)
gemini-3.8-flash-medium\tGemini 3.8 Flash (Medium)
`;
    const parsed = parseAntigravityModelsOutput(raw);
    expect(parsed[0]).toEqual({
      id: DEFAULT_ANTIGRAVITY_PLANNING_MODEL_ID,
      label: 'Gemini 4 Neon (Medium)',
    });
    expect(parsed.map((item) => item.id)).toEqual([
      'gemini-4-neon-medium',
      'gemini-4-neon-high',
      'gemini-pro-orchestrator-neon',
      'gemini-3.8-flash-medium',
    ]);
  });

  it('deduplicates repeated model IDs and skips malformed lines', () => {
    const parsed = parseAntigravityModelsOutput(`
bad-line-no-tab
gemini-3.8-flash-low\tGemini 3.8 Flash (Low)
gemini-3.8-flash-low\tDuplicate
`);
    expect(parsed).toEqual([
      { id: 'gemini-3.8-flash-low', label: 'Gemini 3.8 Flash (Low)' },
    ]);
  });
});
