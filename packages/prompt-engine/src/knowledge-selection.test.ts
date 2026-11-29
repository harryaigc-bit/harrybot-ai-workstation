import { describe, expect, it } from 'vitest';
import { keepOfferedKnowledgeSelections } from './knowledge-selection';

const parse = (response: { text?: string; data?: unknown }): unknown =>
  response.data !== undefined ? response.data : JSON.parse(response.text ?? '');
const offering = (...ids: string[]) => ({
  prompt: `Stage Context: ${JSON.stringify({ directingOptions: ids.map((decisionId) => ({ decisionId })) })}`,
});

describe('knowledgeDecisionIds of a planning reply', () => {
  it('keeps the selections the request offered and drops everything else', () => {
    const reply = {
      text: JSON.stringify({
        segments: [1],
        knowledgeDecisionIds: ['decision:a', 'reflib:sounds:12', 'decision:zz', null],
      }),
      usage: { output: 3 },
    };
    const result = keepOfferedKnowledgeSelections(
      offering('decision:a', 'decision:b'),
      reply,
      parse,
    );
    expect(result.dropped).toBe(3);
    expect(JSON.parse(result.response.text ?? '')).toEqual({
      segments: [1],
      knowledgeDecisionIds: ['decision:a'],
    });
    expect(result.response.usage).toEqual({ output: 3 });
  });

  it('the real failure: nothing offered, the reply lists reference library source ids', () => {
    const result = keepOfferedKnowledgeSelections(
      {
        prompt:
          'Select knowledgeDecisionIds only from qualified options. Stage Context: {"databaseHits":{}}',
      },
      { text: '{"knowledgeDecisionIds":["reflib:sounds:12","reflib:props:209"]}' },
      parse,
    );
    expect(result.dropped).toBe(2);
    expect(JSON.parse(result.response.text ?? '')).toEqual({ knowledgeDecisionIds: [] });
  });

  it('finds offered ids in an escaped (JSON-in-JSON) stage context and in the system prompt', () => {
    const escaped = { prompt: JSON.stringify(offering('decision:a').prompt) };
    const reply = { text: '{"knowledgeDecisionIds":["decision:a","decision:s"]}' };
    expect(keepOfferedKnowledgeSelections(escaped, reply, parse).dropped).toBe(1);
    expect(
      keepOfferedKnowledgeSelections(
        { prompt: 'p', systemPrompt: '{"decisionId":"decision:s"}' },
        reply,
        parse,
      ).response.text,
    ).toBe('{"knowledgeDecisionIds":["decision:s"]}');
  });

  it('leaves a reply alone when every selection was offered, when there is none, and when it is not JSON', () => {
    const request = offering('decision:a');
    for (const reply of [
      { text: '{"knowledgeDecisionIds":["decision:a"]}' },
      { text: '{"segments":[]}' },
      { text: '{"knowledgeDecisionIds":"decision:a"}' },
      { text: 'not json' },
      { text: '[1,2]' },
    ]) {
      const result = keepOfferedKnowledgeSelections(request, reply, parse);
      expect(result).toEqual({ response: reply, dropped: 0 });
      expect(result.response).toBe(reply);
    }
  });

  it('cleans a structured (data) reply in place of its text', () => {
    const result = keepOfferedKnowledgeSelections(
      offering('decision:a'),
      { data: { knowledgeDecisionIds: ['x', 'decision:a'] } },
      parse,
    );
    expect(result.response).toEqual({ data: { knowledgeDecisionIds: ['decision:a'] } });
  });
});
