import { expect, it } from 'vitest';
import { writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { AssetRepository, AssetService } from '@hairuibo/asset-core';
import { usePromptFactFixture } from './testing/fact-fixture';
import { readPromptFacts, resolvePromptAssets, readPromptMedia } from './index';

const resolve = resolvePromptAssets;
const readMedia = readPromptMedia;
const fixture = usePromptFactFixture();
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6nqIAAAAASUVORK5CYII=',
  'base64',
);

function asset(name = 'person.png', type = 'IMAGE', mimeType = 'image/png') {
  // Header-only metadata fixtures test reference ownership, not vendor decoding.
  const bytes =
    mimeType === 'video/mp4'
      ? Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex')
      : mimeType === 'audio/wav'
        ? Buffer.from(
            '524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000',
            'hex',
          )
        : png;
  const relative = join('assets', name);
  mkdirSync(join(fixture.root, 'assets'), { recursive: true });
  writeFileSync(join(fixture.root, relative), bytes);
  const record = new AssetRepository(fixture.projectDb).create({
    projectId: fixture.projectId,
    name,
    type,
    mimeType,
    storagePath: relative,
    sizeBytes: bytes.length,
    hashSha256: createHash('sha256').update(bytes).digest('hex'),
  });
  return new AssetService(fixture.projectDb).get(fixture.projectId, record.id);
}

it.each([
  'image',
  'video',
  'audio',
  'character',
  'scene',
  'object',
  'costume',
  'action',
  'expression',
] as const)(
  'validates the official neutral %s reference contract with stable original asset identity',
  async (type) => {
    expect(resolve).toBeTypeOf('function');
    const media =
      type === 'video'
        ? asset('source.mp4', 'VIDEO', 'video/mp4')
        : type === 'audio'
          ? asset('source.wav', 'AUDIO', 'audio/wav')
          : asset();
    const facts = await readPromptFacts(
      fixture.projectId,
      { ...fixture.selection, assets: [media.assetId] },
      fixture.readers,
    );
    const selection = [
      {
        owner: 'asset',
        id: media.assetId,
        type,
        role: { role: 'subject', purpose: '用户明确选择的导演用途' },
        subjectBindings: [fixture.character.id],
      },
    ];
    const bridge = await resolve(facts, selection);
    expect(bridge.assetContext.assets[0]).toMatchObject({
      id: media.assetId,
      type,
      source: { id: media.assetId, sourceType: 'project' },
    });
    expect(bridge.sourceProvenance[0]?.sourceId).toBe(media.assetId);
    expect(JSON.stringify(bridge)).not.toMatch(
      /ref2va|<(?:Subject|Picture|Video|Audio) \d+>|storagePath/,
    );
    expect(facts.assets[0]?.value.asset.storagePath).toBe(media.storagePath);
  },
);

it('rejects missing/borrowed sources, invented bindings, invalid roles and duplicate references', async () => {
  expect(resolve).toBeTypeOf('function');
  const media = asset();
  const facts = await readPromptFacts(
    fixture.projectId,
    { ...fixture.selection, assets: [media.assetId] },
    fixture.readers,
  );
  const reference = { owner: 'asset', id: media.assetId, type: 'image', role: { role: 'subject' } };
  await expect(resolve(facts, [{ ...reference, id: randomUUID() }])).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0002',
  });
  await expect(
    resolve(facts, [{ ...reference, role: { role: 'h3-reference' } }]),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0001' });
  await expect(
    resolve(facts, [{ ...reference, subjectBindings: [fixture.foreignCharacter.id] }]),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0004' });
  await expect(resolve(facts, [reference, reference])).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0001',
  });
  const borrowed = globalThis.structuredClone(facts);
  if (borrowed.assets[0])
    borrowed.assets[0].value.asset = { ...borrowed.assets[0].value.asset, projectId: randomUUID() };
  await expect(resolve(borrowed, [reference])).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0004',
  });
});

it('reads actual bounded source bytes and rejects changed hash, missing files, traversal and junctions', async () => {
  expect(readMedia).toBeTypeOf('function');
  const media = asset();
  const result = await readMedia(fixture.projectId, media, fixture.root);
  expect(result).toEqual({ kind: 'image', mimeType: 'image/png', data: png.toString('base64') });
  await expect(readMedia(fixture.projectId, media, fixture.root, 1)).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0013',
  });
  await expect(
    readMedia(fixture.projectId, { ...media, hashSha256: 'changed' }, fixture.root),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0013' });
  await expect(
    readMedia(fixture.projectId, { ...media, storagePath: 'assets/missing.png' }, fixture.root),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0013' });
  await expect(
    readMedia(fixture.projectId, { ...media, storagePath: '../outside.png' }, fixture.root),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0013' });
  const target = join(fixture.root, 'assets');
  symlinkSync(target, join(fixture.root, 'linked-assets'), 'junction');
  await expect(
    readMedia(
      fixture.projectId,
      { ...media, storagePath: 'linked-assets/person.png' },
      fixture.root,
    ),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0013' });
});

it('falls back to generationPrompt / visualDescription in asset metadata when description is null', async () => {
  const bytes = png;
  const relative = join('assets', 'meta-fallback.png');
  mkdirSync(join(fixture.root, 'assets'), { recursive: true });
  writeFileSync(join(fixture.root, relative), bytes);
  const record = new AssetRepository(fixture.projectDb).create({
    projectId: fixture.projectId,
    name: 'meta-fallback.png',
    type: 'IMAGE',
    mimeType: 'image/png',
    storagePath: relative,
    sizeBytes: bytes.length,
    hashSha256: createHash('sha256').update(bytes).digest('hex'),
    metadata: JSON.stringify({ generationPrompt: '暴雨夜霓虹渡轮站远景，冷青色月光与湿滑石板' }),
  });
  const media = new AssetService(fixture.projectDb).get(fixture.projectId, record.id);
  const facts = await readPromptFacts(
    fixture.projectId,
    { ...fixture.selection, assets: [media.assetId] },
    fixture.readers,
  );
  const bridge = await resolve(facts, [
    { owner: 'asset', id: media.assetId, type: 'image', role: { role: 'environment-reference' } },
  ]);
  expect(bridge.materials[0]?.description).toBe('暴雨夜霓虹渡轮站远景，冷青色月光与湿滑石板');
});
