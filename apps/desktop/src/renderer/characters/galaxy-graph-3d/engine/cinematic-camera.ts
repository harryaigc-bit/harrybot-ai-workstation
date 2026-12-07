import { PerspectiveCamera, Vector2, Vector3 } from 'three';
import { createOwnedOrbitControls } from '../../../world-map-3d/orbit-controls';

interface CameraTween {
  readonly startPos: Vector3;
  readonly endPos: Vector3;
  readonly startTarget: Vector3;
  readonly endTarget: Vector3;
  readonly startTime: number;
  readonly duration: number;
}

/**
 * Calm, demand-driven OrbitControls camera rig:
 * - Zero auto-rotate, zero Wander, zero idle drifting
 * - Wheel zoom is detached (routed to Semantic Spread Factor) so planets never collide with lens
 * - Supports horizontal side-on Pair Spotlight & one-shot path framing
 */
export class CinematicCameraController {
  readonly camera: PerspectiveCamera;
  readonly controls: ReturnType<typeof createOwnedOrbitControls>['controls'];
  private readonly disposeControls: () => void;
  private readonly onNeedsRender: () => void;

  private tween: CameraTween | null = null;
  private overviewDist = 320;
  private readonly onControlsStartRef: () => void;
  private readonly onControlsChangeRef: () => void;

  constructor(
    width: number,
    height: number,
    domElement: HTMLCanvasElement,
    onNeedsRender: () => void,
  ) {
    this.onNeedsRender = onNeedsRender;
    this.camera = new PerspectiveCamera(44, Math.max(1, width) / Math.max(1, height), 0.5, 4200);
    this.camera.position.set(40, 120, 310);

    const owned = createOwnedOrbitControls(this.camera, domElement);
    this.controls = owned.controls;
    this.disposeControls = owned.dispose;

    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.14;
    this.controls.enableZoom = false; // Wheel drives Semantic Spread Factor instead of lens-clipping!
    this.controls.rotateSpeed = 0.72;
    this.controls.panSpeed = 0.75;
    this.controls.minDistance = 120;
    this.controls.maxDistance = 1400;
    this.controls.autoRotate = false;
    this.controls.update();

    this.onControlsStartRef = () => {
      this.tween = null;
      this.onNeedsRender();
    };
    this.onControlsChangeRef = () => {
      this.onNeedsRender();
    };
    this.controls.addEventListener('start', this.onControlsStartRef);
    this.controls.addEventListener('change', this.onControlsChangeRef);
  }

  setAspect(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  isTweening(): boolean {
    return this.tween !== null;
  }

  getOverviewDistance(): number {
    return this.overviewDist;
  }

  getCurrentDistance(): number {
    return this.camera.position.distanceTo(this.controls.target);
  }

  flyToOverview(
    positions: Float32Array,
    nodeCount: number,
    reducedMotion: boolean,
    immediate = false,
  ): void {
    let maxR = 110;
    for (let i = 0; i < nodeCount; i += 1) {
      const ix = i * 3;
      const r = Math.hypot(positions[ix]!, positions[ix + 1]!, positions[ix + 2]!);
      if (r + 24 > maxR) maxR = r + 24;
    }
    const endPos = new Vector3(maxR * 0.22, maxR * 0.62, maxR * 2.1);
    const endTarget = new Vector3(0, 0, 0);
    this.overviewDist = endPos.length();

    if (immediate || reducedMotion) {
      this.camera.position.copy(endPos);
      this.controls.target.copy(endTarget);
      this.controls.update();
      this.tween = null;
      this.onNeedsRender();
      return;
    }
    this.tween = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      startTime: performance.now(),
      duration: 320,
    };
    this.onNeedsRender();
  }

