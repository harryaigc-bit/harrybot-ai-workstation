import { createHash } from 'node:crypto';
import { z } from 'zod';
import { CREATIVE_CORE_VERSION, CREATIVE_KNOWLEDGE_VERSION, CREATIVE_PACK_VERSION } from '../../shared/creative-flow';
import type { ExchangeSnapshot } from './export-creative-pack';

const key = z.string().min(1).max(200);
const sha = z.string().regex(/^[0-9a-f]{64}$/u);
const fileList = z.array(z.object({
  path: z.string().min(1).max(240),
  bytes: z.number().int().safe().positive(),
  sha256: sha,
}).strict()).min(1).max(80);

export const creativeResultSchema = z.object({
  schema_version: z.literal(CREATIVE_PACK_VERSION),
  package_kind: z.literal('result'),
  request_id: key,
  work_id: key,
  platform: z.enum(['MOVIE', 'SHORT_DRAMA']),
  base_revision: z.number().int().safe().nonnegative(),
  core_version: z.literal(CREATIVE_CORE_VERSION),
  knowledge_bundle_version: z.literal(CREATIVE_KNOWLEDGE_VERSION),
  files: fileList,
  base_rev: z.record(key, sha),
}).strict();
export type CreativeResult = z.infer<typeof creativeResultSchema>;

export const creativeMissingSchema = z.object({
  missing: z.array(z.string().min(1).max(1_000)).max(300),
  media: z.array(z.object({
    kind: z.enum(['image', 'audio', 'video']),
    label: z.string().min(1).max(1_000),
    status: z.literal('missing'),
  }).strict()).max(300),
}).strict();
export type CreativeMissing = z.infer<typeof creativeMissingSchema>;

export function creativeSha(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function summarizeCreativeFiles(entries: readonly { entryName: string; getData(): Buffer }[]) {
  return entries.map((entry) => {
    const data = entry.getData();
    return { path: entry.entryName, bytes: data.length, sha256: creativeSha(data) };
  }).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

export function creativeEntityRevisions(snapshot: ExchangeSnapshot): Record<string, string> {
  const pairs: [string, unknown][] = [[snapshot.storyId, snapshot.brief]];
  for (const act of snapshot.outline.acts) {
    pairs.push([act.actId, act]);
    for (const sequence of act.sequences) for (const scene of sequence.scenes) {
      const blocks = snapshot.screenplay.documents.flatMap((document) =>
        document.blocks.filter((block) => block.sceneId === scene.sceneId));
      pairs.push([scene.sceneId, [scene, blocks]]);
    }
  }
  for (const character of snapshot.characters.formal) pairs.push([character.characterId, character]);
  for (const map of snapshot.map.links) pairs.push([map.id, map]);
  for (const asset of snapshot.assetPlans) {
    pairs.push([asset.id, asset]);
    for (const media of asset.media) pairs.push([media.assetId, media]);
  }
  return Object.fromEntries(pairs.map(([id, value]) => [id, creativeSha(JSON.stringify(value))]));
}

/** A v1 receiver sees the original manifest; the creative envelope is validated independently. */
export function parseCreativeResult(raw: unknown): { manifest: unknown; creative?: CreativeResult } {
  if (!raw || typeof raw !== 'object' || !('schema_version' in raw)) return { manifest: raw };
  const {
    schema_version, package_kind, request_id, work_id, platform, base_revision,
    core_version, knowledge_bundle_version, files, base_rev, ...manifest
  } = raw as Record<string, unknown>;
  const result = creativeResultSchema.safeParse({
    schema_version, package_kind, request_id, work_id, platform, base_revision,
    core_version, knowledge_bundle_version, files, base_rev,
  });
  if (!result.success) throw new Error('创作回执的版本、基线或文件清单无效。');
  return { manifest, creative: result.data };
}
