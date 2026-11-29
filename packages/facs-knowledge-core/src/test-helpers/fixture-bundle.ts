/**
 * Test-only: minimal, legal fixture sealed pack + runtime bundle, in memory.
 * Not exported from the package index. No production data is copied.
 */

import { sha256Hex } from '../bundle.utils';
import { buildRuntimeBundle } from '../runtime-bundle-builder';
import type {
  KnowledgeModuleId,
  RuntimeBundleManifest,
  TrustedSourcePack,
} from '../runtime-bundle.types';

type Doc = Record<string, unknown>;
const S = 'https://json-schema.org/draft/2020-12/schema';
const obj = (required: string[], properties: Doc = {}): Doc => ({
  $schema: S,
  type: 'object',
  required,
  properties,
});

export const FIXTURE_PACK_ID = 'PACK-FIXTURE';

function contracts(): Record<string, Doc> {
  return {
    'contracts/facs-knowledge.schema.json': obj(
      ['knowledgeId', 'code', 'field', 'status', 'notFACSOfficial', 'productionCanonical'],
      {
        status: {
          enum: [
            'PRODUCTION_ELIGIBLE',
            'PRODUCTION_AFTER_ATTRIBUTION',
            'DERIVED_FACT_ONLY',
            'HAIRUIBO_PROPOSED',
          ],
        },
        notFACSOfficial: { const: true },
        productionCanonical: { const: false },
      },
    ),
    'contracts/observation.schema.json': obj(['auCode', 'presence', 'facsVersion']),
    'contracts/performance.schema.json': obj(['field', 'finding', 'class', 'provenanceRefs'], {
      class: {
        enum: ['FACT', 'DATASET_SPECIFIC', 'CONTEXT_DEPENDENT', 'DERIVED', 'HAIRUIBO_PROPOSED'],
      },
    }),
    'contracts/expression.schema.json': obj(['expressionId', 'name', 'tier', 'notFACSOfficial'], {
      notFACSOfficial: { const: true },
    }),
    'contracts/director-consumption.schema.json': obj(['expressionId', 'performanceIntent']),
    'contracts/runtime-reference.schema.json': obj(['provider', 'component', 'productionEligible']),
    'contracts/f02-reference.schema.json': obj(['auCode', 'productionReady'], {
      productionReady: { const: false },
    }),
  };
}

/** Fresh set of valid module documents (mutable copies). */
export function fixtureDocuments(): Record<string, Doc> {
  const pv = { packVersion: FIXTURE_PACK_ID };
  return {
    ...contracts(),
    'facs-knowledge/facs-safe-knowledge.json': {
      ...pv,
      fields: [
        {
          knowledgeId: 'K0001',
          code: 'AU12',
          field: 'observableChanges',
          status: 'PRODUCTION_ELIGIBLE',
          notFACSOfficial: true,
          productionCanonical: false,
        },
      ],
    },
    'anatomy/anatomy-safe.json': {
      ...pv,
      profiles: [{ auCode: 'AU12', productionCanonical: false }],
    },
    'observation/observation-model.json': { ...pv, fields: {}, ObservationInstance: {} },
    'performance/performance-model.json': {
      ...pv,
      phases: ['ONSET', 'PEAK', 'HOLD', 'RECOVERY'],
      origin: 'HAIRUIBO_PROPOSED',
      notFACSOfficial: true,
    },
    'performance/performance-profiles.json': {
      ...pv,
      profiles: {
        AU12: {
          facts: [
            { field: 'temporal.onset', finding: 'fixture', class: 'FACT', provenanceRefs: ['S00'] },
          ],
        },
      },
    },
    'expression/expression-schema.json': { ...pv, fields: {} },
    'expression/expression-seeds.json': {
      ...pv,
      seeds: [
        {
          expressionId: 'EXP-T01',
          name: { en: 'fixture' },
          tier: 'HAIRUIBO_CREATIVE_PRESET',
          notFACSOfficial: true,
        },
      ],
    },
    'provenance/source-registry.json': { ...pv, sources: [] },
    'provenance/license-registry.json': { ...pv, sources: [] },
    'provenance/field-provenance.json': { ...pv, fields: {} },
    'provenance/license-filter-policy.json': { ...pv, policy: {} },
    'runtime-reference/runtime-reference.json': {
      ...pv,
      providers: [
        { provider: 'OpenFace (fixture)', component: 'software', productionEligible: false },
      ],
    },
    'f02-reference/f02-mapping-reference.json': {
      ...pv,
      entries: [{ auCode: 'AU12', productionReady: false }],
    },
    'f02-reference/f02-conflicts.json': {
      ...pv,
      conflicts: [{ mappingConflictId: 'C-FIX', adjudicated: false }],
    },
    'director-hooks/director-consumption-contract.json': { ...pv, input: {}, resolved: {} },
    'director-hooks/director-knowledge-map.json': { ...pv, map: {} },
  };
}

