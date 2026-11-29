import { beforeEach, afterEach, expect } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  LocationService,
} from '@hairuibo/database';
import { ProjectRepository, type Project } from '@hairuibo/project-core';
import { CharacterService, type Character, type CharacterState } from '@hairuibo/character-core';
import { StoryService, SceneService, type StoryScene } from '@hairuibo/story-engine';
import { ScriptService, type ScriptDocumentFull } from '@hairuibo/screenplay-engine';
import { AssetService, AssetVersionRepository } from '@hairuibo/asset-core';
import type { LocationRow } from '@hairuibo/database';
import type { PromptFactSelection } from '@hairuibo/prompt-domain';
import type { M08PromptFactReaders } from '../fact-contract';

/** Native fixture uses existing public services; never a second production fact owner. */
export function usePromptFactFixture(): {
  readonly root: string;
  readonly projectId: string;
  readonly character: Character;
  readonly projectDb: ReturnType<DatabaseClient['getDb']>;
  readonly state: CharacterState;
  readonly foreignCharacter: Character;
  readonly foreignState: CharacterState;
  readonly script: ScriptDocumentFull;
  readonly location: LocationRow;
  readonly scene: StoryScene;
  readonly readers: M08PromptFactReaders;
  readonly selection: PromptFactSelection;
  canonicalSnapshot(): unknown;
} {
  const base = resolve('../../.tmp/m09/fact-fixtures');
  let root: string;
  let client: DatabaseClient;
  let project: Project;
  let character: Character;
  let state: CharacterState;
  let foreignCharacter: Character;
  let foreignState: CharacterState;
  let script: ScriptDocumentFull;
  let location: LocationRow;
  let scene: StoryScene;
  let readers: M08PromptFactReaders;
  let selection: PromptFactSelection;

  beforeEach(() => {
    mkdirSync(base, { recursive: true });
    root = mkdtempSync(join(base, 'case-'));
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    const db = client.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    const projects = new ProjectRepository(db);
    project = projects.create({ name: 'A02真实事实', type: 'MOVIE', storagePath: root });
    const other = projects.create({ name: 'other scope', type: 'SHORT_DRAMA', storagePath: root });
    const characters = new CharacterService(db);
    const collection = characters.createCollection({ projectId: project.id, name: 'cast' });
    const created = characters.createCharacter({
      projectId: project.id,
      collectionId: collection.id,
      name: '林岚',
    });
    character = created.character;
    state = characters.updateState(project.id, created.defaultState.id, {
      baseSpeechStyleOverride: '',
      coreBiographyOverride: null,
    });
    const otherCollection = characters.createCollection({
      projectId: other.id,
      name: 'other cast',
    });
    const foreign = characters.createCharacter({
      projectId: other.id,
      collectionId: otherCollection.id,
      name: 'foreign',
    });
    foreignCharacter = foreign.character;
    foreignState = foreign.defaultState;
    const stories = new StoryService(db);
    const story = stories.createStory({ projectId: project.id, title: '雨棚' });
    const act = stories.createAct({ projectId: project.id, storyId: story.id, title: '一' });
    const sequence = stories.createSequence({
      projectId: project.id,
      actId: act.id,
      title: '等待',
    });
    const locations = new LocationService(db);
    location = locations.createLocation({
      projectId: project.id,
      name: '雨棚',
      description: '路灯照亮雨棚',
      dimensions: { width: 4, depth: 3, height: 2.5 },
    });
    const scenes = new SceneService(db);
    scene = scenes.createScene({
      projectId: project.id,
      sequenceId: sequence.id,
      title: '雨棚等待',
      locationId: location.id,
      summary: '将手机收入口袋',
    });
    const scripts = new ScriptService(db);
    const document = scripts.createDocument({
      projectId: project.id,
      storyId: story.id,
      title: '固定剧本',
    });
    scripts.addBlock(project.id, {
      documentId: document.id,
      sceneId: scene.id,
      index: 0,
      type: 'ACTION',
      text: '林岚阅读消息后，将手机收入口袋。',
    });
    script = scripts.getDocumentFull(document.id, project.id);
    const assets = new AssetService(db);
    const versions = new AssetVersionRepository(db);
    const unavailable = (): never => {
      throw new Error('This native fixture did not select a library/spatial record');
    };
    readers = {
      project: (id) => projects.findById(id),
      story: (id, projectId) => stories.getStory(id, projectId),
      scene: (id, projectId) => scenes.getScene(id, projectId),
      script: (id, projectId) => scripts.getDocumentFull(id, projectId),
      character: (projectId, id, stateId) => {
        const selected = characters.getCharacter(projectId, id);
        const selectedState = characters.getState(projectId, stateId ?? selected.defaultStateId);
        return {
          character: selected,
          state: selectedState,
          effective: characters.getEffectiveProfile(projectId, id, selectedState.id),
        };
      },
      location: (id, projectId) => locations.getLocation(id, projectId),
      environment: () => null,
      anchor: unavailable,
      blocking: unavailable,
      place: unavailable,
      route: unavailable,
      asset: (projectId, id) => {
        const asset = assets.get(projectId, id);
        return {
          asset,
          version: asset.currentVersionId ? versions.findById(asset.currentVersionId) : null,
        };
      },
      expression: unavailable,
      action: unavailable,
      dialogue: unavailable,
      idiom: unavailable,
    };
    selection = {
      storyId: story.id,
      sceneId: scene.id,
      scriptId: document.id,
      locationId: location.id,
      characters: [{ characterId: character.id, stateId: state.id }],
      assets: [],
    };
  });

  afterEach(() => {
    client.disconnect();
    if (root && root.startsWith(base + sep)) rmSync(root, { recursive: true, force: true });
  });

  return {
    get root() {
      return root;
    },
    get projectId() {
      return project.id;
    },
    get projectDb() {
      return client.getDb();
    },
    get character() {
      return character;
    },
    get state() {
      return state;
    },
    get foreignCharacter() {
      return foreignCharacter;
    },
    get foreignState() {
      return foreignState;
    },
    get script() {
      return script;
    },
    get location() {
      return location;
    },
    get scene() {
      return scene;
    },
    get readers() {
      return readers;
    },
    get selection() {
      return selection;
    },
    canonicalSnapshot() {
      return [
        't_project',
        't_character',
        't_character_state',
        't_story_scene',
        't_script_document',
        't_script_block',
        't_location',
      ].map((table) => client.getDb().prepare(`SELECT * FROM ${table} ORDER BY id`).all());
    },
  };
}
