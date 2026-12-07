import {
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Texture,
  Vector3,
} from 'three';
import { GALAXY_PALETTES } from '../presets';
import type { GalaxyNode, GalaxySettings } from '../types';
import { createMatteSphereMaterial } from './planet-shaders';

/**
 * Bakes a clean circular portrait avatar with 2px faction ring into a crisp 160x160 CanvasTexture
 * so avatars read razor sharp inside 3D view without blocking lines behind.
 */
function loadCircularAvatarTexture(
  url: string,
  ringColorCss: string,
  onReady: () => void,
): CanvasTexture | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 160;
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, 160, 160);
      ctx.save();
      ctx.beginPath();
      ctx.arc(80, 80, 72, 0, Math.PI * 2);
      ctx.clip();
      const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      const dw = aspect > 1 ? 148 * aspect : 148;
      const dh = aspect > 1 ? 148 : 148 / aspect;
      ctx.drawImage(img, 80 - dw * 0.5, 80 - dh * 0.36, dw, dh);
      ctx.restore();

      ctx.beginPath();
      ctx.arc(80, 80, 72, 0, Math.PI * 2);
      ctx.lineWidth = 6;
      ctx.strokeStyle = ringColorCss;
      ctx.stroke();

      tex.needsUpdate = true;
      onReady();
    };
    img.src = url;
    return tex;
  } catch {
    return null;
  }
}

export class PlanetInstancedLayer {
  readonly group = new Group();

  private readonly nodes: readonly GalaxyNode[];
  private readonly sphereGeom: IcosahedronGeometry;
  private readonly planetMat;
  private readonly planetMesh: InstancedMesh;

  private readonly baseColorAttr: InstancedBufferAttribute;
  private readonly accentColorAttr: InstancedBufferAttribute;
  private readonly focusAttr: InstancedBufferAttribute;
  private readonly selectedAttr: InstancedBufferAttribute;

  private readonly portraitGroup = new Group();
  private readonly portraitSprites: {
    readonly nodeIndex: number;
    readonly sprite: Sprite;
    readonly mat: SpriteMaterial;
  }[] = [];
  private readonly portraitTextures: Texture[] = [];
  private readonly onAvatarReady: () => void;

  private readonly focusTargets: Float32Array;
  private selectedIndex = -1;