export interface FixtureOptions {
  readonly mutate?: (documents: Record<string, Doc>) => void;
  readonly omitModules?: readonly KnowledgeModuleId[];
  readonly formatVersion?: number;
  readonly schemaVersion?: number;
  readonly contentVersion?: string;
}

export interface FixtureBundle {
  readonly files: Map<string, Uint8Array>;
  readonly manifest: RuntimeBundleManifest;
  readonly trusted: TrustedSourcePack[];
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Build a sealed fixture pack and derive a runtime bundle from it. */
export function createFixtureBundle(options: FixtureOptions = {}): FixtureBundle {
  const documents = fixtureDocuments();
  options.mutate?.(documents);
  const sealed = new Map<string, Uint8Array>();
  for (const [path, document] of Object.entries(documents))
    sealed.set(path, encode(JSON.stringify(document, null, 2)));
  const hashes: Record<string, string> = {};
  for (const [path, bytes] of sealed) hashes[path] = sha256Hex(bytes);
  const manifestBytes = encode(
    JSON.stringify({ packVersion: FIXTURE_PACK_ID, sha256: hashes }, null, 2),
  );
  const sums = encode(
    [...sealed.keys(), 'PACK_MANIFEST.json']
      .map((p) => `${p === 'PACK_MANIFEST.json' ? sha256Hex(manifestBytes) : hashes[p]} *${p}`)
      .join('\n'),
  );
  sealed.set('PACK_MANIFEST.json', manifestBytes);
  sealed.set('SHA256SUMS.txt', sums);
  const trusted = [
    {
      id: FIXTURE_PACK_ID,
      manifestSha256: sha256Hex(manifestBytes),
      sourcePackSha256: sha256Hex(sums),
    },
  ];
  const built = buildRuntimeBundle({
    sealedPack: {
      exists: (p) => sealed.has(p),
      readBytes: (p) => sealed.get(p) ?? new Uint8Array(),
    },
    formatVersion: options.formatVersion ?? 1,
    schemaVersion: options.schemaVersion ?? 1,
    contentVersion: options.contentVersion ?? '1.0.0',
    generatedAt: '2026-09-30T00:00:00.000Z',
    trustedSourcePacks: trusted,
    omitModules: options.omitModules ?? [],
  });
  return { files: new Map(built.files), manifest: built.manifest, trusted };
}

/** Replace RUNTIME_BUNDLE_MANIFEST.json with an edited copy. */
export function editManifest(
  files: Map<string, Uint8Array>,
  edit: (manifest: Doc) => void,
): Map<string, Uint8Array> {
  const current = JSON.parse(
    new TextDecoder().decode(files.get('RUNTIME_BUNDLE_MANIFEST.json')),
  ) as Doc;
  edit(current);
  const next = new Map(files);
  next.set('RUNTIME_BUNDLE_MANIFEST.json', encode(JSON.stringify(current)));
  return next;
}

/** Convert to the record shape accepted by createMemoryPackSource. */
export function asRecord(files: Map<string, Uint8Array>): Record<string, Uint8Array> {
  return Object.fromEntries(files);
}
