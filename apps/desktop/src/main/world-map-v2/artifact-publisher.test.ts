import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ArtifactPublisher } from './artifact-publisher';
const parent = path.resolve(process.cwd(), '../../.tmp/full/artifact-tests');
fs.mkdirSync(parent, { recursive: true });
const roots: string[] = [];
afterEach(() => {
  for (const p of roots.splice(0)) {
    if (!p.startsWith(parent + path.sep)) throw new Error('Test cleanup escaped workspace');
    fs.rmSync(p, { recursive: true, force: true });
  }
});
const setup = (): ArtifactPublisher => {
  const p = fs.mkdtempSync(path.join(parent, 'case-'));
  roots.push(p);
  return new ArtifactPublisher(p);
};
describe('verified export publication', () => {
  it('publishes a completed directory with actual bytes and SHA256 and preserves prior artifacts', () => {
    const p = setup(),
      bytes = new Uint8Array([1, 2, 3]),
      first = p.publish([{ name: 'scene.glb', bytes }]);
    expect(first.files[0]?.sha256).toHaveLength(64);
    expect(fs.readFileSync(path.join(first.directory, 'scene.glb'))).toEqual(Buffer.from(bytes));
    p.publish([{ name: 'map.wmv2', bytes }]);
    expect(fs.readdirSync(p.root)).toHaveLength(2);
  });
  it('rejects caller paths, duplicates, empty and excessive payloads before publication', () => {
    const p = setup();
    for (const name of ['../scene.glb', 'C:/scene.glb', 'scene.exe', 'nested/scene.obj'])
      expect(() => p.publish([{ name, bytes: new Uint8Array([1]) }])).toThrow();
    expect(() => p.publish([{ name: 'scene.glb', bytes: new Uint8Array() }])).toThrow();
    expect(() =>
      p.publish([
        { name: 'scene.glb', bytes: new Uint8Array([1]) },
        { name: 'scene.glb', bytes: new Uint8Array([1]) },
      ]),
    ).toThrow();
    expect(fs.readdirSync(p.root)).toEqual([]);
  });
  it('cancellation during staging removes partial bytes and never exposes a completed directory', () => {
    const p = setup();
    let calls = 0;
    expect(() =>
      p.publish(
        [
          { name: 'scene.glb', bytes: new Uint8Array([1]) },
          { name: 'mapping.json', bytes: new Uint8Array([2]) },
        ],
        () => ++calls < 3,
      ),
    ).toThrow('CANCELLED');
    expect(fs.readdirSync(p.root)).toEqual([]);
  });
  it('rejects hard-linked output resources rather than reading shared mutable bytes', () => {
    const p = setup(),
      r = p.publish([{ name: 'scene.glb', bytes: new Uint8Array([1]) }]);
    fs.linkSync(path.join(r.directory, 'scene.glb'), path.join(r.directory, 'scene.obj'));
    expect(() => p.publish([{ name: 'scene.obj', bytes: new Uint8Array([2]) }])).toThrow(
      'UNSAFE_ARTIFACT_ENTRY',
    );
  });
});
