"""Read-only comparison using the same original lip vertices in both assets.

Blender background: -- BEFORE.blend AFTER.blend REPORT.json
The fold metric covers front-accessible outer lip faces, not the oral cavity.
"""
import sys, json, hashlib
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

before, after, output = map(Path, sys.argv[sys.argv.index('--') + 1:])

def read(path):
    bpy.ops.wm.open_mainfile(filepath=str(path.resolve()))
    mesh = bpy.data.objects['Head'].data
    mesh.calc_loop_triangles()
    keys = mesh.shape_keys.key_blocks
    return (np.array([v.co[:] for v in keys[0].data]),
            np.array([t.vertices[:] for t in mesh.loop_triangles]),
            [k.name for k in keys[1:]])

original, triangles, names = read(before)
region = ((np.abs(original[:, 0]) < .028) & (original[:, 2] > -.084)
          & (original[:, 2] < -.05) & (original[:, 1] < -.015))
contact = (np.abs(original[:, 2] + .068) < .002) & (np.abs(original[:, 0]) < .021)
tree = BVHTree.FromPolygons(original.tolist(), triangles.tolist(), all_triangles=True)
for i in np.nonzero(region)[0]:
    p = original[i]
    hit, _, _, _ = tree.ray_cast(Vector((p[0], -.3, p[2])), Vector((0, 1, 0)), .6)
    region[i] = hit is not None and abs(hit[1] - p[1]) < .001
region &= ~contact

def inspect(vertices):
    t = vertices[triangles]
    normal = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    area = np.linalg.norm(normal, axis=1)
    normal /= np.maximum(area[:, None], 1e-15)
    tree = BVHTree.FromPolygons(vertices.tolist(), triangles.tolist(), all_triangles=True)
    folded = []
    for i in np.nonzero(np.all(region[triangles], axis=1) & (normal[:, 1] > .1))[0]:
        p = t[i].mean(0)
        hit, _, _, _ = tree.ray_cast(Vector((p[0], -.3, p[2])), Vector((0, 1, 0)), .6)
        if hit is not None and abs(hit[1] - p[1]) < .001:
            folded.append(int(i))
    return {'visible_outer_lip_fold_count': len(folded), 'triangles': folded,
            'degenerate_triangles': int((area < 1e-12).sum())}

before_metrics = inspect(original)
final, final_triangles, final_names = read(after)
assert np.array_equal(triangles, final_triangles), 'Topology changed'
assert names == final_names and len(names) == 132, 'Morph contract changed'
report = {'before': str(before), 'after': str(after),
          'before_sha256': hashlib.sha256(before.read_bytes()).hexdigest(),
          'after_sha256': hashlib.sha256(after.read_bytes()).hexdigest(),
          'scope': 'Neutral pose; original front-accessible lip region, excluding contact line',
          'head_targets': len(names), 'topology_unchanged': True,
          'before_metrics': before_metrics, 'after_metrics': inspect(final)}
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({k: v for k, v in report.items() if not isinstance(v, dict)}))
print('FOLDS', before_metrics['visible_outer_lip_fold_count'], report['after_metrics']['visible_outer_lip_fold_count'])
