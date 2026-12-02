import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fixture, authority, request } from './fixtures.test-support';
import { exportNativePackage } from './native-package';
import { GlobalTemplateLibrary } from './template-library';
describe('immutable independent global templates', () => {
  it('stores content-addressed portable packages and creates independent project copies', () => {
    const original = fixture(),
      a = fixture(),
      b = fixture();
    try {
      original.store.save(authority, request(3));
      const bytes = exportNativePackage(authority, original.store),
        library = new GlobalTemplateLibrary(path.join(original.directory, 'templates'));
      const template = library.add('My terrain', bytes);
      expect(library.list()).toEqual([template]);
      const leftByOldPublisher = path.join(library.root, randomUUID() + '.tmp');
      fs.linkSync(path.join(library.root, template.hash + '.wmv2'), leftByOldPublisher);
      expect(Buffer.from(new GlobalTemplateLibrary(library.root).read(template.id)).equals(Buffer.from(bytes))).toBe(true);
      expect(fs.existsSync(leftByOldPublisher)).toBe(false);
      const target = () => ({
          ...authority,
          projectId: randomUUID(),
          worldMapId: randomUUID(),
          documentId: randomUUID(),
          sessionEpoch: randomUUID(),
        }),
        aa = target(),
        bb = target();
      library.instantiate(template.id, a.db, a.store, aa);
      library.instantiate(template.id, b.db, b.store, bb);
      const first = a.store.load(aa),
        second = b.store.load(bb);
      expect(first.samples).toEqual(second.samples);
      expect(first.terrain.identity).not.toEqual(second.terrain.identity);
      expect(first.terrain.regionId).not.toBe(second.terrain.regionId);
      bytes.fill(255);
      const detached = library.read(template.id);
      detached.fill(33);
      expect(library.read(template.id)[0]).toBe(80);
      a.store.save(aa, {
        ...request(9, 1),
        sessionEpoch: aa.sessionEpoch,
        snapshot: { ...first, samples: first.samples },
      });
      expect(library.read(template.id)[0]).toBe(80);
      expect(b.store.list(bb)).toHaveLength(1);
    } finally {
      original.close();
      a.close();
      b.close();
    }
  });
  it('rejects unsafe IDs, corrupt immutable files, cancelled addition and invalid packages', () => {
    const f = fixture();
    try {
      f.store.save(authority, request());
      const library = new GlobalTemplateLibrary(path.join(f.directory, 'templates')),
        bytes = exportNativePackage(authority, f.store),
        item = library.add('one', bytes);
      expect(() => library.read('../secret')).toThrow();
      expect(() => library.add('broken', new Uint8Array([1, 2]))).toThrow();
      const controller = new AbortController();
      controller.abort();
      expect(() => library.add('cancelled', bytes, { signal: controller.signal })).toThrow(
        /CANCELLED/,
      );
      fs.writeFileSync(path.join(library.root, `${item.hash}.wmv2`), Buffer.from('corrupted'));
      expect(() => library.read(item.id)).toThrow();
    } finally {
      f.close();
    }
  });
  it('rejects symlink roots instead of following a template library alias', () => {
    const f = fixture();
    try {
      const real = path.join(f.directory, 'real');
      fs.mkdirSync(real);
      const alias = path.join(f.directory, 'alias');
      fs.symlinkSync(real, alias, process.platform === 'win32' ? 'junction' : 'dir');
      expect(() => new GlobalTemplateLibrary(alias)).toThrow(/UNSAFE/);
    } finally {
      f.close();
    }
  });
});
