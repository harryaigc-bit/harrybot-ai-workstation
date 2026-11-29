import { describe, expect, it } from 'vitest';
import { withSemanticEnvelopeGuidance } from './semantic-envelope-guidance';

describe('semantic envelope guidance', () => {
  it('appends the host guidance and a valid example to the Core PRIMARY step only', () => {
    const request = {
      prompt: '{"context":{},"schema":{}}',
      systemPrompt: 'PRIMARY semantic parsing only.',
      metadata: { stage: 'semantic_envelope' },
    };
    const guided = withSemanticEnvelopeGuidance(request);
    expect(guided.prompt.startsWith(request.prompt)).toBe(true);
    expect(guided.prompt).toContain('HOST GUIDANCE');
    // the example is real JSON with the vocabulary the validator accepts
    const example = JSON.parse(guided.prompt.slice(guided.prompt.lastIndexOf('\n') + 1)) as Record<
      string,
      unknown
    >;
    expect(example).toMatchObject({
      schemaVersion: 'hairuibo-int01-planning-request-envelope/1',
      taskIntent: 'directing_planning',
      requestedOutputs: ['directing_strategy', 'alternatives'],
      requiresClarification: false,
    });
    expect((example['characterContexts'] as unknown[]).length).toBeGreaterThan(0);
    // the original request is untouched
    expect(request.prompt).toBe('{"context":{},"schema":{}}');
  });

  it('leaves every other stage unchanged', () => {
    for (const metadata of [undefined, {}, { stage: 'story_analyze' }, { stage: 'repair' }]) {
      const request = { prompt: 'p', ...(metadata === undefined ? {} : { metadata }) };
      expect(withSemanticEnvelopeGuidance(request)).toBe(request);
    }
  });

  it('keeps the model the classifier: it is told to deviate honestly, never to hide a request', () => {
    const guided = withSemanticEnvelopeGuidance({
      prompt: 'p',
      metadata: { stage: 'semantic_envelope' },
    });
    expect(guided.prompt).toMatch(/Deviate honestly/);
    expect(guided.prompt).toMatch(/never hide such a request/i);
  });

  it('tells the model that ambiguity.fields may only name envelope fields (the validator rejects free text)', () => {
    const guided = withSemanticEnvelopeGuidance({
      prompt: 'p',
      metadata: { stage: 'semantic_envelope' },
    });
    expect(guided.prompt).toContain('ambiguity.fields');
    expect(guided.prompt).toMatch(/ONLY name envelope fields/);
    expect(guided.prompt).toMatch(/Never put missing creative details there/);
  });
});
