"""Warp MetaHuman hair/eyebrow card meshes onto the fitted head and add them to the app .blend, then re-export.

  blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python add-hair-cards.py -- \
      <app.blend> <head.fbx> <cards dir> <tex out dir> <out.blend> <out.glb>

Hair cards are authored on Epic's groom template head (same mesh layout as the exported head, different vertex order):
template<->head correspondences come from matching UVs, and each card vertex moves with the inverse-distance-weighted
displacement of its nearest template scalp vertices. Brow cards come from another frame, so they are placed by
fitting them rigidly onto the head's brow skin (nearest-surface translation, iterated).
The app .blend is centred on the eye midpoint (metres); the same shift is applied here.
"""
import bpy, json, os, sys
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
APP, HEAD_FBX, CARDS, TEX, OUT_BLEND, OUT_GLB = argv[:6]
K = 8


def import_fbx(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False)
    return [o for o in bpy.data.objects if o not in before]


def mesh_arrays(ob, slot_name_prefix=None):
    V = np.array([ob.matrix_world @ v.co for v in ob.data.vertices])
    UV = np.zeros((len(V), 2))
    for l, d in zip(ob.data.loops, ob.data.uv_layers[0].data):
        UV[l.vertex_index] = d.uv
    mat = np.full(len(V), -1)
    for p in ob.data.polygons:
        mat[list(p.vertices)] = p.material_index
    return V, UV, mat


def box_blur2(img, ry, rx):
    """Separable box blur of a 2D array with radius ry along rows and rx along columns (edge-padded)."""
    out = img
    for axis, r in ((0, ry), (1, rx)):
        c = np.cumsum(np.pad(out, [(r + 1, r) if a == axis else (0, 0) for a in range(2)], mode="edge"), axis=axis)
        out = (np.take(c, np.arange(2 * r + 1, c.shape[axis]), axis=axis)
               - np.take(c, np.arange(0, c.shape[axis] - 2 * r - 1), axis=axis)) / (2 * r + 1)
    return out


def remove(objs):
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)


bpy.ops.wm.open_mainfile(filepath=APP)
app_head = bpy.data.objects["Head"]
eye_mid_app = (bpy.data.objects["FACS_EyePivot_L"].location + bpy.data.objects["FACS_EyePivot_R"].location) / 2

# Exported head (world metres, FBX frame) and the groom template head.
objs = import_fbx(HEAD_FBX)
arm = next(o for o in objs if o.type == "ARMATURE")
ours_ob = next(o for o in objs if o.type == "MESH")
eye_l, eye_r = (arm.matrix_world @ arm.data.bones[f"FACIAL_{s}_Eye"].head_local for s in "LR")
eye_mid_fbx = (eye_l + eye_r) / 2
shift = np.array(eye_mid_app) - np.array(eye_mid_fbx)       # FBX frame -> app frame
ours, ours_uv, ours_mat = mesh_arrays(ours_ob)
remove(objs)
objs = import_fbx(os.path.join(CARDS, "groom_head.fbx"))
groom_ob = next(o for o in objs if o.type == "MESH" and o.name.endswith("LOD0"))
groom, groom_uv, groom_mat = mesh_arrays(groom_ob)
remove(objs)

# UV correspondences on the head surface (material slot 0 in both exports).
key = lambda uv: [tuple(k) for k in np.round(uv * 20000).astype(np.int64)]
ours_idx = {}
for i, k in enumerate(key(ours_uv)):
    if ours_mat[i] == 0:
        ours_idx.setdefault(k, i)
pairs = [(i, ours_idx[k]) for i, k in enumerate(key(groom_uv)) if groom_mat[i] == 0 and k in ours_idx]
gi, oi = np.array(pairs).T
disp = ours[oi] - groom[gi]
print(f"template correspondences: {len(gi)} (median displacement {np.median(np.linalg.norm(disp, axis=1)):.3f} m)")
G = groom[gi]


