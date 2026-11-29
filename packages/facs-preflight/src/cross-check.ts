/**
 * GLB <-> Morph Manifest consistency cross-check.
 *
 * Pure name-level comparison: does not interpret AU meaning, only whether
 * the two declared morph name sets line up.
 */

import type { CheckResult, CrossCheckEntry, CrossCheckReport, CrossCheckStatus } from './types';

function pass(id: string, message: string, details?: Record<string, unknown>): CheckResult {
  return { id, status: 'PASS', message, details };
}

function fail(id: string, message: string, details?: Record<string, unknown>): CheckResult {
  return { id, status: 'FAIL', message, details };
}

function duplicatesOf(names: readonly string[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) {
      duplicates.add(name);
    }
    seen.add(name);
  }
  return duplicates;
}

/** Cross-check GLB morph target names against Morph Manifest morphName entries. */
export function runCrossCheck(
  glbNames: readonly string[],
  manifestNames: readonly string[],
): CrossCheckReport {
  const glbSet = new Set(glbNames);
  const manifestSet = new Set(manifestNames);
  const glbDuplicates = duplicatesOf(glbNames);
  const manifestDuplicates = duplicatesOf(manifestNames);

  // Detect case-only mismatches: a name present only in one source whose
  // lowercase form matches a name present only in the other.
  const glbOnly = glbNames.filter((n) => !manifestSet.has(n));
  const manifestOnly = manifestNames.filter((n) => !glbSet.has(n));
  const caseMismatchNote = new Map<string, string>();
  const caseMismatchPairs: string[] = [];
  for (const glbName of glbOnly) {
    for (const manifestName of manifestOnly) {
      if (glbName !== manifestName && glbName.toLowerCase() === manifestName.toLowerCase()) {
        caseMismatchPairs.push(`${glbName} <-> ${manifestName}`);
        caseMismatchNote.set(glbName, `Case mismatch with "${manifestName}".`);
        caseMismatchNote.set(manifestName, `Case mismatch with "${glbName}".`);
      }
    }
  }

  const allNames = new Set([...glbNames, ...manifestNames]);
  const entries: CrossCheckEntry[] = [];
  for (const name of allNames) {
    const inGlb = glbSet.has(name);
    const inManifest = manifestSet.has(name);

    let status: CrossCheckStatus;
    let note: string | undefined;
    if (glbDuplicates.has(name) || manifestDuplicates.has(name)) {
      status = 'DUPLICATE';
      note =
        glbDuplicates.has(name) && manifestDuplicates.has(name)
          ? 'Duplicated in both GLB and Manifest.'
          : glbDuplicates.has(name)
            ? 'Duplicated in GLB.'
            : 'Duplicated in Manifest.';
    } else if (caseMismatchNote.has(name)) {
      status = 'INVALID';
      note = caseMismatchNote.get(name);
    } else if (inGlb && inManifest) {
      status = 'MATCHED';
    } else if (inGlb && !inManifest) {
      status = 'MISSING_IN_MANIFEST';
    } else {
      status = 'MISSING_IN_GLB';
    }
    entries.push({ morphName: name, status, note });
  }

  const checks: CheckResult[] = [];
  const counts = { glbCount: glbNames.length, manifestCount: manifestNames.length };
  const countMessage = `GLB declares ${counts.glbCount}, Manifest declares ${counts.manifestCount}.`;
  checks.push(
    counts.glbCount === counts.manifestCount
      ? pass('MORPH_COUNT_COMPARISON', countMessage, counts)
      : fail('MORPH_COUNT_COMPARISON', `Morph count mismatch: ${countMessage}`, counts),
  );

  const missingInGlb = entries.filter((e) => e.status === 'MISSING_IN_GLB').map((e) => e.morphName);
  checks.push(
    missingInGlb.length === 0
      ? pass('MANIFEST_MORPHS_IN_GLB', 'Every manifest morph exists in the GLB.')
      : fail(
          'MANIFEST_MORPHS_IN_GLB',
          `Manifest declares morph(s) missing from the GLB: ${missingInGlb.join(', ')}.`,
          {
            missingInGlb,
          },
        ),
  );

  const missingInManifest = entries
    .filter((e) => e.status === 'MISSING_IN_MANIFEST')
    .map((e) => e.morphName);
  checks.push(
    missingInManifest.length === 0
      ? pass('GLB_MORPHS_IN_MANIFEST', 'Every GLB morph target is registered in the manifest.')
      : fail(
          'GLB_MORPHS_IN_MANIFEST',
          `GLB declares morph(s) missing from the manifest: ${missingInManifest.join(', ')}.`,
          { missingInManifest },
        ),
  );

  const duplicates = entries.filter((e) => e.status === 'DUPLICATE').map((e) => e.morphName);
  checks.push(
    duplicates.length === 0
      ? pass('NO_CROSS_CHECK_DUPLICATES', 'No duplicate morph names found in either source.')
      : fail('NO_CROSS_CHECK_DUPLICATES', `Duplicate morph name(s): ${duplicates.join(', ')}.`, {
          duplicates,
        }),
  );

  checks.push(
    caseMismatchPairs.length === 0
      ? pass('NO_CASE_MISMATCHES', 'No case-only naming mismatches found between GLB and Manifest.')
      : fail(
          'NO_CASE_MISMATCHES',
          `Case-only naming mismatch(es): ${caseMismatchPairs.join(', ')}.`,
          { caseMismatchPairs },
        ),
  );

  return { checks, entries };
}
