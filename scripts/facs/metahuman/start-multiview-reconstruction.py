"""Create an isolated first geometry pass and five-view reference workspace.

Blender --background --factory-startup --disable-autoexec --python-exit-code 1
  --python start-multiview-reconstruction.py -- SOURCE.blend REFERENCE_DIR OUT_DIR
Never installs the candidate in the app. Topology is preserved; one linear local repair is
applied to the neutral and all poses, retaining additive morph relationships.
"""
import hashlib
import json
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

source, refs, out = map(Path, sys.argv[sys.argv.index("--") + 1:][:3])
source = source.resolve(); refs = refs.resolve(); out = out.resolve()
out.mkdir(parents=True, exist_ok=True)
if (out / "MH_Multiview_Stage1.blend").exists():
    raise FileExistsError("Choose a fresh output version")
source_sha = hashlib.sha256(source.read_bytes()).hexdigest()
assert source_sha == "4dc232d6bde13463e823279170fdc52d208ede7713569dec3810f3e75dda35b8", "Unexpected source revision"
bpy.ops.wm.open_mainfile(filepath=str(source))
head = bpy.data.objects["Head"]
brow = bpy.data.objects["GEO-Eyebrows"]
assert np.allclose(np.array(head.matrix_world), np.eye(4))
assert np.allclose(np.array(brow.matrix_world), np.eye(4))
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
for ob in meshes:
    if ob.data.shape_keys:
        for k in ob.data.shape_keys.key_blocks[1:]: k.value = 0
keys = head.data.shape_keys.key_blocks
assert len(keys) == 133


def coords(block):
    a = np.empty(len(block.data) * 3, dtype=np.float32)
    block.data.foreach_get("co", a)
    return a.reshape(-1, 3).astype(np.float64)


V0 = coords(keys[0])
old_deltas = {k.name: coords(k) - V0 for k in keys[1:]}
head.data.calc_loop_triangles()
tri = np.array([t.vertices for t in head.data.loop_triangles])


def area_normals(V):
    T = V[tri]
    return np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])


def vertex_normals(V):
    n = np.zeros_like(V)
    f = area_normals(V)
    for j in range(3): np.add.at(n, tri[:, j], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-15)


# Owned review scene data; no original objects or materials are deleted.
sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE"
sc.render.resolution_x = sc.render.resolution_y = 1000
sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = "PNG"
sc.render.film_transparent = False
sc.world = bpy.data.worlds.new("WORLD-Multiview-Review")
sc.world.use_nodes = True
bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value = (.2, .2, .2, 1)
bg.inputs[1].default_value = .5
review = bpy.data.collections.new("COL-Multiview-Review")
sc.collection.children.link(review)
for name, pos, energy, size in [("Key", (-.3, -.45, .3), 12, .4), ("Fill", (.35, -.2, .1), 5, .4)]:
    data = bpy.data.lights.new("LGT-Multiview-" + name, "AREA")
    lamp = bpy.data.objects.new(data.name, data); review.objects.link(lamp)
    lamp.location = pos
    lamp.rotation_euler = (Vector((0, 0, -.02)) - lamp.location).to_track_quat("-Z", "Y").to_euler()
    data.energy = energy; data.shape = "DISK"; data.size = size
cameras = {}
for name, pos, target in [
    ("front", (0, -1, -.015), (0, .02, -.015)),
    ("left-profile", (1, .025, -.015), (0, .025, -.015)),
    ("right-profile", (-1, .025, -.015), (0, .025, -.015)),
    ("back", (0, 1, -.015), (0, .02, -.015)),
    ("top", (0, .035, 1), (0, .035, 0)),
]:
    cam = bpy.data.objects.new("CAM-Multiview-" + name, bpy.data.cameras.new("CAM-Multiview-" + name))
    review.objects.link(cam); cam.location = pos
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO"; cam.data.ortho_scale = .265
    cam.data.clip_start = .001; cam.data.clip_end = 10
    cameras[name] = cam


def render(label, view="front", weights=None):
    for ob in meshes:
        if ob.data.shape_keys:
            for k in ob.data.shape_keys.key_blocks[1:]: k.value = (weights or {}).get(k.name, 0)
    sc.camera = cameras[view]
    sc.render.filepath = str(out / (label + ".png"))
    bpy.ops.render.render(write_still=True)


render("before-front")
render("before-brow", weights={"AU4_B": 1})
for ob in meshes:
    if ob.data.shape_keys:
        for k in ob.data.shape_keys.key_blocks[1:]: k.value = 0

# Restrict repair to upper-lip and supraorbital skin, excluding the inner mouth and lid margin.
neighbours = [[] for _ in V0]
for e in head.data.edges:
    a, b = e.vertices; neighbours[a].append(b); neighbours[b].append(a)