def warp(P):
    out = np.empty_like(P)
    for k0 in range(0, len(P), 1024):
        p = P[k0:k0 + 1024]
        d2 = ((p[:, None, :] - G[None, :, :]) ** 2).sum(-1)
        nn = np.argpartition(d2, K, axis=1)[:, :K]
        w = 1.0 / (np.sqrt(np.take_along_axis(d2, nn, 1)) + 1e-4)
        w /= w.sum(1, keepdims=True)
        out[k0:k0 + 1024] = p + (disp[nn] * w[..., None]).sum(1)
    return out


def card_object(fbx, name):
    objs = import_fbx(os.path.join(CARDS, fbx))
    ob = next(o for o in objs if o.type == "MESH" and not o.name.startswith("UCX"))
    remove([o for o in objs if o is not ob])
    ob.name = ob.data.name = name
    # bake the world transform into the mesh
    ob.data.transform(ob.matrix_world)
    ob.matrix_world.identity()
    while len(ob.data.uv_layers) > 1:
        ob.data.uv_layers.remove(ob.data.uv_layers[-1])
    return ob


def set_coords(ob, P):
    ob.data.vertices.foreach_set("co", P.astype(np.float32).ravel())
    ob.data.update()


hair = card_object("hair_cards.fbx", "GEO-Hair")
P = np.array([v.co for v in hair.data.vertices])
set_coords(hair, warp(P) + shift)

# Short hair is painted into the face colour texture under the cards, so the crop reads dense like the reference
# instead of skin showing between short cards. Coverage = scalp near the cards (per vertex, interpolated) OR above
# the reference hairline, evaluated per texel so the hairline is smooth rather than following mesh edges.
# Reference hairline (asian-neutral-reference-v1.png, in IPDs from the pupil line): straight across at ~1.05 above
# the pupils, turning down at the temple corners (|x| 0.86 -> 0.62) to ~0.3 at the face edge and running down in front
# of the ears as short sideburns (~-0.25); the photo has no back view, so behind the ears the cards decide.
# It is a function of the azimuth around the head's vertical axis so it wraps the temples instead of
# stopping at a lateral offset (which left bare skin between the temple and the ear).
H = (warp(P) + shift)[::3]
head_local = np.array([v.co for v in app_head.data.vertices])
dist = np.full(len(head_local), np.inf)
for k0 in range(0, len(H), 2048):
    blk = np.sqrt(((head_local[:, None, :] - H[None, k0:k0 + 2048]) ** 2).sum(-1)).min(1)
    dist = np.minimum(dist, blk)
card_cover = np.clip((0.012 - dist) / 0.008, 0, 1)
ipd = float(np.linalg.norm(np.array(bpy.data.objects["FACS_EyePivot_L"].location) - np.array(bpy.data.objects["FACS_EyePivot_R"].location)))


HEAD_CY = 1.17                     # head's vertical axis, IPDs behind the eye centres (mid-depth of the skull)


def hairline(P):
    """Hairline height (IPDs above the eye line) and the azimuth (deg; 0 = straight ahead) for points P (metres)."""
    phi = np.degrees(np.arctan2(np.abs(P[:, 0] - eye_mid_app[0]) / ipd, HEAD_CY - (P[:, 1] - eye_mid_app[1]) / ipd))
    return np.interp(phi, [0, 30, 39, 52, 84, 89, 97, 118, 135, 180],
                     [1.05, 1.03, 0.62, 0.3, -0.25, -0.25, 0.68, 0.68, 9.0, 9.0]), phi


me = app_head.data
me.calc_loop_triangles()
tri_l = np.array([lt.loops[:] for lt in me.loop_triangles])
tri_v = np.array([lt.vertices[:] for lt in me.loop_triangles])
uvl = np.empty(len(me.loops) * 2, dtype=np.float32); me.uv_layers[0].data.foreach_get("uv", uvl); uvl = uvl.reshape(-1, 2)
skin_node = next(n for n in bpy.data.materials["MH_Skin"].node_tree.nodes
                 if n.type == "TEX_IMAGE" and n.image and n.image.name.startswith("face_basecolor"))
