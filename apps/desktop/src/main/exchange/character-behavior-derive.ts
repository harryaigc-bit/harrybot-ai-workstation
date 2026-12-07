import {
  characterBehaviorDisplayName,
  characterBehaviorProfileFields,
  type CharacterBehavior,
  type CharacterPatchItem,
} from '@hairuibo/shared-types';

type CharacterBehaviorPatch = NonNullable<CharacterPatchItem['characterBehaviors']>[number];

function resolveBehaviorKind(
  item: CharacterBehaviorPatch,
): 'SIGNATURE_SEQUENCE' | 'HABIT_ACTION' | 'MICRO_EXPRESSION' {
  if (item.kind) return item.kind;
  return /(?:^|[-_])expr(?:[-_]|$)/iu.test(item.behaviorKey)
    ? 'MICRO_EXPRESSION'
    : 'HABIT_ACTION';
}

function toCanonicalBehavior(item: CharacterBehaviorPatch): CharacterBehavior {
  const action = item.visualAction.trim();
  const displayName = item.displayName?.trim() || characterBehaviorDisplayName(action);
  const trigger = item.triggerContext.trim();
  return {
    id: item.behaviorKey,
    name: displayName,
    kind: resolveBehaviorKind(item),
    triggers: trigger ? [Array.from(trigger).slice(0, 40).join('')] : [],
    triggerContext: trigger,
    videoPrompt: action,
    lookBinding: { mode: 'ALL' },
  };
}

/**
 * Automatically derives `behaviorHabits`, `profileFields.emotionActions`, and
 * `profileFields.signatureActions` from `characterBehaviors` using the canonical
 * `characterBehaviorProfileFields` formatter when omitted by the caller,
 * without ever overwriting explicitly provided values.
 */
export function normalizeAndDeriveCharacterBehaviors<T extends CharacterPatchItem>(patch: T): T {
  const behaviors = patch.characterBehaviors;
  if (!behaviors || behaviors.length === 0) return patch;

  const derived = characterBehaviorProfileFields(behaviors.map(toCanonicalBehavior));

  const shouldSetHabits =
    patch.behaviorHabits === undefined &&
    patch.baseBehaviorHabitsOverride === undefined &&
    Boolean(derived.habits);

  const nextProfileFields = patch.profileFields ? { ...patch.profileFields } : {};
  let profileFieldsTouched = false;
  if (nextProfileFields.emotionActions === undefined && derived.emotionActions) {
    nextProfileFields.emotionActions = derived.emotionActions;
    profileFieldsTouched = true;
  }
  if (nextProfileFields.signatureActions === undefined && derived.signatureActions) {
    nextProfileFields.signatureActions = derived.signatureActions;
    profileFieldsTouched = true;
  }

  return {
    ...patch,
    ...(shouldSetHabits ? { behaviorHabits: derived.habits } : {}),
    ...(patch.profileFields || profileFieldsTouched ? { profileFields: nextProfileFields } : {}),
  };
}
