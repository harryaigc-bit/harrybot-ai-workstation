"""Read-only geometry audit; run with Blender --background --factory-startup --disable-autoexec.

Usage: --python audit-head-geometry.py -- source.blend report.json
Distances include transparent card vertices; they are not visible-hair clearance measurements.
Normal disagreement identifies inspection candidates, not a proof of self-intersection.
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path)
parser.add_argument("report", type=Path)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
if args.source.resolve() == args.report.resolve():
    raise ValueError("The report must not overwrite the source")
source_hash = hashlib.sha256(args.source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(args.source.resolve()))
head = bpy.data.objects["Head"]
brow = bpy.data.objects["GEO-Eyebrows"]


def coords(ob, key="Basis"):
    kb = ob.data.shape_keys.key_blocks.get(key) if ob.data.shape_keys else None
    local = np.array([v.co for v in (kb.data if kb else ob.data.vertices)])
    matrix = np.array(ob.matrix_world)
    return local @ matrix[:3, :3].T + matrix[:3, 3]


basis = coords(head)
motions = {
    key.name: float(np.linalg.norm(coords(head, key.name) - basis, axis=1).max() * 1000)
    for key in head.data.shape_keys.key_blocks[1:]
}
gap = {}
for key in ["Basis", "AU1_B", "AU4_B"]:
    tree = BVHTree.FromPolygons(
        coords(head, key).tolist(), [list(p.vertices) for p in head.data.polygons]
    )
    distances = np.array([tree.find_nearest(p)[3] for p in coords(brow, key)]) * 1000
    gap[key] = {
        "min_p50_p90_p99_max_mm": np.percentile(distances, [0, 50, 90, 99, 100]).tolist(),
        "over_2mm_vertices": int((distances > 2).sum()),
        "total": len(distances),
    }

# Candidate A's Blender coordinate convention: metres, forward -Y, pupil centre near Z=0.
local = np.array([v.co for v in head.data.vertices])
normals = np.array([v.normal for v in head.data.vertices])
neighbours = [[] for _ in local]
for edge in head.data.edges:
    a, b = edge.vertices
    neighbours[a].append(b)
    neighbours[b].append(a)
agreement = np.array([
    normals[i] @ normals[adj].mean(0) if adj else 1
    for i, adj in enumerate(neighbours)
])
region = ((np.abs(local[:, 0]) < .035) & (local[:, 2] < -.04)
          & (local[:, 2] > -.09) & (local[:, 1] < 0))
lip_candidates = [
    {"vertex": int(i), "local_metres": local[i].tolist(),
     "normal_neighbour_agreement": float(agreement[i])}
    for i in np.nonzero(region & (agreement < .4))[0]
]
correctives = [v for k, v in motions.items() if k.startswith("CORR_")]
report = {
    "source": str(args.source.resolve()), "source_sha256": source_hash,
    "blender": bpy.app.version_string, "head_motion_mm": motions,
    "correctives": {"count": len(correctives), "below_0_02_mm": sum(v < .02 for v in correctives),
                    "exactly_zero": sum(v == 0 for v in correctives)},
    "brow_skin_distances": gap, "lip_normal_disagreement_candidates": lip_candidates,
    "limitations": ["Card distances include transparent pixels.",
                    "Normal disagreement alone does not prove inverted or intersecting faces.",
                    "Near-zero pair correctives can be valid for independent actions."]
}
assert hashlib.sha256(args.source.read_bytes()).hexdigest() == source_hash
args.report.parent.mkdir(parents=True, exist_ok=True)
args.report.write_text(json.dumps(report, indent=2), encoding="utf-8")
print(json.dumps({"report": str(args.report), "correctives": report["correctives"],
                  "brow_skin_distances": gap}))