skin_img = skin_node.image
TW, TH = skin_img.size
tex = np.array(skin_img.pixels[:], dtype=np.float32).reshape(TH, TW, 4)
v_hz = (head_local[:, 2] - eye_mid_app[2]) / ipd
cand = (card_cover > 0) | (v_hz > hairline(head_local)[0] - 0.15)
rows, cols, Ps, Cs = [], [], [], []
for t in np.nonzero(cand[tri_v].any(1))[0]:
    uv = uvl[tri_l[t]] * [TW, TH] - 0.5
    x0, y0 = np.floor(uv.min(0)).astype(int); x1, y1 = np.ceil(uv.max(0)).astype(int)
    gx, gy = np.meshgrid(np.arange(max(x0, 0), min(x1, TW - 1) + 1), np.arange(max(y0, 0), min(y1, TH - 1) + 1))
    gx, gy = gx.ravel(), gy.ravel()
    T = np.array([[uv[0, 0] - uv[2, 0], uv[1, 0] - uv[2, 0]], [uv[0, 1] - uv[2, 1], uv[1, 1] - uv[2, 1]]])
    if abs(np.linalg.det(T)) < 1e-9:
        continue
    l01 = np.linalg.solve(T, np.stack([gx - uv[2, 0], gy - uv[2, 1]]))
    bary = np.vstack([l01, 1 - l01.sum(0)]).T
    ins = (bary >= -0.02).all(1)
    if not ins.any():
        continue
    b = bary[ins]
    rows.append(gy[ins]); cols.append(gx[ins])
    Ps.append(b @ head_local[tri_v[t]]); Cs.append(b @ card_cover[tri_v[t]])
rows, cols, Ps, Cs = np.concatenate(rows), np.concatenate(cols), np.concatenate(Ps), np.concatenate(Cs)
rng = np.random.default_rng(7)
grain = rng.random((TH, TW)).astype(np.float32)
streak = box_blur2(grain, 9, 1)                                 # strand-like streaks along the texture's v axis
streak = (streak - streak.mean()) / (streak.std() + 1e-6)
jitter = box_blur2(rng.random((TH, TW)).astype(np.float32), 3, 3)
jitter = (jitter - jitter.mean()) / (jitter.std() + 1e-6)
p_hz = (Ps[:, 2] - eye_mid_app[2]) / ipd
s, j = streak[rows, cols], jitter[rows, cols]
line_cover = np.clip((p_hz - hairline(Ps)[0] + 0.015 * j) / 0.035, 0, 1)
c = np.maximum(Cs, line_cover)
# At the edge the denser strands come in first, so the hairline breaks up into hairs rather than a painted edge.
c = np.clip((c - 0.5) * 2.2 + 0.15 * s + 0.5, 0, 1)
hair_rgb = np.array([0.075, 0.062, 0.056]) * np.clip(1 + 0.35 * s, 0.4, 1.8)[:, None]
tex[rows, cols, :3] = tex[rows, cols, :3] * (1 - c[:, None]) + hair_rgb * c[:, None]
painted = bpy.data.images.new("face_basecolor_hair", TW, TH, alpha=True)
painted.pixels.foreach_set(tex.ravel())
painted.filepath_raw = os.path.join(TEX, "face_basecolor_hair.jpg")
painted.file_format = "JPEG"
painted.save(filepath=painted.filepath_raw, quality=88)
skin_node.image = painted
print(f"hair paint: {len(rows)} texels sampled, {int((c > 0.5).sum())} painted as hair")

# Brows: start from the warped position, then slide rigidly so the cards hug the head's brow skin.
brow = card_object("brow_cards.fbx", "GEO-Eyebrows")
B = np.array([v.co for v in brow.data.vertices])
head_app = np.array([app_head.matrix_world @ v.co for v in app_head.data.vertices])
brow_band = head_app[(np.abs(head_app[:, 2] - 0.025) < 0.02) & (head_app[:, 1] < -0.005) & (np.abs(head_app[:, 0]) < 0.075)]
t = (brow_band.mean(0) - B.mean(0)) * np.array([0, 0, 1])     # vertical start: brow band height
t[1] = brow_band[:, 1].min() - B[:, 1].min()                   # depth start: front-most skin
for _ in range(25):
    Q = B + t
    d2 = ((Q[::7, None, :] - brow_band[None, :, :]) ** 2).sum(-1)
    near = brow_band[d2.argmin(1)]
    # keep cards ~1 mm proud of the skin along the outward (-y) direction
    t += ((near - Q[::7]) + np.array([0, -0.001, 0])).mean(0) * 0.5
