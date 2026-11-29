"""Aesthetic rest-shape refinement of a prepared FACS head GLB (rest positions only; morphs are relative and kept).

Usage: python -I beauty-refine-glb.py <in.glb> <out.glb> <report.json>

Regions use _FACS_SEMANTIC (canonical rest, glTF frame: metres, +Y up, +Z front, eye midpoint origin). Mirror
pairs come from the UV layout (MetaHuman UVs mirror exactly about u=0.5), not from nearest positions.
- Mouth: lips, corners and inner mouth are symmetrized (average with the mirrored twin), feathered.
- Image-left eye (-X): corners and lids take the mirrored image-right shape, and its eyeball pivot is mirrored
  from the right one (it sat 0.95 mm deeper; mirrored lids around it folded).
- Nostrils/alae, cheekbones, mandible border and chin: weighted Taubin fairing (lambda/mu, no shrinkage),
  welded across UV seams, with the eyes, lips and ears held fixed and the deep nostril interior excluded.
- Followers (teeth, lashes, eye shell, brows) take the head's displacement (4 nearest head vertices).
Reports displacement, residual mouth asymmetry and triangle orientation changes.
"""
import json, struct, sys
import numpy as np

src, dst, report_path = sys.argv[1:4]
raw = bytearray(open(src, "rb").read())
n = struct.unpack_from("<I", raw, 12)[0]
g = json.loads(bytes(raw[20:20 + n]))
b0 = 20 + n + 8


def view(i, k):
    a = g["accessors"][i]
    bv = g["bufferViews"][a["bufferView"]]
    assert a["componentType"] == 5126 and "sparse" not in a and bv.get("byteStride", 4 * k) == 4 * k
    off = b0 + bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    return np.frombuffer(raw, "<f4", count=a["count"] * k, offset=off).reshape(-1, k), a


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def band(x, lo, hi, f):
    return smooth(lo - f, lo, x) * (1 - smooth(hi, hi + f, x))


mesh = {m["name"]: m["primitives"][0] for m in g["meshes"]}
head = mesh["Head"]
Pv, Pacc = view(head["attributes"]["POSITION"], 3)
P0 = Pv.astype(np.float64)
S = view(head["attributes"]["_FACS_SEMANTIC"], 3)[0].astype(np.float64)
UV = view(head["attributes"]["TEXCOORD_0"], 2)[0].astype(np.float64)
ia = g["accessors"][head["indices"]]; ibv = g["bufferViews"][ia["bufferView"]]
I = np.frombuffer(raw, {5125: "<u4", 5123: "<u2"}[ia["componentType"]], count=ia["count"],
                  offset=b0 + ibv.get("byteOffset", 0) + ia.get("byteOffset", 0)).reshape(-1, 3).astype(np.int64)

# Mirror twins from UVs. Lid layers overlap in UV, so among the 8 UV-nearest candidates take the one whose
# canonical position best matches the mirrored canonical position.
flip = np.array([-1.0, 1, 1])
M = np.column_stack((1 - UV[:, 0], UV[:, 1]))
twin = np.empty(len(UV), np.int64)
for k in range(0, len(UV), 1024):
    d2 = ((M[k:k + 1024, None, :] - UV[None]) ** 2).sum(-1)
    cand = np.argpartition(d2, 8, axis=1)[:, :8]
    sem = ((S[cand] - (S[k:k + 1024] * flip)[:, None, :]) ** 2).sum(-1) + 1e4 * np.take_along_axis(d2, cand, 1)
    twin[k:k + 1024] = cand[np.arange(len(cand)), sem.argmin(1)]
sx, sy, sz = S.T
ax = np.abs(sx)
P = P0.copy()

# 1. Mouth symmetry.
w_mouth = band(ax, -1, .030, .010) * band(sy, -.088, -.046, .008) * smooth(-.075, -.065, sz)
P += w_mouth[:, None] * (0.5 * (P + P[twin] * flip) - P)

