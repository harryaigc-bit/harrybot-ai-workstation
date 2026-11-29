import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import type { GeometryExportOptions } from './scene-export';
import type { WorldMapScene } from '@hairuibo/shared-types';

/** Identity groups preserve layers/parents while mesh vertices remain in export coordinates. */
export function organizeExport(root: THREE.Group, scene: WorldMapScene): void {
  const meshes = [...root.children],
    layers = new Map<string, THREE.Group>(),
    objects = new Map<string, THREE.Group>();
  for (const l of scene.layers) {
    const g = new THREE.Group();
    g.name = l.name;
    g.userData['layerId'] = l.id;
    root.add(g);
    layers.set(l.id, g);
  }
  for (const o of scene.objects) {
    const g = new THREE.Group();
    g.name = o.name;
    g.userData['objectId'] = o.id;
    objects.set(o.id, g);
  }
  for (const o of scene.objects) {
    const g = objects.get(o.id);
    if (g) (o.parentId ? objects.get(o.parentId) : layers.get(o.layerId))?.add(g);
  }
  for (const mesh of meshes) {
    const id = mesh.userData['objectId'] as string | undefined;
    if (id) objects.get(id)?.add(mesh);
  }
}

/** Formats are produced in memory; the caller publishes only after successful completion. */
export async function serializeGeometry(
  root: THREE.Group,
  options: GeometryExportOptions,
  warnings: string[],
): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  if (options.format !== 'OBJ') {
    const output = await new GLTFExporter().parseAsync(root, {
      binary: options.format === 'GLB',
      onlyVisible: false,
    });
    files.set(
      options.format === 'GLB' ? 'scene.glb' : 'scene.gltf',
      output instanceof ArrayBuffer
        ? new Uint8Array(output)
        : new TextEncoder().encode(JSON.stringify(output)),
    );
    return files;
  }
  const lines: string[] = [];
  let index = 0;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const mesh = node as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
    if (Array.isArray(mesh.material)) {
      warnings.push(
        'OBJ supports the first material of multi-material imported meshes; use GLB/glTF for material groups.',
      );
      mesh.material = mesh.material[0] ?? new THREE.MeshStandardMaterial();
    }
    mesh.material.name = `material_${index++}`;
    const m = mesh.material as THREE.MeshStandardMaterial;
    const c = 'color' in m ? m.color : new THREE.Color('#ffffff');
    lines.push(`newmtl ${m.name}`, `Kd ${c.r} ${c.g} ${c.b}`, `d ${m.opacity}`);
    if (m.map && !options.geometryOnly) {
      const image = m.map.image as CanvasImageSource & { width?: number; height?: number };
      const width = image.width ?? 0,
        height = image.height ?? 0;
      if (!width || !height || width > 4096 || height > 4096)
        throw new Error('Unsupported/budgeted diffuse texture dimensions');
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Texture canvas unavailable');
      context.drawImage(image, 0, 0);
      const encoded = canvas.toDataURL('image/png').split(',')[1];
      if (!encoded) throw new Error('Texture encoding failed');
      const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)),
        name = `texture_${index}.png`;
      files.set(name, bytes);
      lines.push(`map_Kd ${name}`);
      warnings.push(
        'OBJ preserves diffuse texture pixels/UVs; PBR maps and texture transforms require GLB/glTF.',
      );
    }
  });
  let obj = new OBJExporter().parse(root);
  if (!options.geometryOnly) {
    obj = 'mtllib scene.mtl\n' + obj;
    files.set('scene.mtl', new TextEncoder().encode(lines.join('\n') + '\n'));
  }
  files.set('scene.obj', new TextEncoder().encode(obj));
  warnings.push(
    'OBJ hierarchy is recorded in mapping.json; OBJ contains named separate mesh geometry.',
  );
  return files;
}
