"""Reference-registered nose placement pass; fixed topology and pose deltas.

Blender background: -- REGISTERED_SOURCE.blend FRESH_OUTPUT_DIR
Review candidate only. Front-photo camera calibration remains approximate.
"""
import hashlib
import json
import sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from bpy_extras.object_utils import world_to_camera_view


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def coords(key):
    a = np.empty(len(key.data) * 3, np.float32)
    key.data.foreach_get('co', a)
    return a.reshape(-1, 3).astype(float)


def main():
    source, out = map(lambda p: Path(p).resolve(), sys.argv[sys.argv.index('--') + 1:])
    assert not out.exists(), 'Use a fresh output directory'
    out.mkdir(parents=True)
    source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
    bpy.ops.wm.open_mainfile(filepath=str(source))
    sc = bpy.context.scene
    camera = bpy.data.objects['CAM-Reference-Registered-Front']
    sc.camera = camera
    head = bpy.data.objects['Head']
    mesh = head.data
    keys = mesh.shape_keys.key_blocks
    assert len(keys) == 133
    assert np.allclose(np.array(head.matrix_world), np.eye(4)), 'Expected baked world coordinates'
    base = coords(keys[0])
    mesh.calc_loop_triangles()
    tri = np.array([t.vertices[:] for t in mesh.loop_triangles])
    x, y, z = base.T
    # Compact nose/philtrum support; lips at z <= -0.059 and eyes remain fixed.
    weight = ((1 - smooth((np.abs(x) - .018) / .022))
              * smooth((z + .059) / .010)
              * (1 - smooth((z + .022) / .014))
              * (1 - smooth((y + .012) / .014)))
    displacement = np.zeros_like(base)
    displacement[:, 2] = .0055 * weight
    edited = np.linalg.norm(displacement, axis=1) > 1e-10
    assert np.linalg.norm(displacement, axis=1).max() <= .005500001
    assert not np.any(edited[z <= -.059])
    assert not np.any(edited[z >= -.008])
    max_error = 0
    for key in keys:
        old = coords(key)
        new = (old + displacement).astype(np.float32)
        if key != keys[0]:
            err = (new - (base + displacement).astype(np.float32)) - (old - base)
            max_error = max(max_error, float(np.abs(err).max()))
        key.data.foreach_set('co', new.ravel())
        key.value = 0
    final = coords(keys[0])
    mesh.vertices.foreach_set('co', final.astype(np.float32).ravel())
    mesh.update()
    before_norm = np.cross(base[tri[:, 1]] - base[tri[:, 0]], base[tri[:, 2]] - base[tri[:, 0]])
    final_norm = np.cross(final[tri[:, 1]] - final[tri[:, 0]], final[tri[:, 2]] - final[tri[:, 0]])
    degenerate = lambda n: int((np.linalg.norm(n, axis=1) < 1e-12).sum())
    assert degenerate(final_norm) <= degenerate(before_norm)
    # A large face-normal inversion is a repair failure, not a shading adjustment.
    dot = np.einsum('ij,ij->i', before_norm, final_norm)
    flipped = int((dot < 0).sum())
    assert flipped == 0, 'Triangle orientation flipped'
    normals = np.zeros_like(final)
    for j in range(3):
        np.add.at(normals, tri[:, j], final_norm)
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-15)
    lv = np.array([l.vertex_index for l in mesh.loops])
    cn = np.array([n.vector[:] for n in mesh.corner_normals])
    cn[edited[lv]] = normals[lv[edited[lv]]]
    mesh.normals_split_custom_set(cn.tolist())
    assert max_error < 3e-8
    bpy.context.view_layer.update()
    # Track the same visible surface point selected at the pre-edit subnasale.
    px, py = 665, 740
    width, height = 1312, 1199
    scale = width / camera.data.ortho_scale
    origin = Vector((camera.location.x + (px - width / 2) / scale, -.3,
                     camera.location.z + (height / 2 - py) / scale))
    tree = BVHTree.FromPolygons(base.tolist(), tri.tolist(), all_triangles=True)
    hit, _, face, _ = tree.ray_cast(origin, Vector((0, 1, 0)), .6)
    assert hit is not None
    a, b, c = base[tri[face]]
    bary = np.linalg.lstsq(np.column_stack((b - a, c - a)), np.array(hit) - a, rcond=None)[0]
    bc = np.array([1 - bary.sum(), *bary])
    final_point = bc @ final[tri[face]]
    projected = world_to_camera_view(sc, camera, Vector(final_point))
    report = {
        'source': str(source), 'source_sha256': source_hash,
        'status': 'review candidate; likeness not accepted',
        'reference': 'original asian-neutral-reference-v1.png; front identity source',
        'manual_subnasale_reference_px': [665, 715], 'manual_uncertainty_px': 3,
        'tracked_surface_before_px': [px, py],
        'tracked_surface_after_px': [projected.x * width, (1 - projected.y) * height],
        'measurement_limit': 'Tracks a selected surface point, not independent image landmark detection.',
        'head_targets': len(keys) - 1, 'edited_vertices': int(edited.sum()),
        'max_move_mm': float(np.linalg.norm(displacement, axis=1).max() * 1000),
        'morph_delta_max_error_m': max_error,
        'degenerate_before': degenerate(before_norm), 'degenerate_after': degenerate(final_norm),
        'flipped_face_normals': flipped, 'lips_and_eye_region_unchanged': True,
    }
    bpy.ops.wm.save_as_mainfile(filepath=str(out / 'MH_Nose_Fit.blend'))
    for ob in bpy.context.view_layer.objects:
        ob.select_set(ob.type == 'MESH' or ob.name.startswith('FACS_EyePivot_'))
    bpy.context.view_layer.objects.active = head
    bpy.ops.export_scene.gltf(filepath=str(out / 'MH_Nose_Fit_raw.glb'), export_format='GLB',
        use_selection=True, export_apply=False, export_morph=True, export_morph_normal=True,
        export_try_sparse_sk=True, export_skins=False, export_animations=False, export_yup=True,
        export_vertex_color='MATERIAL', export_image_format='AUTO', export_extras=False)
    for label, cam, weights in [
        ('registered-front', camera, {}),
        ('left-profile', bpy.data.objects['CAM-Multiview-left-profile'], {}),
        ('au9-front', camera, {'AU9_B': 1}),
        ('au10-front', camera, {'AU10_B': 1}),
    ]:
        for ob in bpy.data.objects:
            if ob.type == 'MESH' and ob.data.shape_keys:
                for key in ob.data.shape_keys.key_blocks[1:]:
                    key.value = weights.get(key.name, 0)
        sc.camera = cam
        sc.render.filepath = str(out / (label + '.png'))
        bpy.ops.render.render(write_still=True)
    report['source_unchanged'] = hashlib.sha256(source.read_bytes()).hexdigest() == source_hash
    assert report['source_unchanged']
    (out / 'nose-fit-report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print('RESULT ' + json.dumps(report))


if __name__ == '__main__':
    main()