# 2. Image-left (-X) eye corners/lids mirrored from the image-right eye, relative to each eyeball.
pivots = {nd["name"]: nd for nd in g["nodes"] if nd.get("name", "").startswith("FACS_EyePivot_")}
mirrored = (np.array(pivots["FACS_EyePivot_L"]["translation"]) * flip).tolist()
eye_pivot_move = float(np.linalg.norm(np.array(pivots["FACS_EyePivot_R"]["translation"]) - mirrored) * 1000)
pivots["FACS_EyePivot_R"]["translation"] = mirrored
w_eye = (sx < 0) * band(ax, .004, .056, .008) * band(sy, -.018, .018, .008) * smooth(-.035, -.025, sz)
P += w_eye[:, None] * (P[twin] * flip - P)

# 3. Fairing on the welded surface.
weld = np.unique(np.round(P0 * 1e6).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
W = weld.max() + 1
cnt = np.bincount(weld, minlength=W)[:, None].astype(np.float64)
E = np.unique(np.sort(np.vstack([weld[I][:, [0, 1]], weld[I][:, [1, 2]], weld[I][:, [2, 0]]]), axis=1), axis=0)
E = E[E[:, 0] != E[:, 1]]
deg = np.bincount(E.ravel(), minlength=W).astype(np.float64)[:, None]


def to_w(F):
    out = np.zeros((W,) + F.shape[1:]); np.add.at(out, weld, F); return out / cnt.reshape((-1,) + (1,) * (F.ndim - 1))


def neighbour_mean(F):
    out = np.zeros_like(F); np.add.at(out, E[:, 0], F[E[:, 1]]); np.add.at(out, E[:, 1], F[E[:, 0]])
    return out / np.maximum(deg, 1)


fixed = np.maximum.reduce([
    band(ax, .006, .052, .004) * band(sy, -.016, .016, .004),                     # eyes and lids
    band(ax, -1, .026, .004) * band(sy, -.082, -.052, .004) * (sz > .0),         # lips
    smooth(.066, .072, ax),                                                        # ears
    band(ax, -1, .030, .005) * band(sy, -.098, -.045, .004) * (1 - smooth(.008, .014, sz)),  # oral interior
])
# Alar rims and the nostril opening only; the deep nostril interior (behind z=8 mm) collapsed when faired.
nose = .4 * band(ax, -1, .024, .008) * band(sy, -.058, -.026, .006) * smooth(.006, .012, sz)
cheek = band(ax, .030, .070, .010) * band(sy, -.050, .004, .010) * smooth(-.045, -.035, sz)
# Up to just below the lower lip: the mentolabial fold is where the mouth symmetry feather meets the chin.
jaw = band(sy, -.142, -.080, .008) * band(ax, -1, .074, .008) * smooth(-.075, -.065, sz)
strength = np.clip(np.maximum.reduce([nose, cheek, jaw]) * (1 - fixed), 0, 1)
Pw, sw = to_w(P), to_w(strength[:, None])
for _ in range(30):
    for lam in (.5, -.53):
        Pw += lam * sw * (neighbour_mean(Pw) - Pw)
# Mandible border and chin get a wider smoothing radius (more passes): round, soft-tissue edges from below.
sj = to_w((jaw * (1 - fixed))[:, None])
for _ in range(60):
    for lam in (.5, -.53):
        Pw += lam * sj * (neighbour_mean(Pw) - Pw)
fair = Pw[weld] - P
# A light pass over the displacement field keeps neighbouring moves even (no ripples at weight gradients).
Fw = to_w(fair)
for _ in range(3):
    Fw = .5 * Fw + .5 * neighbour_mean(Fw)
fair = Fw[weld] * (1 - fixed)[:, None]
P += fair

# Orientation guard: wherever a triangle would turn over, halve the move of its vertices (and their one-ring),
# repeated until no triangle is reversed. Thin lid-margin layers fold when copied whole.
def normals(Q):
    return np.cross(Q[I[:, 1]] - Q[I[:, 0]], Q[I[:, 2]] - Q[I[:, 0]])
backtracked = 0
for _ in range(40):
    rev = np.nonzero((normals(P0) * normals(P)).sum(1) < 0)[0]
    if not len(rev):
        break
    ring = np.unique(weld[I[rev]].ravel())
    ring = np.unique(np.concatenate([ring, E[np.isin(E[:, 0], ring), 1], E[np.isin(E[:, 1], ring), 0]]))
    sel = np.isin(weld, ring)
    P[sel] = P0[sel] + .5 * (P[sel] - P0[sel])
    backtracked += int(sel.sum())

# Followers move with the skin.
disp = P - P0
follow = {}
for name in ("GEO-Teeth", "GEO-Eyelashes-Rooted", "GEO-Eyelashes", "GEO-EyeOcclusion", "GEO-Eyebrows"):
    if name not in mesh:
        continue
    Fv, Facc = view(mesh[name]["attributes"]["POSITION"], 3)
    F = Fv.astype(np.float64)
    out = np.empty_like(F)
    for k in range(0, len(F), 512):
        d2 = ((F[k:k + 512, None, :] - P0[None]) ** 2).sum(-1)
        nn = np.argpartition(d2, 4, axis=1)[:, :4]
        d = np.sqrt(np.take_along_axis(d2, nn, 1))
        w = 1 / (d + 1e-4); w /= w.sum(1, keepdims=True)
        reach = 1 - smooth(.004, .010, d.min(1))
        out[k:k + 512] = F[k:k + 512] + (disp[nn] * w[..., None]).sum(1) * reach[:, None]
    Fv[:] = out.astype(np.float32)
    Facc["min"], Facc["max"] = out.min(0).tolist(), out.max(0).tolist()
    follow[name] = float(np.linalg.norm(out - F, axis=1).max() * 1000)

# Report and write.
def normals(Q):
    return np.cross(Q[I[:, 1]] - Q[I[:, 0]], Q[I[:, 2]] - Q[I[:, 0]])
flipped = int(((normals(P0) * normals(P)).sum(1) < 0).sum())
rev = np.nonzero((normals(P0) * normals(P)).sum(1) < 0)[0]
def agreement(Q, tris):
    # Sign of each triangle's normal against the area-weighted normal of the faces around its vertices.
    fn = normals(Q); vn = np.zeros_like(Q)
    for j in range(3):
        np.add.at(vn, I[:, j], fn)
    return [float(np.sign(fn[t] @ vn[I[t]].sum(0))) for t in tris]
fold_check = {"before": agreement(P0, rev), "after": agreement(P, rev)}
big = np.argsort(-np.linalg.norm(fair, axis=1))[:5]
diag = {"reversed_semantic_mm": (S[I[rev]].mean(1) * 1000).round(1).tolist()[:12],
        "largest_fair_semantic_mm": (S[big] * 1000).round(1).tolist(),
        "largest_fair_mm": (np.linalg.norm(fair[big], axis=1) * 1000).round(2).tolist(), "fold_check": fold_check}
mouth = (ax < .028) & (np.abs(sy + .066) < .008) & (sz > .005) & (sx > 0)
asym = lambda Q: np.abs((Q - Q[twin] * flip)[mouth][:, 1:]).max() * 1000
report = {"max_move_mm": {k: float(np.linalg.norm(v, axis=1).max() * 1000) for k, v in
                          {"mouth+eye": P - fair - P0, "fairing": fair}.items()},
          "mouth_yz_asymmetry_mm": {"before": float(asym(P0)), "after": float(asym(P))},
          "mouth_width_mm": float((S[mouth][:, 0].max() * 2) * 1000),
          "triangles_reversed": flipped, "followers_max_move_mm": follow,
          "fair_vertices": int((strength > .05).sum()), "backtracked_vertex_steps": backtracked, "eye_pivot_move_mm": eye_pivot_move, "eye_vertices": int((w_eye > .05).sum()), "diagnostics": diag}
Pv[:] = P.astype(np.float32)
Pacc["min"], Pacc["max"] = P.min(0).tolist(), P.max(0).tolist()
js = json.dumps(g, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4)
binc = bytes(raw[b0:])
out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binc)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(binc), 0x004E4942) + binc
open(dst, "wb").write(out)
json.dump(report, open(report_path, "w"), indent=1)
print(json.dumps(report))
assert flipped == 0, "fairing reversed triangles"
