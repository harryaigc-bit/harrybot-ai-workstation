"""r82 offline re-authoring of the FACS head GLB against the 2026-11-11 reference images. Deterministic.

Usage (Blender's bundled Python for bpy image IO and numpy):
  blender -b --python reauthor-reference-detail.py -- <in.glb> <out.glb> <reference dir> <report.json> [<pore tile .ts>]

What it changes in the asset (regions in _FACS_SEMANTIC: metres, +Y up, +Z front, eye line at y 0, image-left = -X):
1. Head rest positions: a tapered outer canthus (both lid margins 18 % closer to the canthal line over the lateral
   8 mm). AU6_* give that taper back, so the cheek raiser lands on the lid shape it had before. Lashes, eye shell and
   brows take the head's rest displacement under them and the same AU6 relaxation.
2. Lashes: one new lash between each pair of neighbours on a lid, upper lashes 20 % longer.
3. Face albedo: the vermilion is re-projected from 01-mouth-details.png (front, closed panel), mapped outline to
   outline with each lip's own contact line; the image-left temple and jaw are lifted toward the photo's light balance.
4. Optional: a tileable pore height tile cut from the reference cheek, written as a TypeScript module.

Mouth sculpt (R82_SCULPT, default off). Lifting the corners or filling the lower lip in the rest mesh was tried here
with and without giving it back in the AU12_* deltas (R82_RELAX=mouth). Every variant left more short skin edges in
the open smile than the load-time correction the runtime applies (referenceSculpt in facial-deformation.ts): the rest
mesh also feeds the solver's dental-arch and jaw terms, and a smile that returns to the old shape is compressed
against the new, larger rest edges. The lower-lip sculpt therefore stays in the runtime and the corners are not lifted.

r84 ownership: AU26/AU27 jaw targets are source labels, replaced by FacialSurfaceSolver's anatomical motion.
Their open-mouth lip arc, mucosal recess and dental tracking belong to facial-deformation.ts; the 27 supplemental
action descriptors belong to procedural-actions.ts. Do not bake those translations into neutral positions here:
that would change the jaw masks and apply the corrections twice. Preserve _FACS_SEMANTIC, AU25 seam signs and the
disconnected oral components (the tongue has its own deep root, distinct from the mandibular gingiva). A newly
authored asset must pass the actual-GLB tongue, zero/reset, aperture and topology regression tests before its hash
is promoted. r84 intentionally retains the sealed r83 GLB and does not rerun this rest/texture reauthoring pass.
"""
import base64
import json
import struct
import sys

import bpy
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
src, dst, ref_dir, report_path = argv[:4]
pore_ts = argv[4] if len(argv) > 4 else None
report = {}

# ---------------------------------------------------------------- GLB container
raw = open(src, "rb").read()
jlen = struct.unpack_from("<I", raw, 12)[0]
g = json.loads(raw[20:20 + jlen])
bin0 = 20 + jlen + 8
chunks = [bytes(raw[bin0 + bv.get("byteOffset", 0): bin0 + bv.get("byteOffset", 0) + bv["byteLength"]]) for bv in g["bufferViews"]]
A = g["accessors"]
NP = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
K = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def raw_array(i):
    a = A[i]
    k = K[a["type"]]
    if "bufferView" not in a:
        return np.zeros((a["count"], k), NP[a["componentType"]])
    bv = g["bufferViews"][a["bufferView"]]
    dt = np.dtype(NP[a["componentType"]])
    assert bv.get("byteStride", dt.itemsize * k) == dt.itemsize * k
    return np.frombuffer(chunks[a["bufferView"]], dt, count=a["count"] * k, offset=a.get("byteOffset", 0)).reshape(-1, k)


def dense(i):
    """Accessor as float64 [count, k], sparse substitution applied."""
    a = A[i]
    out = raw_array(i).astype(np.float64).copy()
    if "sparse" in a:
        s = a["sparse"]
        idx = np.frombuffer(chunks[s["indices"]["bufferView"]], NP[s["indices"]["componentType"]], count=s["count"],
                            offset=s["indices"].get("byteOffset", 0)).astype(np.int64)
        val = np.frombuffer(chunks[s["values"]["bufferView"]], "<f4", count=s["count"] * out.shape[1],
                            offset=s["values"].get("byteOffset", 0)).reshape(-1, out.shape[1])
        out[idx] = val
    return out