  constructor(
    nodes: readonly GalaxyNode[],
    initialSettings: GalaxySettings,
    onAvatarReady: () => void,
  ) {
    this.nodes = nodes;
    this.onAvatarReady = onAvatarReady;
    const count = Math.max(1, nodes.length);
    this.focusTargets = new Float32Array(count);

    // Clean high-segment icosahedron sphere (low poly count + smooth velvet normals)
    this.sphereGeom = new IcosahedronGeometry(1, 3);

    const baseColorArr = new Float32Array(count * 3);
    const accentColorArr = new Float32Array(count * 3);
    const focusArr = new Float32Array(count);
    const selectedArr = new Float32Array(count);

    nodes.forEach((_n, i) => {
      focusArr[i] = 1;
      selectedArr[i] = 0;
      this.focusTargets[i] = 1;
    });

    this.baseColorAttr = new InstancedBufferAttribute(baseColorArr, 3);
    this.accentColorAttr = new InstancedBufferAttribute(accentColorArr, 3);
    this.focusAttr = new InstancedBufferAttribute(focusArr, 1);
    this.selectedAttr = new InstancedBufferAttribute(selectedArr, 1);
    this.focusAttr.setUsage(DynamicDrawUsage);
    this.selectedAttr.setUsage(DynamicDrawUsage);

    this.sphereGeom.setAttribute('aBaseColor', this.baseColorAttr);
    this.sphereGeom.setAttribute('aAccentColor', this.accentColorAttr);
    this.sphereGeom.setAttribute('aFocusState', this.focusAttr);
    this.sphereGeom.setAttribute('aSelected', this.selectedAttr);

    this.planetMat = createMatteSphereMaterial();
    this.planetMesh = new InstancedMesh(this.sphereGeom, this.planetMat, count);
    this.planetMesh.count = nodes.length;
    this.planetMesh.frustumCulled = false;

    this.group.add(this.planetMesh, this.portraitGroup);

    // Circular avatar overlays (automatically crisp for any node that has a face portrait)
    nodes.forEach((n, idx) => {
      if (!n.avatarUrl) return;
      const tex = loadCircularAvatarTexture(
        n.avatarUrl,
        n.factionColor ?? '#60a5fa',
        this.onAvatarReady,
      );
      if (!tex) return;
      this.portraitTextures.push(tex);
      const mat = new SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 1,
        depthTest: true,
        depthWrite: false,
      });
      const sprite = new Sprite(mat);
      this.portraitGroup.add(sprite);
      this.portraitSprites.push({ nodeIndex: idx, sprite, mat });
    });

    this.applySettings(initialSettings);
  }

  applySettings(settings: GalaxySettings): void {
    const palette = GALAXY_PALETTES[settings.paletteId];
    const isLight = settings.themeMode === 'ink-paper';
    this.planetMat.uniforms['uLightMode']!.value = isLight ? 1 : 0;

    const tmpBase = new Color();
    const tmpAccent = new Color();

    this.nodes.forEach((node, i) => {
      if (node.factionColor) {
        tmpBase.set(node.factionColor);
      } else {
        const swatch =
          palette.nodeSwatches[i % palette.nodeSwatches.length] ?? palette.nodeSwatches[0]!;
        tmpBase.set(swatch.base);
      }
      tmpAccent.copy(tmpBase).lerp(new Color(0xffffff), 0.35);

      this.baseColorAttr.setXYZ(i, tmpBase.r, tmpBase.g, tmpBase.b);
      this.accentColorAttr.setXYZ(i, tmpAccent.r, tmpAccent.g, tmpAccent.b);
    });

    this.baseColorAttr.needsUpdate = true;
    this.accentColorAttr.needsUpdate = true;
  }

  setFocusState(
    focusedIds: ReadonlySet<string> | null,
    selectedId: string | null,
    hoveredId: string | null,
  ): void {
    this.selectedIndex = -1;
    this.nodes.forEach((n, i) => {
      const isSel = n.id === selectedId;
      if (isSel) this.selectedIndex = i;
      const inFocus = !focusedIds || focusedIds.has(n.id);
      const isActive = isSel || n.id === hoveredId;
      this.focusTargets[i] = isActive || inFocus ? 1.0 : 0.16;
      this.selectedAttr.setX(i, isSel ? 1 : 0);
    });
    this.selectedAttr.needsUpdate = true;
  }

  /**
   * Computes camera-compensated Screen-Space Clamped radii [12px, 34px] so zooming/panning in 3D
   * NEVER blows up planets across the screen or hides connecting lines.
   */
  updateMatrices(
    positions: Float32Array,
    camera: PerspectiveCamera,
    viewportHeight: number,
    hoveredIndex: number,
  ): void {
    const tanHalfFov = Math.tan(((camera.fov * Math.PI) / 180) * 0.5);
    const hSafe = Math.max(200, viewportHeight);
    const camX = camera.position.x;
    const camY = camera.position.y;
    const camZ = camera.position.z;

    const dummyMat = new Matrix4();
    const dummyPos = new Vector3();
    const dummyQuat = new Quaternion();
    const dummyScale = new Vector3();

    for (let i = 0; i < this.nodes.length; i += 1) {
      const node = this.nodes[i]!;
      const ix = i * 3;
      const px = positions[ix]!;
      const py = positions[ix + 1]!;
      const pz = positions[ix + 2]!;

      const dist = Math.max(12, Math.hypot(px - camX, py - camY, pz - camZ));
      const pxPerUnit = hSafe / (2 * dist * tanHalfFov);
      const desiredScreenPx = node.radius * 2.15 * pxPerUnit;
      const isSel = i === this.selectedIndex;
      const isHov = i === hoveredIndex;
      const clampedScreenPx =
        Math.max(11, Math.min(34, desiredScreenPx)) * (isSel ? 1.15 : isHov ? 1.07 : 1);
      const worldRadius = clampedScreenPx / Math.max(1e-4, pxPerUnit);

      this.focusAttr.setX(i, this.focusTargets[i]!);

      dummyPos.set(px, py, pz);
      dummyQuat.identity();
      dummyScale.setScalar(worldRadius);
      dummyMat.compose(dummyPos, dummyQuat, dummyScale);
      this.planetMesh.setMatrixAt(i, dummyMat);
    }

    this.focusAttr.needsUpdate = true;
    this.planetMesh.instanceMatrix.needsUpdate = true;

    // Position & scale circular avatar sprites right in front of each node's sphere
    const camForward = new Vector3();
    camera.getWorldDirection(camForward);
    for (const item of this.portraitSprites) {
      const i = item.nodeIndex;
      const ix = i * 3;
      const px = positions[ix]!;
      const py = positions[ix + 1]!;
      const pz = positions[ix + 2]!;
      const dist = Math.max(12, Math.hypot(px - camX, py - camY, pz - camZ));
      const pxPerUnit = hSafe / (2 * dist * tanHalfFov);
      const node = this.nodes[i]!;
      const desiredScreenPx = node.radius * 2.15 * pxPerUnit;
      const isSel = i === this.selectedIndex;
      const isHov = i === hoveredIndex;
      const clampedScreenPx =
        Math.max(11, Math.min(34, desiredScreenPx)) * (isSel ? 1.15 : isHov ? 1.07 : 1);
      const worldRadius = clampedScreenPx / Math.max(1e-4, pxPerUnit);

      // Offset subtly toward camera so portrait circle renders cleanly in front of sphere core
      item.sprite.position.set(
        px - camForward.x * worldRadius * 1.05,
        py - camForward.y * worldRadius * 1.05,
        pz - camForward.z * worldRadius * 1.05,
      );
      item.sprite.scale.setScalar(worldRadius * 2.05);
      item.mat.opacity = this.focusTargets[i]!;
    }
  }

  hitTest(raycaster: Raycaster): number {
    const hits = raycaster.intersectObject(this.planetMesh, false);
    const id = hits[0]?.instanceId;
    return typeof id === 'number' && id >= 0 && id < this.nodes.length ? id : -1;
  }

  dispose(): void {
    this.sphereGeom.dispose();
    this.planetMat.dispose();
    this.planetMesh.dispose();
    for (const s of this.portraitSprites) s.mat.dispose();
    for (const t of this.portraitTextures) t.dispose();
  }
}
