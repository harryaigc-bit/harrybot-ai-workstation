import { describe, expect, it } from 'vitest';
import { sanitizeCompiledPromptText } from './sanitize-compiled-prompt';

describe('[FIX-6a] sanitizeCompiledPromptText', () => {
  it('strips leaked HOST DP LOCK tags, raw axis/meter keys, and AU tokens while keeping natural prose', () => {
    const raw =
      '[HOST SCENE DP LOCK] axisSide: LEFT xMeters: 1.5mm AU12 35mm shallow DOF shot of detective in rain at 4800K dusk.';
    const cleaned = sanitizeCompiledPromptText(raw);
    expect(cleaned).not.toContain('[HOST SCENE DP LOCK]');
    expect(cleaned).not.toContain('axisSide:');
    expect(cleaned).not.toContain('xMeters:');
    expect(cleaned).not.toContain('AU12');
    expect(cleaned).toContain('35mm shallow DOF shot of detective in rain at 4800K dusk.');
  });
});
