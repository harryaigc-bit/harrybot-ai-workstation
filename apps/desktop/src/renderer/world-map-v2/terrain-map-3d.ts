import * as THREE from 'three';
import type { TerrainReader } from '@hairuibo/shared-types';
import { createOwnedOrbitControls } from '../world-map-3d/orbit-controls';
import type { MapPoint } from './terrain-brush';
import type { TileProjection } from './tile-projection';
import { displayOrigin } from './contour-settings';
import { authoritativeRayHit } from './terrain-ray';
import { sampleHeight } from '@hairuibo/world-map-core';

export type AtmospherePreset = 'day' | 'dusk' | 'night';

const ATMOSPHERE_CONFIG: Readonly<
  Record<
    AtmospherePreset,
    {
      sky: string;
      fogDensity: number;
      hemiSky: number;
      hemiGround: number;
      hemiIntensity: number;
      sunColor: number;
      sunIntensity: number;
      sunOffset: [number, number, number];
      fillColor: number;
      fillIntensity: number;
    }
  >
> = {
  day: {
    sky: '#d9e6f2',
    fogDensity: 0.000055,
    hemiSky: 0xf4f8ff,
    hemiGround: 0x6f685c,
    hemiIntensity: 1.45,
    sunColor: 0xfff5e4,
    sunIntensity: 1.75,
    sunOffset: [-0.55, 0.95, 0.55],
    fillColor: 0xbfd8f5,
    fillIntensity: 0.45,
  },
  dusk: {
    sky: '#dca88a',
    fogDensity: 0.00009,
    hemiSky: 0xffcfb0,
    hemiGround: 0x453b52,
    hemiIntensity: 1.15,
    sunColor: 0xffa65c,
    sunIntensity: 1.9,
    sunOffset: [-0.85, 0.42, 0.55],
    fillColor: 0x8d89c2,
    fillIntensity: 0.5,
  },
  night: {
    sky: '#111827',
    fogDensity: 0.00012,
    hemiSky: 0x5c7aa8,
    hemiGround: 0x1b202b,
    hemiIntensity: 0.95,
    sunColor: 0x9dc2ff,
    sunIntensity: 1.1,
    sunOffset: [0.45, 0.85, -0.45],
    fillColor: 0x4a6185,
    fillIntensity: 0.4,
  },
};

function disposeMaterials(materials: THREE.Material | THREE.Material[]): void {
  const list = materials instanceof THREE.Material ? [materials] : materials;
  for (const material of list) material.dispose();
}

