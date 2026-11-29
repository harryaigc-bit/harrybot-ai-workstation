import type { PromptFactGap } from '@hairuibo/prompt-domain';
import type { PromptSourceFacts } from './fact-contract';

export function collectPromptFactGaps(facts: PromptSourceFacts): PromptFactGap[] {
  const gaps: PromptFactGap[] = [];
  const gap = (
    field: string,
    status: PromptFactGap['status'],
    reason: string,
    sourceIds: string[] = [],
  ): void => {
    gaps.push({
      field,
      status,
      reason,
      sourceIds,
      required: facts.requiredFacts.some(
        (required) => field === required || field.startsWith(required + '.'),
      ),
    });
  };
  if (!facts.script) gap('script', 'missing', 'No Script source selected.');
  else
    gap(
      'script.references',
      'unmapped',
      'Full Script document/references remain in the sourced host snapshot; Core context has finite text/scene slots.',
      [facts.script.source.sourceId],
    );
  if (!facts.scene) gap('scene', 'missing', 'No authored Scene selected.');
  if (!facts.story) gap('story', 'missing', 'No Story source selected.');
  for (const [field, snapshots] of [
    ['characters', facts.characters],
    ['assets', facts.assets],
    ['expressions', facts.expressions],
    ['actions', facts.actions],
    ['dialogues', facts.dialogues],
    ['idioms', facts.idioms],
  ] as const) {
    if (!snapshots.length) gap(field, 'missing', 'No source selected for this fact family.');
  }
  if (!facts.location) gap('location', 'missing', 'No Location selected.');
  else
    gap(
      'location.geometry',
      'unmapped',
      'Core context has no full Location geometry slot; preserve original geometry and units in source snapshot.',
      [facts.location.source.sourceId],
    );
  for (const item of facts.characters) {
    if (item.value.effective.visualMetadata !== null)
      gap(
        'characters.visualMetadata',
        'unmapped',
        'M08 visualMetadata has no declared Core field schema; no appearance is inferred.',
        [item.source.sourceId],
      );
    if (item.value.effective.baseRelationshipNotes !== null)
      gap(
        'characters.relationships',
        'unmapped',
        'Relationship notes are sourced prose, not a structured relationship graph.',
        [item.source.sourceId],
      );
  }
  for (const item of facts.expressions) {
    if (!item.value.expression || !item.value.entry)
      gap(
        'expressions.parentFacts',
        'missing',
        'Portable performance is preserved; original Expression/entry metadata is unavailable. The reference label is its source ID.',
        [item.source.sourceId],
      );
    const performance = item.value.performance;
    gap(
      'expressions.auIntensity',
      'unknown_unit',
      'Original normalized0..1 intensity is preserved; no implicit conversion to Core1..5.',
      [item.source.sourceId],
    );
    if (performance.phases.some((phase) => phase.duration !== null))
      gap(
        'expressions.phaseDuration',
        'unknown_unit',
        'Source phase duration unit is unspecified.',
        [item.source.sourceId],
      );
    if (!(performance.promptDescription ?? performance.performanceDescription)?.trim())
      gap(
        'expressions.observableEffects',
        'unmapped',
        'No authored observable effect is supplied; expression name is not evidence.',
        [item.source.sourceId],
      );
  }
  for (const [field, snapshots] of [
    ['anchors.coordinates', facts.anchors],
    ['blocking.choreography', facts.blocking],
    ['places.coordinates', facts.places],
    ['routes.waypoints', facts.routes],
    ['environment.full', facts.environment ? [facts.environment] : []],
  ] as const) {
    if (snapshots.length)
      gap(
        field,
        'unmapped',
        'Full spatial/environment facts remain sourced; Core context has no corresponding typed slot.',
        snapshots.map((item) => item.source.sourceId),
      );
  }
  for (const item of facts.assets) {
    if (!/^(image|video|audio)\//.test(item.value.asset.mimeType))
      gap(
        'assets.nonMedia',
        'unmapped',
        'This asset has no direct image/video/audio material slot; keep its identity and source fact.',
        [item.source.sourceId],
      );
  }
  const mappedRoots = new Set([
    'project',
    'story',
    'scene',
    'script',
    'characters',
    'assets',
    'actions',
    'dialogues',
    'idioms',
  ]);
  for (const required of facts.requiredFacts) {
    if (
      !mappedRoots.has(required) &&
      !gaps.some(
        (item) =>
          item.required && (item.field === required || item.field.startsWith(required + '.')),
      )
    ) {
      gap(required, 'unmapped', 'The requested required fact field has no verified projection.');
    }
  }
  return gaps;
}
