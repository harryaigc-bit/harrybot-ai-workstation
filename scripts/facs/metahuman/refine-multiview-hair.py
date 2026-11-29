"""Remove painted scalp/ear contamination and add restrained hair-card coverage.

Blender background --python refine-multiview-hair.py -- SOURCE.blend ORIGINAL_FACE.jpg OUT
Source is read-only. This is a review candidate, never an automatic app installation.
"""
import hashlib
import json
import sys
from pathlib import Path

import bpy
import numpy as np

source, texture, out = map(lambda p: Path(p).resolve(), sys.argv[sys.argv.index('--') + 1:])
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'MH_Multiview_Hair.blend').exists(), 'Use a fresh version directory'
source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source))
head = bpy.data.objects['Head']
hair = bpy.data.objects['GEO-Hair']
assert len(head.data.shape_keys.key_blocks) == 133
assert not hair.data.shape_keys

def pose_hash():
    h = hashlib.sha256()
    for ob in sorted(bpy.data.objects, key=lambda o: o.name):
        if ob.type != 'MESH' or not ob.data.shape_keys:
            continue
        for key in ob.data.shape_keys.key_blocks:
            values = np.empty(len(key.data) * 3, np.float32)
            key.data.foreach_get('co', values)
            h.update(ob.name.encode()); h.update(key.name.encode()); h.update(values.tobytes())
    return h.hexdigest()

before_poses = pose_hash()
skin = bpy.data.materials['MH_Skin']
node = next(n for n in skin.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'basecolor' in n.image.name)
original_image = node.image.name
node.image = bpy.data.images.load(str(texture), check_existing=True)
node.image.pack()

# Reuse the authored groom's strand textures and flow. Two small tangential offsets
# fill card gaps without painting across ear UV islands or inventing a solid hair cap.
mesh = hair.data
V = np.array([v.co[:] for v in mesh.vertices])
N = np.array([v.normal[:] for v in mesh.vertices])
adj = [[] for _ in V]
for edge in mesh.edges:
    a, b = edge.vertices; adj[a].append(b); adj[b].append(a)
islands = []
seen = np.zeros(len(V), dtype=bool)
for i in range(len(V)):
    if seen[i]: continue
    stack = [i]; seen[i] = True; ids = []
    while stack:
        j = stack.pop(); ids.append(j)
        for k in adj[j]:
            if not seen[k]: seen[k] = True; stack.append(k)
    islands.append(np.array(ids))
rng = np.random.default_rng(20261105)
copies = []
for layer in range(2):
    offset = np.zeros_like(V)
    for ids in islands:
        normal = N[ids].mean(0)
        normal /= max(np.linalg.norm(normal), 1e-12)
        tangent = rng.normal(size=3)
        tangent -= normal * tangent.dot(normal)
        tangent /= max(np.linalg.norm(tangent), 1e-12)
        offset[ids] = tangent * (.00028 + layer * .00012) + normal * (.00007 * (layer + 1))
    ob = hair.copy(); ob.data = mesh.copy(); ob.name = f'GEO-Hair-Density-{layer + 1:02d}'
    hair.users_collection[0].objects.link(ob)
    ob.data.vertices.foreach_set('co', (V + offset).astype(np.float32).ravel())
    ob.data.update()
    copies.append({'name': ob.name, 'vertices': len(V), 'max_offset_mm': float(np.linalg.norm(offset, axis=1).max() * 1000)})

assert pose_hash() == before_poses, 'Hair work must leave all FACS vertex fields unchanged'
sc = bpy.context.scene
for ob in bpy.data.objects:
    if ob.type == 'MESH' and ob.data.shape_keys:
        for key in ob.data.shape_keys.key_blocks[1:]: key.value = 0
sc.camera = bpy.data.objects['CAM-Multiview-front']
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'MH_Multiview_Hair.blend'))
for ob in bpy.context.view_layer.objects:
    ob.select_set(ob.type == 'MESH' or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active = head
bpy.ops.export_scene.gltf(filepath=str(out / 'MH_Multiview_Hair_raw.glb'), export_format='GLB',
    use_selection=True, export_apply=False, export_morph=True, export_morph_normal=True,
    export_try_sparse_sk=True, export_skins=False, export_animations=False, export_yup=True,
    export_vertex_color='MATERIAL', export_image_format='AUTO', export_extras=False)
for view in ['front', 'left-profile', 'right-profile', 'back', 'top']:
    sc.camera = bpy.data.objects['CAM-Multiview-' + view]
    sc.render.filepath = str(out / ('after-' + view + '.png'))
    bpy.ops.render.render(write_still=True)
report = {'source': str(source), 'source_sha256': source_hash,
    'source_unchanged': hashlib.sha256(source.read_bytes()).hexdigest() == source_hash,
    'face_texture': str(texture), 'removed_image': original_image,
    'card_islands': len(islands), 'density_layers': copies, 'facs_coordinates_unchanged': pose_hash() == before_poses,
    'pose_coordinates_sha256': before_poses, 'head_targets': 132,
    'limitations': ['Authored groom is retained; this is not a new photo-matched groom.',
                    'Lips, identity, skin and eye shading still require refinement.']}
assert report['source_unchanged'] and report['facs_coordinates_unchanged']
(out / 'hair-report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(report))
