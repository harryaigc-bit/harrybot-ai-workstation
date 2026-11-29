import { Mesh } from 'three';
import type { Object3D } from 'three';
import { CF01_PRODUCTION_SHA256, FACS_PROCEDURAL_ACTIONS } from '@hairuibo/ipc-contracts';
import type { FacsRuntimeContract } from '@hairuibo/ipc-contracts';

export interface MorphManifestRow {
  readonly shapeKeyName: string;
  readonly meshName: string;
  readonly morphIndex: number;
  readonly category: 'AU' | 'EYE_CLOSE' | 'CORRECTIVE';
  readonly side: string;
  readonly canonicalAU: readonly string[];
  readonly isCorrective: boolean;
  readonly driverType: 'DIRECT' | 'SHARED_MAX' | 'PRODUCT';
  readonly runtimeVisible: boolean;
}
export class FacsRuntimeError extends Error {
  constructor(
    readonly code: string,
    detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'FacsRuntimeError';
  }
}

/** Discover real dictionaries, including oral follower bindings. Counts are per head, not sum of meshes. */
export function discoverMorphs(
  scene: Object3D,
  contract: FacsRuntimeContract,
): {
  meshes: Mesh[];
  manifest: MorphManifestRow[];
  head: Mesh;
} {
  const fail = (detail: string): never => {
    throw new FacsRuntimeError('FACS_MAPPING_INVALID', detail);
  };
  if (
    contract.assetSha256 !== CF01_PRODUCTION_SHA256 ||
    contract.aus.length !== 31 ||
    new Set(contract.aus.map((au) => au.id)).size !== 31
  )
    fail('Expected sealed asset and 31 unique canonical AUs');
  const expected = new Set(contract.aus.flatMap((au) => [...au.shapeKeyNames]));
  const extensions = contract.proceduralAus ?? [];
  if (
    new Set(extensions.map((au) => au.id)).size !== extensions.length ||
    extensions.some(
      (au) =>
        au.driver !== 'PROCEDURAL' ||
        au.shapeKeyNames.length !== 0 ||
        au.eyeClosureMappings.length !== 0 ||
        !FACS_PROCEDURAL_ACTIONS.some((action) => action.code === au.id) ||
        contract.aus.some((base) => base.id === au.id),
    )
  )
    fail('Invalid procedural authoring inventory');
  const eyes = contract.physicalEyeMorphs;
  if (expected.size !== 84 || eyes.length !== 2)
    fail('Canonical physical target inventory incomplete');
  for (const eye of eyes) expected.add(eye.shapeKeyName);
  const correctionNames = new Set(contract.correctives.map((rule) => rule.target));
  if (contract.correctives.length !== 46 || correctionNames.size !== 46)
    fail('Expected 46 unique corrective rules');
  for (const rule of contract.correctives) {
    if (
      Array.from(rule.multiply).length !== 2 ||
      !rule.multiply.every((name) => expected.has(name)) ||
      expected.has(rule.target)
    )
      fail(`Unbound corrective ${rule.target}`);
  }
  for (const name of correctionNames) expected.add(name);
  if (expected.size !== 132) fail('Expected 132 unique targets');
  for (const au of contract.aus) {
    if (!['UNILATERAL_ONLY', 'UNILATERAL_OR_BILATERAL'].includes(au.sideSupport))
      fail(`Unsupported capability ${au.id}`);
    if (au.shapeKeyNames.length === 0) {
      const requiredSides =
        au.sideSupport === 'UNILATERAL_ONLY' ? ['LEFT', 'RIGHT'] : ['LEFT', 'RIGHT', 'BILATERAL'];
      if (
        au.eyeClosureMappings.length !== requiredSides.length ||
        !requiredSides.every((side) =>
          au.eyeClosureMappings.some((mapping) => mapping.side === side),
        )
      )
        fail(`Missing eye bindings ${au.id}`);
      for (const mapping of au.eyeClosureMappings) {
        if (
          mapping.side !== 'BILATERAL' &&
          !eyes.some((eye) => eye.morphId === mapping.coreMorphId && eye.side === mapping.side)
        )
          fail(`Invalid eye target ${au.id}`);
        if (mapping.side === 'BILATERAL' && mapping.coreMorphId !== 'CORE_EYE_CLOSE_BILATERAL')
          fail(`Invalid bilateral composition ${au.id}`);
      }
    } else if (
      !['L', 'R', ...(au.sideSupport === 'UNILATERAL_ONLY' ? [] : ['B'])].every((side) =>
        au.shapeKeyNames.includes(`${au.id}_${side}`),
      )
    )
      fail(`Missing side binding ${au.id}`);
  }
  const meshes: Mesh[] = [];
  const manifest: MorphManifestRow[] = [];
  scene.traverse((node) => {
    if (!(node instanceof Mesh) || !node.morphTargetDictionary) return;
    const dictionary = node.morphTargetDictionary;
    const names = Object.keys(dictionary);
    const exportedNames: unknown = node.userData['targetNames'];
    if (Array.isArray(exportedNames) && new Set(exportedNames).size !== exportedNames.length)
      fail(`Duplicate target names in ${node.name}`);
    if (
      !node.morphTargetInfluences ||
      names.length !== node.morphTargetInfluences.length ||
      new Set(Object.values(dictionary)).size !== names.length
    )
      fail(`Duplicate or unbound indices in ${node.name}`);
    if (meshes.some((mesh) => mesh.name === node.name)) fail(`Mesh name conflict ${node.name}`);
    meshes.push(node as Mesh);
    for (const [name, index] of Object.entries(dictionary)) {
      if (!expected.has(name)) fail(`Unknown morph ${node.name}/${name}`);
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= (node.morphTargetInfluences?.length ?? 0)
      )
        fail(`Invalid morph index ${name}`);
      const corrective = correctionNames.has(name);
      const eye = eyes.find((entry) => entry.shapeKeyName === name);
      const rule = contract.correctives.find((entry) => entry.target === name);
      const correctiveEye = rule && eyes.find((entry) => entry.shapeKeyName === rule.multiply[0]);
      const owners = contract.aus.filter(
        (au) =>
          au.shapeKeyNames.includes(name) ||
          (eye && au.eyeClosureMappings.some((mapping) => mapping.coreMorphId === eye.morphId)) ||
          (rule && au.shapeKeyNames.includes(rule.multiply[1])),
      );
      if (owners.length === 0) fail(`Unbound morph ${name}`);
      manifest.push({
        shapeKeyName: name,
        meshName: node.name,
        morphIndex: index,
        category: corrective ? 'CORRECTIVE' : eye ? 'EYE_CLOSE' : 'AU',
        side:
          eye?.side ??
          correctiveEye?.side ??
          (name.endsWith('_L') ? 'LEFT' : name.endsWith('_R') ? 'RIGHT' : 'BILATERAL'),
        canonicalAU: owners.map((au) => au.id),
        isCorrective: corrective,
        driverType: corrective ? 'PRODUCT' : eye ? 'SHARED_MAX' : 'DIRECT',
        runtimeVisible: !corrective,
      });
    }
  });
  // Followers (lashes, brows, teeth) may carry eye-closure or AU targets too; the head carries the whole contract.
  const heads = meshes.filter((mesh) =>
    [...expected].every((name) => mesh.morphTargetDictionary?.[name] !== undefined),
  );
  if (heads.length !== 1) fail('Expected one production head');
  const head = heads[0];
  if (!head || Object.keys(head.morphTargetDictionary ?? {}).length !== 132)
    fail('Head must have 132 morph targets');
  for (const name of expected)
    if (head?.morphTargetDictionary?.[name] === undefined) fail(`Missing head morph ${name}`);
  if (!head) return fail('Head missing');
  return { meshes, manifest, head };
}
