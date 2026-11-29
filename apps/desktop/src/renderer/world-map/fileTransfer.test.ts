/**
 * Object-URL lifecycle of the export download (M08-B17).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { downloadTextFile } from './fileTransfer';

interface FakeLink {
  href: string;
  download: string;
  click: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
}

describe('downloadTextFile', () => {
  let link: FakeLink;
  let appended: unknown[];
  let created: string[];
  let revoked: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    link = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
    appended = [];
    created = [];
    revoked = [];
    vi.stubGlobal('document', {
      createElement: vi.fn(() => link),
      body: { appendChild: (node: unknown) => appended.push(node) },
    });
    let n = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:test/${++n}`;
      created.push(url);
      return url;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
      revoked.push(url);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('downloads under the file-name hint and releases the object URL afterwards', () => {
    downloadTextFile('Realm.hairuibo-map.json', '{"a":1}');
    expect(link.download).toBe('Realm.hairuibo-map.json');
    expect(link.href).toBe(created[0]);
    expect(link.click).toHaveBeenCalledTimes(1);
    expect(link.remove).toHaveBeenCalledTimes(1);
    expect(appended).toEqual([link]);
    expect(revoked).toEqual([]); // not before the browser started the download
    vi.runAllTimers();
    expect(revoked).toEqual(created);
  });

  it('releases the object URL even when starting the download fails', () => {
    link.click.mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => downloadTextFile('x.json', '{}')).toThrow('blocked');
    expect(link.remove).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(revoked).toEqual(created);
  });

  it('repeated exports leave no object URL behind', () => {
    for (let i = 0; i < 25; i++) downloadTextFile(`m${i}.json`, '{}');
    vi.runAllTimers();
    expect(created).toHaveLength(25);
    expect(revoked.sort()).toEqual([...created].sort());
  });
});
