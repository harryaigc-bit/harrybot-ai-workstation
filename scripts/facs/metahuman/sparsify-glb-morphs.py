"""Rewrite every morph-target accessor of a GLB as a sparse accessor (no base bufferView).

Usage: python -I sparsify-glb-morphs.py <in.glb> <out.glb> [--pos-eps 2e-5] [--nrm-eps 1e-3]

Displacements below pos-eps metres (normals below nrm-eps) are treated as zero. Every other buffer view is copied
unchanged. POSITION targets get the min/max the glTF spec requires. Prints the largest error introduced.
"""
import argparse, json, struct, math
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("dst")
ap.add_argument("--pos-eps", type=float, default=2e-5)
ap.add_argument("--nrm-eps", type=float, default=1e-3)
ap.add_argument("--alpha", default="", help="material alpha modes, e.g. MH_Hair=MASK:0.35,MH_Eyebrows=BLEND")
ap.add_argument("--ior", default="", help="explicit portable IOR overrides omitted by Blender, e.g. MH_Eye=1.376")
args = ap.parse_args()

raw = open(args.src, "rb").read()
_, _, length = struct.unpack_from("<III", raw, 0)
off, chunks = 12, {}
while off < length:
    clen, ctype = struct.unpack_from("<II", raw, off)
    chunks[ctype] = raw[off + 8: off + 8 + clen]
    off += 8 + clen
g = json.loads(chunks[0x4E4F534A])
binb = chunks[0x004E4942]
COMP = {5126: ("<f4", 4), 5125: ("<u4", 4), 5123: ("<u2", 2), 5121: ("<u1", 1), 5122: ("<i2", 2), 5120: ("<i1", 1)}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read(i):
    a = g["accessors"][i]
    n, k = a["count"], NC[a["type"]]
    dt, size = COMP[a["componentType"]]
    out = np.zeros((n, k), dtype=np.float64)
    if "bufferView" in a:
        bv = g["bufferViews"][a["bufferView"]]
        start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = bv.get("byteStride", size * k)
        buf = np.frombuffer(binb, dtype=np.uint8, count=stride * (n - 1) + size * k, offset=start)
        rows = np.lib.stride_tricks.as_strided(buf, shape=(n, size * k), strides=(stride, 1))
        out[:] = np.frombuffer(rows.copy().tobytes(), dtype=dt).reshape(n, k)
    if "sparse" in a:
        sp = a["sparse"]
        idt, _ = COMP[sp["indices"]["componentType"]]
        ib, vb = g["bufferViews"][sp["indices"]["bufferView"]], g["bufferViews"][sp["values"]["bufferView"]]
        idx = np.frombuffer(binb, dtype=idt, count=sp["count"], offset=ib.get("byteOffset", 0) + sp["indices"].get("byteOffset", 0))
        val = np.frombuffer(binb, dtype=dt, count=sp["count"] * k, offset=vb.get("byteOffset", 0) + sp["values"].get("byteOffset", 0))
        out[idx.astype(np.int64)] = val.reshape(-1, k)
    return out


# Blender's exporter adds a constant white COLOR_0 when a material reads vertex alpha and writes the real colours as
# COLOR_1; Three reads COLOR_0 only, so promote COLOR_1 there (the white accessor is left unused).
for m in g["meshes"]:
    for p in m["primitives"]:
        at = p["attributes"]
        if "COLOR_1" in at and "COLOR_0" in at and np.allclose(read(at["COLOR_0"]) / {5121: 255, 5123: 65535}.get(g["accessors"][at["COLOR_0"]]["componentType"], 1), 1):
            at["COLOR_0"] = at.pop("COLOR_1")
            print(f"{m['name']}: COLOR_1 promoted to COLOR_0")
# Decode morph targets, then drop their old buffer views.
morph_acc = {}
for m in g["meshes"]:
    for p in m["primitives"]:
        for t in p.get("targets", []):
            for attr, ai in t.items():
                morph_acc[ai] = attr
