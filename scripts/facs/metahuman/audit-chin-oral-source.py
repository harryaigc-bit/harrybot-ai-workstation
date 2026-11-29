"""Read-only GLB evidence for the neutral-chin / inner-lip runtime repair.

Usage (Python + numpy): audit-chin-oral-source.py model.glb report.json
Does not load Blender, textures, profiles, credentials, or modify the source.
"""
import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np

source, output = map(Path, sys.argv[1:])
assert source.resolve() != output.resolve()
raw = source.read_bytes()
assert raw[:4] == b'glTF'
chunks = {}
offset = 12
while offset < len(raw):
    size, kind = struct.unpack_from('<II', raw, offset)
    chunks[kind] = raw[offset + 8:offset + 8 + size]
    offset += size + 8
doc = json.loads(chunks[0x4E4F534A])
binary = chunks[0x004E4942]
dtypes = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
components = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def view(index, dtype, count, width, extra=0):
    b = doc['bufferViews'][index]
    item = np.dtype(dtype).itemsize
    return np.ndarray((count, width), dtype=dtype, buffer=binary,
                      offset=b.get('byteOffset', 0) + extra,
                      strides=(b.get('byteStride', width * item), item)).copy()


def accessor(index):
    a = doc['accessors'][index]
    dtype, width = dtypes[a['componentType']], components[a['type']]
    result = (view(a['bufferView'], dtype, a['count'], width, a.get('byteOffset', 0))
              if 'bufferView' in a else np.zeros((a['count'], width), dtype=dtype))
    if 'sparse' in a:
        s = a['sparse']
        i, v = s['indices'], s['values']
        ids = view(i['bufferView'], dtypes[i['componentType']], s['count'], 1, i.get('byteOffset', 0)).ravel()
        result[ids] = view(v['bufferView'], dtype, s['count'], width, v.get('byteOffset', 0))
    if a.get('normalized') and a['componentType'] != 5126:
        result = result.astype(float) / np.iinfo(dtype).max
    return result


node = next(n for n in doc['nodes'] if n.get('name') == 'Head')
mesh = doc['meshes'][node['mesh']]
assert len(mesh['primitives']) == 1, 'Audit each primitive explicitly if topology changes'
p = mesh['primitives'][0]
positions = accessor(p['attributes']['POSITION'])
normals = accessor(p['attributes']['NORMAL'])
colors = accessor(p['attributes']['COLOR_0'])
indices = accessor(p['indices']).reshape(-1, 3)
names = mesh['extras']['targetNames']
part = accessor(p['targets'][names.index('AU25_B')]['POSITION'])[:, 1]
x, y, z = positions.T
roi = (np.abs(x) > .018) & (np.abs(x) < .05) & (y < -.08) & (y > -.12) & (z > 0) & (normals[:, 2] > .3)


def smooth(a, b, value):
    t = np.clip((value - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


old_cavity = ((1-smooth(.028, .045, np.abs(x))) * smooth(-.120, -.090, y)
              * (1-smooth(-.058, -.045, y)) * (1-smooth(.004, .017, z)))
c = positions[indices].mean(axis=1)
internal = (np.abs(c[:, 0]) < .024) & (c[:, 1] > -.080) & (c[:, 1] < -.055) & (c[:, 2] > -.005) & (c[:, 2] < .018)
crossing = internal & (part[indices].min(axis=1) < -1e-7) & (part[indices].max(axis=1) > 1e-7)
report = {
    'source': str(source.resolve()), 'sha256': hashlib.sha256(raw).hexdigest(),
    'head_vertices': len(positions), 'head_triangles': len(indices),
    'exterior_chin_samples': int(roi.sum()),
    'exterior_source_color_range': [float(colors[roi, :3].min()), float(colors[roi, :3].max())],
    'exterior_old_shader_cavity_range': [float(old_cavity[roi].min()), float(old_cavity[roi].max())],
    'internal_upper_lower_crossing_triangles': int(crossing.sum()),
    'crossing_vertex_ids': indices[crossing].tolist(),
    'has_ao_texture': 'occlusionTexture' in doc['materials'][p['material']],
}
assert hashlib.sha256(source.read_bytes()).hexdigest() == report['sha256']
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({k: v for k, v in report.items() if k != 'crossing_vertex_ids'}, indent=2))