B = B + t
import bmesh


def card_islands(mesh):
    bm = bmesh.new(); bm.from_mesh(mesh); bm.verts.ensure_lookup_table()
    isl = np.full(len(bm.verts), -1)
    n = 0
    for v in bm.verts:
        if isl[v.index] >= 0:
            continue
        stack = [v]; isl[v.index] = n
        while stack:
            cur = stack.pop()
            for e in cur.link_edges:
                o = e.other_vert(cur)
                if isl[o.index] < 0:
                    isl[o.index] = n; stack.append(o)
        n += 1
    bm.free()
    return isl, n


# Brow line from the reference photo (IPD units from the eye line): straight, slightly arched, centre ~0.30 above
# the pupils from |x| 0.22 to 0.88. The groom is asymmetric (one inner end sat 0.06 IPD lower and read as a dark
# tick), so each card is moved to that line keeping half of its own scatter; cards past the photo's brow ends go.
ipd = float(np.linalg.norm(np.array(bpy.data.objects["FACS_EyePivot_L"].location) - np.array(bpy.data.objects["FACS_EyePivot_R"].location)))
island, n_islands = card_islands(brow.data)
cen = np.array([B[island == c].mean(0) for c in range(n_islands)])
cx, cz = np.abs(cen[:, 0] - eye_mid_app[0]) / ipd, (cen[:, 2] - eye_mid_app[2]) / ipd
target = np.interp(cx, [0.2, 0.55, 0.88, 1.0], [0.30, 0.335, 0.27, 0.22])
side_curve = np.zeros(n_islands)
for side in (cen[:, 0] < eye_mid_app[0], cen[:, 0] >= eye_mid_app[0]):
    for c in np.nonzero(side)[0]:
        near = side & (np.abs(cx - cx[c]) < 0.08)
        side_curve[c] = np.median(cz[near])
dz = (target + 0.5 * (cz - side_curve) - cz) * ipd
B += dz[island][:, None] * np.array([0, 0, 1])
drop = np.nonzero((cx > 0.95) | (cx < 0.18))[0]
set_coords(brow, B)
if len(drop):
    bm = bmesh.new(); bm.from_mesh(brow.data); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if island[v.index] in set(drop.tolist())], context="VERTS")
    bm.to_mesh(brow.data); bm.free()
B = np.array([v.co for v in brow.data.vertices])
island, n_islands = card_islands(brow.data)
print(f"brow line: {len(drop)} cards past the reference brow ends removed")
# Seat every card on the skin: move each card in depth only so its rearmost vertex sits 0.5 mm in front of the skin
# directly behind it (a single rigid fit leaves cards floating over the curved brow ridge; snapping to the nearest
# skin point instead pulled the inner cards down toward the eye corners).
skin_n = np.array([app_head.matrix_world.to_3x3() @ v.normal for v in app_head.data.vertices])
band_mask = (np.abs(head_app[:, 2] - 0.025) < 0.03) & (head_app[:, 1] < 0) & (np.abs(head_app[:, 0]) < 0.08)
S, SN = head_app[band_mask], skin_n[band_mask]
gaps = []
for c in range(n_islands):
    idx = np.nonzero(island == c)[0]
    behind = []
    for p in B[idx]:
        near = S[(np.abs(S[:, 0] - p[0]) < 0.002) & (np.abs(S[:, 2] - p[2]) < 0.002)]
        if len(near):
            behind.append(near[:, 1].min() - p[1])            # skin depth behind this vertex (+ = skin further back)
    if not behind:
        continue
    gap = min(behind) - 0.0005
    gaps.append(gap)
    B[idx, 1] += gap
