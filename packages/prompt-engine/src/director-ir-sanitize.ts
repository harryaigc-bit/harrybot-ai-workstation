import type { DirectorPlanningResult } from '@prompt-skills/h3-prompt-director';
export {
  sanitizeCompiledPromptText,
  type SanitizeCompiledPromptTextOptions,
} from '@hairuibo/shared-types';
import { loadDirectorCore } from './core-loader';

export interface SanitizeMappedTarget {
  readonly coreSegmentIds: readonly string[];
  readonly characters?: readonly string[];
}

export interface SanitizeContextCharacter {
  readonly characterId: string;
  readonly displayName: string;
}

const SKIP_ACTION_KEYS = new Set(['id', 'actorId', 'targetId', 'objectId']);
const SUBJECT_TAG_RE = /<Subject\s+(\d+)>/gi;

function collectActionStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    if (value.trim()) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectActionStrings(item, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (SKIP_ACTION_KEYS.has(key)) continue;
      collectActionStrings(item, out);
    }
  }
}

function resolveSubjectTagsInValue(
  value: unknown,
  resolveText: (text: string) => string,
): unknown {
  if (typeof value === 'string') {
    return resolveText(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveSubjectTagsInValue(item, resolveText));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = resolveSubjectTagsInValue(item, resolveText);
    }
    return out;
  }
  return value;
}

/**
 * Strips hallucinated / backfilled off-screen cast `subjectIds` from pre-compile Director IR
 * when Portfolio targets declare explicit per-segment `characters`, and resolves literal
 * `<Subject N>` tags leaked into IR continuity fields before target compilation runs.
 */
export async function sanitizeBatchDirectorSubjects(
  planning: DirectorPlanningResult,
  mappedTargets: readonly SanitizeMappedTarget[],
  contextCharacters: readonly SanitizeContextCharacter[],
): Promise<DirectorPlanningResult> {
  const core = await loadDirectorCore();
  const clone = globalThis.structuredClone(planning) as unknown as {
    directorIR: {
      irVersion: 'hairuibo-director-ir/2';
      scenes: {
        id: string;
        shots: {
          continuity?: Record<string, unknown>;
          [key: string]: unknown;
        }[];
        [key: string]: unknown;
      }[];
      legacy: DirectorPlanningResult['directorIR']['legacy'];
    };
    provenance: {
      contentFingerprint: string;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };

  const legacy = clone.directorIR.legacy;
  const nameById = new Map<string, string>();
  const sceneCharacterIds = new Set<string>();
  const sceneCharacterNames = new Set<string>();

  for (const ch of contextCharacters) {
    const trimmed = ch.displayName.trim();
    if (trimmed) {
      nameById.set(ch.characterId, trimmed);
      sceneCharacterNames.add(trimmed);
    }
    sceneCharacterIds.add(ch.characterId);
  }
  for (const subject of legacy.subjects) {
    const trimmed = subject.identity?.name?.trim() ?? '';
    if (trimmed && !nameById.has(subject.id)) {
      nameById.set(subject.id, trimmed);
    }
    const subjRecord = subject as unknown as { sourceType?: string; kind?: string };
    if (
      subjRecord.sourceType === 'character' ||
      subjRecord.kind === 'character' ||
      (trimmed && sceneCharacterNames.has(trimmed))
    ) {
      sceneCharacterIds.add(subject.id);
      if (trimmed) sceneCharacterNames.add(trimmed);
    }
  }

  const nameBySubjectTag = new Map<number, string>();
  legacy.subjects.forEach((subject, index) => {
    const resolved = (subject.identity?.name ?? nameById.get(subject.id) ?? '').trim();
    if (resolved) nameBySubjectTag.set(index + 1, resolved);
  });

  const resolveSubjectTags = (text: string): string =>
    text.replace(SUBJECT_TAG_RE, (_match, rawNum: string) => {
      return nameBySubjectTag.get(Number(rawNum)) ?? '';
    });

  const targetByCoreSegmentId = new Map<string, SanitizeMappedTarget>();
  for (const target of mappedTargets) {
    for (const segId of target.coreSegmentIds) {
      targetByCoreSegmentId.set(segId, target);
    }
  }

  for (const segment of legacy.segments) {
    const target = targetByCoreSegmentId.get(segment.id);
    const hasDeclaredCast = target !== undefined && target.characters !== undefined;
    const allowedNames = new Set(
      (target?.characters ?? []).map((name) => name.trim()).filter(Boolean),
    );

    for (const shot of segment.shots) {
      if (typeof shot.endState === 'string' && shot.endState.length > 0) {
        shot.endState = resolveSubjectTags(shot.endState);
      }
      if (!hasDeclaredCast) continue;

      const actionParts: string[] = [];
      collectActionStrings(shot.actions, actionParts);
      const dialogueParts = shot.sound?.dialogue?.map((line) => line.line) ?? [];
      const prose = [...actionParts, ...dialogueParts, shot.endState ?? ''].join('\n');

      if (allowedNames.size === 0) {
        shot.subjectIds = shot.subjectIds.filter((subjectId) => {
          const name = nameById.get(subjectId) ?? '';
          const isSceneChar =
            sceneCharacterIds.has(subjectId) || (name !== '' && sceneCharacterNames.has(name));
          if (!isSceneChar) return true;
          return name !== '' && prose.includes(name);
        });
      } else {
        shot.subjectIds = shot.subjectIds.filter((subjectId) => {
          const name = nameById.get(subjectId) ?? '';
          const isSceneChar =
            sceneCharacterIds.has(subjectId) || (name !== '' && sceneCharacterNames.has(name));
          if (!isSceneChar) return true;
          return allowedNames.has(name) || (name !== '' && prose.includes(name));
        });
      }
    }
  }

  for (const scene of clone.directorIR.scenes) {
    for (const shot of scene.shots) {
      if (shot.continuity && typeof shot.continuity === 'object') {
        shot.continuity = resolveSubjectTagsInValue(shot.continuity, resolveSubjectTags) as Record<
          string,
          unknown
        >;
      }
    }
  }

  const { metadata: legacyMeta, ...legacyBody } = legacy;
  const nextContentFingerprint = core.directorIRContentFingerprint(
    legacyBody as unknown as Parameters<typeof core.directorIRContentFingerprint>[0],
  );
  const nextLegacy = {
    ...legacyBody,
    metadata: {
      ...legacyMeta,
      contentFingerprint: nextContentFingerprint,
    },
  } as unknown as DirectorPlanningResult['directorIR']['legacy'];

  const nextPlanning = {
    ...clone,
    directorIR: {
      ...clone.directorIR,
      legacy: nextLegacy,
    },
    provenance: {
      ...clone.provenance,
      contentFingerprint: nextContentFingerprint,
    },
  };

  return core.deepFreezeDirectorIR(nextPlanning) as unknown as DirectorPlanningResult;
}
