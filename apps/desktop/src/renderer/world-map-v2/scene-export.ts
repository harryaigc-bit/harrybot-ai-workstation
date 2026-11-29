import { exportObjectFootprint } from './export-object-footprint';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { serializeGeometry, organizeExport } from './export-output';
import type { ScenePoint, TerrainSnapshot } from '@hairuibo/shared-types';
import {
  restoreTerrain,
  emptyScene,
  resolveObject,
  transformPoint,
  validateTerrainSnapshot,
} from '@hairuibo/world-map-core';
import { renderTileIds, snapshotTile, buildTile } from './tile-projection';
import { sceneObjectGeometry, disposeSemanticRoot } from './scene-geometry';
import { clipGeometry, polygonsIntersect, validateSelection } from './export-clipping';
import { parseModelImport, type IndependentModelPreview } from './model-import';
export interface GeometryExportOptions {
  format: 'GLB' | 'GLTF' | 'OBJ';
  coordinates: 'GLOBAL' | 'LOCAL';
  merged: boolean;
  geometryOnly: boolean;
  selection: readonly ScenePoint[] | null;
  signal?: AbortSignal;
  onProgress?: (value: number) => void;
}
export interface GeometryExportResult {
  files: ReadonlyMap<string, Uint8Array>;
  warnings: readonly string[];
  sourceToExport: { east: number; north: number; up: number; axes: 'EAST_UP_NEGATIVE_NORTH' };
  objectIds: readonly string[];
}
const check = (signal: AbortSignal | undefined): void => {
  if (signal?.aborted) throw new Error('CANCELLED: export');
};
export async function exportSceneGeometry(
  snapshot: TerrainSnapshot,
  options: GeometryExportOptions,
): Promise<GeometryExportResult> {
  check(options.signal);
  if (
    !['GLB', 'GLTF', 'OBJ'].includes(options.format) ||
    !['LOCAL', 'GLOBAL'].includes(options.coordinates)
  )
    throw new Error('Unsupported export format/coordinates');
  const valid = validateTerrainSnapshot(snapshot);
  if (!valid.ok) throw new Error(valid.error.message);
  const restored = restoreTerrain(valid.value);
  if (!restored.ok) throw new Error(restored.error.message);
  const reader = restored.value,
    d = reader.describe(),
    scene = valid.value.scene ?? emptyScene(),
    root = new THREE.Group(),
    previews: IndependentModelPreview[] = [],
    warnings: string[] = [],
    objectIds: string[] = [];
  if (options.selection) validateSelection(options.selection);
  const min = options.selection
    ? {
        east: Math.min(...options.selection.map((p) => p.east)),
        north: Math.min(...options.selection.map((p) => p.north)),
      }
    : {
        east: d.coordinates.originEast + d.bounds.minX * d.coordinates.spacingEast,
        north: d.coordinates.originNorth + d.bounds.minY * d.coordinates.spacingNorth,
      };
  const origin = options.coordinates === 'LOCAL' ? min : { east: 0, north: 0 };
  const exportReader = {
    readSample: reader.readSample.bind(reader),
    describe: () => ({
      ...d,
      coordinates: {
        ...d.coordinates,
        originEast: d.coordinates.originEast - origin.east,
        originNorth: d.coordinates.originNorth - origin.north,
      },
    }),
  };
  if (options.coordinates === 'GLOBAL')
    warnings.push(
      'Mesh formats store Float32 coordinates; use LOCAL for precise geometry far from the world origin.',
    );
  const material = (color: string): THREE.Material =>
    options.geometryOnly
      ? new THREE.MeshStandardMaterial()
      : new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide });
  const add = (
    geometry: THREE.BufferGeometry,
    name: string,
    color: string,
    id: string,
    clip: boolean,
    sourceMaterial?: THREE.Material | THREE.Material[],
  ): void => {
    let g = geometry;
    if (options.selection && clip) {
      g = clipGeometry(
        geometry,
        options.selection.map((p) => ({
          east: p.east - origin.east,
          north: p.north - origin.north,
        })),
      );
      geometry.dispose();
    }
    if (!g.getAttribute('position').count) {
      g.dispose();
      return;
    }
    const m = new THREE.Mesh(
      g,
      options.geometryOnly || !sourceMaterial
        ? material(color)
        : Array.isArray(sourceMaterial)
          ? sourceMaterial.map((m) => m.clone())
          : sourceMaterial.clone(),
    );
    m.name = name;
    m.userData['objectId'] = id;
    root.add(m);
    objectIds.push(id);
  };
  try {
    const cells = (d.bounds.maxX - d.bounds.minX) * (d.bounds.maxY - d.bounds.minY);
    if (cells > 1_000_000) throw new Error('Export terrain budget is1000000cells');
    const tag = { ...d.identity, sessionEpoch: 'export', draftRevision: d.draftRevision },
      tiles = renderTileIds(reader);
    for (let i = 0; i < tiles.length; i++) {
      check(options.signal);
      const id = tiles[i];
      if (!id) continue;
      const tile = buildTile(
          snapshotTile(reader, tag, id, { interval: 8, minimum: 0, maximum: 0 }),
        ),
        g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(tile.positions, 3));
      g.setIndex(new THREE.BufferAttribute(tile.indices, 1));
      g.setAttribute('normal', new THREE.BufferAttribute(tile.normals, 3));
      g.translate(
        d.coordinates.originEast + tile.displayOrigin.east - origin.east,
        0,
        -d.coordinates.originNorth - tile.displayOrigin.north + origin.north,
      );
      add(g, `Terrain ${id}`, '#879b6e', `terrain:${id}`, true);
      options.onProgress?.(((i + 1) / tiles.length) * 0.4);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    const retained = new Set<string>();
    if (options.selection)
      for (const o of scene.objects)
        if (o.kind === 'BUILDING') {
          const t = resolveObject(scene, o, reader);
          if (t.status !== 'VALID') continue;
          const points = (
            o.geometry.points.length
              ? o.geometry.points
              : [
                  { east: -o.geometry.width / 2, north: -o.geometry.depth / 2 },
                  { east: o.geometry.width / 2, north: -o.geometry.depth / 2 },
                  { east: o.geometry.width / 2, north: o.geometry.depth / 2 },
                  { east: -o.geometry.width / 2, north: o.geometry.depth / 2 },
                ]
          ).map((p) => transformPoint(p, t.transform));
          if (polygonsIntersect(points, options.selection)) retained.add(o.id);
        }
    let more = true;
    while (more) {
      more = false;
      for (const o of scene.objects)
        if (o.parentId && retained.has(o.parentId) && !retained.has(o.id)) {
          retained.add(o.id);
          more = true;
        }
    }
    if (retained.size && options.selection)
      warnings.push(
        'Intersecting buildings and descendants retained whole; export bounds may exceed selection.',
      );
    for (const o of scene.objects) {
      check(options.signal);
      const resolved = resolveObject(scene, o, reader);
      if (resolved.status !== 'VALID') {
        warnings.push(`Unresolved attachment omitted: ${o.id}`);
        continue;
      }
      const t = resolved.transform;
      if (options.selection && !retained.has(o.id) && o.geometry.type !== 'PATH') {
        const actual = exportObjectFootprint(o, t);
        if (!polygonsIntersect(actual, options.selection)) continue;
      }
      if (o.geometry.type === 'MODEL') {
        const asset = scene.assets.find((a) => a.versionId === o.geometry.assetVersionId);
        if (!asset) throw new Error('Missing pinned model');
        const preview = await parseModelImport(
          { format: asset.format, bytes: asset.bytes, assetVersionId: asset.versionId },
          { signal: options.signal },
        );
        previews.push(preview);
        preview.root.updateMatrixWorld(true);
        preview.root.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            const mesh = node as THREE.Mesh<
                THREE.BufferGeometry,
                THREE.Material | THREE.Material[]
              >,
              g = mesh.geometry.clone();
            g.applyMatrix4(mesh.matrixWorld);
            g.scale(t.scale, t.scale, t.scale);
            g.rotateY((-t.rotation * Math.PI) / 180);
            g.translate(t.east - origin.east, t.up, -t.north + origin.north);
            add(g, o.name, o.color, o.id, false, mesh.material);
          }
        });
        warnings.push(
          'Pinned imported geometry/materials exported where supported; animation/skins and application extensions are outside the static scene exporter.',
        );
      } else
        add(
          sceneObjectGeometry(
            o,
            { ...t, east: t.east - origin.east, north: t.north - origin.north },
            exportReader,
          ),
          o.name,
          o.color,
          o.id,
          (o.geometry.type === 'PATH' || o.kind === 'LAKE') && !retained.has(o.id),
        );
    }
    check(options.signal);
    options.onProgress?.(0.7);
    if (options.merged) {
      const geometries: THREE.BufferGeometry[] = [];
      for (const child of root.children)
        if (child instanceof THREE.Mesh) {
          const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.Material>,
            g = mesh.geometry.toNonIndexed();
          for (const key of Object.keys(g.attributes))
            if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
          geometries.push(g);
        }
      if (!geometries.length) throw new Error('No exportable geometry');
      const merged = mergeGeometries(geometries, false);
      for (const g of geometries) g.dispose();
      disposeSemanticRoot(root);
      root.clear();
      root.add(new THREE.Mesh(merged, material('#879b6e')));
      if (!options.geometryOnly)
        warnings.push('Merged export uses one basic material; separate object colors are omitted.');
    }
    if (!options.merged) organizeExport(root, scene);
    const files = await serializeGeometry(root, options, warnings);
    const sourceToExport = {
      east: -origin.east,
      north: -origin.north,
      up: 0,
      axes: 'EAST_UP_NEGATIVE_NORTH' as const,
    };
    files.set(
      'mapping.json',
      new TextEncoder().encode(
        JSON.stringify(
          {
            sourceToExport,
            objectIds,
            warnings,
            layers: scene.layers,
            objects: scene.objects,
            schemaVersion: scene.schemaVersion,
          },
          null,
          2,
        ),
      ),
    );
    const bytes = [...files.values()].reduce((sum, b) => sum + b.length, 0);
    if (bytes > 64 * 1024 * 1024) throw new Error('Export output budget64MiB');
    check(options.signal);
    options.onProgress?.(1);
    return { files, warnings, sourceToExport, objectIds };
  } finally {
    for (const preview of previews) preview.dispose();
    disposeSemanticRoot(root);
  }
}
