"""Calibrate CF01 resting anatomy while retaining the original scan textures.

Blender 5.2, headless factory startup. Original v2 source is read-only.
The saved scene retains editable shape keys, materials and source UVs.
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

parser = argparse.ArgumentParser()
parser.add_argument('--source', required=True)
parser.add_argument('--out', required=True)
parser.add_argument('--lid-rest', type=float, default=0.42)
parser.add_argument('--lip-rest', type=float, default=0)
parser.add_argument('--jaw-close', type=float, default=0.18)
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
source = Path(args.source).resolve()
out = Path(args.out).resolve()
assert bpy.app.background
assert not out.is_relative_to(source.parent), 'Use a new revision directory'
assert not source.is_relative_to(out), 'Keep source outside output'
with source.open('rb') as stream:
    source_sha = hashlib.file_digest(stream, 'sha256').hexdigest()
assert source_sha == '37fa99b23a92a4591e1013c17176d804007dfb7e6fdd3c139b24f106ee749b06'
assert 0 <= args.lid_rest < 1
assert 0 <= args.lip_rest <= 1 and 0 <= args.jaw_close <= .3
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
head = bpy.data.objects['Head']
keys = head.data.shape_keys.key_blocks

def coordinates(key):
    values = np.empty(len(key.data) * 3, dtype=np.float32)
    key.data.foreach_get('co', values)
    return values.reshape(-1, 3).copy()

def write_coordinates(key, values):
    assert np.isfinite(values).all()
    key.data.foreach_set('co', np.asarray(values, dtype=np.float32).ravel())

base = coordinates(keys[0])
deltas = {key.name: coordinates(key) - base for key in keys}
matrix = np.array(head.matrix_world)
linear = matrix[:3, :3]
world = base @ linear.T + matrix[:3, 3]
width = float(np.ptp(world[:, 0]))
lid_rest = args.lid_rest
eye_offset = lid_rest * (deltas['EyeClose_L'] + deltas['EyeClose_R'])
lip_offset = deltas['AU24_B'] * args.lip_rest
jaw_offset = -args.jaw_close * deltas['AU26_B']
new_base = base + eye_offset + lip_offset + jaw_offset

# A real resting mouth can close without consuming the pressure control.
# Add a separate smooth vermilion compression, bounded toward the closure plane.
mouth_center = 0.04487
new_world = new_base @ linear.T + matrix[:3, 3]
x = new_world[:, 0]
z = new_world[:, 2]
radial = (x / 0.0062) ** 2 + ((z - mouth_center) / 0.0027) ** 2
mask = np.clip(1 - radial, 0, 1) ** 2
front = np.clip((-new_world[:, 1] - 0.0200) / 0.0030, 0, 1)
mask *= front * front * (3 - 2 * front)
pressure_world = np.zeros_like(new_world)
pressure_world[:, 2] = -0.24 * (z - mouth_center) * mask
pressure_world[:, 1] = 0.00008 * mask
pressure = pressure_world @ np.linalg.inv(linear).T
side = np.clip(0.5 + x / 0.0016, 0, 1)
side = side * side * (3 - 2 * side)

def identity_warp(coordinates):
    """Smooth reference-guided shape changes; preserve closure-point coincidence."""
    points = coordinates @ linear.T + matrix[:3, 3]
    px, py, pz = points.T
    face = np.clip((-py - 0.010) / 0.010, 0, 1)
    bridge = np.exp(-(px / 0.0027) ** 2 - ((pz - 0.0555) / 0.0040) ** 2) * face
    tip = np.exp(-(px / 0.0035) ** 2 - ((pz - 0.0505) / 0.0019) ** 2) * face
    jaw = np.exp(-((pz - 0.0400) / 0.0080) ** 2)
    cheeks = np.exp(-((np.abs(px) - 0.009) / 0.0040) ** 2 - ((pz - 0.052) / 0.0040) ** 2) * face
    inner_lids = np.exp(-((np.abs(px) - 0.0032) / 0.0011) ** 2 - ((pz - 0.0567) / 0.0011) ** 2) * face
    outer_brows = np.exp(-((np.abs(px) - 0.0075) / 0.0030) ** 2 - ((pz - 0.0615) / 0.0015) ** 2) * face
    offset = np.zeros_like(points)
    offset[:, 0] = px * (0.07 * jaw + 0.10 * bridge)
    offset[:, 1] = 0.00065 * bridge + 0.00035 * tip - 0.00025 * cheeks - 0.00016 * inner_lids
    offset[:, 2] = 0.00008 * inner_lids - 0.00026 * outer_brows
    return coordinates + offset @ np.linalg.inv(linear).T

for key in keys:
    delta = deltas[key.name].copy()
    if key.name in ('EyeClose_L', 'EyeClose_R'):
        delta *= 1 - lid_rest
    elif key.name.startswith('CORR_EyeClose_'):
        delta *= 1 - lid_rest
    elif key.name.startswith('AU'):
        # Rebase the bilinear lid/action correction exactly: C'(u,a)=
        # e0*C*a + (1-e0)*C*u*a. The first term belongs in the AU sculpt.
        for eye in ('L', 'R'):
            correction = deltas.get(f'CORR_EyeClose_{eye}_{key.name}')
            if correction is not None:
                delta += lid_rest * correction
        action, part = key.name.split('_')
        weight = np.ones(len(base)) if part == 'B' else side if part == 'L' else 1 - side
        if action == 'AU24':
            delta = deltas[key.name] * (1 - args.lip_rest) + pressure * weight[:, None]
        elif action in ('AU25', 'AU26', 'AU27'):
            # Preserve the previous full-open endpoints while starting closed.
            delta -= lip_offset * weight[:, None]
            delta -= jaw_offset * weight[:, None]
    write_coordinates(key, identity_warp(new_base + delta))

# The identity warp is nonlinear. Repartition the final bilateral parting shape
# so two equal unilateral inputs retain the exact same lip endpoint.
final_base = coordinates(keys[0])
parting = coordinates(keys['AU25_B']) - final_base
write_coordinates(keys['AU25_L'], final_base + parting * side[:, None])
write_coordinates(keys['AU25_R'], final_base + parting * (1 - side)[:, None])

head.data.vertices.foreach_set('co', np.asarray(identity_warp(new_base), dtype=np.float32).ravel())
head.data.update()
# Close the lower dental arch with the jaw, rather than pressing the lips flat.
for object_name in ['GEO-Teeth-Lower', 'GEO-Tongue']:
    follower = bpy.data.objects[object_name]
    follower_keys = follower.data.shape_keys.key_blocks
    follower_base = coordinates(follower_keys[0])
    follower_delta = {key.name: coordinates(key) - follower_base for key in follower_keys}
    close_offset = -args.jaw_close * follower_delta['AU26_B']
    for key in follower_keys:
        delta = follower_delta[key.name]
        if key.name.startswith(('AU26_', 'AU27_')):
            delta = delta + args.jaw_close * follower_delta['AU26_' + key.name.split('_')[1]]
        write_coordinates(key, follower_base + close_offset + delta)
    follower.data.vertices.foreach_set('co', np.asarray(follower_base + close_offset, np.float32).ravel())
    follower.data.update()
for material_name, normal_strength in [('CF01_Source_Skin', 0.2), ('CF01_Source_Eye', 0.15)]:
    material = bpy.data.materials[material_name]
    for node in material.node_tree.nodes:
        if node.type == 'NORMAL_MAP':
            node.inputs['Strength'].default_value = normal_strength
        if material_name == 'CF01_Source_Eye' and node.type == 'BSDF_PRINCIPLED':
            node.inputs['Coat Weight'].default_value = .9
            node.inputs['Coat Roughness'].default_value = .06
            node.inputs['IOR'].default_value = 1.376
head['CF01_AUTHORING_REVISION'] = 'asian-neutral-source-texture-v3'
head['CF01_RELEASE_STATUS'] = 'SOURCE_TEXTURE_CANDIDATE'
head['CF01_REPAIR_SOURCE_SHA256'] = source_sha
head['CF01_PHOTO_REFERENCE'] = 'asian-neutral-reference-v1.png'
head['CF01_NEUTRAL_LID_CLOSURE'] = lid_rest
head['CF01_REPAIR_NOTES'] = 'Original scan textures and UVs; relaxed lids, jaw-based rest closure and rebased expression endpoints.'
meshes = [obj for obj in bpy.data.objects if obj.type == 'MESH']
assert len(meshes) == 6 and len(keys) == 133
bpy.context.view_layer.update()
for obj in bpy.context.selected_objects:
    obj.select_set(False)
for obj in meshes + [bpy.data.objects[f'FACS_EyePivot_{side}'] for side in ('L', 'R')]:
    obj.select_set(True)
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'CF01_SourceTexture_v3.blend'))
bpy.ops.export_scene.gltf(
    filepath=str(out / 'CF01_SourceTexture_v3_raw.glb'), export_format='GLB', use_selection=True,
    export_yup=True, export_morph=True, export_morph_normal=True, export_animations=False,
    export_extras=True, export_apply=False, export_vertex_color='ACTIVE',
    export_all_vertex_colors=False,
)

# Diagnostic rendering is never used to replace the runtime WebGL verification.
for obj in meshes:
    if obj.data.shape_keys and obj.data.shape_keys.animation_data:
        for driver in obj.data.shape_keys.animation_data.drivers:
            driver.mute = True
scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 700
scene.render.resolution_y = 800
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.world.color = (0.15, 0.15, 0.15)
camera = scene.camera
camera.data.type = 'PERSP'
camera.data.lens = 85
eye_height = sum(bpy.data.objects[f'FACS_EyePivot_{s}'].location.z for s in ('L', 'R')) / 2
target = Vector((0, -0.003, eye_height - width * 0.15))
poses = {
    'neutral': {}, 'smile': {'AU12_B': 0.6},
    'pressed': {'AU24_B': 1}, 'parted': {'AU25_B': 1},
    'jaw-open': {'AU26_B': 0.7}, 'eyes-closed': {'EyeClose_L': 1, 'EyeClose_R': 1},
    'brow-closed': {'AU4_B': .5, 'EyeClose_L': 1, 'EyeClose_R': 1},
}
for name, pose in poses.items():
    for obj in meshes:
        if obj.data.shape_keys:
            for key in obj.data.shape_keys.key_blocks:
                if key.name.startswith('CORR_EyeClose_'):
                    eye = key.name.split('_')[2]
                    action = 'AU' + key.name.split('_AU')[1]
                    key.value = pose.get('EyeClose_' + eye, 0) * pose.get(action, 0)
                else:
                    key.value = pose.get(key.name, 0)
    for view, position in [('front', (0, -0.18, eye_height)), ('three-quarter', (0.10, -0.15, eye_height))]:
        camera.location = position
        camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.view_layer.update()
        scene.render.filepath = str(out / f'{name}-{view}.png')
        bpy.ops.render.render(write_still=True)
with (out / 'calibration.json').open('w') as stream:
    json.dump({'sourceSha256': source_sha, 'lidRest': lid_rest, 'lipRest': args.lip_rest, 'jawClose': args.jaw_close, 'headWidth': width,
               'eyeHeight': eye_height, 'pressureMaxWorld': float(np.linalg.norm(pressure_world, axis=1).max()),
               'originalSourceTexturesPreserved': True}, stream, indent=2)
print('PHOTO_REPAIR_RESULT ' + json.dumps({'out': str(out), 'headTargets': len(keys) - 1, 'lidRest': lid_rest}))
