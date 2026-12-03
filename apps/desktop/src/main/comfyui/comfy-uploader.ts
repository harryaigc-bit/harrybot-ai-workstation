/**
 * Stage exact package media bytes on the connected ComfyUI through its own upload API (M12).
 *
 * Upload uses `POST api/upload/image` (type=input, overwrite=false). ComfyUI keeps the name when
 * identical bytes already exist and otherwise renames to `name (n).ext`, so the caller must use the
 * returned name/subfolder. Every upload is verified by downloading `api/view` and comparing SHA256.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { ComfyEndpoint } from '@hairuibo/workflow-domain';

export type ComfyFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface StagedInput {
  name: string;
  subfolder: string;
  /** Reference as used by LoadImage-style widgets: `subfolder/name`. */
  reference: string;
}

export class ComfyUploadError extends Error {
  constructor(readonly reason: 'HTTP' | 'RESPONSE' | 'VERIFY' | 'ACCESS') {
    super(`ComfyUI upload ${reason}`);
    this.name = 'ComfyUploadError';
  }
}

const SAFE_SEGMENT = /^[A-Za-z0-9._() -]{1,200}$/u;

function multipart(
  fields: Record<string, string>,
  file: { name: string; type: string; bytes: Buffer },
): {
  body: Buffer;
  contentType: string;
} {
  const boundary = `----hairuibo${randomBytes(12).toString('hex')}`;
  const parts: Buffer[] = [];
  for (const [key, value] of Object.entries(fields))
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
      ),
    );
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
    ),
    file.bytes,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

export function mediaType(filename: string): string {
  const extension = filename.toLowerCase().split('.').pop();
  return extension === 'png'
    ? 'image/png'
    : extension === 'jpg' || extension === 'jpeg'
      ? 'image/jpeg'
      : extension === 'webp'
        ? 'image/webp'
        : 'application/octet-stream';
}

export async function uploadAndVerifyInput(
  fetcher: ComfyFetch,
  endpoint: ComfyEndpoint,
  input: { subfolder: string; filename: string; bytes: Buffer; hashSha256: string },
  parentSignal: AbortSignal,
): Promise<StagedInput> {
  const signal = AbortSignal.any([parentSignal, AbortSignal.timeout(120_000)]);
  const segments = input.subfolder.split('/');
  if (
    !segments.every((segment) => SAFE_SEGMENT.test(segment) && segment !== '.' && segment !== '..')
  )
    throw new ComfyUploadError('RESPONSE');
  if (!SAFE_SEGMENT.test(input.filename)) throw new ComfyUploadError('RESPONSE');
  const { body, contentType } = multipart(
    { type: 'input', subfolder: input.subfolder, overwrite: 'false' },
    { name: input.filename, type: mediaType(input.filename), bytes: input.bytes },
  );
  const response = await fetcher(new URL('api/upload/image', endpoint.baseUrl).toString(), {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer,
    redirect: 'error',
    signal,
  });
  if (response.status === 401 || response.status === 403) throw new ComfyUploadError('ACCESS');
  if (!response.ok) throw new ComfyUploadError('HTTP');
  const parsed: unknown = await response.json().catch(() => null);
  if (!parsed || typeof parsed !== 'object') throw new ComfyUploadError('RESPONSE');
  const record = parsed as Record<string, unknown>;
  const name = record['name'];
  const subfolder = record['subfolder'] ?? '';
  if (
    typeof name !== 'string' ||
    !SAFE_SEGMENT.test(name) ||
    typeof subfolder !== 'string' ||
    subfolder.replace(/\\/gu, '/') !== input.subfolder
  )
    throw new ComfyUploadError('RESPONSE');
  const view = new URL('api/view', endpoint.baseUrl);
  view.search = new URLSearchParams({
    filename: name,
    subfolder: input.subfolder,
    type: 'input',
  }).toString();
  const check = await fetcher(view.toString(), { method: 'GET', redirect: 'error', signal });
  if (!check.ok) throw new ComfyUploadError('VERIFY');
  if (!check.body) throw new ComfyUploadError('VERIFY');
  const reader = check.body.getReader();
  const hash = createHash('sha256');
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > input.bytes.length) throw new ComfyUploadError('VERIFY');
      hash.update(value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (length !== input.bytes.length || hash.digest('hex') !== input.hashSha256)
    throw new ComfyUploadError('VERIFY');
  return { name, subfolder: input.subfolder, reference: `${input.subfolder}/${name}` };
}
