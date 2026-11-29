import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { AgentError } from './contracts';

const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
export interface GeneratedImage {
  readonly bytes: Buffer;
  readonly extension: 'png' | 'jpg' | 'webp';
}
function mime(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';
  return null;
}
/** Only managed Codex output can be imported; renderer receives opaque IDs, never file access. */
export class CodexImages {
  constructor(
    private readonly directory: string,
    private readonly source: string,
  ) {}
  capture(result: string, savedPath: string): string {
    let bytes: Buffer;
    if (savedPath) {
      const root = realpathSync(this.source);
      const file = realpathSync(savedPath);
      const path = relative(root, file);
      if (!path || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path))
        throw new AgentError('CODEX_IMAGE_PATH', '生成图片不在 Codex 图片目录内。');
      const stat = statSync(file);
      if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES)
        throw new AgentError('CODEX_IMAGE_SIZE', '生成图片超过 32 MB 或格式无效。');
      bytes = readFileSync(file);
    } else {
      const encoded = result.replace(/^data:image\/(?:png|jpeg|webp);base64,/, '');
      if (
        !encoded ||
        encoded.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 ||
        !/^[A-Za-z0-9+/=\r\n]+$/.test(encoded)
      )
        throw new AgentError('CODEX_IMAGE_INVALID', 'Codex 未返回可读取的图片。');
      bytes = Buffer.from(encoded, 'base64');
    }
    if (bytes.length > MAX_IMAGE_BYTES || !mime(bytes))
      throw new AgentError('CODEX_IMAGE_INVALID', 'Codex 未返回受支持的 PNG、JPEG 或 WebP 图片。');
    mkdirSync(this.directory, { recursive: true });
    const id = randomUUID();
    writeFileSync(join(this.directory, id), bytes, { flag: 'wx' });
    return id;
  }
  read(id: string): string {
    const { bytes } = this.readBytes(id);
    return `data:${mime(bytes)};base64,${bytes.toString('base64')}`;
  }
  readBytes(id: string): GeneratedImage {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
      throw new AgentError('CODEX_IMAGE_INVALID', '图片编号无效。');
    return this.readImage(join(this.directory, id));
  }
  readThreadImage(threadId: string, fileName: string): GeneratedImage {
    if (
      !/^[\da-f-]{36}$/i.test(threadId) ||
      !/^exec-[\da-f-]{36}\.(?:png|jpe?g|webp)$/i.test(fileName)
    )
      throw new AgentError('CODEX_IMAGE_INVALID', '请提供当前对话生成的图片文件名。');
    try {
      const root = realpathSync(this.source);
      const file = realpathSync(join(root, threadId, fileName));
      if (relative(root, file) !== join(threadId, fileName))
        throw new AgentError('CODEX_IMAGE_FORBIDDEN', '只能读取当前对话生成的图片。');
      return this.readImage(file);
    } catch (error) {
      if (error instanceof AgentError) throw error;
      throw new AgentError('CODEX_IMAGE_UNAVAILABLE', '当前对话没有这张生成图片。');
    }
  }
  private readImage(file: string): GeneratedImage {
    const stat = statSync(file);
    if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES)
      throw new AgentError('CODEX_IMAGE_SIZE', '图片超过 32 MB。');
    const bytes = readFileSync(file);
    const type = mime(bytes);
    if (!type) throw new AgentError('CODEX_IMAGE_INVALID', '图片格式无效。');
    return {
      bytes,
      extension: type === 'image/jpeg' ? 'jpg' : type === 'image/webp' ? 'webp' : 'png',
    };
  }
}
