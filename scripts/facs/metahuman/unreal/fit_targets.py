"""Build target head vertices that move MetaHuman feature curves onto the reference photo's tracked curves.

Run with a numpy-capable Python (Blender's):  python fit_targets.py <in_tag> <out_tag> [--gain 1.0]
Reads   data/head_<in_tag>.f32 (DNA-order head_lod0 vertices), data/reference_tracking.json
Writes  data/target_<out_tag>.f32 and data/fit_<out_tag>.json (per-curve residuals before the step).

Method: weak-perspective camera fitted to all curve correspondences; per-curve arc-length correspondence;
image-plane residuals back-projected into 3D (depth unchanged) and spread to neighbouring vertices with a
normalised Gaussian kernel. FitStateToTargetVertices then projects the target into MetaHuman's identity space.
"""
import json, os, sys, argparse
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
LANDMARKS = r"D:\a\UE_5.8\Engine\Plugins\MetaHuman\MetaHumanCharacter\Content\Face\IdentityTemplate\face_landmarks.json"
CURVES_CONFIG = r"D:\a\UE_5.8\Engine\Plugins\MetaHuman\MetaHumanAnimator\Content\MeshFitting\Template\curves_config.json"
# Curves the photo constrains reliably in a frontal view. Ears/hairline/silhouette are excluded.
SKIP_PREFIXES = ("crv_ear", "ear_", "crv_iris", "pt_tooth", "crv_mentolabial", "crv_nasolabial", "pt_frankfurt")

ap = argparse.ArgumentParser()
ap.add_argument("in_tag"); ap.add_argument("out_tag")
ap.add_argument("--gain", type=float, default=1.0)
ap.add_argument("--sigma", type=float, default=0.9, help="spread radius of feature curves (cm)")
ap.add_argument("--outline-sigma", type=float, default=2.2, help="spread radius of face outline constraints (cm)")
args = ap.parse_args()

V = np.fromfile(os.path.join(DATA, f"head_{args.in_tag}.f32"), dtype="<f4").reshape(-1, 3).astype(np.float64)
V = V[:24049]  # head_lod0 in DNA order; the export appends eyes/teeth/etc. after it
tracked = {k: np.asarray(v, dtype=np.float64) for k, v in json.load(open(os.path.join(DATA, "reference_tracking.json"))).items()}
# Manual curves (lower confidence) only fill curves the tracker does not provide.
weights = {k: 1.0 for k in tracked}
manual_path = os.path.join(DATA, "manual_curves.json")
if os.path.exists(manual_path):
    for k, v in json.load(open(manual_path, encoding="utf-8-sig"))["curves"].items():
        if k not in tracked:
            tracked[k] = np.asarray(v["points"], dtype=np.float64)
            weights[k] = float(v.get("weight", 0.5))
# Calibrated offsets (photo px): MetaHuman's lid-margin / vermilion vertices are not exactly the visible edge that
# the tracker follows, so the in-app render showed larger eye openings and a fuller upper lip than the photo.
# profile "arch": peak mid-curve (eyelids); "mid": peak at the face midline, zero at the mouth corner (lip halves).
MIDLINE_X = 671.0
if os.path.exists(manual_path):
    for k, off in json.load(open(manual_path, encoding="utf-8-sig")).get("target_offsets", {}).items():
        if k not in tracked:
            continue
        p = tracked[k]
        if off.get("profile") == "mid":
            d = np.abs(p[:, 0] - MIDLINE_X); w = np.cos(np.pi / 2 * d / max(d.max(), 1e-6))
        else:
            s = np.linspace(0, 1, len(p)); w = np.sin(np.pi * s)
        tracked[k] = p + np.stack([np.zeros(len(p)), off["dy"] * w], 1)
# The tracker and the Animator template share curve definitions; Creator's file fills the rest.
defs = json.load(open(LANDMARKS))
defs.update(json.load(open(CURVES_CONFIG))["data"])


def chain(name):
    d = defs.get(name)
    if not d:
        return None
    ids = d.get("vIDs") or ([d["vID"]] if "vID" in d else None)
    return np.asarray(ids, dtype=np.int64) if ids else None


def resample(poly, n):
    if len(poly) == 1:
        return np.repeat(poly, n, axis=0)
    seg = np.linalg.norm(np.diff(poly, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    if s[-1] <= 0:
        return np.repeat(poly[:1], n, axis=0)
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, poly[:, k]) for k in range(poly.shape[1])], axis=1)


