import { AgentError } from './contracts';
import { CHARACTER_SHEET_PROMPT } from '../../shared/character-sheet';
export type View = 'front' | 'side' | 'back';
type ImageConnection = { baseUrl: string; model: string; secret: string };
const MAX_IMAGE_BYTES = 24 * 1024 * 1024;
/** Separate image adapter. Never changes the existing text/video provider routing. */
export async function generateImageView(
  connection: ImageConnection,
  input: {
    view: View | 'sheet';
    description: string;
    references: readonly Uint8Array[];
    signal: AbortSignal;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<Buffer> {
  const prompt =
    input.view === 'sheet'
      ? `${CHARACTER_SHEET_PROMPT}\nCharacter description: ${input.description}`
      : `Create one full-body ${input.view} view of this exact character, head to toe, neutral pose, plain light grey background. ${input.view === 'side' ? 'Strict 90-degree left profile, facing image left.' : input.view === 'back' ? 'Strict 180-degree rear view; no face visible.' : 'Strict frontal view.'} Preserve identity, age, facial features, hairstyle, clothing, proportions and camera scale from the supplied references. One person, one view; no collage, text or watermark. Character description: ${input.description}`;
  return requestPng(
    connection,
    {
      prompt,
      size: input.view === 'sheet' ? '1536x1024' : '1024x1536',
      references: input.references,
      signal: input.signal,
    },
    fetchImpl,
  );
}

export function generateProductionReference(
  connection: ImageConnection,
  input: { kind: 'SCENE' | 'PROP'; description: string; signal: AbortSignal },
  fetchImpl: typeof fetch = fetch,
): Promise<Buffer> {
  const framing =
    input.kind === 'SCENE'
      ? 'Create a single cinematic environment reference, showing the location layout, fixed visual anchors and lighting. No people. No collage, lettering or watermark.'
      : 'Create a single production reference of the described prop. Show the full object, its materials and wear. Use a neutral background, with no hands, collage, labels or watermark.';
  return requestPng(
    connection,
    {
      prompt: `${framing}
${input.description}`,
      size: input.kind === 'SCENE' ? '1536x1024' : '1024x1024',
      references: [],
      signal: input.signal,
    },
    fetchImpl,
  );
}

async function requestPng(
  connection: ImageConnection,
  input: { prompt: string; size: string; references: readonly Uint8Array[]; signal: AbortSignal },
  fetchImpl: typeof fetch,
): Promise<Buffer> {
  const common = {
    model: connection.model,
    prompt: input.prompt,
    n: 1,
    size: input.size,
    output_format: 'png',
  };
  let body: string | FormData;
  const headers: Record<string, string> = { Authorization: `Bearer ${connection.secret}` };
  if (input.references.length) {
    const form = new FormData();
    for (const [key, value] of Object.entries(common)) form.set(key, String(value));
    for (const [i, bytes] of input.references.entries()) {
      if (bytes.byteLength > MAX_IMAGE_BYTES)
        throw new AgentError('IMAGE_REFERENCE_TOO_LARGE', '参考图片超过 24 MiB。');
      // Inputs are normalized to PNG by the desktop adapter before this boundary.
      form.append(
        'image[]',
        new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
        `reference-${i}.png`,
      );
    }
    body = form;
  } else {
    body = JSON.stringify(common);
    headers['Content-Type'] = 'application/json';
  }
  let response: Response;
  try {
    response = await fetchImpl(
      `${connection.baseUrl}/images/${input.references.length ? 'edits' : 'generations'}`,
      {
        method: 'POST',
        headers,
        body,
        redirect: 'error',
        signal: AbortSignal.any([input.signal, AbortSignal.timeout(240_000)]),
      },
    );
  } catch {
    throw new AgentError(
      'IMAGE_CONNECTION_FAILED',
      '生图连接中断或超时；本次未自动重试，避免重复扣费。',
    );
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new AgentError(
      `IMAGE_HTTP_${response.status}`,
      `生图接口返回 HTTP ${response.status}；请检查接口权限、模型和额度。`,
    );
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = response.body?.getReader();
  if (!reader) throw new AgentError('IMAGE_INVALID_RESPONSE', '生图接口未返回图片。');
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 36 * 1024 * 1024)
        throw new AgentError('IMAGE_RESPONSE_TOO_LARGE', '生图响应超过大小限制。');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      data?: { b64_json?: unknown }[];
    };
    const encoded = data.data?.length === 1 ? data.data[0]?.b64_json : null;
    if (typeof encoded !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error();
    const image = Buffer.from(encoded, 'base64');
    if (
      image.length > MAX_IMAGE_BYTES ||
      !image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    )
      throw new Error();
    return image;
  } catch {
    throw new AgentError(
      'IMAGE_INVALID_RESPONSE',
      '生图接口必须返回一张 PNG 的 b64_json，未接收其他格式。',
    );
  }
}