print(f"brow fit: {n_islands} cards seated; card-to-skin depth gap before seating median {np.median(gaps)*1000:.2f} mm")
set_coords(brow, B)

# Brows follow the brow skin: every head morph is transferred to the brow cards through the 4 nearest skin vertices.
hk = app_head.data.shape_keys.key_blocks
basis = np.empty(len(hk[0].data) * 3, dtype=np.float32); hk[0].data.foreach_get("co", basis); basis = basis.reshape(-1, 3)
d2 = np.full((len(B), 4), np.inf); nn = np.zeros((len(B), 4), dtype=np.int64)
for k0 in range(0, len(head_app), 4096):
    blk = ((B[:, None, :] - head_app[None, k0:k0 + 4096]) ** 2).sum(-1)
    cand = np.concatenate([d2, blk], 1)
    ids = np.concatenate([nn, np.arange(k0, k0 + blk.shape[1])[None].repeat(len(B), 0)], 1)
    order = np.argsort(cand, 1)[:, :4]
    d2, nn = np.take_along_axis(cand, order, 1), np.take_along_axis(ids, order, 1)
w = 1.0 / (np.sqrt(d2) + 1e-4); w /= w.sum(1, keepdims=True)
brow.shape_key_add(name="Basis", from_mix=False)
moved = 0
for kb in hk[1:]:
    co = np.empty_like(basis.ravel()); kb.data.foreach_get("co", co)
    delta = (co.reshape(-1, 3) - basis) @ np.array(app_head.matrix_world.to_3x3()).T
    bd = (delta[nn] * w[..., None]).sum(1)
    if np.abs(bd).max() > 1e-6:
        sk = brow.shape_key_add(name=kb.name, from_mix=False)
        sk.data.foreach_set("co", (B + bd).astype(np.float32).ravel())
        moved += 1
print(f"brow morphs transferred: {moved}")


def card_material(name, atlas, rgb, boost=2.0):
    im = bpy.data.images.load(os.path.join(CARDS, atlas))
    w, h = im.size
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    out = np.empty_like(px)
    shade = 0.8 + 0.35 * px[..., 1:2]                          # subtle root-to-tip variation
    out[..., :3] = np.array(rgb) * shade
    out[..., 3] = np.clip(px[..., 0] * boost, 0, 1)            # red channel = strand coverage (boosted for mipmaps)
    tex = bpy.data.images.new(name + "_rgba", w, h, alpha=True)
    tex.pixels.foreach_set(out.ravel())
    if w > 2048:
        tex.scale(2048, 2048)
    tex.filepath_raw = os.path.join(TEX, name.lower() + ".png")
    tex.file_format = "PNG"
    tex.save()
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = tex
    nt.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(node.outputs["Alpha"], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = 0.75          # matte: at 0.45 the short crop showed glossy white streaks
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "DITHERED"   # exported as alpha MASK-free BLEND fallback is handled by the app
    return m


for ob, mat in [(hair, card_material("MH_Hair", "hair_atlas_attr.png", (0.018, 0.014, 0.012), boost=3.0)),
                (brow, card_material("MH_Eyebrows", "brow_atlas_attr.png", (0.012, 0.01, 0.009), boost=6.0))]:
    ob.data.materials.clear()
    ob.data.materials.append(mat)

# Exported default morph weights = shape-key values; ship the neutral face.
for ob in bpy.data.objects:
    if ob.type == "MESH" and ob.data.shape_keys:
        for kb in ob.data.shape_keys.key_blocks[1:]:
            kb.value = 0.0
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format="GLB", use_selection=False, export_apply=False,
                          export_morph=True, export_morph_normal=True, export_try_sparse_sk=True,
                          export_skins=False, export_animations=False, export_yup=True,
                          export_vertex_color="MATERIAL", export_image_format="AUTO", export_extras=False)
print("GLB", OUT_GLB, os.path.getsize(OUT_GLB), "hair verts", len(hair.data.vertices), "brow verts", len(brow.data.vertices))



