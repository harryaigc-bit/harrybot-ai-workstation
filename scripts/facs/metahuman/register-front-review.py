"""Create a pupil-registered photo review camera without changing model geometry.

Usage in Blender background: -- SOURCE.blend FRONT.png OUT_DIR
The front photo is not a calibrated scan. Eye-pivot projection is an approximate
pupil anchor; no metric fidelity claim is made for generated side/back/top views.
"""
import hashlib
import json
import sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

source, reference, out = map(lambda x: Path(x).resolve(), sys.argv[sys.argv.index('--') + 1:])
out.mkdir(parents=True, exist_ok=True)
destination = out / 'MH_Multiview_Registered.blend'
assert not destination.exists(), 'Use a fresh output directory'
sha = hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source))
bpy.context.view_layer.update()
sc = bpy.context.scene
points = np.array([bpy.data.objects['FACS_EyePivot_' + s].matrix_world.translation[:] for s in 'LR'])
points = points[np.argsort(points[:, 0])]
anchors = np.array([[545., 535.], [782., 535.]])
width, height = 1312, 1199
scale = (anchors[1, 0] - anchors[0, 0]) / (points[1, 0] - points[0, 0])
center = points.mean(0)
center[0] -= (anchors[:, 0].mean() - width / 2) / scale
center[2] += (anchors[:, 1].mean() - height / 2) / scale
cam = bpy.data.objects.new('CAM-Reference-Registered-Front', bpy.data.cameras.new('CAM-Reference-Registered-Front'))
bpy.data.collections['COL-Multiview-Review'].objects.link(cam)
cam.location = (center[0], -1., center[2])
target = Vector((center[0], .02, center[2]))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.type = 'ORTHO'; cam.data.ortho_scale = width / scale
cam.data.clip_start = .001; cam.data.clip_end = 10
sc.camera = cam; sc.render.resolution_x = width; sc.render.resolution_y = height
sc.render.resolution_percentage = 100
front = bpy.data.objects['REF-front']
image = bpy.data.images.load(str(reference), check_existing=True)
assert tuple(image.size) == (width, height), 'Pupil anchors require the original 1312 x 1199 reference'
image.pack(); front.data = image
front.empty_display_size = width / scale
front.location = (center[0], .2, center[2])
front.rotation_euler = cam.rotation_euler.copy()
front['registration'] = 'Front eye-pivot projection anchored to photo pupils; approximate orthographic camera'
bpy.context.view_layer.update()
projected = []
for p in points:
    q = world_to_camera_view(sc, cam, Vector(p))
    projected.append([q.x * width, (1 - q.y) * height])
error = float(np.max(np.linalg.norm(np.array(projected) - anchors, axis=1)))
# Small asymmetric rest-eye Z differences are preserved rather than changing the head.
assert error < 2, f'Unexpected eye anchor error: {error}'
bpy.ops.wm.save_as_mainfile(filepath=str(destination))
sc.render.filepath = str(out / 'registered-front.png')
bpy.ops.render.render(write_still=True)
report = {'source': str(source), 'source_sha256': sha,
    'source_unchanged': hashlib.sha256(source.read_bytes()).hexdigest() == sha,
    'reference': str(reference), 'reference_sha256': hashlib.sha256(reference.read_bytes()).hexdigest(),
    'resolution': [width, height], 'reference_pupils_px': anchors.tolist(),
    'projected_eye_pivots_px': projected, 'max_anchor_error_px': error,
    'pixels_per_metre': float(scale), 'ortho_width_metres': cam.data.ortho_scale,
    'geometry_changed': False, 'side_back_top_registration': 'pending; inferred design views only',
    'limitations': ['Eye pivot is not an optically calibrated pupil landmark.',
                    'This registers the review camera; it does not measure facial likeness.']}
assert report['source_unchanged']
(out / 'registration-report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(report))