  flyToNode(
    positions: Float32Array,
    nodeIndex: number,
    neighborIndices: readonly number[],
    reducedMotion: boolean,
  ): void {
    if (nodeIndex < 0) return;
    const ix = nodeIndex * 3;
    const px = positions[ix]!;
    const py = positions[ix + 1]!;
    const pz = positions[ix + 2]!;
    const planetPos = new Vector3(px, py, pz);

    const uNeighbors = new Vector3();
    for (const ni of neighborIndices) {
      const nx = ni * 3;
      uNeighbors.x += positions[nx]! - px;
      uNeighbors.y += positions[nx + 1]! - py;
      uNeighbors.z += positions[nx + 2]! - pz;
    }
    if (uNeighbors.lengthSq() > 0.01) {
      uNeighbors.normalize();
    } else {
      uNeighbors.copy(this.camera.position).sub(planetPos);
      if (uNeighbors.lengthSq() < 0.01) uNeighbors.set(0.3, 0.2, 1);
      uNeighbors.normalize();
    }

    const dir2 = new Vector2(uNeighbors.x, uNeighbors.z);
    if (dir2.lengthSq() < 1e-4) dir2.set(0, 1);
    dir2.rotateAround(new Vector2(0, 0), (52 * Math.PI) / 180).normalize();

    const camDir = new Vector3(
      dir2.x,
      Math.max(0.18, uNeighbors.y * 0.35 + 0.22),
      dir2.y,
    ).normalize();
    const dist = Math.max(145, Math.min(260, this.overviewDist * 0.56));
    const endPos = planetPos.clone().addScaledVector(camDir, dist);
    const endTarget = planetPos.clone().addScaledVector(uNeighbors, 16);

    if (reducedMotion) {
      this.camera.position.copy(endPos);
      this.controls.target.copy(endTarget);
      this.controls.update();
      this.tween = null;
      this.onNeedsRender();
      return;
    }

    this.tween = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      startTime: performance.now(),
      duration: 320,
    };
    this.onNeedsRender();
  }

  /**
   * Aligns camera perpendicular to segment (A -> B) so their connecting line lies horizontally
   * across the viewport with zero foreshortening overlap.
   */
  flyToPairSideOn(
    positions: Float32Array,
    idxA: number,
    idxB: number,
    reducedMotion: boolean,
  ): void {
    const ax = positions[idxA * 3]!;
    const ay = positions[idxA * 3 + 1]!;
    const az = positions[idxA * 3 + 2]!;
    const bx = positions[idxB * 3]!;
    const by = positions[idxB * 3 + 1]!;
    const bz = positions[idxB * 3 + 2]!;

    const mid = new Vector3((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    const ab = new Vector3(bx - ax, by - ay, bz - az);
    const abLen = Math.max(20, ab.length());
    ab.normalize();

    // Horizontal perpendicular side direction cross(AB, up)
    const sideDir = new Vector3().crossVectors(ab, new Vector3(0, 1, 0));
    if (sideDir.lengthSq() < 1e-4) sideDir.set(0, 0, 1);
    sideDir.normalize();
    // Pick whichever side hemisphere is closer to current camera so we don't flip 180 deg unnecessarily
    if (sideDir.dot(this.camera.position.clone().sub(mid)) < 0) {
      sideDir.negate();
    }
    sideDir.y += 0.22;
    sideDir.normalize();

    const dist = Math.max(145, abLen * 2.1 + 60);
    const endPos = mid.clone().addScaledVector(sideDir, dist);

    if (reducedMotion) {
      this.camera.position.copy(endPos);
      this.controls.target.copy(mid);
      this.controls.update();
      this.tween = null;
      this.onNeedsRender();
      return;
    }

    this.tween = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget: mid,
      startTime: performance.now(),
      duration: 320,
    };
    this.onNeedsRender();
  }

  flyToPathOverview(
    positions: Float32Array,
    nodeIndices: readonly number[],
    reducedMotion: boolean,
  ): void {
    if (nodeIndices.length === 0) return;
    if (nodeIndices.length === 2) {
      this.flyToPairSideOn(positions, nodeIndices[0]!, nodeIndices[1]!, reducedMotion);
      return;
    }
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const idx of nodeIndices) {
      const ix = idx * 3;
      cx += positions[ix]!;
      cy += positions[ix + 1]!;
      cz += positions[ix + 2]!;
    }
    cx /= nodeIndices.length;
    cy /= nodeIndices.length;
    cz /= nodeIndices.length;

    let pathRadius = 40;
    for (const idx of nodeIndices) {
      const ix = idx * 3;
      const d = Math.hypot(positions[ix]! - cx, positions[ix + 1]! - cy, positions[ix + 2]! - cz);
      if (d > pathRadius) pathRadius = d;
    }

    const endTarget = new Vector3(cx, cy, cz);
    const viewDir = this.camera.position.clone().sub(endTarget);
    if (viewDir.lengthSq() < 1) viewDir.set(0.24, 0.56, 1.0);
    else viewDir.y = Math.max(viewDir.length() * 0.34, viewDir.y);
    viewDir.normalize();

    const dist = Math.max(140, pathRadius * 2.4 + 56);
    const endPos = endTarget.clone().addScaledVector(viewDir, dist);

    if (reducedMotion) {
      this.camera.position.copy(endPos);
      this.controls.target.copy(endTarget);
      this.controls.update();
      this.tween = null;
      this.onNeedsRender();
      return;
    }

    this.tween = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      startTime: performance.now(),
      duration: 320,
    };
    this.onNeedsRender();
  }

  /**
   * Advances active camera transition & damping once. Returns true if another frame is needed.
   */
  step(now: number): boolean {
    let busy = false;
    if (this.tween) {
      const t = Math.min(1, (now - this.tween.startTime) / this.tween.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(this.tween.startPos, this.tween.endPos, eased);
      this.controls.target.lerpVectors(this.tween.startTarget, this.tween.endTarget, eased);
      if (t >= 1) {
        this.tween = null;
      } else {
        busy = true;
      }
    }
    const damped = this.controls.update();
    return busy || damped;
  }

  dispose(): void {
    this.controls.removeEventListener('start', this.onControlsStartRef);
    this.controls.removeEventListener('change', this.onControlsChangeRef);
    this.disposeControls();
  }
}
