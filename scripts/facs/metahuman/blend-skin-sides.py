"""Even out the skin colour outside the photo-projected front face (Blender background script).

  blender --background --factory-startup --python blend-skin-sides.py -- <head.glb> <basecolor.png> <out.jpg> <report.json>

The r66 skin is the reference photo projected onto the front of the face, with tone-matched MetaHuman skin on the
sides. Where the two meet (cheek-to-jaw side, jaw/neck, temples) the low-frequency colour jumps, which reads as
patches and a seam line in oblique views. This keeps the front ("trusted": front-facing face below the hairline)
unchanged, extends its low-frequency colour harmonically over the welded mesh, and multiplies the rest of the
texture by target/actual low-frequency colour. Pore/freckle detail is kept; nothing geometric changes.
Regions are chosen with _FACS_SEMANTIC (canonical CF01 rest coordinates, glTF frame: +Y up, +Z front).
"""
import bpy, json, struct, sys
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
GLB, TEX, OUT, REPORT = argv[:4]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


raw = open(GLB, "rb").read()
n = struct.unpack_from("<I", raw, 12)[0]
g = json.loads(raw[20:20 + n])
b0 = 20 + n + 8
pr = next(m for m in g["meshes"] if m["name"] == "Head")["primitives"][0]


def acc(i):
    a = g["accessors"][i]
    bv = g["bufferViews"][a["bufferView"]]
    dt = {5126: "<f4", 5125: "<u4", 5123: "<u2"}[a["componentType"]]
    k = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[a["type"]]
    return np.frombuffer(raw, dt, count=a["count"] * k, offset=b0 + bv.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, k).astype(np.float64)


P = acc(pr["attributes"]["POSITION"])
S = acc(pr["attributes"]["_FACS_SEMANTIC"])
UV = acc(pr["attributes"]["TEXCOORD_0"])
I = acc(pr["indices"]).reshape(-1, 3).astype(np.int64)

# Weld UV-split duplicates so colour fields are continuous across texture seams.
key = np.round(P * 1e6).astype(np.int64)
weld = np.unique(key, axis=0, return_inverse=True)[1].ravel()
W = weld.max() + 1
Iw = weld[I]
Pw = np.zeros((W, 3)); Sw = np.zeros((W, 3)); np.add.at(Pw, weld, P); np.add.at(Sw, weld, S)
cnt = np.bincount(weld, minlength=W)[:, None]
Pw /= cnt; Sw /= cnt
Nw = np.zeros((W, 3))
fn = np.cross(Pw[Iw[:, 1]] - Pw[Iw[:, 0]], Pw[Iw[:, 2]] - Pw[Iw[:, 0]])
for j in range(3):
    np.add.at(Nw, Iw[:, j], fn)
Nw /= np.linalg.norm(Nw, axis=1, keepdims=True) + 1e-20
edges = np.unique(np.sort(np.vstack([Iw[:, [0, 1]], Iw[:, [1, 2]], Iw[:, [2, 0]]]), axis=1), axis=0)
edges = edges[edges[:, 0] != edges[:, 1]]
deg = np.bincount(edges.ravel(), minlength=W).astype(np.float64)


def laplace_mean(F):
    out = np.zeros_like(F)
    np.add.at(out, edges[:, 0], F[edges[:, 1]]); np.add.at(out, edges[:, 1], F[edges[:, 0]])
    return out / np.maximum(deg, 1)[:, None]


# Texture (linear) and a per-vertex colour sampled from a lightly blurred copy.
img = bpy.data.images.load(TEX)
w, h = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[..., :3]
lin = np.where(px <= .04045, px / 12.92, ((px + .055) / 1.055) ** 2.4).astype(np.float32)


def box(a, r):
    for axis in (0, 1):
        c = np.cumsum(np.pad(a, [(r + 1, r) if k == axis else (0, 0) for k in range(a.ndim)], mode="edge"), axis=axis, dtype=np.float64)
        a = ((np.take(c, np.arange(2 * r + 1, c.shape[axis]), axis=axis) - np.take(c, np.arange(0, c.shape[axis] - 2 * r - 1), axis=axis)) / (2 * r + 1)).astype(np.float32)
    return a


