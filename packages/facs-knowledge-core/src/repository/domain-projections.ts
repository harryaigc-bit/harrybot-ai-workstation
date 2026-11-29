/**
 * Project a committed LoadedKnowledgePack into typed, indexed, deep-frozen
 * domain collections. Runs once per repository snapshot.
 */

import { deepFreeze } from '../bundle.utils';
import type { LoadedKnowledgePack } from '../loader.types';
import type {
  AnatomyProfile,
  BuiltInExpression,
  F02MappingConflict,
  F02ReferenceEntry,
  ObservationModelDefinition,
  PerformanceEvidence,
  PerformanceProfile,
  RuntimeProviderCapability,
  SafeKnowledgeField,
} from './knowledge-repository.types';
import { asRecord, asRecordList, bool, reqStr, slug, str, strList } from './json-read.utils';
import type { JsonRecord } from './json-read.utils';

function doc(
  pack: LoadedKnowledgePack,
  module: keyof LoadedKnowledgePack['modules'],
  path: string,
): JsonRecord | null {
  const files = pack.modules[module];
  return files ? asRecord(files[path]) : null;
}

export function projectSafeKnowledge(pack: LoadedKnowledgePack): SafeKnowledgeField[] | null {
  const source = doc(pack, 'facs-knowledge', 'facs-knowledge/facs-safe-knowledge.json');
  if (!source) return null;
  return asRecordList(source['fields']).map((field) => ({
    knowledgeId: reqStr(field['knowledgeId']),
    code: reqStr(field['code']),
    field: reqStr(field['field']),
    layer: reqStr(field['layer']),
    value: field['value'],
    status: reqStr(field['status']),
    origin: reqStr(field['origin']),
    notFACSOfficial: bool(field['notFACSOfficial']),
    confidence: str(field['confidence']),
    flags: strList(field['flags']),
    attributionRequired: bool(field['attributionRequired']),
    productDestinations: strList(field['productDestinations']),
    provenanceRefs: strList(field['provenanceRefs']),
    licenseRefs: strList(field['licenseRefs']),
  }));
}

export function projectAnatomy(pack: LoadedKnowledgePack): AnatomyProfile[] | null {
  const source = doc(pack, 'anatomy', 'anatomy/anatomy-safe.json');
  if (!source) return null;
  return asRecordList(source['profiles']).map((profile) => ({
    auCode: reqStr(profile['auCode']),
    muscles: strList(profile['muscles']),
    primaryRegion: str(profile['primaryRegion']),
    secondaryRegions: strList(profile['secondaryRegions']),
    observableSummary: str(profile['observableSummary']),
    lateralityCapability: str(profile['lateralityCapability']),
    canonicalLaterality: null,
    evidenceStatus: asRecord(profile['evidenceStatus']),
    provenanceRefs: strList(profile['provenanceRefs']),
  }));
}

export function projectObservation(pack: LoadedKnowledgePack): ObservationModelDefinition | null {
  const source = doc(pack, 'observation', 'observation/observation-model.json');
  if (!source) return null;
  const instance = asRecord(source['ObservationInstance']);
  return {
    origin: str(source['origin']),
    notFACSOfficial: bool(source['notFACSOfficial']),
    separation: str(source['separation']),
    supportedFields: Object.keys(asRecord(instance['properties'])).sort(),
    fields: asRecord(source['fields']),
    observationInstance: instance,
    intensityRules: asRecord(source['intensityRules']),
  };
}

function evidence(list: unknown): PerformanceEvidence[] {
  return asRecordList(list).map((item) => ({
    field: reqStr(item['field']),
    finding: item['finding'],
    evidenceClass: reqStr(item['class']),
    provenanceRefs: strList(item['provenanceRefs']),
    universal: typeof item['universal'] === 'boolean' ? item['universal'] : null,
  }));
}

export function projectPerformance(
  pack: LoadedKnowledgePack,
): { profiles: PerformanceProfile[]; model: JsonRecord } | null {
  const profiles = doc(pack, 'performance', 'performance/performance-profiles.json');
  const model = doc(pack, 'performance', 'performance/performance-model.json');
  if (!profiles || !model) return null;
  return {
    model,
    profiles: Object.entries(asRecord(profiles['profiles'])).map(([profileId, value]) => {
      const profile = asRecord(value);
      return {
        profileId,
        facts: evidence(profile['facts']),
        datasetSpecific: evidence(profile['datasetSpecific']),
        contextDependentEvidence: evidence(profile['contextDependentEvidence']),
      };
    }),
  };
}

