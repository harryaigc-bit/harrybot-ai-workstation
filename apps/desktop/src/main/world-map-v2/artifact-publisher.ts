import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
const hash = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
export interface PublishedArtifact {
  id: string;
  directory: string;
  files: { name: string; bytes: number; sha256: string }[];
}
/** Trusted Main-owned directory. Input names cannot select paths. Publication is one rename. */
export class ArtifactPublisher {
  readonly root: string;
  constructor(root: string) {
    if (!path.isAbsolute(root)) throw new Error('ARTIFACT_ROOT_ABSOLUTE');
    this.root = path.resolve(root);
    this.safe(true);
    fs.mkdirSync(this.root, { recursive: true });
    this.safe();
  }
  private safe(missing = false): void {
    let p = path.parse(this.root).root;
    for (const part of this.root.slice(p.length).split(path.sep).filter(Boolean)) {
      p = path.join(p, part);
      if (missing && !fs.existsSync(p)) continue;
      const s = fs.lstatSync(p);
      if (!s.isDirectory() || s.isSymbolicLink()) throw new Error('UNSAFE_ARTIFACT_ROOT');
    }
  }
  publish(input: unknown, active: () => boolean = () => true): PublishedArtifact {
    this.safe();
    if (!active()) throw new Error('CANCELLED');
    if (!Array.isArray(input) || !input.length || input.length > 32)
      throw new Error('ARTIFACT_FILE_BUDGET');
    const files = (input as unknown[]).map((file) => {
      if (
        typeof file !== 'object' ||
        file === null ||
        !('name' in file) ||
        typeof file.name !== 'string' ||
        !('bytes' in file) ||
        !(file.bytes instanceof Uint8Array) ||
        Object.keys(file).some((k) => !['name', 'bytes'].includes(k))
      )
        throw new Error('INVALID_ARTIFACT_FILE');
      return { name: file.name, bytes: file.bytes };
    });
    const names = new Set<string>();
    let total = 0;
    for (const file of files) {
      if (
        !/^(?:scene\.(?:glb|gltf|obj|mtl)|mapping\.json|texture_\d+\.png|map\.wmv2)$/.test(
          file.name,
        ) ||
        names.has(file.name)
      )
        throw new Error('UNSAFE_ARTIFACT_NAME');
      if (!(file.bytes instanceof Uint8Array) || !file.bytes.length)
        throw new Error('INVALID_ARTIFACT_BYTES');
      names.add(file.name);
      total += file.bytes.length;
    }
    if (total > 64 * 1024 * 1024) throw new Error('ARTIFACT_BYTE_BUDGET');
    let used = 0,
      count = 0;
    for (const entry of fs.readdirSync(this.root)) {
      if (!/^[0-9a-f-]{36}(?:\.tmp)?$/.test(entry)) throw new Error('UNSAFE_ARTIFACT_ENTRY');
      const dir = path.join(this.root, entry),
        s = fs.lstatSync(dir);
      if (!s.isDirectory() || s.isSymbolicLink()) throw new Error('UNSAFE_ARTIFACT_ENTRY');
      for (const name of fs.readdirSync(dir)) {
        const stat = fs.lstatSync(path.join(dir, name));
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
          throw new Error('UNSAFE_ARTIFACT_ENTRY');
        used += stat.size;
        if (++count > 8192) throw new Error('ARTIFACT_DISK_BUDGET');
      }
    }
    if (used + total > 512 * 1024 * 1024) throw new Error('ARTIFACT_DISK_BUDGET');
    const id = randomUUID(),
      stage = path.join(this.root, id + '.tmp'),
      target = path.join(this.root, id),
      written: string[] = [];
    fs.mkdirSync(stage);
    let published = false;
    try {
      const records = files.map((file) => {
        if (!active()) throw new Error('CANCELLED');
        this.safe();
        const destination = path.join(stage, file.name),
          descriptor = fs.openSync(destination, 'wx', 0o600);
        written.push(destination);
        try {
          fs.writeFileSync(descriptor, file.bytes);
          fs.fsyncSync(descriptor);
        } finally {
          fs.closeSync(descriptor);
        }
        const stat = fs.lstatSync(destination);
        if (
          !stat.isFile() ||
          stat.isSymbolicLink() ||
          stat.nlink !== 1 ||
          hash(fs.readFileSync(destination)) !== hash(file.bytes)
        )
          throw new Error('ARTIFACT_VERIFICATION');
        return { name: file.name, bytes: file.bytes.length, sha256: hash(file.bytes) };
      });
      if (!active()) throw new Error('CANCELLED');
      this.safe();
      fs.renameSync(stage, target);
      published = true;
      return { id, directory: target, files: records };
    } finally {
      if (!published) {
        for (const file of written) if (fs.existsSync(file)) fs.unlinkSync(file);
        fs.rmdirSync(stage);
      }
    }
  }
}
