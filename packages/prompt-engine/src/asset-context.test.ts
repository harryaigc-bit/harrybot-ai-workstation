import { expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { AssetRepository } from '@hairuibo/asset-core';
import type { PromptConfiguration } from '@hairuibo/prompt-domain';
import { usePromptFactFixture } from './testing/fact-fixture';
import {
  readPromptFacts,
  buildPromptContext,
  resolvePromptAssets,
  readPromptMedia,
  attachPromptAssets,
} from './index';

const attach = attachPromptAssets;
const fixture = usePromptFactFixture();
const config: PromptConfiguration = {
  professionalLevel: 'director',
  tokenMode: 'balanced',
  generationMode: 'i2v',
  targetModel: 'minimax_h3',
  modelVersion: 'h3',
  outputMode: 'hairuibo_native_h3',
};

it('attaches bounded real image bytes to an explicit neutral input slot without changing canonical facts', async () => {
  expect(attach).toBeTypeOf('function');
  mkdirSync(join(fixture.root, 'assets'));
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6nqIAAAAASUVORK5CYII=',
    'base64',
  );
  writeFileSync(join(fixture.root, 'assets/person.png'), bytes);
  const asset = new AssetRepository(fixture.projectDb).create({
    projectId: fixture.projectId,
    type: 'IMAGE',
    name: '参考图',
    mimeType: 'image/png',
    storagePath: 'assets/person.png',
    sizeBytes: bytes.length,
    hashSha256: createHash('sha256').update(bytes).digest('hex'),
  });
  const facts = await readPromptFacts(
    fixture.projectId,
    { ...fixture.selection, assets: [asset.id] },
    fixture.readers,
  );
  const context = await buildPromptContext(facts, { kind: 'SCRIPT' }, config);
  const bridge = await resolvePromptAssets(facts, [
    {
      owner: 'asset',
      id: asset.id,
      type: 'character',
      role: { role: 'character-reference', purpose: '人物身份参考' },
      subjectBindings: [fixture.character.id],
    },
  ]);
  const selected = facts.assets[0];
  expect(selected).toBeDefined();
  if (!selected) return;
  const reader = async (): Promise<Awaited<ReturnType<typeof readPromptMedia>>> =>
    readPromptMedia(fixture.projectId, selected.value.asset, fixture.root);
  const ready = await attach(
    context,
    bridge,
    [{ materialId: asset.id, slot: 'inputImage', referencePurpose: 'identity' }],
    reader,
  );
  expect(ready.coreContext.materials.inputImage?.modelInput?.data).toBe(bytes.toString('base64'));
  expect(ready.coreContext.materials.inputImage?.subjectBindings).toEqual([fixture.character.id]);
  expect(ready.assetContext).toEqual(bridge.assetContext);
  expect(ready.sourceFingerprint).not.toBe(context.sourceFingerprint);
  expect(ready.script?.parsed).toEqual(context.script?.parsed);
  expect(JSON.stringify(ready.coreContext)).not.toMatch(/ref2va|<Subject|storagePath|projectRoot/);
  expect(context.coreContext.materials.inputImage).toBeUndefined();
  await expect(attach(context, bridge, [], reader)).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0001',
  });
  await expect(
    attach(context, bridge, [{ materialId: asset.id, slot: 'sourceVideo' }], reader),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0001' });
});
