import type { Mesh, Object3D } from 'three';
import { Euler, Quaternion, Vector3 } from 'three';
import type { FacsRuntimeContract, FacsRuntimeAU } from '@hairuibo/ipc-contracts';
import { discoverMorphs, FacsRuntimeError } from './facs-morph-manifest';
import type { MorphManifestRow } from './facs-morph-manifest';
import type { FacialPreviewDriver, FacialPreviewState } from './authoring/facial-preview-driver';
import { CF01_ANATOMY, FacialSurfaceSolver, restingLidWeights } from './facial-deformation';
import { DEFAULT_FACIAL_SIMULATION, resolveFacialResponse } from './facial-response';
import type { FacialSimulationOptions } from './facial-response';
import { updateSkinActivity } from './portrait-materials';
import {
  supplementalResponse,
  supplementalHeadPose,
  supplementalEyePose,
} from './procedural-actions';

interface AUState {
  left: number;
  right: number;
}
// Static performance shortcuts use canonical AUs already present in the production head.
const LIPS_AU: Readonly<Record<string, string>> = {
  PRESSED: 'AU24',
  PARTED: 'AU25',
  PURSED: 'AU18',
  SMILING: 'AU12',
};
const JAW_AU: Readonly<Record<string, string>> = { TIGHT: 'AU31', DROPPED: 'AU26' };
// glTF pivot axes: +Y yaw toward the character's left; -X pitch upward.
const GAZE_ANGLES: Readonly<Record<string, readonly [number, number]>> = {
  LEFT: [0, 25],
  RIGHT: [0, -25],
  UP: [-18, 0],
  DOWN: [18, 0],
};
const intensity = (value: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)
    throw new FacsRuntimeError('FACS_INVALID_VALUE', 'Expected finite intensity in [0,1]');
  return value;
};

/** Single morph writer. Preview owns model/GPU lifetime; this controller owns facial state only. */
export class FacsRuntimeController implements FacialPreviewDriver {
  readonly kind = 'FACS3D';
  readonly deforms = true;
  private contract: FacsRuntimeContract | null = null;
  private meshes: Mesh[] = [];
  private manifest: MorphManifestRow[] = [];
  private states: Record<string, AUState> = {};
  private directEyes: Record<string, number> = {};
  private weights: Record<string, number> = {};
  private bilateral = new Set<string>();
  private explicit = new Set<string>();
  private effectiveStates: Record<string, AUState> = {};
  private simulation: FacialSimulationOptions = { ...DEFAULT_FACIAL_SIMULATION };
  private surfaceSolver: FacialSurfaceSolver | null = null;
  private eyePivots: { node: Object3D; rest: Quaternion }[] = [];
  private gazeRotation = new Quaternion();
  private headRoot: { node: Object3D; rest: Quaternion; position: Vector3 } | null = null;
  private listeners = new Set<() => void>();
  constructor(private readonly onChange: () => void = () => undefined) {}