export class Terrain3DView {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100000);
  readonly scene = new THREE.Scene();
  readonly orbit: ReturnType<typeof createOwnedOrbitControls>;
  private readonly tiles = new Map<
    string,
    { source: TileProjection; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> }
  >();
  private readonly material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private gridHelper: THREE.GridHelper | null = null;
  private atmosphere: AtmospherePreset = 'day';
  private center = { x: 0, z: 0, size: 320 };
  lost = false;
  private closed = false;
  private pendingRender = 0;
  frameTimes: number[] = [];
  metrics = { rebuiltTiles: 0, reusedTiles: 0, uploadMs: 0, renderMs: 0 };
  private origin = { east: 0, north: 0 };

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly reader: TerrainReader,
    private readonly onLoss: () => void,
    private readonly onRestore: () => void,
  ) {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        preserveDrawingBuffer: true,
      });
    } catch (error) {
      this.material.dispose();
      throw error;
    }
    let controls: ReturnType<typeof createOwnedOrbitControls> | null = null;
    try {
      this.renderer.setSize(canvas.width, canvas.height, false);
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = true;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.04;

      const d = reader.describe(),
        b = d.bounds,
        c = d.coordinates;
      const origin = displayOrigin(reader);
      this.origin = origin;
      const cx = ((b.minX + b.maxX) / 2) * c.spacingEast - origin.east,
        cz = (-(b.minY + b.maxY) / 2) * c.spacingNorth + origin.north,
        size = Math.max((b.maxX - b.minX) * c.spacingEast, (b.maxY - b.minY) * c.spacingNorth, 60);
      const centerSample = sampleHeight(
        reader,
        c.originEast + ((b.minX + b.maxX) / 2) * c.spacingEast,
        c.originNorth + ((b.minY + b.maxY) / 2) * c.spacingNorth,
      );
      const baseY = centerSample.status === 'VALID' ? centerSample.elevation : 0;
      this.center = { x: cx, z: cz, size };

      this.hemiLight = new THREE.HemisphereLight(0xf4f8ff, 0x6f685c, 1.45);
      this.scene.add(this.hemiLight);

      this.sunLight = new THREE.DirectionalLight(0xfff5e4, 1.75);
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.04;
      this.scene.add(this.sunLight);
      this.scene.add(this.sunLight.target);

      this.fillLight = new THREE.DirectionalLight(0xbfd8f5, 0.45);
      this.scene.add(this.fillLight);

      this.updateLightRig();
      this.createGrid();
      this.applyAtmosphere('day');

      controls = createOwnedOrbitControls(this.camera, canvas);
      this.orbit = controls;
      this.orbit.controls.enableDamping = false;
      this.orbit.controls.screenSpacePanning = false;
      this.orbit.controls.zoomToCursor = true;
      this.orbit.controls.panSpeed = 1.25;
      this.orbit.controls.rotateSpeed = 0.85;
      this.orbit.controls.zoomSpeed = 1.2;
      this.orbit.controls.minDistance = 2.5;
      this.orbit.controls.maxDistance = Math.max(2400, size * 2.4);
      this.orbit.controls.maxPolarAngle = Math.PI * 0.495;

      if (size > 600) {
        this.camera.position.set(cx + size * 0.32, baseY + size * 0.24, cz + size * 0.38);
      } else {
        this.camera.position.set(cx + size * 0.72, baseY + size * 0.78, cz + size * 0.86);
      }
      this.camera.aspect = canvas.width / canvas.height;
      this.camera.updateProjectionMatrix();
      this.orbit.controls.target.set(cx, baseY, cz);
      this.orbit.controls.update();
      this.orbit.controls.addEventListener('change', this.scheduleRender);
      canvas.addEventListener('webglcontextlost', this.contextLost);
      canvas.addEventListener('webglcontextrestored', this.contextRestored);
    } catch (error) {
      canvas.removeEventListener('webglcontextlost', this.contextLost);
      canvas.removeEventListener('webglcontextrestored', this.contextRestored);
      controls?.controls.removeEventListener('change', this.scheduleRender);
      controls?.dispose();
      if (this.gridHelper) {
        this.gridHelper.geometry.dispose();
        disposeMaterials(this.gridHelper.material);
      }
      this.material.dispose();
      this.scene.clear();
      try {
        this.renderer.dispose();
        this.renderer.forceContextLoss();
      } catch {
        // Preserve the original initialization failure while releasing whatever was allocated.
      }
      throw error;
    }
  }

  private updateLightRig(): void {
    const { x, z, size } = this.center;
    const cfg = ATMOSPHERE_CONFIG[this.atmosphere];
    const dist = Math.max(120, size * 1.15);
    this.sunLight.position.set(
      x + cfg.sunOffset[0] * dist,
      cfg.sunOffset[1] * dist,
      z + cfg.sunOffset[2] * dist,
    );
    this.sunLight.target.position.set(x, 0, z);
    const half = Math.min(900, Math.max(80, size * 0.55));
    this.sunLight.shadow.camera.left = -half;
    this.sunLight.shadow.camera.right = half;
    this.sunLight.shadow.camera.top = half;
    this.sunLight.shadow.camera.bottom = -half;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = dist * 3;
    this.sunLight.shadow.camera.updateProjectionMatrix();
    this.fillLight.position.set(
      x - cfg.sunOffset[0] * dist * 0.6,
      dist * 0.45,
      z - cfg.sunOffset[2] * dist * 0.6,
    );
  }

  private createGrid(): void {
    if (this.gridHelper) {
      this.gridHelper.geometry.dispose();
      disposeMaterials(this.gridHelper.material);
      this.scene.remove(this.gridHelper);
      this.gridHelper = null;
    }
    const d = this.reader.describe(),
      b = d.bounds,
      c = d.coordinates;
    const size = Math.max(
      (b.maxX - b.minX) * c.spacingEast,
      (b.maxY - b.minY) * c.spacingNorth,
      60,
    );
    const divisions = Math.max(
      10,
      Math.min(60, Math.round(size / (size <= 400 ? 10 : size <= 1500 ? 50 : 200))),
    );
    const grid = new THREE.GridHelper(size, divisions, 0x64748b, 0x94a3b8);
    const mat = grid.material as THREE.Material;
    mat.transparent = true;
    mat.opacity = 0.14;
    const h = sampleHeight(
      this.reader,
      c.originEast + ((b.minX + b.maxX) / 2) * c.spacingEast,
      c.originNorth + ((b.minY + b.maxY) / 2) * c.spacingNorth,
    );
    grid.position.set(
      this.center.x,
      (h.status === 'VALID' ? h.elevation : 0) + 0.04,
      this.center.z,
    );
    this.gridHelper = grid;
    this.scene.add(grid);
  }

  setGridVisible(visible: boolean): void {
    if (this.gridHelper) {
      this.gridHelper.visible = visible;
      this.render();
    }
  }

  getAtmosphere(): AtmospherePreset {
    return this.atmosphere;
  }

  setAtmosphere(preset: AtmospherePreset): void {
    if (this.atmosphere === preset) return;
    this.applyAtmosphere(preset);
    this.updateLightRig();
    this.markShadowsDirty();
    this.render();
  }

  private applyAtmosphere(preset: AtmospherePreset): void {
    this.atmosphere = preset;
    const cfg = ATMOSPHERE_CONFIG[preset];
    this.scene.background = new THREE.Color(cfg.sky);
    this.scene.fog = new THREE.FogExp2(
      cfg.sky,
      cfg.fogDensity * (this.center.size < 600 ? 0.65 : 1),
    );
    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity;
    this.sunLight.color.setHex(cfg.sunColor);
    this.sunLight.intensity = cfg.sunIntensity;
    this.fillLight.color.setHex(cfg.fillColor);
    this.fillLight.intensity = cfg.fillIntensity;
  }

  private contextLost = (event: Event): void => {
    event.preventDefault();
    this.lost = true;
    this.orbit.controls.enabled = false;
    this.clear();
    this.material.dispose();
    this.onLoss();
  };

  private contextRestored = (): void => {
    if (this.closed) return;
    this.lost = false;
    this.onRestore();
  };

  update(tiles: ReadonlyMap<string, TileProjection>): boolean {
    if (this.lost || this.closed) return false;
    const started = performance.now();
    let rebuiltTiles = 0,
      reusedTiles = 0;
    this.synchronizeOrigin();
    for (const [id, old] of this.tiles)
      if (!tiles.has(id)) {
        old.mesh.geometry.dispose();
        this.scene.remove(old.mesh);
        this.tiles.delete(id);
      }
    for (const [id, p] of tiles) {
      const old = this.tiles.get(id);
      if (
        old &&
        old.source.positions === p.positions &&
        old.source.normals === p.normals &&
        old.source.colors === p.colors &&
        old.source.indices === p.indices
      ) {
        old.source = p;
        reusedTiles++;
        continue;
      }
      rebuiltTiles++;
      if (old) {
        old.mesh.geometry.dispose();
        this.scene.remove(old.mesh);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3));
      g.setAttribute('color', new THREE.BufferAttribute(p.colors, 3));
      g.setIndex(new THREE.BufferAttribute(p.indices, 1));
      const mesh = new THREE.Mesh(g, this.material);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.tiles.set(id, { source: p, mesh });
    }
    if (this.gridHelper) {
      const d = this.reader.describe(),
        b = d.bounds,
        c = d.coordinates;
      const h = sampleHeight(
        this.reader,
        c.originEast + ((b.minX + b.maxX) / 2) * c.spacingEast,
        c.originNorth + ((b.minY + b.maxY) / 2) * c.spacingNorth,
      );
      if (h.status === 'VALID') this.gridHelper.position.y = h.elevation + 0.04;
    }
    this.metrics = {
      rebuiltTiles,
      reusedTiles,
      uploadMs: performance.now() - started,
      renderMs: 0,
    };
    if (rebuiltTiles > 0) this.markShadowsDirty();
    this.render();
    return true;
  }

  resetCamera(): void {
    const d = this.reader.describe(),
      b = d.bounds,
      c = d.coordinates,
      origin = displayOrigin(this.reader);
    const size = Math.max(
      (b.maxX - b.minX) * c.spacingEast,
      (b.maxY - b.minY) * c.spacingNorth,
      60,
    );
    const point = {
      east: c.originEast + ((b.minX + b.maxX) / 2) * c.spacingEast,
      north: c.originNorth + ((b.minY + b.maxY) / 2) * c.spacingNorth,
    };
    this.focus(point);
    if (size > 600) {
      this.camera.position.set(
        this.orbit.controls.target.x + size * 0.62,
        this.orbit.controls.target.y + size * 0.54,
        this.orbit.controls.target.z + size * 0.72,
      );
    } else {
      this.camera.position.set(
        this.orbit.controls.target.x + size * 0.72,
        this.orbit.controls.target.y + size * 0.78,
        this.orbit.controls.target.z + size * 0.86,
      );
    }
    this.origin = origin;
    this.orbit.controls.update();
    this.render();
  }

  /** Rebase display coordinates before navigation after a structural restore. */
  synchronizeOrigin(): void {
    const origin = displayOrigin(this.reader),
      dx = this.origin.east - origin.east,
      dz = origin.north - this.origin.north;
    this.camera.position.x += dx;
    this.camera.position.z += dz;
    this.orbit.controls.target.x += dx;
    this.orbit.controls.target.z += dz;
    this.origin = origin;
  }

  focus(point: MapPoint): void {
    const d = this.reader.describe(),
      origin = displayOrigin(this.reader),
      height = sampleHeight(this.reader, point.east, point.north);
    const target = new THREE.Vector3(
      point.east - d.coordinates.originEast - origin.east,
      height.status === 'VALID' ? height.elevation : 0,
      -(point.north - d.coordinates.originNorth - origin.north),
    );
    this.camera.position.add(target.clone().sub(this.orbit.controls.target));
    this.orbit.controls.target.copy(target);
    this.orbit.controls.update();
    this.render();
  }

  markShadowsDirty(): void {
    this.renderer.shadowMap.needsUpdate = true;
  }

  private scheduleRender = (): void => {
    if (this.lost || this.closed) return;
    if (typeof requestAnimationFrame !== 'function') {
      this.render();
      return;
    }
    if (this.pendingRender) return;
    this.pendingRender = requestAnimationFrame(() => {
      this.pendingRender = 0;
      this.render();
    });
  };

  render = (): void => {
    if (this.pendingRender && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.pendingRender);
      this.pendingRender = 0;
    }
    if (this.lost || this.closed) return;
    const start = performance.now();
    this.renderer.render(this.scene, this.camera);
    this.metrics.renderMs = performance.now() - start;
    this.frameTimes.push(this.metrics.renderMs);
    if (this.frameTimes.length > 256) this.frameTimes.shift();
  };

  /** Exact ray/triangle hit against CURRENT authoritative samples, never cached GPU heights. */
  point(clientX: number, clientY: number): MapPoint | null {
    if (this.lost || this.closed) return null;
    const rect = this.canvas.getBoundingClientRect(),
      raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(
      new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((clientY - rect.top) / rect.height) * 2,
      ),
      this.camera,
    );
    const origin = displayOrigin(this.reader);
    raycaster.ray.origin.x += origin.east;
    raycaster.ray.origin.z -= origin.north;
    return authoritativeRayHit(this.reader, raycaster.ray);
  }

  private clear(): void {
    for (const { mesh } of this.tiles.values()) {
      mesh.geometry.dispose();
      this.scene.remove(mesh);
    }
    this.tiles.clear();
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.lost = true;
    if (this.pendingRender && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.pendingRender);
      this.pendingRender = 0;
    }
    this.canvas.removeEventListener('webglcontextlost', this.contextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.contextRestored);
    this.orbit.controls.removeEventListener('change', this.scheduleRender);
    this.orbit.dispose();
    this.clear();
    if (this.gridHelper) {
      this.gridHelper.geometry.dispose();
      disposeMaterials(this.gridHelper.material);
      this.scene.remove(this.gridHelper);
      this.gridHelper = null;
    }
    this.material.dispose();
    this.sunLight.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