def add_view(data, target=None):
    bv = {"buffer": 0, "byteLength": len(data)}
    if target:
        bv["target"] = target
    g["bufferViews"].append(bv)
    chunks.append(bytes(data))
    return len(chunks) - 1


def drop_views(a):
    """The views an accessor owned alone become 4 dead bytes (indices stay valid)."""
    owned = [a.get("bufferView")] + ([a["sparse"]["indices"]["bufferView"], a["sparse"]["values"]["bufferView"]] if "sparse" in a else [])
    for v in owned:
        if v is None:
            continue
        users = sum(1 for b in A if b is not a and (b.get("bufferView") == v or ("sparse" in b and v in (b["sparse"]["indices"]["bufferView"], b["sparse"]["values"]["bufferView"]))))
        users += sum(1 for im in g.get("images", []) if im.get("bufferView") == v)
        if users == 0:
            chunks[v] = b"\0\0\0\0"
            g["bufferViews"][v] = {"buffer": 0, "byteLength": 4}


def set_float(i, arr, target=34962):
    """Replace a float accessor's data with a new dense view."""
    a = A[i]
    arr = np.ascontiguousarray(arr, "<f4")
    drop_views(a)
    a.pop("sparse", None)
    a.pop("byteOffset", None)
    a["bufferView"] = add_view(arr.tobytes(), target)
    a["count"] = len(arr)
    if "min" in a or a["type"] == "VEC3":
        a["min"] = [float(v) for v in arr.min(0)]
        a["max"] = [float(v) for v in arr.max(0)]


def set_sparse(i, delta, count=None):
    """Replace a morph-target accessor with a sparse one holding the non-zero rows of `delta`."""
    a = A[i]
    delta = np.asarray(delta, "<f4")
    rows = np.flatnonzero(np.abs(delta).max(1) > 1e-9).astype("<u4")
    if len(rows) == 0:
        rows = np.zeros(1, "<u4")
    drop_views(a)
    a.pop("bufferView", None)
    a.pop("byteOffset", None)
    a["count"] = len(delta) if count is None else count
    a["sparse"] = {"count": int(len(rows)), "indices": {"bufferView": add_view(rows.tobytes()), "componentType": 5125},
                   "values": {"bufferView": add_view(np.ascontiguousarray(delta[rows]).tobytes())}}
    a["min"] = [float(min(0.0, v)) for v in delta.min(0)]
    a["max"] = [float(max(0.0, v)) for v in delta.max(0)]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def gauss(v, c, w):
    return np.exp(-0.5 * ((v - c) / w) ** 2)


mesh = {m["name"]: m for m in g["meshes"]}
prim = lambda name: mesh[name]["primitives"][0]
names = lambda name: mesh[name].get("extras", {}).get("targetNames", [])
head = prim("Head")
P = dense(head["attributes"]["POSITION"])
S = dense(head["attributes"]["_FACS_SEMANTIC"])
UV = dense(head["attributes"]["TEXCOORD_0"])
I = raw_array(head["indices"]).reshape(-1, 3).astype(np.int64)
sx, sy, sz = S.T
ax = np.abs(sx)
front = smooth(-0.01, 0.005, sz)

# ---------------------------------------------------------------- 1. sculpt (lip full/down, point up/back, corner up, canthus)
import os

LIP_FULL, LIP_FULL_DOWN, LIP_POINT_UP, LIP_POINT_BACK, CORNER_UP, CANTHUS = [
    float(x) for x in os.environ.get("R82_SCULPT", "0,0,0,0,0,0.18").split(",")]