  /** Observe state written by any caller, including expression playback. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  loadHead(scene: Object3D, contract: FacsRuntimeContract): void {
    const discovery = discoverMorphs(scene, contract);
    this.unloadHead();
    this.contract = structuredClone({
      ...contract,
      aus: [...contract.aus, ...(contract.proceduralAus ?? [])],
    });
    this.headRoot = {
      node: scene,
      rest: scene.quaternion.clone(),
      position: scene.position.clone(),
    };
    this.meshes = discovery.meshes;
    this.manifest = discovery.manifest;
    this.surfaceSolver = new FacialSurfaceSolver(this.meshes);
    // Jaw and smile-with-jaw correctives, baked through the same weight resolution as every frame.
    const ids = this.contract.aus.map((au) => au.id);
    this.surfaceSolver.bakeCorrectives((levels) => {
      const states = Object.fromEntries(
        ids.map((id) => [id, { left: levels[id] ?? 0, right: levels[id] ?? 0 }]),
      );
      const set = new Set(Object.keys(levels)),
        { weights, effective } = this.resolve(states, set, set);
      this.surfaceSolver?.apply(this.drawn(weights, effective), effective, this.simulation);
    });
    const pivots = ['L', 'R'].flatMap((side) => {
      const node = scene.getObjectByName(`FACS_EyePivot_${side}`);
      return node ? [{ node, rest: node.quaternion.clone() }] : [];
    });
    // Older assets have head-origin eyeballs. Never rotate those or guess an eye center.
    this.eyePivots = pivots.length === 2 ? pivots : [];
    this.resetAll();
  }
  unloadHead(): void {
    this.surfaceSolver?.dispose();
    this.surfaceSolver = null;
    for (const { node, rest } of this.eyePivots) node.quaternion.copy(rest);
    this.eyePivots = [];
    if (this.headRoot) {
      this.headRoot.node.quaternion.copy(this.headRoot.rest);
      this.headRoot.node.position.copy(this.headRoot.position);
      this.headRoot = null;
    }
    this.gazeRotation.identity();
    for (const mesh of this.meshes) mesh.morphTargetInfluences?.fill(0);
    this.meshes = [];
    this.manifest = [];
    this.states = {};
    this.weights = {};
    this.directEyes = {};
    this.contract = null;
    this.bilateral.clear();
    this.explicit.clear();
    this.effectiveStates = {};
  }
  setAU(id: string, value: number): void {
    const au = this.requireAU(id);
    intensity(value);
    if (au.sideSupport === 'UNILATERAL_ONLY' && value !== 0)
      throw new FacsRuntimeError('FACS_SIDE_UNSUPPORTED', `${id} requires an explicit single side`);
    this.states[id] = { left: value, right: value };
    this.explicit.add(id);
    this.bilateral.add(id);
    this.apply();
  }
  setAUSide(id: string, left: number, right: number): void {
    const au = this.requireAU(id);
    intensity(left);
    intensity(right);
    if (au.sideSupport === 'UNILATERAL_ONLY' && left > 0 && right > 0)
      throw new FacsRuntimeError('FACS_SIDE_UNSUPPORTED', `${id} is unilateral only`);
    this.states[id] = { left, right };
    this.explicit.add(id);
    this.bilateral.delete(id);
    this.apply();
  }
  setMorph(name: string, value: number): void {
    const contract = this.requireLoaded();
    intensity(value);
    const row = this.manifest.find((entry) => entry.shapeKeyName === name);
    if (!row || row.isCorrective) throw new FacsRuntimeError('FACS_MORPH_NOT_WRITABLE', name);
    if (contract.physicalEyeMorphs.some((eye) => eye.shapeKeyName === name)) {
      this.directEyes[name] = value;
      this.apply();
      return;
    }
    const au = contract.aus.find((entry) => entry.shapeKeyNames.includes(name));
    if (!au) throw new FacsRuntimeError('FACS_MAPPING_INVALID', name);
    const state = this.states[au.id] ?? { left: 0, right: 0 };
    if (name.endsWith('_B')) this.setAU(au.id, value);
    else
      this.setAUSide(
        au.id,
        name.endsWith('_L') ? value : state.left,
        name.endsWith('_R') ? value : state.right,
      );
  }
  resetAU(id: string): void {
    this.requireAU(id);
    this.states[id] = { left: 0, right: 0 };
    this.explicit.delete(id);
    this.bilateral.delete(id);
    this.apply();
  }
  resetAll(): void {
    const contract = this.requireLoaded();
    this.states = Object.fromEntries(contract.aus.map((au) => [au.id, { left: 0, right: 0 }]));
    this.directEyes = {};
    this.bilateral.clear();
    this.explicit.clear();
    this.gazeRotation.identity();
    this.apply();
  }
  getAUState(): Readonly<Record<string, Readonly<AUState>>> {
    return structuredClone(this.states);
  }
  getMorphState(): Readonly<Record<string, number>> {
    return { ...this.weights };
  }
  getEffectiveAUState(): Readonly<Record<string, Readonly<AUState>>> {
    return structuredClone(this.effectiveStates);
  }
  getSimulationOptions(): Readonly<FacialSimulationOptions> {
    return { ...this.simulation };
  }
  setSimulationOptions(options: Partial<FacialSimulationOptions>): void {
    for (const value of Object.values(options))
      if (typeof value !== 'boolean')
        throw new FacsRuntimeError('FACS_INVALID_VALUE', 'Expected boolean simulation setting');
    this.simulation = { ...this.simulation, ...options };
    if (this.contract) this.apply();
  }
  getDeformationDiagnostics(): ReturnType<FacialSurfaceSolver['getDiagnostics']> {
    return (
      this.surfaceSolver?.getDiagnostics() ?? {
        surfaces: 0,
        lastMilliseconds: 0,
        upperIncisorEdgeY: 0,
        upperLipEdgeVertex: -1,
        chinAnchor: CF01_ANATOMY.chinAnchor,
      }
    );
  }
  getCapabilities(): {
    loaded: boolean;
    shapeKeyCount: number;
    gazeAvailable: boolean;
    aus: readonly FacsRuntimeAU[];
    manifest: readonly MorphManifestRow[];
    diagnostics: { missing: string[]; duplicate: string[]; unknown: string[]; unbound: string[] };
  } {
    return {
      loaded: this.contract !== null,
      shapeKeyCount: new Set(this.manifest.map((row) => row.shapeKeyName)).size,
      gazeAvailable: this.eyePivots.length === 2,
      aus: structuredClone(this.contract?.aus ?? []),
      manifest: structuredClone(this.manifest),
      diagnostics: { missing: [], duplicate: [], unknown: [], unbound: [] },
    };
  }
  applyFacialState(state: FacialPreviewState): void {
    // Validate the whole expression before replacing any live state.
    const next = Object.fromEntries(
      this.requireLoaded().aus.map((au) => [au.id, { left: 0, right: 0 }]),
    );
    const bilateral = new Set<string>();
    const unilateral = new Set<string>();
    const explicit = new Set([
      ...state.activeAUs.map((action) => action.code),
      ...(state.mutedAUs ?? []),
    ]);
    for (const action of state.activeAUs) {
      const au = this.requireAU(action.code);
      const value = intensity(action.intensity);
      const side = (action.laterality ?? 'bilateral').toUpperCase();
      if (
        !['LEFT', 'RIGHT', 'BILATERAL', 'UNSPECIFIED'].includes(side) ||
        (au.sideSupport === 'UNILATERAL_ONLY' && !['LEFT', 'RIGHT'].includes(side))
      )
        throw new FacsRuntimeError('FACS_SIDE_UNSUPPORTED', action.code);
      const current = next[action.code];
      if (side === 'LEFT' || side === 'RIGHT') unilateral.add(action.code);
      else bilateral.add(action.code);
      if (current) {
        current.left = Math.max(current.left, side === 'RIGHT' ? 0 : value);
        current.right = Math.max(current.right, side === 'LEFT' ? 0 : value);
        if (au.sideSupport === 'UNILATERAL_ONLY' && current.left > 0 && current.right > 0)
          throw new FacsRuntimeError('FACS_SIDE_UNSUPPORTED', action.code);
      }
    }
    // Explicit AU presence owns both sides, including zero. Performance metadata only fills
    // an absent AU, at its authored intensity (default 50% when unspecified), without scaling.
    // Neutral/relaxed and descriptive-only states add no deformation. Blink is temporal data,
    // so a frequency must never be interpreted as a static eye-closure weight.
    for (const [performance, mapping] of [
      [state.lips, LIPS_AU],
      [state.jaw, JAW_AU],
    ] as const) {
      if (!performance) continue;
      const value = intensity(performance.intensity ?? 0.5);
      const code = mapping[performance.state ?? ''];
      if (!code || explicit.has(code)) continue;
      this.requireAU(code);
      next[code] = { left: value, right: value };
      bilateral.add(code);
    }
    const gazeValue = intensity(state.gaze?.intensity ?? 0.5);
    const [pitch, yaw] = GAZE_ANGLES[state.gaze?.direction ?? ''] ?? [0, 0];
    const radians = (Math.PI / 180) * gazeValue;
    const nextGaze = new Quaternion().setFromEuler(new Euler(pitch * radians, yaw * radians, 0));
    this.states = next;
    this.explicit = explicit;
    this.gazeRotation.copy(nextGaze);
    this.directEyes = {};
    this.bilateral = new Set([...bilateral].filter((id) => !unilateral.has(id)));
    this.apply();
  }
  private requireLoaded(): FacsRuntimeContract {
    if (!this.contract) throw new FacsRuntimeError('FACS_NOT_LOADED', 'Load production head first');
    return this.contract;
  }
  private requireAU(id: string): FacsRuntimeAU {
    const au = this.requireLoaded().aus.find((entry) => entry.id === id);
    if (!au) throw new FacsRuntimeError('FACS_UNKNOWN_AU', String(id));
    return au;
  }
  /** Morph weights and effective (coupled) AU levels for a set of AU states. */
  private resolve(
    states: Readonly<Record<string, AUState>>,
    explicit: ReadonlySet<string>,
    bilateral: ReadonlySet<string>,
  ) {
    const contract = this.requireLoaded();
    const weights: Record<string, number> = Object.fromEntries(
      this.manifest.map((row) => [row.shapeKeyName, 0]),
    );
    Object.assign(weights, this.directEyes);
    const effective = resolveFacialResponse(states, explicit, bilateral, this.simulation);
    supplementalResponse(effective, explicit);
    for (const au of contract.aus) {
      if (au.driver === 'PROCEDURAL') continue;
      const { left, right } = effective[au.id] ?? { left: 0, right: 0 };
      if (au.eyeClosureMappings.length > 0) {
        for (const eye of contract.physicalEyeMorphs)
          weights[eye.shapeKeyName] = Math.max(
            weights[eye.shapeKeyName] ?? 0,
            eye.side === 'LEFT' ? left : right,
          );
      } else if (
        left === right &&
        (bilateral.has(au.id) || !explicit.has(au.id)) &&
        au.shapeKeyNames.includes(`${au.id}_B`)
      ) {
        weights[`${au.id}_B`] = left;
      } else {
        weights[`${au.id}_L`] = left;
        weights[`${au.id}_R`] = right;
      }
    }
    for (const rule of contract.correctives)
      weights[rule.target] = (weights[rule.multiply[0]] ?? 0) * (weights[rule.multiply[1]] ?? 0);
    return { weights, effective };
  }
  /** The weights as drawn on the head: the canonical ones with the resting lid height folded into the eye closures
   * (see restingLidWeights) and every corrective re-multiplied on the result. getMorphState keeps the canonical ones. */
  private drawn(
    weights: Readonly<Record<string, number>>,
    effective: ReturnType<typeof resolveFacialResponse>,
  ): Record<string, number> {
    const drawn = restingLidWeights(weights, effective);
    for (const rule of this.requireLoaded().correctives)
      drawn[rule.target] = (drawn[rule.multiply[0]] ?? 0) * (drawn[rule.multiply[1]] ?? 0);
    return drawn;
  }
  private apply(): void {
    this.requireLoaded();
    const { weights, effective } = this.resolve(this.states, this.explicit, this.bilateral);
    for (const { node, rest } of this.eyePivots)
      node.quaternion
        .copy(rest)
        .multiply(this.gazeRotation)
        .multiply(supplementalEyePose(effective, node.name.endsWith('_L') ? 'left' : 'right'));
    if (this.headRoot) {
      const pose = supplementalHeadPose(effective);
      this.headRoot.node.quaternion.copy(this.headRoot.rest).multiply(pose.rotation);
      this.headRoot.node.position.copy(this.headRoot.position).add(pose.translation);
    }
    const drawn = this.surfaceSolver ? this.drawn(weights, effective) : weights;
    for (const mesh of this.meshes) {
      if (!mesh.morphTargetDictionary || !mesh.morphTargetInfluences) continue;
      for (const [name, index] of Object.entries(mesh.morphTargetDictionary))
        mesh.morphTargetInfluences[index] = drawn[name] ?? 0;
    }
    this.surfaceSolver?.apply(drawn, effective, this.simulation);
    for (const mesh of this.meshes) updateSkinActivity(mesh.material, effective);
    this.effectiveStates = effective;
    this.weights = weights;
    this.onChange();
    for (const listener of this.listeners) listener();
  }
}
