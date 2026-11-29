import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectRepository } from '@hairuibo/project-core';
import { CharacterService } from '@hairuibo/character-core';
import { StoryService, SceneService } from '@hairuibo/story-engine';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { LocationService } from '@hairuibo/database';
import { AssetRepository, AssetService, AssetVersionRepository } from '@hairuibo/asset-core';

/** Fixed authored native records and a real PNG, shared by all three profile cases. */
export function createCreativeProfileSources(db, projectId, root) {
  const projects = new ProjectRepository(db),
    characters = new CharacterService(db);
  const collection = characters.createCollection({ projectId, name: '固定人物' });
  const created = characters.createCharacter({
    projectId,
    collectionId: collection.id,
    name: '林岚',
  });
  characters.updateState(projectId, created.defaultState.id, {
    baseRelationshipNotesOverride: '林梅是林岚的妹妹，此场在画外等待。',
    coreBiographyOverride: '林岚收到妹妹的消息，等待再决定。',
  });
  const stories = new StoryService(db),
    scenes = new SceneService(db),
    scripts = new ScriptService(db);
  const story = stories.createStory({ projectId, title: '固定雨棚故事' });
  const act = stories.createAct({ projectId, storyId: story.id, title: '第一幕' });
  const sequence = stories.createSequence({ projectId, actId: act.id, title: '等待' });
  const locations = new LocationService(db);
  const location = locations.createLocation({
    projectId,
    name: '雨棚',
    description: '路灯照亮雨棚，雨声持续。',
  });
  const scene = scenes.createScene({
    projectId,
    sequenceId: sequence.id,
    title: '雨棚等待',
    locationId: location.id,
    summary: '林岚阅读消息后，将手机收入口袋，等待再决定。',
  });
  const script = scripts.createDocument({ projectId, storyId: story.id, title: '固定标准剧本' });
  const lines = [
    ['SCENE_HEADING', 'EXT. 雨棚 - NIGHT'],
    ['CHARACTER', '林岚：'],
    ['DIALOGUE', '我看到了。'],
    ['ACTION', '\n林岚阅读消息后，将手机收入口袋，安静等待。'],
  ];
  lines.forEach(([type, text], index) =>
    scripts.addBlock(projectId, { documentId: script.id, sceneId: scene.id, index, type, text }),
  );
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6nqIAAAAASUVORK5CYII=',
    'base64',
  );
  mkdirSync(join(root, 'assets'), { recursive: true });
  writeFileSync(join(root, 'assets', 'fixed.png'), png);
  const asset = new AssetRepository(db).create({
    projectId,
    name: '固定人物参考',
    type: 'IMAGE',
    mimeType: 'image/png',
    storagePath: 'assets/fixed.png',
    sizeBytes: png.length,
    hashSha256: createHash('sha256').update(png).digest('hex'),
  });
  const assets = new AssetService(db),
    versions = new AssetVersionRepository(db);
  const unused = () => {
    throw new Error('Unselected source must not be read');
  };
  const readers = {
    project: (id) => projects.findById(id),
    story: (id, owner) => stories.getStory(id, owner),
    scene: (id, owner) => scenes.getScene(id, owner),
    script: (id, owner) => scripts.getDocumentFull(id, owner),
    character: (owner, id, stateId) => {
      const character = characters.getCharacter(owner, id);
      const state = characters.getState(owner, stateId ?? character.defaultStateId);
      return { character, state, effective: characters.getEffectiveProfile(owner, id, state.id) };
    },
    location: (id, owner) => locations.getLocation(id, owner),
    environment: () => null,
    asset: (owner, id) => {
      const value = assets.get(owner, id);
      return {
        asset: value,
        version: value.currentVersionId ? versions.findById(value.currentVersionId) : null,
      };
    },
    anchor: unused,
    blocking: unused,
    place: unused,
    route: unused,
    expression: unused,
    action: unused,
    dialogue: unused,
    idiom: unused,
  };
  return {
    readers,
    selection: {
      storyId: story.id,
      sceneId: scene.id,
      scriptId: script.id,
      locationId: location.id,
      characters: [{ characterId: created.character.id, stateId: created.defaultState.id }],
      assets: [asset.id],
    },
    asset: assets.get(projectId, asset.id),
    characterId: created.character.id,
    assetSelections: [
      {
        owner: 'asset',
        id: asset.id,
        type: 'image',
        role: { role: 'subject', purpose: '固定人物外观参考' },
        subjectBindings: [created.character.id],
      },
    ],
    placements: [{ materialId: asset.id, slot: 'inputImage' }],
    snapshot: () =>
      [
        't_project',
        't_character',
        't_character_state',
        't_story_scene',
        't_script_document',
        't_script_block',
        't_location',
        't_asset',
        't_asset_version',
      ].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()),
  };
}