decoded = {ai: read(ai) for ai in morph_acc}
old_views = set()
for ai in morph_acc:
    a = g["accessors"][ai]
    if "bufferView" in a:
        old_views.add(a["bufferView"])
    if "sparse" in a:
        old_views.add(a["sparse"]["indices"]["bufferView"]); old_views.add(a["sparse"]["values"]["bufferView"])
still_used = set()
for i, a in enumerate(g["accessors"]):
    if i in morph_acc:
        continue
    if "bufferView" in a:
        still_used.add(a["bufferView"])
for im in g.get("images", []):
    if "bufferView" in im:
        still_used.add(im["bufferView"])
assert not (old_views & still_used), "morph buffer views are shared with other data"

# New binary: copy kept views, then append sparse indices/values.
new_bin = bytearray()
remap = {}
new_views = []


def add_view(data, target=None):
    while len(new_bin) % 4:
        new_bin.append(0)
    view = {"buffer": 0, "byteOffset": len(new_bin), "byteLength": len(data)}
    if target:
        view["target"] = target
    new_bin.extend(data)
    new_views.append(view)
    return len(new_views) - 1


for vi, bv in enumerate(g["bufferViews"]):
    if vi in old_views:
        continue
    data = binb[bv.get("byteOffset", 0): bv.get("byteOffset", 0) + bv["byteLength"]]
    nv = add_view(data, bv.get("target"))
    for key in ("byteStride",):
        if key in bv:
            new_views[nv][key] = bv[key]
    remap[vi] = nv
for a in g["accessors"]:
    if "bufferView" in a and a["bufferView"] in remap:
        a["bufferView"] = remap[a["bufferView"]]
for im in g.get("images", []):
    if "bufferView" in im:
        im["bufferView"] = remap[im["bufferView"]]

# L/R/B targets of one action share one index set, so split targets keep _L + _R == _B exactly.
import re
group_mask = {}
for m in g["meshes"]:
    names = m.get("extras", {}).get("targetNames", [])
    for p in m["primitives"]:
        for ti, t in enumerate(p.get("targets", [])):
            if ti >= len(names):
                continue
            stem = re.sub(r"_[LRB]$", "", names[ti])
            for attr, ai in t.items():
                eps = args.pos_eps if attr == "POSITION" else args.nrm_eps
                key = (id(p), stem, attr)
                keep = np.linalg.norm(decoded[ai], axis=1) >= eps
                group_mask[key] = group_mask.get(key, np.zeros_like(keep)) | keep
acc_group = {}
for m in g["meshes"]:
    names = m.get("extras", {}).get("targetNames", [])
    for p in m["primitives"]:
        for ti, t in enumerate(p.get("targets", [])):
            for attr, ai in t.items():
                if ti < len(names):
                    acc_group[ai] = (id(p), re.sub(r"_[LRB]$", "", names[ti]), attr)
# Midline-split actions (_L + _R == _B by construction) are made exact in float32: _R := _B - _L.
for m in g["meshes"]:
    names = m.get("extras", {}).get("targetNames", [])
    for p in m["primitives"]:
        idx_of = {n: i for i, n in enumerate(names)}
        for n in names:
            if not n.endswith("_B"):
                continue
            stem = n[:-2]
            if stem + "_L" not in idx_of or stem + "_R" not in idx_of:
                continue
            for attr in ("POSITION", "NORMAL"):
                tl, tr, tb = (p["targets"][idx_of[stem + s]].get(attr) for s in ("_L", "_R", "_B"))
                if None in (tl, tr, tb):
                    continue
                L32, B32 = decoded[tl].astype(np.float32), decoded[tb].astype(np.float32)
                if np.abs(L32 + decoded[tr].astype(np.float32) - B32).max() < 1e-5:
                    decoded[tr] = (B32 - L32).astype(np.float64)
                    decoded[tl] = L32.astype(np.float64); decoded[tb] = B32.astype(np.float64)

