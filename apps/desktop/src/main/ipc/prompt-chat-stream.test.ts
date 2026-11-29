import { expect, it } from 'vitest';
import { readPromptChatStream } from './prompt-chat-stream';

function stream(text: string, fragment = 7): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += fragment)
        controller.enqueue(bytes.slice(i, i + fragment));
      controller.close();
    },
  });
}
const event = (content: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\r\n\r\n`;

it('assembles one complete answer from fragmented UTF-8 SSE with heartbeats and terminal usage', async () => {
  const text =
    ': keepalive\r\n\r\n' +
    event('{"说明":"中文') +
    event('结果"}') +
    'data: {"choices":[],"usage":{"completion_tokens":42}}\r\n\r\n' +
    'data: [DONE]\r\n\r\n';
  await expect(readPromptChatStream(stream(text, 1))).resolves.toEqual({
    text: '{"说明":"中文结果"}',
    tokens: 42,
  });
});
it('ignores reasoning and role deltas while preserving the final content verbatim', async () => {
  const text =
    'data: {"choices":[{"delta":{"role":"assistant","reasoning_content":"private reasoning"}}]}\n\n' +
    event('answer') +
    'data: [DONE]\n\n';
  await expect(readPromptChatStream(stream(text))).resolves.toEqual({ text: 'answer' });
});
it('rejects a truncated stream instead of publishing a partial answer', async () => {
  await expect(readPromptChatStream(stream(event('partial')))).rejects.toThrow();
});
it('rejects malformed frames, provider errors and non-string content', async () => {
  for (const payload of [
    'not-json',
    '{"error":{"message":"REMOTE SECRET"}}',
    '{"choices":[{"delta":{"content":{}}}]}',
  ]) {
    await expect(
      readPromptChatStream(stream(`data: ${payload}\n\ndata: [DONE]\n\n`)),
    ).rejects.toThrow();
  }
});
it('bounds response bytes and cancels an oversized stream', async () => {
  await expect(readPromptChatStream(stream(event('x'.repeat(200))), 64)).rejects.toThrow();
});
it('bounds a UTF-8 frame even when an oversized complete event arrives in one chunk', async () => {
  await expect(
    readPromptChatStream(stream(event('中'.repeat(400_000)) + 'data: [DONE]\n\n', 2_000_000)),
  ).rejects.toMatchObject({ rule: 'FRAME_LIMIT' });
});
it('accepts verbose per-token metadata beyond the old JSON wire limit while bounding answer bytes', async () => {
  const frame = `data: ${JSON.stringify({ id: 'x'.repeat(400), choices: [{ delta: { content: '中' } }] })}\n\n`;
  const count = 10_000;
  await expect(
    readPromptChatStream(stream(frame.repeat(count) + 'data: [DONE]\n\n', 16_384)),
  ).resolves.toEqual({ text: '中'.repeat(count) });
  await expect(
    readPromptChatStream(stream(event('中文') + 'data: [DONE]\n\n'), 1024, 5),
  ).rejects.toThrow();
});
