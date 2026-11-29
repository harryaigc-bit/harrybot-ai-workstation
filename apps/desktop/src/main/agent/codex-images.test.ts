import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { CodexImages } from './codex-images';

describe('managed Codex images', () => {
  it('copies managed image outputs into app storage and rejects arbitrary paths/IDs', () => {
    const root = mkdtempSync(join(tmpdir(), 'hrb-codex-images-'));
    try {
      const source = join(root, 'generated_images');
      mkdirSync(source);
      const bytes = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+afo0AAAAASUVORK5CYII=',
        'base64',
      );
      const file = join(source, 'image.png');
      writeFileSync(file, bytes);
      const store = new CodexImages(join(root, 'app-images'), source);
      const id = store.capture('', file);
      expect(store.read(id)).toBe(`data:image/png;base64,${bytes.toString('base64')}`);
      writeFileSync(join(root, 'outside.png'), bytes);
      expect(() => store.capture('', join(root, 'outside.png'))).toThrow();
      expect(() => store.read('../outside.png')).toThrow();
      expect(() => store.capture('<svg/>', '')).toThrow();
      expect(store.read(store.capture(bytes.toString('base64'), ''))).toBe(store.read(id));
      const threadId = randomUUID();
      const basename = `exec-${randomUUID()}.png`;
      mkdirSync(join(source, threadId));
      writeFileSync(join(source, threadId, basename), bytes);
      expect(store.readThreadImage(threadId, basename)).toEqual({ bytes, extension: 'png' });
      expect(() => store.readThreadImage(threadId, join('..', basename))).toThrow();
      expect(() => store.readThreadImage(randomUUID(), basename)).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
