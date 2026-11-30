import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { Session } from 'electron';

const MAX_RECEIPT_BYTES = 1024 * 1024;

/** Chromium can replay a buffered POST when a pooled HTTP connection drops. */
export async function sendVideoPromptOnce(
  mirrorSession: Session,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  if (init?.method !== 'POST' || typeof init.body !== 'string') {
    throw new TypeError('视频提交需要 POST JSON。');
  }
  const target = new URL(url);
  const signal = init.signal ?? undefined;
  const headers = new Headers(init.headers);
  const body = Buffer.from(init.body, 'utf8');
  signal?.throwIfAborted();
  const cookies = await mirrorSession.cookies.get({ url });
  signal?.throwIfAborted();
  if (cookies.length) {
    headers.set('Cookie', cookies.map(({ name, value }) => `${name}=${value}`).join('; '));
  }
  headers.set('Content-Length', String(body.byteLength));

  const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
  // A fresh Node HTTP request has no automatic replay or redirect handling.
  return new Promise((resolve, reject) => {
    const request = send(target, {
      agent: false,
      method: 'POST',
      headers: Object.fromEntries(headers),
      signal,
    }, async (response) => {
      try {
        const status = response.statusCode!;
        if (status >= 300 && status < 400) throw new Error('视频提交不跟随重定向。');
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of response as AsyncIterable<Buffer>) {
          size += chunk.byteLength;
          if (size > MAX_RECEIPT_BYTES) throw new Error('ComfyUI 提交回执过大。');
          chunks.push(chunk);
        }
        const bytes = status === 204 || status === 205 ? null : new Uint8Array(Buffer.concat(chunks, size));
        resolve(new Response(bytes, { status }));
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    request.once('error', reject);
    request.end(body);
  });
}