export function projectExpressions(pack: LoadedKnowledgePack): BuiltInExpression[] | null {
  const source = doc(pack, 'expression', 'expression/expression-seeds.json');
  if (!source) return null;
  return asRecordList(source['seeds']).map((seed) => {
    const name: Record<string, string> = {};
    for (const [key, value] of Object.entries(asRecord(seed['name'])))
      if (typeof value === 'string') name[key] = value;
    return {
      expressionId: reqStr(seed['expressionId']),
      name,
      tier: reqStr(seed['tier']),
      notFACSOfficial: bool(seed['notFACSOfficial']),
      confidence: str(seed['confidence']),
      semantic: asRecord(seed['semantic']),
      facial: asRecord(seed['facial']),
      performance: asRecord(seed['performance']),
      coordination: asRecord(seed['coordination']),
      context: asRecord(seed['context']),
      provenanceRefs: strList(seed['provenance']),
    };
  });
}

export function projectRuntime(pack: LoadedKnowledgePack): RuntimeProviderCapability[] | null {
  const source = doc(pack, 'runtime-reference', 'runtime-reference/runtime-reference.json');
  if (!source) return null;
  return asRecordList(source['providers']).map((provider) => {
    const name = reqStr(provider['provider']);
    const component = reqStr(provider['component']);
    const model = str(provider['model']);
    return {
      providerId: [slug(name), slug(component), slug(model ?? 'none')].join(':'),
      provider: name,
      component,
      model,
      supportedAUs: provider['supportedAUs'],
      presence: provider['presence'],
      intensity: provider['intensity'],
      laterality: provider['laterality'],
      headPose: provider['headPose'],
      gaze: provider['gaze'],
      licenseClass: provider['licenseClass'],
      productionEligible: provider['productionEligible'],
      notes: provider['notes'],
      provenanceRefs: strList(provider['provenanceRefs']),
    };
  });
}

export function projectF02(
  pack: LoadedKnowledgePack,
): { entries: F02ReferenceEntry[]; conflicts: F02MappingConflict[] } | null {
  const mapping = doc(pack, 'f02-reference', 'f02-reference/f02-mapping-reference.json');
  const conflicts = doc(pack, 'f02-reference', 'f02-reference/f02-conflicts.json');
  if (!mapping || !conflicts) return null;
  return {
    entries: asRecordList(mapping['entries']).map((entry) => ({
      auCode: reqStr(entry['auCode']),
      ictTargets: strList(entry['ictTargets']),
      pyFeatTargets: strList(entry['pyFeatTargets']),
      arkitTargets: strList(entry['arkitTargets']),
      mediapipeRegion: entry['mediapipeRegion'] ?? null,
      conflicts: strList(entry['conflicts']),
      confidence: str(entry['confidence']),
      license: str(entry['license']),
      productionReady: false,
      calibrationNeeded: entry['calibrationNeeded'] !== false,
      sourceIds: strList(entry['sourceIds']),
    })),
    conflicts: asRecordList(conflicts['conflicts']).map((conflict) => {
      const auCode = reqStr(conflict['auCode']);
      return {
        mappingConflictId: reqStr(conflict['mappingConflictId']),
        auCode,
        codes: auCode
          .split('/')
          .map((code) => code.trim())
          .filter((code) => code.length > 0),
        sourceA: reqStr(conflict['sourceA']),
        sourceB: reqStr(conflict['sourceB']),
        targetA: reqStr(conflict['targetA']),
        targetB: reqStr(conflict['targetB']),
        adjudicated: false,
        state: 'UNRESOLVED',
      };
    }),
  };
}

export interface ProvenanceTables {
  readonly sources: Map<string, JsonRecord>;
  readonly licenses: Map<string, JsonRecord>;
}

export function projectProvenance(pack: LoadedKnowledgePack): ProvenanceTables | null {
  const sources = doc(pack, 'provenance', 'provenance/source-registry.json');
  const licenses = doc(pack, 'provenance', 'provenance/license-registry.json');
  if (!sources || !licenses) return null;
  const byId = (list: unknown): Map<string, JsonRecord> =>
    new Map(asRecordList(list).map((record) => [reqStr(record['sourceId']), record] as const));
  return { sources: byId(sources['sources']), licenses: byId(licenses['sources']) };
}

/** Freeze a freshly built projection (loader data is already frozen). */
export function frozen<TValue>(value: TValue): TValue {
  return deepFreeze(value);
}
