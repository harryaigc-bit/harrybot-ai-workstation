import { expect, it } from 'vitest';
import { readPromptFacts } from './index';
import { usePromptFactFixture } from './testing/fact-fixture';

const fixture = usePromptFactFixture();

it.each(['story', 'characters', 'assets', 'actions', 'dialogues', 'idioms'])(
  'blocks missing required %s instead of claiming a complete projection',
  async (field) => {
    await expect(
      readPromptFacts(
        fixture.projectId,
        { characters: [], assets: [], requiredFacts: [field] },
        fixture.readers,
      ),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0003' });
  },
);

it('blocks unknown required leaf fields even when their source root is selected', async () => {
  await expect(
    readPromptFacts(
      fixture.projectId,
      { ...fixture.selection, requiredFacts: ['project.inventedField'] },
      fixture.readers,
    ),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0003' });
});
