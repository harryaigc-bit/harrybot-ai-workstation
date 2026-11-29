import { describe, expect, it } from 'vitest';
import { generateImageView, generateProductionReference } from './image-provider';
describe('image adapter', () => {
  it('requests one landscape sheet with a face close-up and headless neckless front body in the same generation', async () => {
    let calls = 0;
    await generateImageView(
      connection,
      {
        view: 'sheet',
        description: 'same character',
        references: [],
        signal: new AbortController().signal,
      },
      async (_url, init) => {
        calls++;
        const body = JSON.parse(String(init?.body));
        expect(body.n).toBe(1);
        expect(body.size).toBe('1536x1024');
        expect(body.prompt).toContain('NO HEAD AND NO NECK');
        expect(body.prompt).toContain('left 43%');
        return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }));
      },
    );
    expect(calls).toBe(1);
  });
  const connection = {
    baseUrl: 'https://example.test/v1',
    model: 'gpt-image-1',
    secret: 'do-not-expose',
  };
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS0cAAAAASUVORK5CYII=',
    'base64',
  );
  it('uses edit multipart with reference and requests exactly one view', async () => {
    let calls = 0;
    const result = await generateImageView(
      connection,
      {
        view: 'side',
        description: 'black coat',
        references: [png],
        signal: new AbortController().signal,
      },
      async (url, init) => {
        calls++;
        expect(String(url)).toBe('https://example.test/v1/images/edits');
        const form = init?.body as FormData;
        expect(form.getAll('image[]')).toHaveLength(1);
        expect(form.get('prompt')).toContain('side');
        expect(form.get('n')).toBe('1');
        return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }));
      },
    );
    expect(result).toEqual(png);
    expect(calls).toBe(1);
  });
  it('never retries paid calls or leaks provider body / secret', async () => {
    let calls = 0;
    await expect(
      generateImageView(
        connection,
        {
          view: 'front',
          description: 'test',
          references: [],
          signal: new AbortController().signal,
        },
        async () => {
          calls++;
          return new Response('do-not-expose', { status: 401 });
        },
      ),
    ).rejects.toMatchObject({ code: 'IMAGE_HTTP_401' });
    expect(calls).toBe(1);
  });
  it.each([
    ['SCENE', '1536x1024', 'environment'],
    ['PROP', '1024x1024', 'prop'],
  ] as const)(
    'requests one %s image with the supplied visual description',
    async (kind, size, wording) => {
      const image = await generateProductionReference(
        connection,
        { kind, description: '雨湿的石桥', signal: new AbortController().signal },
        async (url, init) => {
          expect(String(url)).toBe('https://example.test/v1/images/generations');
          const body = JSON.parse(String(init?.body));
          expect(body).toMatchObject({ model: connection.model, size, n: 1 });
          expect(body.prompt).toContain(wording);
          expect(body.prompt).toContain('雨湿的石桥');
          return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }));
        },
      );
      expect(image).toEqual(png);
    },
  );

  it('rejects URL-only responses instead of fetching arbitrary provider URLs', async () => {
    await expect(
      generateImageView(
        connection,
        {
          view: 'front',
          description: 'test',
          references: [],
          signal: new AbortController().signal,
        },
        async () => new Response(JSON.stringify({ data: [{ url: 'http://localhost/private' }] })),
      ),
    ).rejects.toMatchObject({ code: 'IMAGE_INVALID_RESPONSE' });
  });
});