pairs = []
for name, pts2d in tracked.items():
    if name.startswith(SKIP_PREFIXES) or len(pts2d) == 0:
        continue
    ids = chain(name)
    if ids is None or ids.max() >= len(V):
        continue
    pairs.append((name, ids, pts2d))
if not pairs:
    sys.exit("no tracked curve matches a mesh curve definition")


def correspond(ids, pts2d, P, t):
    """Target 2D position for each mesh vertex on the curve, by normalised arc length."""
    proj = V[ids] @ P.T + t
    if len(ids) == 1:
        return np.asarray([pts2d.mean(axis=0)])
    cand = resample(pts2d, len(ids))
    flip = cand[::-1]
    if np.linalg.norm(proj - flip, axis=1).sum() < np.linalg.norm(proj - cand, axis=1).sum():
        cand = flip
    # arc-length parameter of each mesh vertex along its own projected chain
    seg = np.linalg.norm(np.diff(proj, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    s = s / s[-1] if s[-1] > 0 else np.linspace(0, 1, len(ids))
    dense = resample(cand, 400)
    return dense[np.clip(np.round(s * 399).astype(int), 0, 399)]


# Initial camera from per-curve centroids (order-free), then refine with full correspondences.
X = np.stack([V[ids].mean(axis=0) for _, ids, _ in pairs])
Y = np.stack([p.mean(axis=0) for _, _, p in pairs])
P, t = None, None
for it in range(4):
    if it > 0:
        X = np.concatenate([V[ids] for _, ids, _ in pairs])
        Y = np.concatenate([correspond(ids, p, P, t) for _, ids, p in pairs])
    Xh = np.hstack([X, np.ones((len(X), 1))])
    A, *_ = np.linalg.lstsq(Xh, Y, rcond=None)  # 4x2 affine
    M = A[:3].T                                  # 2x3
    # weak perspective: orthonormalise rows, common scale
    U, S, Vt = np.linalg.svd(M, full_matrices=False)
    s = S.mean()
    P = s * (U @ Vt)
    t = (Y - X @ P.T).mean(axis=0)

# Residuals and 3D displacements of the control vertices.
Pinv = np.linalg.pinv(P)  # 3x2, in-plane back-projection
ctrl_ids, ctrl_d, report = [], [], {}
for name, ids, p in pairs:
    target2d = correspond(ids, p, P, t)
    r = target2d - (V[ids] @ P.T + t)
    report[name] = {"n": int(len(ids)), "mean_px": float(np.linalg.norm(r, axis=1).mean()),
                    "max_px": float(np.linalg.norm(r, axis=1).max())}
    ctrl_ids.append(ids)
    ctrl_d.append(weights[name] * (r @ Pinv.T))

# Silhouette / extreme-point constraints from manual outlines: the outermost projected vertex of a
# region in an image row (or column) is pulled to the photo outline along that axis only.
def ids_of(name):
    c = chain(name)
    return c if c is not None else np.zeros(0, dtype=np.int64)


def near(ids, radius):
    if len(ids) == 0:
        return np.zeros(len(V), dtype=bool)
    d2 = np.full(len(V), np.inf)
    for k0 in range(0, len(ids), 64):
        d2 = np.minimum(d2, ((V[:, None, :] - V[ids[k0:k0 + 64]][None, :, :]) ** 2).sum(-1).min(1))
    return d2 < radius ** 2


ear_ids = np.unique(np.concatenate([ids_of(n) for n in defs if "ear" in n]))
nostrils = np.concatenate([ids_of("crv_nostril_l"), ids_of("crv_nostril_r")])
lobes = np.concatenate([ids_of("pt_ear_lobule_connection_l"), ids_of("pt_ear_lobule_connection_r")])
FWD = 1  # +Y is forward on the MetaHuman head
mouth = np.concatenate([ids_of("pt_mouth_corner_l"), ids_of("pt_mouth_corner_r")])
lower_lip = ids_of("pt_lip_lower_outer_m")
regions = {
    # Face front between the nose base and ~5 cm below the mouth, excluding ears and anything behind
    # the ear lobes (neck sides); the throat is excluded by the height limit.
    "jaw": (V[:, 2] < V[nostrils, 2].mean() + 0.5) & (V[:, 2] > V[mouth, 2].mean() - 5.0)
           & (V[:, FWD] > V[lobes, FWD].mean() + 0.5) & ~near(ear_ids, 2.5),
    "chin": (V[:, 2] > V[mouth, 2].mean() - 5.5) & (V[:, 2] < V[mouth, 2].mean() - 1.0)
            & (V[:, FWD] > V[lower_lip, FWD].mean() - 2.5),
    "nose": near(nostrils, 1.6) & (V[:, FWD] > V[nostrils, FWD].mean() - 1.0),
}
out_ids, out_d = [], []
manual_outlines = json.load(open(manual_path, encoding="utf-8-sig")).get("outlines", {}) if os.path.exists(manual_path) else {}
proj_all = V @ P.T + t
for name, o in manual_outlines.items():
    mask = regions[o["region"]]
    w = float(o.get("weight", 0.5))
    errs = []
    for x_t, y_t in o["points"]:
        if o["side"] == "max_y":
            band = mask & (np.abs(proj_all[:, 0] - x_t) < 12)
        else:
            band = mask & (np.abs(proj_all[:, 1] - y_t) < 12)
        cand = np.nonzero(band)[0]
        if len(cand) == 0:
            continue
        if o["side"] == "min_x":
            v = cand[np.argmin(proj_all[cand, 0])]; r = np.array([x_t - proj_all[v, 0], 0.0])
        elif o["side"] == "max_x":
            v = cand[np.argmax(proj_all[cand, 0])]; r = np.array([x_t - proj_all[v, 0], 0.0])
        else:
            v = cand[np.argmax(proj_all[cand, 1])]; r = np.array([0.0, y_t - proj_all[v, 1]])
        errs.append(abs(r).max())
        out_ids.append(np.array([v]))
        out_d.append(w * (r @ Pinv.T)[None, :])
    if errs:
        report[name] = {"n": len(errs), "mean_px": float(np.mean(errs)), "max_px": float(np.max(errs))}


def spread(ids_list, d_list, sigma):
    """Normalised Gaussian interpolation of control displacements; returns (field, falloff in [0,1])."""
    if not ids_list:
        return np.zeros_like(V), np.zeros(len(V)), np.zeros(0, dtype=np.int64), np.zeros((0, 3))
    ids_all = np.concatenate(ids_list)
    d_all = np.concatenate(d_list)
    uniq, inv = np.unique(ids_all, return_inverse=True)   # shared vertices take the mean
    D = np.zeros((len(uniq), 3)); np.add.at(D, inv, d_all)
    D /= np.bincount(inv)[:, None]
    C = V[uniq]
    field = np.zeros_like(V); wsum = np.zeros(len(V))
    for k0 in range(0, len(C), 256):
        d2 = ((V[:, None, :] - C[None, k0:k0 + 256, :]) ** 2).sum(-1)
        w = np.exp(-d2 / (2 * sigma ** 2))
        field += w @ D[k0:k0 + 256]
        wsum += w.sum(1)
    falloff = 1 - np.exp(-wsum)
    return field / np.maximum(wsum, 1e-9)[:, None] * falloff[:, None], falloff, uniq, D


curve_field, pin, cu, cd = spread(ctrl_ids, ctrl_d, args.sigma)
outline_field, _, ou, od = spread(out_ids, out_d, args.outline_sigma)
# Feature curves pin their neighbourhood; the broad outline field shapes the rest of the face.
disp = curve_field + outline_field * (1 - pin)[:, None]
disp[cu] = cd                           # curve controls hit their targets exactly
T = V + args.gain * disp
T.astype("<f4").tofile(os.path.join(DATA, f"target_{args.out_tag}.f32"))

all_r = np.array([v["mean_px"] for v in report.values()])
summary = {"in": args.in_tag, "out": args.out_tag, "curves": len(pairs), "scale_px_per_unit": float(s),
           "mean_curve_error_px": float(all_r.mean()), "per_curve": report,
           "max_displacement_units": float(np.linalg.norm(disp, axis=1).max())}
json.dump(summary, open(os.path.join(DATA, f"fit_{args.out_tag}.json"), "w"), indent=1)
print(json.dumps({k: summary[k] for k in ("curves", "scale_px_per_unit", "mean_curve_error_px", "max_displacement_units")}))
for name, r in sorted(report.items(), key=lambda kv: -kv[1]["mean_px"])[:8]:
    print(f"  {name:34s} mean {r['mean_px']:6.1f}px  max {r['max_px']:6.1f}px")

