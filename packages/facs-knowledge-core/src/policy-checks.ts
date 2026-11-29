/**
 * License / graduation policy checks (ARCH-v001 §04 step 6).
 *
 * These guard the invariants established by the Graduation Gate and the
 * Production Safe Pack: no canonical escalation, no F02 production mapping,
 * no research-only knowledge in the safe pack, restricted runtimes not
 * production-eligible, Hairuibo-proposed knowledge marked notFACSOfficial.
 */

import { isJsonObject } from './bundle.utils';

/** Graduation statuses allowed inside facs-safe-knowledge.json. */
export const ALLOWED_SAFE_KNOWLEDGE_STATUSES: readonly string[] = [
  'PRODUCTION_ELIGIBLE',
  'PRODUCTION_AFTER_ATTRIBUTION',
  'DERIVED_FACT_ONLY',
  'HAIRUIBO_PROPOSED',
];

/** Returns a violation description, or null when the document is compliant. */
export type PolicyCheck = (path: string, document: Record<string, unknown>) => string | null;

function findEscalation(value: unknown, depth = 0): string | null {
  if (depth > 64) return 'document nesting too deep';
  if (Array.isArray(value)) {
    for (const child of value) {
      const found = findEscalation(child, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!isJsonObject(value)) return null;
  if (value['productionCanonical'] === true) return 'productionCanonical=true is not allowed';
  if (value['productionReady'] === true) return 'productionReady=true is not allowed';
  for (const child of Object.values(value)) {
    const found = findEscalation(child, depth + 1);
    if (found) return found;
  }
  return null;
}

const noEscalation: PolicyCheck = (_path, document) => findEscalation(document);

const safeKnowledgeStatuses: PolicyCheck = (path, document) => {
  if (path !== 'facs-knowledge/facs-safe-knowledge.json') return null;
  const fields = document['fields'];
  if (!Array.isArray(fields)) return 'fields must be an array';
  for (const field of fields) {
    if (!isJsonObject(field)) return 'field must be an object';
    const status = field['status'];
    if (typeof status !== 'string' || !ALLOWED_SAFE_KNOWLEDGE_STATUSES.includes(status)) {
      return `status not allowed in safe knowledge: ${String(status)}`;
    }
  }
  return null;
};

const restrictedRuntimes: PolicyCheck = (path, document) => {
  if (path !== 'runtime-reference/runtime-reference.json') return null;
  const providers = document['providers'];
  if (!Array.isArray(providers)) return 'providers must be an array';
  for (const provider of providers) {
    if (!isJsonObject(provider)) return 'provider must be an object';
    const name = String(provider['provider'] ?? '');
    const component = String(provider['component'] ?? '');
    const restricted =
      name.startsWith('OpenFace') ||
      component.includes('weights') ||
      component.includes('software');
    if (restricted && provider['productionEligible'] !== false)
      return `restricted runtime marked eligible: ${name}`;
  }
  return null;
};

const f02Unadjudicated: PolicyCheck = (path, document) => {
  if (path !== 'f02-reference/f02-conflicts.json') return null;
  const conflicts = document['conflicts'];
  if (!Array.isArray(conflicts)) return 'conflicts must be an array';
  const decided = conflicts.some(
    (conflict) => !isJsonObject(conflict) || conflict['adjudicated'] !== false,
  );
  return decided ? 'F02 conflicts must remain unadjudicated' : null;
};

const performanceModelOrigin: PolicyCheck = (path, document) => {
  if (path !== 'performance/performance-model.json') return null;
  const ok = document['notFACSOfficial'] === true && document['origin'] === 'HAIRUIBO_PROPOSED';
  return ok ? null : 'performance model must be HAIRUIBO_PROPOSED and notFACSOfficial';
};

export const POLICY_CHECKS: readonly PolicyCheck[] = [
  noEscalation,
  safeKnowledgeStatuses,
  restrictedRuntimes,
  f02Unadjudicated,
  performanceModelOrigin,
];

/** Run every policy check; returns the first violation or null. */
export function findPolicyViolation(
  path: string,
  document: Record<string, unknown>,
): string | null {
  for (const check of POLICY_CHECKS) {
    const violation = check(path, document);
    if (violation) return violation;
  }
  return null;
}