blur = box(lin, 10)
# glTF v runs downward from the image top; Blender pixel rows run upward from the bottom.
uvp = np.column_stack((UV[:, 0] * w - .5, (1 - UV[:, 1]) * h - .5))
uv_px = np.clip(np.round(uvp), 0, [w - 1, h - 1]).astype(np.int64)
vcol = blur[uv_px[:, 1], uv_px[:, 0]].astype(np.float64)
Cw = np.zeros((W, 3)); np.add.at(Cw, weld, vcol); Cw /= cnt

# Regions (semantic). Trusted: forward-facing face inside the hairline/jaw oval, where the photo projection is
# reliable. Hair-covered scalp (painted dark) and the mouth/eye interiors are left untouched.
sx, sy, sz = Sw.T
ax = np.abs(sx)
oval = ((sx / .056) ** 2 + ((sy + .03) / .085) ** 2)
trusted = smooth(.35, .6, Nw[:, 2]) * (1 - smooth(.80, 1.0, oval)) * (sz > -.01)
luma = Cw @ np.array([.2126, .7152, .0722])
skin = smooth(.02, .05, luma)                       # dark painted scalp/hair and cavities stay as they are
interior = (sz < -.004) & (ax < .04) & (sy > -.10) & (sy < .03) & (Nw[:, 2] < .2)   # mouth/eye/nasal interiors

# Low-frequency fields over ~2-3 cm of mesh.
def lowpass(F, iters=40):
    for _ in range(iters):
        F = .5 * F + .5 * laplace_mean(F)
    return F


Lact = lowpass(Cw)
# Harmonic extension of the trusted low-frequency colour (trusted vertices act as boundary values).
Ltar = Lact.copy()
t = trusted[:, None]
for _ in range(1500):
    Ltar = t * Lact + (1 - t) * laplace_mean(Ltar)
# Two corrections outside the trusted front, both per vertex, rasterized per texel:
# - coarse: multiply by target/actual low-frequency colour (kept on the ears, whose variation is real shading);
# - flat (sides, jaw, neck): replace the colour with the smooth target times the texture's own sub-millimetre
#   luminance detail. r66's projection boundary left hard-edged patches at texel scale that no mesh-scale ratio
#   removes; this keeps pores and drops the patches and their edges.
ear = smooth(.068, .076, ax) * smooth(-.05, -.04, sy) * (1 - smooth(.03, .04, sy)) * (1 - smooth(-.035, -.025, sz))
gain = np.clip(Ltar / np.maximum(Lact, 1e-4), .55, 1.8)
apply = (1 - trusted) * skin * (~interior)
gain = lowpass(1 + (gain - 1) * apply[:, None], 10)          # no hard edge where the correction starts
flat = lowpass((apply * (1 - ear))[:, None], 10)[:, 0]
# Scalp zone (above the hairline, temples, sideburns; never the ears or the projected face) for the hair edge pass.
scalp = lowpass(((1 - trusted) * (1 - ear) * np.maximum(smooth(.030, .045, sy), smooth(.050, .060, ax) * smooth(-.040, -.030, sy)))[:, None], 6)[:, 0]