below = 1 - smooth(-0.0725, -0.0705, sy)
full = gauss(ax, 0.011, 0.0045) * gauss(sy, -0.0745, 0.004) * front * below
point = gauss(ax, 0, 0.005) * gauss(sy, -0.0785, 0.0035) * front * below
# Corners: the same lift for both lips across the seam (flat within 8 mm of it), nothing within 8 mm of the midline.
# r83: a wide field (rises over 4-22 mm from the midline, falls over 30-58 mm into the cheek, flat within 12 mm of the
# mouth line and gone by 40 mm), so neighbouring rest edges change by about 3 % at most, with no morph delta touched.
# Default off: at 0.3 and 0.6 mm, baked here or as a load-time correction, the jaw-open smiles regressed by the same
# amount each time (open smile 10 -> 14 short visible edges, 3 -> 10-11 inverted; closed-jaw poses unchanged). The same
# counts at every amplitude point at the jaw-open commissure construction, not at edge strain.
corner = smooth(0.004, 0.022, ax) * (1 - smooth(0.03, 0.058, ax)) * (1 - smooth(0.012, 0.04, np.abs(sy + 0.068))) * smooth(-0.03, 0.0, sz)
canthal = sy + 0.0008
taper = gauss(ax, 0.0395, 0.0035) * (1 - smooth(0.004, 0.007, np.abs(canthal))) * front
mouth = np.zeros_like(P)
mouth[:, 1] = -LIP_FULL_DOWN * full + LIP_POINT_UP * point + CORNER_UP * corner
mouth[:, 2] = LIP_FULL * full - LIP_POINT_BACK * point
eye = np.zeros_like(P)
eye[:, 1] = -CANTHUS * canthal * taper
mouth[np.abs(mouth) < 1e-7] = 0
eye[np.abs(eye) < 1e-7] = 0
set_float(head["attributes"]["POSITION"], P + mouth + eye)
report["sculpt"] = {"mouthMaxMm": float(np.linalg.norm(mouth, axis=1).max() * 1000), "eyeMaxMm": float(np.linalg.norm(eye, axis=1).max() * 1000),
                    "mouthVertices": int((np.linalg.norm(mouth, axis=1) > 1e-6).sum()), "eyeVertices": int((np.linalg.norm(eye, axis=1) > 1e-6).sum())}

# ---------------------------------------------------------------- 2. morph relaxation
left = smooth(-0.003, 0.003, sx)  # subject-left share (+X)


def relax(mesh_name, field_of_side, pattern, x_of_vertex):
    side_share = smooth(-0.003, 0.003, x_of_vertex)
    done = []
    for k, target in enumerate(prim(mesh_name).get("targets", [])):
        name = names(mesh_name)[k]
        if not name.startswith(pattern):
            continue
        share = {"B": np.ones_like(side_share), "L": side_share, "R": 1 - side_share}.get(name[-1])
        if share is None:
            continue
        set_sparse(target["POSITION"], dense(target["POSITION"]) - field_of_side * share[:, None])
        done.append(name)
    return done


RELAX = os.environ.get("R82_RELAX", "eye").split(",")
report["relaxed"] = {"Head": (relax("Head", mouth, "AU12_", sx) if "mouth" in RELAX else []) + (relax("Head", eye, "AU6_", sx) if "eye" in RELAX else [])}

# ---------------------------------------------------------------- 3. followers
moved = P + mouth + eye


def follow(name):
    p = prim(name)
    Q = dense(p["attributes"]["POSITION"])
    disp = np.zeros_like(Q)
    cand = np.flatnonzero(np.linalg.norm(eye, axis=1) > 0)  # only the canthus sculpt has followers
    for s in range(0, len(Q), 512):
        d = np.linalg.norm(Q[s:s + 512, None, :] - P[cand][None], axis=2)
        near = np.argsort(d, 1)[:, :4]
        dn = np.take_along_axis(d, near, 1)
        w = 1 / (dn + 1e-5) * (1 - smooth(0.002, 0.005, dn))
        tot = w.sum(1, keepdims=True)
        disp[s:s + 512] = np.where(tot > 0, (w[:, :, None] * eye[cand][near]).sum(1) / np.maximum(tot, 1e-12), 0)
    set_float(p["attributes"]["POSITION"], Q + disp)
    return Q, disp


follower_rest = {}
for name in ("GEO-Eyelashes-Rooted", "GEO-EyeOcclusion", "GEO-Eyebrows"):
    Q, disp = follow(name)
    follower_rest[name] = (Q, disp)
    report["relaxed"][name] = relax(name, disp, "AU6_", Q[:, 0]) if "eye" in RELAX else []
    report.setdefault("followers", {})[name] = {"moved": int((np.linalg.norm(disp, axis=1) > 1e-6).sum()), "maxMm": float(np.linalg.norm(disp, axis=1).max() * 1000)}

