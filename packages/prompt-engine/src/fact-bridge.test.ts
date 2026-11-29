import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { PromptFactSelection } from '@hairuibo/prompt-domain';
import { usePromptFactFixture } from './testing/fact-fixture';

import { readPromptFacts, projectPromptFacts } from './index';

describe('A02 one sourced public-service fact bridge', () => {
  const fixture = usePromptFactFixture();

  it('retains real selected facts, stable IDs, nulls, source revisions and declared gaps', async () => {
    expect(readPromptFacts).toBeTypeOf('function');
    const { readers, selection, character, state, script, location, scene } = fixture;
    const facts = await readPromptFacts(fixture.projectId, selection, readers);
    expect(facts.project.value.id).toBe(fixture.projectId);
    expect(facts.characters[0]?.value.character.id).toBe(character.id);
    expect(facts.characters[0]?.value.state.id).toBe(state.id);
    expect(facts.characters[0]?.value.effective.coreBiography).toBeNull();
    expect(facts.characters[0]?.value.effective.baseSpeechStyle).toBe('');
    expect(facts.script?.value.document.id).toBe(script.document.id);
    expect(facts.script?.value.blocks.map((block) => block.id)).toEqual(
      script.blocks.map((block) => block.id),
    );
    expect(facts.location?.value).toEqual(location);
    expect(facts.scene?.value).toEqual(scene);
    const projection = projectPromptFacts(facts);
    expect(projection.context.project).toEqual({ id: fixture.projectId, name: 'A02真实事实' });
    expect(projection.context.characters[0]?.characterId).toBe(character.id);
    expect(projection.context.characters[0]?.speakingStyle).toBe('');
    expect(projection.context.characters[0]?.profile).toBeUndefined();
    expect(projection.gaps.some((gap) => gap.field === 'location.geometry')).toBe(true);
    expect(
      projection.sourceProvenance.some((source) => source.sourceId === script.document.id),
    ).toBe(true);
    expect(JSON.stringify(projection.context)).not.toContain(fixture.root);
  });

  it('validates selected IDs and each project/character ownership before projecting', async () => {
    expect(readPromptFacts).toBeTypeOf('function');
    await expect(
      readPromptFacts('bad-id', fixture.selection, fixture.readers),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0001' });
    const wrongProject = {
      ...fixture.selection,
      characters: [{ characterId: fixture.foreignCharacter.id }],
    };
    await expect(
      readPromptFacts(fixture.projectId, wrongProject, fixture.readers),
    ).rejects.toThrow();
    const wrongState = {
      ...fixture.selection,
      characters: [{ characterId: fixture.character.id, stateId: fixture.foreignState.id }],
    };
    await expect(readPromptFacts(fixture.projectId, wrongState, fixture.readers)).rejects.toThrow();
    const missing = { ...fixture.selection, scriptId: randomUUID() };
    await expect(readPromptFacts(fixture.projectId, missing, fixture.readers)).rejects.toThrow();
  });

  it('reports missing optional facts and rejects required facts the public context cannot represent', async () => {
    expect(readPromptFacts).toBeTypeOf('function');
    const empty: PromptFactSelection = { characters: [], assets: [] };
    const projection = projectPromptFacts(
      await readPromptFacts(fixture.projectId, empty, fixture.readers),
    );
    expect(projection.context.characters).toEqual([]);
    expect(projection.gaps.some((gap) => gap.field === 'script' && gap.status === 'missing')).toBe(
      true,
    );
    const required = { ...fixture.selection, requiredFacts: ['location.geometry'] };
    await expect(
      readPromptFacts(fixture.projectId, required, fixture.readers),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0003' });
  });

  it('detaches snapshots and never writes to canonical facts during read or projection', async () => {
    expect(readPromptFacts).toBeTypeOf('function');
    const before = fixture.canonicalSnapshot();
    const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
    const projection = projectPromptFacts(facts);
    const projectedCharacter = projection.context.characters[0];
    expect(projectedCharacter).toBeDefined();
    if (projectedCharacter) projectedCharacter.displayName = 'attempted host edit';
    expect(fixture.canonicalSnapshot()).toEqual(before);
    expect(facts.characters[0]?.value.character.name).toBe('林岚');
    expect(facts.characters[0]?.source.owner).toBe('Character');
    expect(facts.characters[0]?.source.revision).toBe(fixture.state.updatedAt);
  });
});
