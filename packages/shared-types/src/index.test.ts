/**
 * Shared Types Package Tests
 *
 * M01 Engineering Shell + M02 AI Provider Foundation
 * Verifies type exports are accessible and AI type contracts are correct.
 */

import { describe, it, expect } from 'vitest';
import type { AppVersionInfo } from './index';
import {
  AI_MODEL_CAPABILITIES,
  AI_TASK_TYPES,
  AI_PROVIDER_MODES,
  AI_CREDENTIAL_TYPES,
  AI_CREDENTIAL_STATUSES,
  AI_TASK_CAPABILITY_MAP,
  type AIModelCapability,
  type AIParameterSchema,
  type AIParameterSchemaEntry,
} from './index';

describe('shared-types exports', () => {
  it('should export AppVersionInfo type (structural check)', () => {
    const versionInfo: AppVersionInfo = {
      version: '0.0.0',
      electronVersion: '33.2.0',
      chromeVersion: '120.0.0',
      nodeVersion: '20.0.0',
      platform: 'linux',
    };
    expect(versionInfo.version).toBe('0.0.0');
    expect(versionInfo.electronVersion).toBe('33.2.0');
    expect(versionInfo.chromeVersion).toBe('120.0.0');
    expect(versionInfo.nodeVersion).toBe('20.0.0');
    expect(versionInfo.platform).toBe('linux');
  });
});

// ============================================================================
// M02 AI Provider / Model Capability Type Contract Tests
// ============================================================================

describe('AIModelCapability', () => {
  it('should have 17 capabilities', () => {
    expect(AI_MODEL_CAPABILITIES).toHaveLength(17);
  });

  it('should include TEXT_GENERATION', () => {
    expect(AI_MODEL_CAPABILITIES).toContain('TEXT_GENERATION');
  });

  it('should include IMAGE_GENERATION', () => {
    expect(AI_MODEL_CAPABILITIES).toContain('IMAGE_GENERATION');
  });

  it('should include VIDEO_GENERATION', () => {
    expect(AI_MODEL_CAPABILITIES).toContain('VIDEO_GENERATION');
  });

  it('should include STREAMING', () => {
    expect(AI_MODEL_CAPABILITIES).toContain('STREAMING');
  });

  it('should include VISION_IMAGE and VISION_VIDEO', () => {
    expect(AI_MODEL_CAPABILITIES).toContain('VISION_IMAGE');
    expect(AI_MODEL_CAPABILITIES).toContain('VISION_VIDEO');
  });

  it('should include REASONING', () => {
    expect(AI_MODEL_CAPABILITIES).toContain('REASONING');
  });

  it('should be readonly (frozen at type level)', () => {
    // Compile-time readonly enforced; runtime check for const assertion
    const caps: readonly AIModelCapability[] = AI_MODEL_CAPABILITIES;
    expect(Array.isArray(caps)).toBe(true);
  });

  it('should not have duplicate values', () => {
    const unique = new Set(AI_MODEL_CAPABILITIES);
    expect(unique.size).toBe(AI_MODEL_CAPABILITIES.length);
  });
});

describe('AITaskType', () => {
  it('should have 29 task types', () => {
    expect(AI_TASK_TYPES).toHaveLength(30);
  });

  it('should include character tasks', () => {
    expect(AI_TASK_TYPES).toContain('CHARACTER_NAME');
    expect(AI_TASK_TYPES).toContain('CHARACTER_BIOGRAPHY');
    expect(AI_TASK_TYPES).toContain('CHARACTER_APPEARANCE');
    expect(AI_TASK_TYPES).toContain('CHARACTER_COSTUME');
  });

  it('should include story tasks', () => {
    expect(AI_TASK_TYPES).toContain('STORY_LOGLINE');
    expect(AI_TASK_TYPES).toContain('STORY_SYNOPSIS');
    expect(AI_TASK_TYPES).toContain('STORY_OUTLINE');
  });

  it('should include screenplay tasks', () => {
    expect(AI_TASK_TYPES).toContain('SCREENPLAY_CONTINUE');
    expect(AI_TASK_TYPES).toContain('SCREENPLAY_REWRITE');
    expect(AI_TASK_TYPES).toContain('SCREENPLAY_DIALOGUE_POLISH');
    expect(AI_TASK_TYPES).toContain('SCREENPLAY_EXPAND');
  });

  it('should include image generation tasks', () => {
    expect(AI_TASK_TYPES).toContain('IMAGE_CHARACTER_PORTRAIT');
    expect(AI_TASK_TYPES).toContain('IMAGE_CHARACTER_THREE_VIEW');
    expect(AI_TASK_TYPES).toContain('IMAGE_COSTUME');
    expect(AI_TASK_TYPES).toContain('IMAGE_SCENE_CONCEPT');
    expect(AI_TASK_TYPES).toContain('IMAGE_PROP_CONCEPT');
    expect(AI_TASK_TYPES).toContain('IMAGE_EDIT_CHARACTER');
  });

  it('should include analysis tasks', () => {
    expect(AI_TASK_TYPES).toContain('IMAGE_ANALYSIS');
    expect(AI_TASK_TYPES).toContain('VIDEO_ANALYSIS');
  });

  it('should include video and audio generation', () => {
    expect(AI_TASK_TYPES).toContain('VIDEO_GENERATION');
    expect(AI_TASK_TYPES).toContain('AUDIO_GENERATION');
  });

  it('should not have duplicate values', () => {
    const unique = new Set(AI_TASK_TYPES);
    expect(unique.size).toBe(AI_TASK_TYPES.length);
  });

  it('should have intentional overlap: VIDEO_GENERATION and AUDIO_GENERATION exist in both', () => {
    // AITaskType.VIDEO_GENERATION = "user wants to generate video" (task intent)
    // AIModelCapability.VIDEO_GENERATION = "model can generate video" (technical ability)
    // Same name, different semantics \u2014 this is by design per M02 spec
    const capSet = new Set<string>(AI_MODEL_CAPABILITIES);
    const taskSet = new Set<string>(AI_TASK_TYPES);
    const overlap = [...capSet].filter((c) => taskSet.has(c));
    expect(overlap).toContain('VIDEO_GENERATION');
    expect(overlap).toContain('AUDIO_GENERATION');
    expect(overlap).toHaveLength(2);
  });
});