N0 = vertex_normals(V0)
agreement = np.array([N0[i] @ N0[adj].mean(0) if adj else 1 for i, adj in enumerate(neighbours)])
lip_patch = ((np.abs(V0[:, 0]) < .016) & (V0[:, 2] > -.065)
             & (V0[:, 2] < -.055) & (V0[:, 1] < -.023))
brow_patch = ((np.abs(V0[:, 0]) > .008) & (np.abs(V0[:, 0]) < .05)
              & (V0[:, 2] > .005) & (V0[:, 2] < .03) & (V0[:, 1] < 0))
patch = lip_patch | brow_patch
worst = agreement.copy()
fold_vertices = set()
for name in ['Basis', 'AU4_B', 'EyeClose_L', 'EyeClose_R']:
    posed = coords(keys[name])
    normal = vertex_normals(posed)
    disagree = np.array([normal[i] @ normal[adj].mean(0) if adj else 1 for i, adj in enumerate(neighbours)])
    worst = np.minimum(worst, disagree)
    face_normal = area_normals(posed)
    face_normal /= np.maximum(np.linalg.norm(face_normal, axis=1, keepdims=True), 1e-15)
    inverted = np.all(patch[tri], axis=1) & (face_normal[:, 1] > .1)
    surface_tree = BVHTree.FromPolygons(posed.tolist(), tri.tolist(), all_triangles=True)
    for face in np.nonzero(inverted)[0]:
        centre = posed[tri[face]].mean(0)
        hit, _, _, _ = surface_tree.ray_cast(Vector((centre[0], -.3, centre[2])), Vector((0, 1, 0)), .6)
        if hit is not None and abs(hit[1] - centre[1]) < .0001:
            fold_vertices.update(tri[face].tolist())
seeds = np.array(sorted(set(np.nonzero(patch & (worst < .25))[0].tolist()) | fold_vertices))
assert len(seeds) > 0, "No diagnosed upper-lip defect found"
weight = np.zeros(len(V0))
for i in seeds:
    distance = np.linalg.norm(V0 - V0[i], axis=1)
    weight = np.maximum(weight, np.clip(1 - distance / .004, 0, 1) ** 2 * patch)
ring = np.nonzero(weight > 0)[0]


def fair_surface(positions):
    result = positions.copy()
    for _ in range(8):
        avg = np.array([result[neighbours[i]].mean(0) for i in ring])
        result[ring] += .45 * weight[ring, None] * (avg - result[ring])
    return result


V = fair_surface(V0)
offset = V - V0
print('REPAIR_RANGE', len(seeds), len(ring), float(np.linalg.norm(offset, axis=1).max()*1000), int(np.linalg.norm(offset,axis=1).argmax()), flush=True)
# Visible supraorbital folds contain ~3 mm outliers (e.g. source vertex 18920).
# Permit local removal of those spikes, while rejecting broad/large shape edits.
assert np.linalg.norm(offset, axis=1).max() < .004
assert len(ring) < 400
old_area = np.linalg.norm(area_normals(V0), axis=1)
new_area = np.linalg.norm(area_normals(V), axis=1)
assert int((new_area < 1e-12).sum()) <= int((old_area < 1e-12).sum())
for k in keys:
    k.data.foreach_set("co", fair_surface(coords(k)).astype(np.float32).ravel())
head.data.vertices.foreach_set("co", V.astype(np.float32).ravel())
head.data.update()
# Rebuild normals locally after moving the skin, preserving authored normals everywhere else.
N = vertex_normals(V)
if head.data.has_custom_normals:
    cn = np.array([n.vector for n in head.data.corner_normals])
    loop_vertex = np.array([l.vertex_index for l in head.data.loops])
    touched = set(ring.tolist())
    for i in ring: touched.update(neighbours[i])
    fix = np.isin(loop_vertex, list(touched))
    cn[fix] = N[loop_vertex[fix]]
    head.data.normals_split_custom_set(cn.tolist())
max_delta_error = max(float(np.abs((coords(k) - coords(keys[0])) - old_deltas[k.name]).max()) for k in keys[1:])
original_additivity_error = float(np.abs(old_deltas['AU25_L'] + old_deltas['AU25_R'] - old_deltas['AU25_B']).max())
additivity_error = float(np.abs(coords(keys['AU25_L']) + coords(keys['AU25_R'])
                                - coords(keys['AU25_B']) - coords(keys[0])).max())
print('AU25_ADDITIVITY', original_additivity_error, additivity_error)
assert additivity_error <= original_additivity_error + 2e-8

# Surface barycentric attachment replaces nearest-vertex displacement averaging.
tree = BVHTree.FromPolygons(V.tolist(), tri.tolist(), all_triangles=True)
B = coords(brow.data.shape_keys.key_blocks[0])
indices, bary, clearance = [], [], []
old_dist = np.array([tree.find_nearest(p)[3] for p in B])
for p in B:
    hit, normal, face, _ = tree.ray_cast(Vector((p[0], -.3, p[2])), Vector((0, 1, 0)), .6)
    if hit is None: hit, normal, face, _ = tree.find_nearest(p)
    ids = tri[face]; T = V[ids]
    A = np.stack([T[1] - T[0], T[2] - T[0]], axis=1)
    uv = np.linalg.lstsq(A, np.array(hit) - T[0], rcond=None)[0]
    indices.append(ids); bary.append([1 - uv.sum(), uv[0], uv[1]])
    clearance.append(.00035 + min(float(np.linalg.norm(p - np.array(hit))), .0015) * .2)
