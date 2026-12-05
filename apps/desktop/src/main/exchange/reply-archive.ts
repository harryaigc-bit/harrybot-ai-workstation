import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { z } from 'zod';
import { inflateRawSync } from 'node:zlib';
import { TextDecoder } from 'node:util';
import AdmZip from 'adm-zip';
import {
  creativeMissingSchema, creativeSha, parseCreativeResult, type CreativeMissing, type CreativeResult,
} from './creative-pack-contract';
import {
  assistantAutofillPlanSchema,
  creativeReplyPatchesSchema,
  exchangeReplyManifestSchema,
  type AssistantAutofillPlan,
  type CreativeReplyPatches,
  type ExchangeReplyManifest,
} from '@hairuibo/shared-types';

const MiB = 1024 * 1024;
const maxReplyBytes = 32 * MiB;
const entryLimits: ReadonlyMap<string, number> = new Map([
  ['manifest.json', 0.5 * MiB],
  ['patches.json', maxReplyBytes],
  ['preview.md', 8 * MiB],
  ['douyin_submission_pure.md', 8 * MiB],
  ['assistant_autofill_plan.json', 0.5 * MiB],
  ['missing-items.json', 0.5 * MiB],
]);

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc >>> 0;
});

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]!;
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ExchangeReply {
  readonly manifest: ExchangeReplyManifest;
  readonly patches: CreativeReplyPatches;
  readonly previewMarkdown: string;
  readonly submissionMarkdown?: string;
  readonly autofillPlan?: AssistantAutofillPlan;
  readonly creative?: CreativeResult;
  readonly missing?: CreativeMissing;
}

function readReplyFile(file: string): Buffer {
  const fd = openSync(file, 'r');
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size < 1 || stat.size > maxReplyBytes)
      throw new Error('回执文件大小无效，最大为 32 MiB。');
    const result = Buffer.allocUnsafe(stat.size);
    for (let offset = 0; offset < result.length;) {
      const read = readSync(fd, result, offset, result.length - offset, null);
      if (!read) throw new Error('回执文件在读取时发生变化。');
      offset += read;
    }
    return result;
  } finally {
    closeSync(fd);
  }
}

/** No archive entries are written to disk. Preflight every entry before inflating any of them. */
export function decodeReplyArchive(bytes: Buffer): ExchangeReply {
  if (bytes.length < 22 || bytes.length > maxReplyBytes)
    throw new Error('回执文件大小无效，最大为 32 MiB。');
  let zip: AdmZip;
  try {
    zip = new AdmZip(bytes);
  } catch {
    throw new Error('无法读取 Gemini 回执压缩包。');
  }
  const entries = zip.getEntries();
  if (entries.length < 3 || entries.length > entryLimits.size)
    throw new Error('回执压缩包的文件清单不符合协议。');
  const names = new Set<string>();
  let total = 0;
  for (const entry of entries) {
    const name = entry.entryName;
    const limit = entryLimits.get(name);
    const header = entry.header;
    const mode = (entry.attr >>> 16) & 0xf000;
    total += header.size;
    if (
      limit === undefined || names.has(name) || entry.isDirectory ||
      (mode !== 0 && mode !== 0x8000) ||
      header.size < 1 || header.size > limit || total > maxReplyBytes ||
      header.compressedSize < 1 || header.compressedSize > bytes.length ||
      (header.method !== 0 && header.method !== 8) ||
      (header.flags & 0x2041) !== 0
    ) throw new Error('回执压缩包含有非法路径、文件类型或超出大小限制。');

    const offset = header.offset;
    if (offset < 0 || offset > bytes.length - 30 || bytes.readUInt32LE(offset) !== 0x04034b50)
      throw new Error('回执压缩包文件头无效。');
    const localNameLength = bytes.readUInt16LE(offset + 26);
    const localName = bytes.subarray(offset + 30, offset + 30 + localNameLength);
    if (!localName.equals(Buffer.from(name, 'ascii')) ||
      bytes.readUInt16LE(offset + 6) !== header.flags ||
      bytes.readUInt16LE(offset + 8) !== header.method)
      throw new Error('回执压缩包内的文件名或格式不一致。');
    names.add(name);
  }

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const decoded = new Map<string, Buffer>();
  const read = (name: string): string => {
    const cached = decoded.get(name);
    if (cached) return decoder.decode(cached);
    const entry = entries.find((value) => value.entryName === name);
    if (!entry) throw new Error(`回执缺少 ${name}。`);
    try {
      const compressed = entry.getCompressedData();
      const data = entry.header.method === 0 ? compressed :
        inflateRawSync(compressed, { maxOutputLength: entry.header.size });
      if (data.length !== entry.header.size || crc32(data) !== entry.header.crc)
        throw new Error('ZIP content mismatch');
      const text = decoder.decode(data);
      decoded.set(name, data);
      return text;
    } catch {
      throw new Error(`回执中的 ${name} 损坏或编码无效。`);
    }
  };
  return decodeReplyEntries(names, read, decoded);
}

