import { BufferAttribute, BufferGeometry, Color, Group, Points, PointsMaterial } from 'three';
import type { GalaxySettings } from '../types';

/**
 * Minimal, distraction-free deep-space backdrop:
 * - Clean slate dark (#111318) or off-white (#F6F7F9) background
 * - 150 subtle static spatial reference stars (opacity <= 0.16)
 * - Zero nebulae, zero cloud fog, zero spinning animation
 */
export class GalaxyBackdropLayers {
  readonly group = new Group();

  private readonly starGeom: BufferGeometry;
  private readonly starMat: PointsMaterial;
  private readonly starPoints: Points;

  constructor(initialSettings: GalaxySettings) {
    const starCount = 150;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    const starTint = new Color('#cbd5e1');

    for (let i = 0; i < starCount; i += 1) {
      const h1 = (((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) % 1;
      const h2 = (((Math.sin(i * 78.233) * 43758.5453) % 1) + 1) % 1;
      const h3 = (((Math.sin(i * 39.425) * 43758.5453) % 1) + 1) % 1;
      const u = h1 * 2 - 1;
      const phi = h2 * Math.PI * 2;
      const rad = 1100 + h3 * 700;
      const ring = Math.sqrt(Math.max(0, 1 - u * u));
      starPos[i * 3] = Math.cos(phi) * ring * rad;
      starPos[i * 3 + 1] = u * rad;
      starPos[i * 3 + 2] = Math.sin(phi) * ring * rad;
      starCol[i * 3] = starTint.r;
      starCol[i * 3 + 1] = starTint.g;
      starCol[i * 3 + 2] = starTint.b;
    }

    this.starGeom = new BufferGeometry();
    this.starGeom.setAttribute('position', new BufferAttribute(starPos, 3));
    this.starGeom.setAttribute('color', new BufferAttribute(starCol, 3));
    this.starMat = new PointsMaterial({
      size: 2.2,
      vertexColors: true,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      sizeAttenuation: false,
    });
    this.starPoints = new Points(this.starGeom, this.starMat);
    this.group.add(this.starPoints);

    this.applySettings(initialSettings);
  }

  applySettings(settings: GalaxySettings): void {
    const isLight = settings.themeMode === 'ink-paper';
    this.starPoints.visible = !isLight;
  }

  dispose(): void {
    this.starGeom.dispose();
    this.starMat.dispose();
  }
}