# ---------------------------------------------------------------- 4. denser, longer lashes
lash = prim("GEO-Eyelashes-Rooted")
LQ = dense(lash["attributes"]["POSITION"])
LN = dense(lash["attributes"]["NORMAL"])
LI = raw_array(lash["indices"]).reshape(-1).astype(np.int64)
STRAND = 15
count = len(LQ) // STRAND
tri_per = len(LI) // count
pattern = LI[:tri_per]
assert len(LQ) % STRAND == 0 and all(np.array_equal(LI[k * tri_per:(k + 1) * tri_per] - k * STRAND, pattern) for k in range(count)), "lash strands are not uniform"
LT = [dense(t["POSITION"]) for t in lash["targets"]]
strands = LQ.reshape(count, STRAND, 3)
roots = strands[:, :3].mean(1)
tips = strands[:, 12:].mean(1)
upper = tips[:, 1] > roots[:, 1]
UPPER_LENGTH, UPPER_CURL, UPPER_SWEEP = 1.45, 0.1, 0.5  # r83: longer, a slight upward curl, swept to the outer corner
order_new = []
for side in (1, -1):
    for is_upper in (True, False):
        ids = np.flatnonzero((np.sign(roots[:, 0]) == side) & (upper == is_upper))
        ids = ids[np.argsort(roots[ids, 0])]
        for a, b in zip(ids[:-1], ids[1:]):
            if np.linalg.norm(roots[a] - roots[b]) < 0.0015:
                order_new.append((a, b))


def lengthen(v, root, scale):
    return root[:, None, :] + (v - root[:, None, :]) * scale


scale = np.where(upper, UPPER_LENGTH, 1.0)[:, None, None]
base = lengthen(strands, roots, scale)
# Curl and sweep: along each upper lash (ring 0 at the root to ring 4 at the tip) the tube bends upward and toward the
# outer corner by a share of the lash's own length, growing with the square of the distance from the root.
length = np.linalg.norm(base[:, 12:].mean(1) - roots, axis=1)
along = (np.repeat(np.arange(5), 3) / 4.0) ** 2
bend = np.zeros_like(base)
bend[:, :, 1] = UPPER_CURL * length[:, None] * along[None, :]
bend[:, :, 0] = UPPER_SWEEP * np.sign(roots[:, 0])[:, None] * length[:, None] * along[None, :]
base = base + bend * upper[:, None, None]
pa = np.array([p[0] for p in order_new])
pb = np.array([p[1] for p in order_new])
# The new lash sits between its neighbours, 8 % shorter or longer in a fixed alternation.
alt = np.where(np.arange(len(pa)) % 2 == 0, 0.92, 1.08)[:, None, None]
mid = 0.5 * (base[pa] + base[pb])
mid_root = mid[:, :3].mean(1)
mid = lengthen(mid, mid_root, alt)
newQ = np.concatenate([base, mid]).reshape(-1, 3)
normals = LN.reshape(count, STRAND, 3)
mid_n = normals[pa] + normals[pb]
mid_n /= np.maximum(np.linalg.norm(mid_n, axis=2, keepdims=True), 1e-9)
newN = np.concatenate([normals, mid_n]).reshape(-1, 3)
set_float(lash["attributes"]["POSITION"], newQ)
set_float(lash["attributes"]["NORMAL"], newN)
A[lash["attributes"]["NORMAL"]].pop("min", None)
A[lash["attributes"]["NORMAL"]].pop("max", None)
total = count + len(pa)
newI = (pattern[None, :] + (np.arange(total) * STRAND)[:, None]).reshape(-1).astype("<u4")
ia = A[lash["indices"]]
drop_views(ia)
ia.update({"bufferView": add_view(newI.tobytes(), 34963), "componentType": 5125, "count": int(len(newI))})
ia.pop("byteOffset", None)
ia.pop("min", None)
ia.pop("max", None)
for t, d in zip(lash["targets"], LT):
    ds = d.reshape(count, STRAND, 3)
    set_sparse(t["POSITION"], np.concatenate([ds, 0.5 * (ds[pa] + ds[pb])]).reshape(-1, 3))
report["lashes"] = {"before": int(count), "after": int(total), "upperLength": UPPER_LENGTH}

# ---------------------------------------------------------------- image helpers (bpy)