Gv, Fv, Tv, Zv = gain[weld], flat[weld], Ltar[weld], scalp[weld]
Gt = np.ones((h, w, 3), np.float32); Tt = np.zeros((h, w, 3), np.float32)
Ft = np.zeros((h, w), np.float32); Zt = np.zeros((h, w), np.float32); cov = np.zeros((h, w), np.float32)
for f in range(len(I)):
    ids = I[f]
    q = uvp[ids]
    lo = np.maximum(np.floor(q.min(0)).astype(int), 0); hi = np.minimum(np.ceil(q.max(0)).astype(int), [w - 1, h - 1])
    if np.any(hi < lo):
        continue
    M = np.column_stack((q[1] - q[0], q[2] - q[0])); det = np.linalg.det(M)
    if abs(det) < 1e-12:
        continue
    yy, xx = np.mgrid[lo[1]:hi[1] + 1, lo[0]:hi[0] + 1]
    pts = np.column_stack((xx.ravel(), yy.ravel()))
    bc = (pts - q[0]) @ np.linalg.inv(M).T
    bc = np.column_stack((1 - bc.sum(1), bc))
    ok = (bc >= -.02).all(1)
    pts, bc = pts[ok], bc[ok]
    r, c = pts[:, 1], pts[:, 0]
    cov[r, c] = 1
    Gt[r, c] = bc @ Gv[ids]; Ft[r, c] = bc @ Fv[ids]; Tt[r, c] = bc @ Tv[ids]; Zt[r, c] = bc @ Zv[ids]
# Luminance detail relative to a 20-texel (~2 mm) neighbourhood, blurred only inside UV islands: pores and fine
# mottling stay as dense on the sides as on the front (a 0.6 mm window left the sides plastic-smooth).
L = lin @ np.array([.2126, .7152, .0722], np.float32)
detail = L / np.maximum(box(L * cov, 20) / np.maximum(box(cov, 20), 1e-4), 1e-4)
detail = np.clip(detail, .55, 1.6)[..., None]
Ftc = (Ft * cov)[..., None]
out = lin * Gt * (1 - Ftc) + Tt * detail * Ftc
# Hair edge: the painted scalp ended in a hard cut-out (sideburns, temples) with bright skin in the gaps. Feather it
# with noise into hair-like strands and darken the scalp skin within ~4 mm of the painted hair, inside the scalp zone.
rng = np.random.default_rng(11)
hair = (L < .03).astype(np.float32) * cov
near = box(hair, 14) / np.maximum(box(cov, 14), 1e-4)
wide = box(hair, 40) / np.maximum(box(cov, 40), 1e-4)
grain = box(rng.random((h, w)).astype(np.float32), 2); grain = (grain - grain.mean()) / (grain.std() + 1e-6)
strand = box(rng.random((h, w)).astype(np.float32), 1); strand = (strand - strand.mean()) / (strand.std() + 1e-6)
edge = np.clip((near - .5) * 3 + .5 + .25 * grain, 0, 1)
shade = .55 * np.clip(2 * wide, 0, 1)
cover = (np.maximum(edge, shade) * Zt * cov)[..., None]
hair_rgb = np.median(lin[hair > .5], axis=0) if (hair > .5).any() else np.array([.01, .008, .007], np.float32)
out = out * (1 - cover) + (hair_rgb * np.clip(.8 + .25 * strand, .4, 1.6)[..., None]) * cover
touched = np.nonzero((np.abs(Gv[I] - 1).max(axis=(1, 2)) > 2e-3) | (Fv[I].max(1) > 2e-3))[0]
srgb = np.where(out <= .0031308, out * 12.92, 1.055 * np.maximum(out, 0) ** (1 / 2.4) - .055)
res = bpy.data.images.new("face_basecolor_blended", w, h, alpha=False)
res.pixels.foreach_set(np.concatenate((np.clip(srgb, 0, 1), np.ones((h, w, 1), np.float32)), axis=2).ravel())
sc = bpy.context.scene
sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 92; sc.render.image_settings.color_mode = "RGB"
res.save_render(OUT, scene=sc)
report = {"welded_vertices": int(W), "ear_vertices": int((ear > .5).sum()), "trusted_vertices": int((trusted > .5).sum()), "corrected_vertices": int((apply > .5).sum()),
          "gain_percentiles": np.percentile(gain[apply > .5], [5, 50, 95], axis=0).round(3).tolist() if (apply > .5).any() else None,
          "touched_triangles": int(len(touched)), "hair_edge_texels": int((cover[..., 0] > .05).sum()), "flat_vertices": int((flat > .5).sum()), "texture": [w, h]}
json.dump(report, open(REPORT, "w"), indent=1)
print("RESULT", json.dumps(report))
