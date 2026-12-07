// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  classifyApiModel,
  inferAssistantProvider,
  inferPresetFromUrl,
} from './api-model-classifier';

describe('api-model-classifier', () => {
  it('detects image generation models across OpenAI and popular providers', () => {
    expect(classifyApiModel('gpt-image-1.5', 'https://api.openai.com/v1')).toMatchObject({
      kind: 'image',
      confidence: 'high',
    });
    expect(classifyApiModel('dall-e-3')).toMatchObject({ kind: 'image', confidence: 'high' });
    expect(classifyApiModel('flux-pro-1.1')).toMatchObject({ kind: 'image', confidence: 'high' });
    expect(classifyApiModel('imagen-3.0-generate-002')).toMatchObject({
      kind: 'image',
      confidence: 'high',
    });
  });

  it('detects video generation models', () => {
    expect(classifyApiModel('veo_3_1')).toMatchObject({ kind: 'video', confidence: 'high' });
    expect(classifyApiModel('kling-v2-master')).toMatchObject({ kind: 'video', confidence: 'high' });
    expect(classifyApiModel('sora-2')).toMatchObject({ kind: 'video', confidence: 'high' });
    expect(classifyApiModel('gen4_turbo')).toMatchObject({ kind: 'video', confidence: 'high' });
  });

  it('detects LLM and local Ollama models as assistant/prompt', () => {
    expect(classifyApiModel('gpt-4.1', 'https://api.openai.com/v1')).toMatchObject({
      kind: 'assistant',
      confidence: 'high',
    });
    expect(classifyApiModel('custom-local', 'http://127.0.0.1:11434/v1')).toMatchObject({
      kind: 'assistant',
      confidence: 'high',
    });
    expect(classifyApiModel('unknown-model-xyz')).toMatchObject({
      kind: 'assistant',
      confidence: 'default',
    });
  });

  it('infers assistant providers and presets from endpoint URLs', () => {
    expect(inferAssistantProvider('https://api.openai.com/v1')).toBe('openai');
    expect(inferAssistantProvider('https://api.deepseek.com/v1')).toBe('deepseek');
    expect(inferAssistantProvider('https://generativelanguage.googleapis.com/v1beta/openai')).toBe(
      'gemini',
    );
    expect(inferAssistantProvider('https://api.anthropic.com/v1')).toBe('anthropic');
    expect(inferAssistantProvider('http://127.0.0.1:11434/v1')).toBe('custom');
    expect(inferPresetFromUrl('http://127.0.0.1:11434/v1')).toBe('ollama');
  });
});