function decodeReplyEntries(
  names: ReadonlySet<string>, read: (name: string) => string, decoded: ReadonlyMap<string, Buffer>,
): ExchangeReply {
  const parse = (name: string): unknown => {
    const json = read(name);
    try {
      return JSON.parse(json);
    } catch {
      throw new Error(`回执中的 ${name} 不是有效的 JSON。`);
    }
  };
  const envelope = parseCreativeResult(parse('manifest.json'));
  const manifest = exchangeReplyManifestSchema.safeParse(envelope.manifest);
  const patches = creativeReplyPatchesSchema.safeParse(parse('patches.json'));
  if (!manifest.success) throw new Error(`回执清单格式无效（${manifest.error.issues[0]?.path.join('.') || 'manifest'}）。`);
  if (!patches.success) throw new Error(`回执补丁格式无效（${patches.error.issues[0]?.path.join('.') || 'patches'}）。`);
  if (!envelope.creative && !manifest.data.validationReport.passed)
    throw new Error('Gemini 回执未通过自检，请修正后重新导出。');
  const previewMarkdown = read('preview.md');
  const needsSubmission = manifest.data.project.formatTrack === 'SHORT_DRAMA' &&
    Boolean(patches.data.screenplayPatches?.length);
  const submissionMarkdown = needsSubmission || names.has('douyin_submission_pure.md')
    ? read('douyin_submission_pure.md')
    : undefined;
  const plan = names.has('assistant_autofill_plan.json')
    ? assistantAutofillPlanSchema.safeParse(parse('assistant_autofill_plan.json'))
    : undefined;
  if (plan && !plan.success)
    throw new Error(`回填计划格式无效（${plan.error.issues[0]?.path.join('.') || 'steps'}）。`);
  let missing: CreativeMissing | undefined;
  if (envelope.creative) {
    const checked = creativeMissingSchema.safeParse(parse('missing-items.json'));
    if (!checked.success) throw new Error('回执缺项报告格式无效。');
    missing = checked.data;
    const declared = new Map(envelope.creative.files.map((file) => [file.path, file]));
    if (declared.size !== names.size - 1 || declared.size !== envelope.creative.files.length ||
        declared.has('manifest.json')) throw new Error('创作回执文件清单与 ZIP 不一致。');
    for (const name of names) {
      if (name === 'manifest.json') continue;
      read(name);
      const data = decoded.get(name)!;
      const file = declared.get(name);
      if (!file || file.bytes !== data.length || file.sha256 !== creativeSha(data))
        throw new Error('创作回执文件摘要校验失败。');
    }
  } else if (names.has('missing-items.json')) {
    throw new Error('缺项报告必须使用新版创作回执协议。');
  }
  return { manifest: manifest.data, patches: patches.data, previewMarkdown, submissionMarkdown, autofillPlan: plan?.data,
    creative: envelope.creative, missing };
}

const replyJsonSchema = z.object({
  'manifest.json': z.record(z.unknown()),
  'patches.json': z.record(z.unknown()),
  'preview.md': z.string().min(1),
  'douyin_submission_pure.md': z.string().min(1).optional(),
  'assistant_autofill_plan.json': z.record(z.unknown()).optional(),
  'missing-items.json': z.record(z.unknown()).optional(),
}).strict();

/** JSON uses the same field validation as ZIP, without requiring Gemini to execute a script. */
export function decodeReplyJson(bytes: Buffer): ExchangeReply {
  if (bytes.length < 1 || bytes.length > maxReplyBytes)
    throw new Error('回执文件大小无效，最大为 32 MiB。');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let raw: unknown;
  try {
    raw = JSON.parse(decoder.decode(bytes));
  } catch {
    throw new Error('回执不是有效的 UTF-8 JSON。');
  }
  const parsed = replyJsonSchema.safeParse(raw);
  if (!parsed.success) throw new Error('JSON 回执的文件字段不符合协议。');
  const { 'manifest.json': manifest, ...files } = parsed.data;
  const entries = new Map(Object.entries(files).map(([name, data]) => [
    name, Buffer.from(typeof data === 'string' ? data : JSON.stringify(data), 'utf8'),
  ]));
  if (Object.hasOwn(manifest, 'schema_version') && !Object.hasOwn(manifest, 'files')) {
    manifest['files'] = [...entries].map(([path, data]) => ({ path, bytes: data.length, sha256: creativeSha(data) }));
  }
  entries.set('manifest.json', Buffer.from(JSON.stringify(manifest), 'utf8'));
  let total = 0;
  for (const [name, data] of entries) {
    total += data.length;
    if (data.length > entryLimits.get(name)! || total > maxReplyBytes)
      throw new Error('JSON 回执的单项或总内容超过大小限制。');
  }
  return decodeReplyEntries(new Set(entries.keys()), (name) => {
    const data = entries.get(name);
    if (!data) throw new Error(`回执缺少 ${name}。`);
    return decoder.decode(data);
  }, entries);
}

export function readReplyArchive(path: string): ExchangeReply {
  if (/\.hbreply\.json$/iu.test(path)) return decodeReplyJson(readReplyFile(path));
  if (!/\.hbreply\.zip$/iu.test(path)) throw new Error('请选择 .hbreply.zip 或 .hbreply.json 回执。');
  return decodeReplyArchive(readReplyFile(path));
}