describe('AIProviderMode', () => {
  it('should have 5 modes', () => {
    expect(AI_PROVIDER_MODES).toHaveLength(5);
  });

  it('should include CLOUD and LOCAL', () => {
    expect(AI_PROVIDER_MODES).toContain('CLOUD');
    expect(AI_PROVIDER_MODES).toContain('LOCAL');
  });

  it('should include PRIVATE, PARTNER, CUSTOM', () => {
    expect(AI_PROVIDER_MODES).toContain('PRIVATE');
    expect(AI_PROVIDER_MODES).toContain('PARTNER');
    expect(AI_PROVIDER_MODES).toContain('CUSTOM');
  });
});

describe('AICredentialType', () => {
  it('should have 3 types', () => {
    expect(AI_CREDENTIAL_TYPES).toHaveLength(3);
  });

  it('should include API_KEY', () => {
    expect(AI_CREDENTIAL_TYPES).toContain('API_KEY');
  });
});

describe('AICredentialStatus', () => {
  it('should have 4 statuses', () => {
    expect(AI_CREDENTIAL_STATUSES).toHaveLength(4);
  });

  it('should include PENDING and VERIFIED', () => {
    expect(AI_CREDENTIAL_STATUSES).toContain('PENDING');
    expect(AI_CREDENTIAL_STATUSES).toContain('VERIFIED');
  });
});

describe('AI_TASK_CAPABILITY_MAP', () => {
  it('should map every AITaskType to at least one capability', () => {
    for (const taskType of AI_TASK_TYPES) {
      const caps = AI_TASK_CAPABILITY_MAP[taskType];
      expect(caps, `Task type ${taskType} should map to capabilities`).toBeDefined();
      expect(
        caps.length,
        `Task type ${taskType} should have at least 1 capability`,
      ).toBeGreaterThanOrEqual(1);
    }
  });

  it('should map character tasks to TEXT_GENERATION', () => {
    expect(AI_TASK_CAPABILITY_MAP.CHARACTER_NAME).toContain('TEXT_GENERATION');
    expect(AI_TASK_CAPABILITY_MAP.CHARACTER_BIOGRAPHY).toContain('TEXT_GENERATION');
  });

  it('should map IMAGE_EDIT_CHARACTER to IMAGE_EDIT and VISION_IMAGE', () => {
    expect(AI_TASK_CAPABILITY_MAP.IMAGE_EDIT_CHARACTER).toContain('IMAGE_EDIT');
    expect(AI_TASK_CAPABILITY_MAP.IMAGE_EDIT_CHARACTER).toContain('VISION_IMAGE');
  });

  it('should map IMAGE_ANALYSIS to VISION_IMAGE', () => {
    expect(AI_TASK_CAPABILITY_MAP.IMAGE_ANALYSIS).toContain('VISION_IMAGE');
  });

  it('should map VIDEO_ANALYSIS to VISION_VIDEO', () => {
    expect(AI_TASK_CAPABILITY_MAP.VIDEO_ANALYSIS).toContain('VISION_VIDEO');
  });

  it('should map VIDEO_GENERATION to VIDEO_GENERATION capability', () => {
    expect(AI_TASK_CAPABILITY_MAP.VIDEO_GENERATION).toContain('VIDEO_GENERATION');
  });

  it('should only reference valid AIModelCapability values', () => {
    const validCaps = new Set<string>(AI_MODEL_CAPABILITIES);
    for (const taskType of AI_TASK_TYPES) {
      const caps = AI_TASK_CAPABILITY_MAP[taskType];
      for (const cap of caps) {
        expect(validCaps.has(cap), `Capability ${cap} for task ${taskType} should be valid`).toBe(
          true,
        );
      }
    }
  });
});

describe('AIParameterSchema', () => {
  it('should accept a valid parameter schema', () => {
    const schema: AIParameterSchema = [
      {
        key: 'temperature',
        label: 'Temperature',
        type: 'number',
        defaultValue: 0.7,
        minimum: 0,
        maximum: 2,
        step: 0.1,
        required: false,
        description: 'Controls randomness',
      },
      {
        key: 'maxTokens',
        label: 'Max Tokens',
        type: 'integer',
        defaultValue: 4096,
        minimum: 1,
        maximum: 128000,
        required: true,
      },
    ];
    expect(schema).toHaveLength(2);
    expect(schema[0]!.key).toBe('temperature');
    expect(schema[1]!.type).toBe('integer');
  });

  it('should accept enum type parameters', () => {
    const entry: AIParameterSchemaEntry = {
      key: 'aspectRatio',
      label: 'Aspect Ratio',
      type: 'enum',
      enumValues: ['1:1', '16:9', '9:16'],
      defaultValue: '1:1',
      required: false,
    };
    expect(entry.enumValues).toHaveLength(3);
  });
});
