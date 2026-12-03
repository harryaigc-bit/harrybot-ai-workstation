import type { WorldMapScene, ScenePoint } from '@hairuibo/shared-types';
import {
  emptyScene,
  resolveObject,
  transformPoint,
  pathPoints,
  visibleSceneObjects,
} from '@hairuibo/world-map-core';
import type { SceneSessionPort as WorldMapDocumentSession } from './scene-session-port';
import type { Terrain2DView, Terrain3DView } from './terrain-views';
import {
  attachSelectionBox,
  attachSelectionBoxFromBounds,
  buildSemanticRoot,
  disposeSemanticRoot,
  pickBatchedObjectId,
} from './scene-geometry';
import { parseModelImport, type IndependentModelPreview } from './model-import';
import { Box3, Group, Raycaster, Vector2 } from 'three';
import { displayOrigin } from './contour-settings';

export class SceneProjection {
  private root: ReturnType<typeof buildSemanticRoot> | null = null;
  cutaway: string | null = null;
  floor: string | null = null;
  selected: string | null = null;
  private generation = 0;
  private previews: IndependentModelPreview[] = [];
  private threeView: Terrain3DView | null;

  constructor(
    readonly session: WorldMapDocumentSession,
    readonly two: Terrain2DView,
    three: Terrain3DView | null,
  ) {
    this.threeView = three;
  }

  get three(): Terrain3DView | null {
    return this.threeView;
  }

  setThreeView(three: Terrain3DView | null): void {
    if (this.threeView === three) return;
    this.threeView = three;
    this.generation++;
  }

  async draw(): Promise<void> {
    const three = this.threeView && !this.threeView.lost ? this.threeView : null;
    const generation = ++this.generation,
      token = this.session.state().token;
    for (const p of this.previews) p.dispose();
    this.previews = [];
    const scene = this.session.scene() ?? emptyScene();
    this.root && disposeSemanticRoot(this.root);
    this.root = three
      ? buildSemanticRoot(scene, this.session.terrain, this.cutaway, this.floor, this.selected)
      : null;
    if (this.root) three?.scene.add(this.root);
    this.draw2D(scene);
    if (!three || !this.root) return;
    three.markShadowsDirty();
    three.render();
    for (const object of visibleSceneObjects(scene, this.cutaway, this.floor)) {
      const version = object.geometry.assetVersionId;
      if (object.geometry.type !== 'MODEL' || !version) continue;
      const asset = scene.assets.find((a) => a.versionId === version);
      if (!asset) continue;
      const current = (): boolean =>
        generation === this.generation &&
        !this.session.state().closed &&
        this.session.state().token.sessionEpoch === token.sessionEpoch &&
        this.session.state().token.expectedRevision === token.expectedRevision;
      const preview = await parseModelImport(
        { format: asset.format, bytes: asset.bytes, assetVersionId: version },
        { isCurrent: current },
      );
      if (!current()) {
        preview.dispose();
        return;
      }
      const resolved = resolveObject(scene, object, this.session.terrain);
      if (resolved.status !== 'VALID') {
        preview.dispose();
        continue;
      }
      const placeholder = this.root.children.find((c) => c.userData['objectId'] === object.id);
      if (placeholder) {
        this.root.remove(placeholder);
        disposeSemanticRoot(placeholder);
      }
      const group = new Group(),
        t = resolved.transform;
      const d = this.session.terrain.describe(),
        origin = displayOrigin(this.session.terrain);
      group.position.set(
        t.east - d.coordinates.originEast - origin.east,
        t.up,
        -t.north + d.coordinates.originNorth + origin.north,
      );
      group.rotation.y = (-t.rotation * Math.PI) / 180;
      group.scale.setScalar(t.scale);
      group.add(preview.root);
      group.userData['objectId'] = object.id;
      group.userData['layerId'] = object.layerId;
      group.userData['kind'] = object.kind;
      preview.root.traverse((ch) => {
        ch.userData['objectId'] = object.id;
        ch.userData['layerId'] = object.layerId;
      });
      const bounds = new Box3().setFromObject(group);
      const boundsMap = this.root.userData['objectBounds'] as Map<string, Box3> | undefined;
      if (!bounds.isEmpty()) boundsMap?.set(object.id, bounds);
      if (this.selected === object.id) {
        const staleBoxes = this.root.children.filter(
          (c) => c.userData['selectionBoxFor'] === object.id,
        );
        for (const w of staleBoxes) {
          this.root.remove(w);
          disposeSemanticRoot(w);
        }
        const box = attachSelectionBox(group, object.id);
        if (box) this.root.add(box);
      }
      this.root.add(group);
      this.previews.push(preview);
    }
    if (generation === this.generation) {
      three.markShadowsDirty();
      three.render();
    }
  }