def load_image(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    buf = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(buf)
    bpy.data.images.remove(img)
    return buf.reshape(h, w, 4)[::-1, :, :3].astype(np.float64)  # top-down, sRGB-encoded 0..1


def save_jpeg(arr, path, quality=96):
    h, w, _ = arr.shape
    img = bpy.data.images.new("out", w, h, alpha=False)
    buf = np.ones((h, w, 4), np.float32)
    buf[:, :, :3] = np.clip(arr[::-1], 0, 1)
    img.pixels.foreach_set(buf.reshape(-1))
    img.file_format = "JPEG"
    img.filepath_raw = path
    img.save(quality=quality)
    bpy.data.images.remove(img)


def bilinear(img, x, y):
    h, w, _ = img.shape
    x = np.clip(x, 0, w - 1.001)
    y = np.clip(y, 0, h - 1.001)
    x0 = np.floor(x).astype(int)
    y0 = np.floor(y).astype(int)
    fx = (x - x0)[..., None]
    fy = (y - y0)[..., None]
    return (img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx) * (1 - fy) + (img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx) * fy


def rasterize(size, tris, attrs):
    """Per-texel interpolation of per-vertex `attrs` [n, k] over `tris` in UV space; returns (values, covered)."""
    out = np.zeros((size, size, attrs.shape[1]))
    hit = np.zeros((size, size), bool)
    uvp = UV * size - 0.5
    for t in tris:
        a, b, c = uvp[t]
        x0, x1 = int(np.floor(min(a[0], b[0], c[0]))), int(np.ceil(max(a[0], b[0], c[0])))
        y0, y1 = int(np.floor(min(a[1], b[1], c[1]))), int(np.ceil(max(a[1], b[1], c[1])))
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, size - 1), min(y1, size - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-12:
            continue
        w0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / den
        w1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / den
        w2 = 1 - w0 - w1
        inside = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
        if not inside.any():
            continue
        val = w0[..., None] * attrs[t[0]] + w1[..., None] * attrs[t[1]] + w2[..., None] * attrs[t[2]]
        out[ys[inside], xs[inside]] = val[inside]
        hit[ys[inside], xs[inside]] = True
    return out, hit


# ---------------------------------------------------------------- 5. albedo
skin = g["materials"][[m["name"] for m in g["materials"]].index("MH_Skin")]
image = g["images"][g["textures"][skin["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]]
tmp_in = report_path + ".albedo-in.jpg"
open(tmp_in, "wb").write(chunks[image["bufferView"]])
albedo = load_image(tmp_in)
size = albedo.shape[0]
assert albedo.shape[1] == size

# 5a. Vermilion from the reference's front closed panel (sheet pixels). Outlines by |t|, t = x over the half width.
photo = load_image(ref_dir + "/01-mouth-details.png")
# The photo's shadow side (image right) shows its creases more faintly: their local contrast (finer than about 5 px)
# is raised there, up to 2.2 times, so the striations read across the whole mouth.
_blur = photo.copy()
for _ in range(3):
    _blur = (np.roll(_blur, 1, 0) + _blur + np.roll(_blur, -1, 0)) / 3
    _blur = (np.roll(_blur, 1, 1) + _blur + np.roll(_blur, -1, 1)) / 3
_k = 0.25 + 0.95 * smooth(330.0, 470.0, np.arange(photo.shape[1], dtype=float))
photo_lips = np.clip(photo + (photo - _blur) * _k[None, :, None], 0, 1)
CX, HALF, LINE = 389.0, 139.0, 221.0
TOP = np.array([[0, 182], [0.17, 178], [0.35, 184], [0.65, 197], [0.9, 214], [1, 221]], float)
BOTTOM = np.array([[0, 288], [0.3, 284], [0.43, 276], [0.7, 252], [0.9, 230], [1, 222]], float)
MOUTH_HALF = 0.024
t = np.clip(sx / MOUTH_HALF, -1.2, 1.2)
at = np.abs(t)
split = -0.065 + 0.001 * np.minimum(1, at) ** 2
top_s = -0.057 - 0.009 * np.minimum(1, at) ** 2
bottom_s = -0.079 + 0.011 * np.minimum(1, at) ** 3
part_name = names("Head").index("AU25_B")
part_y = dense(head["targets"][part_name]["POSITION"])[:, 1]
# Lip ownership: the parting morph labels the rims (lower lip moves down, upper up); the rest of each lip takes its
# label from labelled neighbours over the welded mesh (the rims overlap in height, so a height test mislabels them).
_, canon = np.unique(np.round(P * 1e6).astype(np.int64), axis=0, return_inverse=True)
canon = canon.reshape(-1)
zone = (np.abs(sx) < 0.03) & (sy > -0.09) & (sy < -0.05)
# Labels inside the mouth zone only: the parting morph also moves the nose tip by microns.
label = np.where(zone & (part_y < -1e-5), -1, np.where(zone & (part_y > 1e-5), 1, 0))
edges = np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]])
edges = edges[zone[edges].all(1)]
ce = canon[edges]
clabel = np.zeros(canon.max() + 1, np.int64)
np.maximum.at(clabel, canon, np.where(label > 0, 1, 0))
low = np.zeros_like(clabel)
np.maximum.at(low, canon, np.where(label < 0, 1, 0))
clabel = clabel - low
for _ in range(60):
    vote = np.zeros_like(clabel)
    np.add.at(vote, ce[:, 0], clabel[ce[:, 1]])
    np.add.at(vote, ce[:, 1], clabel[ce[:, 0]])
    grow = (clabel == 0) & (vote != 0)
    if not grow.any():
        break
    clabel[grow] = np.sign(vote[grow])
label = clabel[canon]
is_lower = np.where(label != 0, label < 0, sy < split)
# Each lip's own contact line (the lips overlap in height: the upper one hangs to about -69 mm at the centre while
# the lower one starts near -66): per 5 % of the half width, the lowest front vertex of the upper lip and the highest
# of the lower one, smoothed.
bins = np.minimum((at * 20).astype(int), 20)
seam_up = np.full(21, np.nan)
seam_low = np.full(21, np.nan)
front_lip = (sz > 0.012) & (at <= 1.05) & (sy > -0.085) & (sy < -0.05)
for k in range(21):
    q = front_lip & (bins == k)
    if (q & (label > 0)).any():
        seam_up[k] = sy[q & (label > 0)].min()
    if (q & (label < 0)).any():
        seam_low[k] = sy[q & (label < 0)].max()
for seam in (seam_up, seam_low):
    ok = ~np.isnan(seam)
    seam[:] = np.interp(np.arange(21), np.arange(21)[ok], seam[ok])
    seam[:] = np.convolve(np.pad(seam, 2, mode="edge"), np.ones(5) / 5, mode="valid")
line_up = np.interp(at * 20, np.arange(21), seam_up)
line_low = np.interp(at * 20, np.arange(21), seam_low)
v_up = np.maximum(0, (sy - line_up) / np.maximum(top_s - line_up, 0.0012))
v_low = np.maximum(0, (line_low - sy) / np.maximum(line_low - bottom_s, 0.0012))
v = np.where(is_lower, v_low, v_up)
photo_x = CX + HALF * t
photo_top = np.interp(at, TOP[:, 0], TOP[:, 1])
photo_bottom = np.interp(at, BOTTOM[:, 0], BOTTOM[:, 1])
photo_y = np.where(is_lower, LINE + v * (photo_bottom - LINE), LINE - v * (LINE - photo_top))
# Outer, forward-facing lip skin only: the mouth bag behind the rims has its own UV island, which overlaps the nose
# tip's texels (it is drawn without the map), so it must never be written.
NRM = dense(head["attributes"]["NORMAL"])
lip_mask = (1 - smooth(1.15, 1.6, v)) * (1 - smooth(0.86, 1.0, at)) * smooth(0.013, 0.021, sz) * smooth(0.0, 0.25, NRM[:, 2])
lip_mask *= smooth(-0.092, -0.086, sy) * (1 - smooth(-0.052, -0.047, sy))
lip_tris = I[(lip_mask[I] > 0).any(1)]
uv_span = np.ptp(UV[lip_tris], axis=1).max(1)
lip_tris = lip_tris[uv_span < 0.02]
vals, hit = rasterize(size, lip_tris, np.column_stack([photo_x, photo_y, lip_mask, is_lower.astype(float), v]))
ys, xs = np.nonzero(hit & (vals[:, :, 2] > 0.001))
sample = bilinear(photo_lips, vals[ys, xs, 0], vals[ys, xs, 1])
m = vals[ys, xs, 2]
strong = m > 0.6
# The photo's vermilion keeps the albedo's own mean tone (the lights and the lip shader are calibrated to it); its
# border, hue changes and creases come across whole.
gain = albedo[ys, xs][strong].mean(0) / np.maximum(sample[strong].mean(0), 1e-3)
# Calibrated on the registered render against the photo at the two lip sample points (encoded-value factors).
LIP_TONE_UPPER, LIP_TONE_LOWER = np.array([1.23, 1.22, 1.18]), np.array([0.914, 0.756, 0.769])  # the upper lip's further lift is in the shader (r83)
lower_share = vals[ys, xs, 3][:, None]
tone = LIP_TONE_UPPER * (1 - lower_share) + LIP_TONE_LOWER * lower_share
# On the vermilion only (v under 1), not on the border skin the projection also covers.
tone = 1 + (tone - 1) * (1 - smooth(0.8, 1.05, vals[ys, xs, 4]))[:, None]
albedo[ys, xs] = albedo[ys, xs] * (1 - m[:, None]) + np.clip(sample * gain * tone, 0, 1) * m[:, None]
report["lipSeamMm"] = {"upper": [round(float(x) * 1000, 2) for x in seam_up[::5]], "lower": [round(float(x) * 1000, 2) for x in seam_low[::5]]}
report["lipProjection"] = {"texels": int(len(ys)), "gain": [float(x) for x in gain], "triangles": int(len(lip_tris))}

# 5b. Image-left temple and jaw toward the photo's light balance (jaw 195 -> 208, temple 196 -> 205 in the registered render).
side_w = smooth(-0.03, -0.055, sx) * smooth(-0.075, -0.03, sz) * smooth(-0.135, -0.11, sy) * (1 - smooth(0.05, 0.075, sy))
side_w *= 1 - 0.5 * smooth(-0.02, 0.03, sy)  # half at the temple: the full lift overshot the photo there
side_tris = I[(side_w[I] > 0.005).any(1)]
vals, hit = rasterize(size, side_tris, side_w[:, None])
albedo = np.clip(albedo * (1 + 0.16 * (vals[:, :, :1] * hit[:, :, None])), 0, 1)
report["sideGain"] = {"triangles": int(len(side_tris)), "texels": int(hit.sum()), "max": 1.16}

# 5c. Skin micro-detail from the registered front photo (00-original-front.png, 4.35 px per mm): what the photo shows
# finer than about 1.5 mm (pores, fine lines, freckles) is multiplied onto the albedo's luminance over the whole front
# of the face. Portrait camera of the registered render: target (-1.77, -15.48, 0) mm, distance 743.16 mm, 1312 x 1199.
front_photo = load_image(ref_dir + "/00-original-front.png")
luma = front_photo @ np.array([0.2126, 0.7152, 0.0722])
low = luma.copy()
for _ in range(6):
    low = (np.roll(low, 1, 0) + low + np.roll(low, -1, 0)) / 3
    low = (np.roll(low, 1, 1) + low + np.roll(low, -1, 1)) / 3
detail = np.clip((luma + 0.02) / (low + 0.02), 0.75, 1.3)
FOCAL, CAM = 656.0 * 170.0 / 36.0, np.array([-0.00177337148, -0.01547813788, 0.74315798283])
depth = CAM[2] - moved[:, 2]
shot_x = 656.0 + (moved[:, 0] - CAM[0]) / depth * FOCAL
shot_y = 599.5 - (moved[:, 1] - CAM[1]) / depth * FOCAL
aperture = (np.abs(ax - 0.0284) < 0.017) & (np.abs(sy + 0.001) < 0.0075)
face_w = (smooth(0.3, 0.6, NRM[:, 2]) * (1 - smooth(0.06, 0.075, ax)) * smooth(-0.128, -0.118, sy) * (1 - smooth(0.05, 0.068, sy))
          * (1 - np.clip(lip_mask * 2, 0, 1)) * np.where(aperture, 0.0, 1.0))
face_tris = I[(face_w[I] > 0.01).any(1)]
face_tris = face_tris[np.ptp(UV[face_tris], axis=1).max(1) < 0.03]
vals, hit = rasterize(size, face_tris, np.column_stack([shot_x, shot_y, face_w]))
ys, xs = np.nonzero(hit & (vals[:, :, 2] > 0.01))
h, w = detail.shape
px, py = np.clip(vals[ys, xs, 0], 0, w - 1.001), np.clip(vals[ys, xs, 1], 0, h - 1.001)
x0, y0 = np.floor(px).astype(int), np.floor(py).astype(int)
fx, fy = px - x0, py - y0
dsample = (detail[y0, x0] * (1 - fx) + detail[y0, x0 + 1] * fx) * (1 - fy) + (detail[y0 + 1, x0] * (1 - fx) + detail[y0 + 1, x0 + 1] * fx) * fy
SKIN_DETAIL = 0.9
albedo[ys, xs] = np.clip(albedo[ys, xs] * (1 + vals[ys, xs, 2:3] * SKIN_DETAIL * (dsample[:, None] - 1)), 0, 1)
corner_l = np.argmin(np.abs(sx + 0.0235) + np.abs(sy + 0.068) - 0.2 * sz)
corner_r = np.argmin(np.abs(sx - 0.0235) + np.abs(sy + 0.068) - 0.2 * sz)
report["skinDetail"] = {"triangles": int(len(face_tris)), "texels": int(len(ys)), "strength": SKIN_DETAIL,
                        "mouthCornersPx": [[round(float(shot_x[i]), 1), round(float(shot_y[i]), 1)] for i in (corner_l, corner_r)]}

tmp_out = report_path + ".albedo-out.jpg"
save_jpeg(albedo, tmp_out)
new_bytes = open(tmp_out, "rb").read()
old_view = image["bufferView"]
image["bufferView"] = add_view(new_bytes)
chunks[old_view] = b"\0\0\0\0"
g["bufferViews"][old_view] = {"buffer": 0, "byteLength": 4}
image["mimeType"] = "image/jpeg"
report["albedo"] = {"bytes": len(new_bytes), "size": size}

# ---------------------------------------------------------------- 6. pore tile from the reference cheek
if pore_ts:
    patch = photo[250:378, 60:188].mean(2)  # 128 x 128 px of cheek in the front closed panel
    blur = patch.copy()
    for _ in range(12):  # separable box blur, about 6 px
        blur = (np.roll(blur, 1, 0) + blur + np.roll(blur, -1, 0)) / 3
        blur = (np.roll(blur, 1, 1) + blur + np.roll(blur, -1, 1)) / 3
    high = patch - blur
    # Tileable: cross-fade each edge with the opposite one over 16 px.
    ramp = smooth(0, 16, np.minimum(np.arange(128), 127 - np.arange(128)).astype(float))
    wx, wy = np.meshgrid(ramp, ramp)
    high = high * wx * wy + (1 - wx * wy) * 0.5 * (np.roll(high, 64, 0) + np.roll(high, 64, 1)) * (wx * wy < 1)
    high = (high - high.mean()) / max(high.std(), 1e-6)
    tile = np.clip(np.round(128 + 40 * high), 0, 255).astype(np.uint8)
    open(pore_ts, "w", encoding="utf-8", newline="\n").write(
        "/** Skin pore height tile, 128 x 128, 8-bit (128 = mean), cut from the cheek of the 2026-11-11 reference photo\n"
        " * (01-mouth-details.png, front closed panel; high-pass, made tileable). Generated by\n"
        " * scripts/facs/metahuman/reauthor-reference-detail.py; do not edit by hand. */\n"
        "export const SKIN_PORE_TILE_SIZE = 128;\n"
        "export const SKIN_PORE_TILE_BASE64 =\n  '" + base64.b64encode(tile.tobytes()).decode() + "';\n")
    report["poreTile"] = {"std": float(high.std()), "path": pore_ts}

# ---------------------------------------------------------------- write
offset = 0
out_bin = bytearray()
for bv, data in zip(g["bufferViews"], chunks):
    pad = (-len(out_bin)) % 4
    out_bin += b"\0" * pad
    bv["byteOffset"] = len(out_bin)
    bv["byteLength"] = len(data)
    out_bin += data
out_bin += b"\0" * ((-len(out_bin)) % 4)
g["buffers"][0]["byteLength"] = len(out_bin)
js = json.dumps(g, separators=(",", ":")).encode()
js += b" " * ((-len(js)) % 4)
with open(dst, "wb") as f:
    f.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + 8 + len(out_bin)))
    f.write(struct.pack("<I4s", len(js), b"JSON"))
    f.write(js)
    f.write(struct.pack("<I4s", len(out_bin), b"BIN\0"))
    f.write(out_bin)
report["bytes"] = 12 + 8 + len(js) + 8 + len(out_bin)
json.dump(report, open(report_path, "w"), indent=1)
print("REAUTHOR OK", json.dumps(report)[:600])
