export class PromptChatStreamError extends Error {
  constructor(
    readonly rule: 'FORMAT' | 'INCOMPLETE' | 'WIRE_LIMIT' | 'CONTENT_LIMIT' | 'FRAME_LIMIT',
  ) {
    super(`Chat stream rejected: ${rule}`);
    this.name = 'PromptChatStreamError';
  }
}

/** Collect OpenAI chat SSE internally; only a complete answer may enter Director validation. */
export async function readPromptChatStream(
  body: ReadableStream<Uint8Array> | null,
  byteLimit = 64 * 1024 * 1024,
  contentLimit = 4 * 1024 * 1024,
): Promise<{ text: string; tokens?: number }> {
  const invalid = (rule: PromptChatStreamError['rule'] = 'FORMAT'): never => {
    throw new PromptChatStreamError(rule);
  };
  if (!body) return invalid();
  const reader = body.getReader(),
    decoder = new TextDecoder(),
    encoder = new TextEncoder();
  let pending = '',
    text = '',
    bytes = 0,
    contentBytes = 0,
    done = false;
  let tokens: number | undefined;
  const object = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  const consume = (block: string): void => {
    if (encoder.encode(block).byteLength > 1024 * 1024) return invalid('FRAME_LIMIT');
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (!data) return;
    if (data === '[DONE]') {
      done = true;
      return;
    }
    let value: unknown;
    try {
      value = JSON.parse(data);
    } catch {
      return invalid();
    }
    if (!object(value) || value['error'] || !Array.isArray(value['choices'])) return invalid();
    const usage = value['usage'];
    if (object(usage) && typeof usage['completion_tokens'] === 'number')
      tokens = usage['completion_tokens'];
    for (const choice of value['choices']) {
      if (!object(choice)) return invalid();
      if (choice['index'] !== undefined && choice['index'] !== 0) continue;
      const delta = choice['delta'];
      if (!object(delta)) return invalid();
      const content = delta['content'];
      if (content !== undefined && content !== null) {
        if (typeof content !== 'string') return invalid();
        contentBytes += encoder.encode(content).byteLength;
        if (contentBytes > contentLimit) return invalid('CONTENT_LIMIT');
        text += content;
      }
    }
  };
  try {
    while (!done) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > byteLimit) return invalid('WIRE_LIMIT');
      pending += decoder.decode(part.value, { stream: true });
      for (;;) {
        const boundary = /\r?\n\r?\n/.exec(pending);
        if (!boundary) break;
        consume(pending.slice(0, boundary.index));
        pending = pending.slice(boundary.index + boundary[0].length);
        if (done) break;
      }
      // An individual unfinished frame must also stay bounded. Wire bytes include per-token
      // provider metadata and are much larger than the actual model answer.
      if (encoder.encode(pending).byteLength > 1024 * 1024) return invalid('FRAME_LIMIT');
    }
    if (!done || !text) return invalid('INCOMPLETE');
    return { text, ...(tokens === undefined ? {} : { tokens }) };
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
