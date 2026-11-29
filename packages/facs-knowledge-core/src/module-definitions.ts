/**
 * Code-defined knowledge module catalogue (ARCH-v001 §04).
 *
 * Required/optional status and the file list of every module are defined
 * HERE, not trusted from the bundle manifest. A manifest that declares a
 * different file list or required flag is rejected.
 *
 * Required: facs-knowledge, anatomy, observation, performance, expression,
 *           provenance, contracts  (+ the manifest itself)
 * Optional: runtime-reference, f02-reference, director-hooks
 */

import { isJsonObject } from './bundle.utils';
import type { KnowledgeModuleId } from './runtime-bundle.types';

/** Contract schema ids shipped in contracts/<id>.schema.json. */
export const CONTRACT_SCHEMA_IDS = [
  'facs-knowledge',
  'observation',
  'performance',
  'expression',
  'director-consumption',
  'runtime-reference',
  'f02-reference',
] as const;
export type ContractSchemaId = (typeof CONTRACT_SCHEMA_IDS)[number];

export function contractSchemaPath(id: ContractSchemaId): string {
  return `contracts/${id}.schema.json`;
}

/** How one file is validated. */
export interface ModuleFileRule {
  readonly path: string;
  /** Top-level keys that must be present. */
  readonly requiredKeys: readonly string[];
  /** Optional: contract applied to each extracted item. */
  readonly contract?: ContractSchemaId;
  /** Extract the items the contract applies to (returns null if shape is wrong). */
  readonly extractItems?: (document: Record<string, unknown>) => readonly unknown[] | null;
}

export interface ModuleDefinition {
  readonly id: KnowledgeModuleId;
  readonly required: boolean;
  readonly files: readonly ModuleFileRule[];
}

const arrayAt =
  (key: string) =>
  (document: Record<string, unknown>): readonly unknown[] | null => {
    const value = document[key];
    return Array.isArray(value) ? (value as unknown[]) : null;
  };

function performanceEvidence(document: Record<string, unknown>): readonly unknown[] | null {
  const profiles = document['profiles'];
  if (!isJsonObject(profiles)) return null;
  const items: unknown[] = [];
  for (const profile of Object.values(profiles)) {
    if (!isJsonObject(profile)) return null;
    for (const bucket of ['facts', 'datasetSpecific', 'contextDependentEvidence']) {
      const list = profile[bucket];
      if (list === undefined) continue;
      if (!Array.isArray(list)) return null;
      items.push(...(list as unknown[]));
    }
  }
  return items;
}

export const MODULE_DEFINITIONS: readonly ModuleDefinition[] = [
  {
    id: 'contracts',
    required: true,
    files: CONTRACT_SCHEMA_IDS.map((id) => ({
      path: contractSchemaPath(id),
      requiredKeys: ['$schema', 'type'],
    })),
  },
  {
    id: 'facs-knowledge',
    required: true,
    files: [
      {
        path: 'facs-knowledge/facs-safe-knowledge.json',
        requiredKeys: ['packVersion', 'fields'],
        contract: 'facs-knowledge',
        extractItems: arrayAt('fields'),
      },
    ],
  },
  {
    id: 'anatomy',
    required: true,
    files: [{ path: 'anatomy/anatomy-safe.json', requiredKeys: ['packVersion', 'profiles'] }],
  },
  {
    id: 'observation',
    required: true,
    files: [
      {
        path: 'observation/observation-model.json',
        requiredKeys: ['packVersion', 'fields', 'ObservationInstance'],
      },
    ],
  },
  {
    id: 'performance',
    required: true,
    files: [
      {
        path: 'performance/performance-model.json',
        requiredKeys: ['packVersion', 'phases', 'origin', 'notFACSOfficial'],
      },
      {
        path: 'performance/performance-profiles.json',
        requiredKeys: ['packVersion', 'profiles'],
        contract: 'performance',
        extractItems: performanceEvidence,
      },
    ],
  },
  {
    id: 'expression',
    required: true,
    files: [
      { path: 'expression/expression-schema.json', requiredKeys: ['packVersion', 'fields'] },
      {
        path: 'expression/expression-seeds.json',
        requiredKeys: ['packVersion', 'seeds'],
        contract: 'expression',
        extractItems: arrayAt('seeds'),
      },
    ],
  },
  {
    id: 'provenance',
    required: true,
    files: [
      { path: 'provenance/source-registry.json', requiredKeys: ['packVersion', 'sources'] },
      { path: 'provenance/license-registry.json', requiredKeys: ['packVersion', 'sources'] },
      { path: 'provenance/field-provenance.json', requiredKeys: ['packVersion', 'fields'] },
      { path: 'provenance/license-filter-policy.json', requiredKeys: ['packVersion', 'policy'] },
    ],
  },
  {
    id: 'runtime-reference',
    required: false,
    files: [
      {
        path: 'runtime-reference/runtime-reference.json',
        requiredKeys: ['packVersion', 'providers'],
        contract: 'runtime-reference',
        extractItems: arrayAt('providers'),
      },
    ],
  },
  {
    id: 'f02-reference',
    required: false,
    files: [
      {
        path: 'f02-reference/f02-mapping-reference.json',
        requiredKeys: ['packVersion', 'entries'],
        contract: 'f02-reference',
        extractItems: arrayAt('entries'),
      },
      { path: 'f02-reference/f02-conflicts.json', requiredKeys: ['packVersion', 'conflicts'] },
    ],
  },
  {
    id: 'director-hooks',
    required: false,
    files: [
      {
        path: 'director-hooks/director-consumption-contract.json',
        requiredKeys: ['packVersion', 'input', 'resolved'],
      },
      { path: 'director-hooks/director-knowledge-map.json', requiredKeys: ['packVersion', 'map'] },
    ],
  },
];

/** Lookup by id. */
export function getModuleDefinition(id: string): ModuleDefinition | undefined {
  return MODULE_DEFINITIONS.find((definition) => definition.id === id);
}
