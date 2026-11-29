import { CharacterService, CharacterAssetService } from '@hairuibo/character-core';
import { AssetRepository, AssetReferenceService } from '@hairuibo/asset-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import {
  PortfolioProductionService,
  PortfolioCharacterBindingService,
} from '@hairuibo/portfolio-production';
export function seedCharacterPortfolio(fixture) {
  const production = new PortfolioProductionService(fixture.db);
  let saved = production.createWork(fixture.projectId, 0, 'MOVIE', '角色作品');
  saved = production.createDivision(
    fixture.projectId,
    saved.revision,
    saved.state.works[0].id,
    '第一幕',
  );
  saved = production.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    600,
  );
  saved = production.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    300,
  );
  const characters = new CharacterService(fixture.db);
  const collection = characters.ensureDefaultCollection(fixture.projectId);
  const created = characters.createCharacter({
    projectId: fixture.projectId,
    collectionId: collection.id,
    name: '林澈',
    roleLabel: '调查员',
  });
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN9sAAAAASUVORK5CYII=',
    'base64',
  );
  mkdirSync(join(fixture.root, 'assets'), { recursive: true });
  writeFileSync(join(fixture.root, 'assets/face.png'), bytes);
  const face = new AssetRepository(fixture.db).create({
    projectId: fixture.projectId,
    type: 'IMAGE',
    name: '真实头像文件',
    mimeType: 'image/png',
    storagePath: 'assets/face.png',
    sizeBytes: bytes.length,
    hashSha256: createHash('sha256').update(bytes).digest('hex'),
  });
  new CharacterAssetService(fixture.db, new AssetReferenceService(fixture.db)).bindAssetToState(
    fixture.projectId,
    face.id,
    created.defaultState.id,
    'FACE_CLOSEUP',
  );
  return {
    production,
    saved,
    characters,
    created,
    face,
    service: new PortfolioCharacterBindingService(fixture.db),
  };
}