max_err = {"POSITION": 0.0, "NORMAL": 0.0, "TANGENT": 0.0}
stored = 0
for ai, attr in morph_acc.items():
    d = decoded[ai]
    eps = args.pos_eps if attr == "POSITION" else args.nrm_eps
    keep = group_mask[acc_group[ai]].copy() if ai in acc_group else np.linalg.norm(d, axis=1) >= eps
    if not keep.any():
        keep[0] = True                       # glTF sparse needs count >= 1; value stays the original (tiny)
    idx = np.nonzero(keep)[0]
    max_err[attr] = max(max_err.get(attr, 0.0), float(np.linalg.norm(d[~keep], axis=1).max()) if (~keep).any() else 0.0)
    itype, idt = (5123, "<u2") if len(d) < 65536 else (5125, "<u4")
    iv = add_view(idx.astype(idt).tobytes())
    vv = add_view(d[idx].astype("<f4").tobytes())
    a = g["accessors"][ai]
    a.pop("bufferView", None); a.pop("byteOffset", None)
    a["componentType"] = 5126
    a["sparse"] = {"count": int(len(idx)), "indices": {"bufferView": iv, "componentType": itype},
                   "values": {"bufferView": vv}}
    if attr == "POSITION":
        full = np.zeros_like(d); full[idx] = d[idx]
        a["min"] = full.min(0).tolist(); a["max"] = full.max(0).tolist()
    stored += len(idx)

for spec in filter(None, args.alpha.split(",")):
    name, mode = spec.split("=")
    for mat in g.get("materials", []):
        if mat.get("name") == name:
            mode, _, cutoff = mode.partition(":")
            mat["alphaMode"] = mode
            mat.pop("alphaCutoff", None)
            if cutoff:
                mat["alphaCutoff"] = float(cutoff)
            mat["doubleSided"] = True
for spec in filter(None, args.ior.split(",")):
    name, value = spec.split("=")
    value = float(value)
    if not math.isfinite(value) or value < 1:
        raise ValueError("IOR must be finite and at least 1")
    matching = [mat for mat in g.get("materials", []) if mat.get("name") == name]
    if len(matching) != 1:
        raise ValueError(f"Expected one material for IOR override: {name}")
    matching[0].setdefault("extensions", {})["KHR_materials_ior"] = {"ior": value}
    used = g.setdefault("extensionsUsed", [])
    if "KHR_materials_ior" not in used:
        used.append("KHR_materials_ior")
# Eye pivots sit exactly on the exported eyeball bounding-box centre (the runtime rotates about it).
for node in g["nodes"]:
    if node.get("name", "").startswith("FACS_EyePivot_") and node.get("children"):
        child = g["nodes"][node["children"][0]]
        acc = g["accessors"][g["meshes"][child["mesh"]]["primitives"][0]["attributes"]["POSITION"]]
        c = [(lo + hi) / 2 for lo, hi in zip(acc["min"], acc["max"])]
        pt, ct = node.get("translation", [0, 0, 0]), child.get("translation", [0, 0, 0])
        node["translation"] = [pt[i] + ct[i] + c[i] for i in range(3)]
        child["translation"] = [-v for v in c]
g["bufferViews"] = new_views
g["buffers"] = [{"byteLength": len(new_bin)}]
js = json.dumps(g, separators=(",", ":")).encode()
js += b" " * (-len(js) % 4)
while len(new_bin) % 4:
    new_bin.append(0)
out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(new_bin))
out += struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(new_bin), 0x004E4942) + bytes(new_bin)
open(args.dst, "wb").write(out)
print(json.dumps({"in_bytes": len(raw), "out_bytes": len(out), "morph_accessors": len(morph_acc),
                  "sparse_rows": stored, "max_dropped": max_err}))