  /** Lightweight 3D selection highlight sync without reloading async 3D models. */
  refreshSelection(): void {
    if (!this.root) return;
    for (const topBox of this.root.children.filter((c) => Boolean(c.userData['selectionBoxFor']))) {
      this.root.remove(topBox);
      disposeSemanticRoot(topBox);
    }
    for (const child of this.root.children) {
      const existing = child.children.filter((c) => Boolean(c.userData['selectionBoxFor']));
      for (const w of existing) {
        child.remove(w);
        disposeSemanticRoot(w);
      }
    }
    if (this.selected) {
      const boundsMap = this.root.userData['objectBounds'] as Map<string, Box3> | undefined;
      const bounds = boundsMap?.get(this.selected);
      let box = bounds ? attachSelectionBoxFromBounds(bounds, this.selected) : null;
      if (!box) {
        const directChild = this.root.children.find(
          (c) => c.userData['objectId'] === this.selected,
        );
        if (directChild) box = attachSelectionBox(directChild, this.selected);
      }
      if (box) this.root.add(box);
    }
    this.three?.render();
  }

  /** Raycasts directly against rendered 3D scene objects (roofs, walls, trees, props, rooms). */
  pick3D(clientX: number, clientY: number): string | null {
    const three = this.three;
    if (!this.root || !three || three.lost) return null;
    const scene = this.session.scene() ?? emptyScene();
    const rect = three.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const raycaster = new Raycaster();
    raycaster.setFromCamera(
      new Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((clientY - rect.top) / rect.height) * 2,
      ),
      three.camera,
    );
    const hits = raycaster.intersectObjects(this.root.children, true);
    for (const hit of hits) {
      if (hit.object.userData['skipPick']) continue;
      const id = pickBatchedObjectId(hit);
      if (!id) continue;
      const obj = scene.objects.find((o) => o.id === id);
      if (!obj) continue;
      if (scene.layers.find((l) => l.id === obj.layerId)?.locked) continue;
      return id;
    }
    return null;
  }

  draw2D(scene: WorldMapScene): void {
    const ctx = this.two.canvas.getContext('2d');
    if (!ctx) return;
    const b = this.two.bounds(),
      c = this.session.terrain.describe().coordinates,
      w = this.two.canvas.width,
      h = this.two.canvas.height;
    const screen = (p: ScenePoint): [number, number] => [
      ((p.east - c.originEast - b.minX * c.spacingEast) / (b.maxX - b.minX) / c.spacingEast) * w,
      ((b.maxY * c.spacingNorth - p.north + c.originNorth) / (b.maxY - b.minY) / c.spacingNorth) *
        h,
    ];
    for (const o of visibleSceneObjects(scene, this.cutaway, this.floor)) {
      const r = resolveObject(scene, o, this.session.terrain);
      if (r.status !== 'VALID') continue;
      ctx.strokeStyle = o.id === this.selected ? '#2563eb' : o.color;
      ctx.fillStyle = o.color;
      const points =
        o.geometry.type === 'PATH'
          ? pathPoints(o)
          : o.geometry.points.length
            ? o.geometry.points
            : [
                { east: -o.geometry.width / 2, north: -o.geometry.depth / 2 },
                { east: o.geometry.width / 2, north: -o.geometry.depth / 2 },
                { east: o.geometry.width / 2, north: o.geometry.depth / 2 },
                { east: -o.geometry.width / 2, north: o.geometry.depth / 2 },
              ];
      ctx.beginPath();
      points.forEach((p, i) => {
        const q = screen(transformPoint(p, r.transform));
        if (i) ctx.lineTo(...q);
        else ctx.moveTo(...q);
      });
      if (o.geometry.type === 'PATH') {
        ctx.lineWidth = Math.max(
          2,
          ((o.geometry.width * r.transform.scale) / (b.maxX - b.minX) / c.spacingEast) * w,
        );
        ctx.stroke();
      } else {
        ctx.closePath();
        ctx.globalAlpha = o.kind === 'ROOM' ? 0.38 : 0.84;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = o.id === this.selected ? 3 : 1;
        ctx.stroke();
      }
    }
  }

  pick(point: ScenePoint): string | null {
    const scene = this.session.scene() ?? emptyScene();
    let nearest: string | null = null,
      distance = Infinity;
    for (const o of visibleSceneObjects(scene, this.cutaway, this.floor)) {
      if (scene.layers.find((l) => l.id === o.layerId)?.locked) continue;
      const r = resolveObject(scene, o, this.session.terrain);
      if (r.status !== 'VALID') continue;
      const d = Math.hypot(r.transform.east - point.east, r.transform.north - point.north);
      if (d < distance && d < Math.max(o.geometry.width, o.geometry.depth, 5) * r.transform.scale) {
        nearest = o.id;
        distance = d;
      }
    }
    return nearest;
  }

  dispose(): void {
    this.generation++;
    for (const p of this.previews) p.dispose();
    this.previews = [];
    if (this.root) disposeSemanticRoot(this.root);
    this.root = null;
  }
}
