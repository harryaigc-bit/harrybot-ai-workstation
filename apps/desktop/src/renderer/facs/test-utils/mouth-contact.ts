import { Box3, Ray, Triangle, Vector3 } from 'three';
import type { Mesh } from 'three';
import { semanticRest } from '../facial-deformation';

type Face = { id: number; ids: number[]; points: [Vector3, Vector3, Vector3]; box: Box3 };
type Tree = { box: Box3; faces?: Face[]; left?: Tree; right?: Tree };

function tree(faces: Face[]): Tree {
  const box = faces.reduce((bounds, face) => bounds.union(face.box), new Box3());
  if (faces.length <= 12) return { box, faces };
  const size = box.getSize(new Vector3());
  const axis: 'x' | 'y' | 'z' =
    size.x > size.y && size.x > size.z ? 'x' : size.y > size.z ? 'y' : 'z';
  const sorted = [...faces].sort(
    (a, b) => a.box.min[axis] + a.box.max[axis] - b.box.min[axis] - b.box.max[axis],
  );
  const middle = Math.floor(sorted.length / 2);
  return { box, left: tree(sorted.slice(0, middle)), right: tree(sorted.slice(middle)) };
}

function overlaps(node: Tree, bounds: Box3, output: Face[]): void {
  if (!node.box.intersectsBox(bounds)) return;
  if (node.faces) output.push(...node.faces.filter((face) => face.box.intersectsBox(bounds)));
  else {
    overlaps(node.left!, bounds, output);
    overlaps(node.right!, bounds, output);
  }
}

/** Test-only cross-mesh audit. Unlike normal/edge checks this detects two valid
 * surfaces passing through each other. Keep the complete head for occlusion:
 * clipping it to the mouth falsely exposes contacts buried behind the cheek. */
export function auditMouthContact(head: Mesh, teeth: Mesh) {
  const faces = (mesh: Mesh): Face[] => {
    const geometry = mesh.geometry;
    const vertices = Array.from({ length: geometry.getAttribute('position').count }, (_, i) =>
      mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld),
    );
    const index = geometry.index!;
    const result: Face[] = [];
    for (let k = 0; k < index.count; k += 3) {
      const ids = [index.getX(k), index.getX(k + 1), index.getX(k + 2)];
      const points = ids.map((i) => vertices[i]!) as Face['points'];
      result.push({ id: k / 3, ids, points, box: new Box3().setFromPoints(points) });
    }
    return result;
  };
  const headFaces = faces(head),
    toothFaces = faces(teeth);
  const region = semanticRest(head.geometry);
  const mouth = headFaces.filter((face) =>
    face.ids.every(
      (i) => Math.abs(region.getX(i)) < 0.05 && region.getY(i) < -0.04 && region.getY(i) > -0.14,
    ),
  );
  const ray = new Ray(),
    hit = new Vector3(),
    bary = new Vector3();
  const segment = (a: Vector3, b: Vector3, face: Face): Vector3 | null => {
    ray.origin.copy(a);
    ray.direction.subVectors(b, a);
    const length = ray.direction.length();
    if (length < 1e-7) return null;
    ray.direction.divideScalar(length);
    const point = ray.intersectTriangle(...face.points, false, hit);
    if (!point) return null;
    const distance = point.distanceTo(a);
    if (distance < 1e-7 || distance > length - 1e-7) return null;
    Triangle.getBarycoord(point, ...face.points, bary);
    if (Math.min(bary.x, bary.y, bary.z) < 1e-5) return null;
    return point.clone();
  };
  const contacts: { head: number; teeth: number; points: Vector3[]; lip: boolean }[] = [];
  const toothTree = tree(toothFaces);
  for (const a of mouth) {
    const candidates: Face[] = [];
    overlaps(toothTree, a.box, candidates);
    for (const b of candidates) {
      const points: Vector3[] = [];
      for (let k = 0; k < 3; k++) {
        const p = segment(a.points[k]!, a.points[(k + 1) % 3]!, b);
        const q = segment(b.points[k]!, b.points[(k + 1) % 3]!, a);
        if (p) points.push(p);
        if (q) points.push(q);
      }
      if (points.length) {
        const midpoint = points
          .reduce((sum, p) => sum.add(p), new Vector3())
          .divideScalar(points.length);
        points.push(midpoint);
        contacts.push({
          head: a.id,
          teeth: b.id,
          points,
          lip: a.ids.some(
            (i) =>
              Math.abs(region.getX(i)) < 0.025 &&
              region.getY(i) > -0.085 &&
              region.getY(i) < -0.055 &&
              region.getZ(i) > 0.026 - 15 * region.getX(i) ** 2 - 0.005,
          ),
        });
      }
    }
  }
  const all = tree([...headFaces, ...toothFaces]);
  const occludes = (node: Tree, distance: number): boolean => {
    if (!ray.intersectsBox(node.box)) return false;
    if (!node.faces) return occludes(node.left!, distance) || occludes(node.right!, distance);
    return node.faces.some((face) => {
      const point = ray.intersectTriangle(...face.points, false, hit);
      return point !== null && ray.origin.distanceTo(point) < distance - 0.0001;
    });
  };
  const visible: { head: number; teeth: number; point: number[]; angle: number }[] = [];
  for (const contact of contacts) {
    contactPoints: for (const sample of contact.points)
      for (const angle of [-75, -35, 0, 35, 75]) {
        const rad = (angle * Math.PI) / 180;
        ray.origin.set(Math.sin(rad) * 0.8, -0.015, Math.cos(rad) * 0.8);
        ray.direction.subVectors(sample, ray.origin).normalize();
        const distance = ray.origin.distanceTo(sample);
        const occluded = occludes(all, distance);
        if (!occluded) {
          visible.push({
            head: contact.head,
            teeth: contact.teeth,
            point: sample.toArray(),
            angle,
          });
          break contactPoints;
        }
      }
  }
  return { total: contacts.length, anteriorLip: contacts.filter((c) => c.lip).length, visible };
}
