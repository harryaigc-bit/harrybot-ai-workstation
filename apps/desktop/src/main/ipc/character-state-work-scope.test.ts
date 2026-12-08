import { describe, expect, it } from 'vitest';
import { CharacterService } from '@hairuibo/character-core';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { validateCharacterStateWorkScope } from './character-state-work-scope';

const actions = ['createCharacterState', 'updateCharacterState', 'copyCharacterState', 'setDefaultCharacterState', 'deleteCharacterState'];
describe('local state mutations require explicit work scope', () => {
  const fixture = useWorkspaceFixture();
  it.each(actions)('rejects missing storyId for %s', (action) => {
    expect(() => validateCharacterStateWorkScope(fixture.db, fixture.projectId, action, {} as never))
      .toThrow(/storyId/);
  });
  it.each(actions)('rejects another work for %s', (action) => {
    const works = new WorkLinkService(fixture.db);
    const first = works.createWithCategory(fixture.projectId, 'first', 'MOVIE');
    const second = works.createWithCategory(fixture.projectId, 'second', 'MOVIE');
    const role = new CharacterService(fixture.db).createCharacter({ projectId: fixture.projectId, collectionId: first.collectionId!, name: 'role' });
    expect(() => validateCharacterStateWorkScope(fixture.db, fixture.projectId, action, {
      storyId: second.storyId, characterId: role.character.id,
      stateId: role.defaultState.id, sourceStateId: role.defaultState.id,
    })).toThrow();
  });
  it('allows matching work scope', () => {
    const work = new WorkLinkService(fixture.db).createWithCategory(fixture.projectId, 'work', 'MOVIE');
    const role = new CharacterService(fixture.db).createCharacter({ projectId: fixture.projectId, collectionId: work.collectionId!, name: 'role' });
    expect(() => validateCharacterStateWorkScope(fixture.db, fixture.projectId, 'updateCharacterState', {
      storyId: work.storyId, stateId: role.defaultState.id,
    })).not.toThrow();
  });
});