indices = np.array(indices); bary = np.array(bary); clearance = np.array(clearance)


def attached(surface):
    T = surface[indices]
    points = (T * bary[:, :, None]).sum(1)
    normal = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-15)
    return points + normal * clearance[:, None]


new_brow = attached(V)
old_brow_names = [k.name for k in brow.data.shape_keys.key_blocks[1:]]
for k in brow.data.shape_keys.key_blocks:
    positions = new_brow if k.name == "Basis" else attached(coords(keys[k.name]))
    k.data.foreach_set("co", positions.astype(np.float32).ravel())
brow.data.vertices.foreach_set("co", new_brow.astype(np.float32).ravel())
brow.data.update()
# Old custom card normals were authored on a different surface.
if brow.data.has_custom_normals:
    bpy.context.view_layer.objects.active = brow
    if hasattr(bpy.ops.mesh, "customdata_custom_splitnormals_clear"):
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
new_dist = np.array([tree.find_nearest(p)[3] for p in new_brow])
assert np.percentile(new_dist, 99) < .001
assert [k.name for k in brow.data.shape_keys.key_blocks[1:]] == old_brow_names

reference_collection = bpy.data.collections.new("COL-Reference-Images")
sc.collection.children.link(reference_collection)
reference_collection.hide_render = True
for view in cameras:
    file = refs.parent / "asian-neutral-reference-v1.png" if view == "front" else refs / (view + ".png")
    image = bpy.data.images.load(str(file), check_existing=True); image.pack()
    empty = bpy.data.objects.new("REF-" + view, None)
    empty.empty_display_type = "IMAGE"; empty.data = image
    empty.empty_display_size = .265; empty.color[3] = .3
    empty.rotation_euler = cameras[view].rotation_euler.copy()
    empty.location = Vector((0, .02, -.015))
    empty.hide_render = True
    empty["registration"] = "Unregistered design reference; original front has priority"
    reference_collection.objects.link(empty)
    empty.hide_set(True)
sc.camera = cameras["front"]
for image in bpy.data.images:
    if image.source == "FILE" and image.size[0] > 0 and not image.packed_file:
        image.pack()
bpy.ops.wm.save_as_mainfile(filepath=str(out / "MH_Multiview_Stage1.blend"))

# Review export excludes reference images, lights and cameras.
for ob in bpy.context.view_layer.objects:
    ob.select_set(ob.type == "MESH" or ob.name.startswith("FACS_EyePivot_"))
bpy.context.view_layer.objects.active = head
bpy.ops.export_scene.gltf(filepath=str(out / "MH_Multiview_Stage1_raw.glb"), export_format="GLB",
    use_selection=True, export_apply=False, export_morph=True, export_morph_normal=True,
    export_try_sparse_sk=True, export_skins=False, export_animations=False, export_yup=True,
    export_vertex_color="MATERIAL", export_image_format="AUTO", export_extras=False)

for view in cameras: render("after-" + view, view)
for name, weights in [("brow", {"AU4_B": 1}), ("smile", {"AU12_B": 1}),
                      ("jaw", {"AU26_B": 1}), ("blink", {"EyeClose_L": 1, "EyeClose_R": 1}),
                      ("brow-half", {"AU4_B": .5})]:
    render("after-" + name, weights=weights)
report = {
    "stage": "first geometry repair; likeness, hair, materials and full rig remain pending",
    "source_sha256": source_sha, "head_targets": len(keys) - 1,
    "repair_seed_vertices": seeds.tolist(), "repaired_vertices": len(ring),
    "max_neutral_move_mm": float(np.linalg.norm(offset, axis=1).max() * 1000),
    "head_morph_delta_max_change_metres": max_delta_error,
    "au25_lr_additivity_error_metres": additivity_error,
    "source_au25_lr_additivity_error_metres": original_additivity_error,
    "neutral_degenerate_triangles_before": int((old_area < 1e-12).sum()),
    "neutral_degenerate_triangles_after": int((new_area < 1e-12).sum()),
    "brow_distance_before_p50_p99_max_mm": (np.percentile(old_dist, [50, 99, 100]) * 1000).tolist(),
    "brow_distance_after_p50_p99_max_mm": (np.percentile(new_dist, [50, 99, 100]) * 1000).tolist(),
    "brow_morph_count": len(old_brow_names), "source_unchanged": hashlib.sha256(source.read_bytes()).hexdigest() == source_sha
}
assert report["source_unchanged"]
(out / "stage1-report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
print(json.dumps(report))
