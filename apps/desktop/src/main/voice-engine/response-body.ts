import { Buffer } from 'node:buffer';

// Covers both raw WAV and JSON/base64 envelopes without unbounded buffering.
export const MAX_VOICE_RESPONSE_BYTES = 32 * 1024 * 1024;
export async function readVoiceResponse(response: Response): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_VOICE_RESPONSE_BYTES) throw new Error('语音响应超过 32 MiB 上限。');
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
