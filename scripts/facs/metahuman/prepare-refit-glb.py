"""Prepare a refitted FACS head GLB for the app runtime (no geometry or morph change).

Usage: python -I prepare-refit-glb.py <candidate.glb> <canonical.glb> <out.glb> [--image NAME=FILE.jpg ...]

- Head: adds _FACS_SEMANTIC = the canonical (CF01 round-2) rest position of every vertex. The refit keeps
  the canonical topology and UVs (checked); the runtime classifies lip/oral/jaw regions with it.
- GEO-Teeth: _FACS_SEMANTIC = actual position minus the head's refit displacement, interpolated from the
  8 nearest head vertices (the dental assembly moved with the mouth fit; its vertex count may differ).
- Drops attributes nothing reads: Head TEXCOORD_1..7 (bake leftovers).
- Drops morph-target NORMALs: the runtime surface solver keeps only position morphs and recomputes normals
  from the posed surface every frame.
- Strand hair NORMAL/TANGENT -> normalized int8 and TEXCOORD_0 -> normalized uint16 (KHR_mesh_quantization);
  the anisotropic hair shading needs its tangents (without them the crop renders silver-grey).
- --image replaces an embedded image (e.g. the skin colour as JPEG) by name.
- Rewrites the binary chunk with only referenced data. The result must stay under the 64 MiB model reader limit.
"""
import json, struct, sys
import numpy as np

src, canon, dst = sys.argv[1:4]
images = dict(a.split("=", 1) for a in sys.argv[5::2]) if "--image" in sys.argv else {}
assert all(flag == "--image" for flag in sys.argv[4::2]), "only --image NAME=FILE options are supported"
COMP = {5126: ("<f4", 4), 5125: ("<u4", 4), 5123: ("<u2", 2), 5121: ("<u1", 1)}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def load(path):
    raw = open(path, "rb").read()
    off, chunks = 12, {}
    while off < len(raw):
        n, t = struct.unpack_from("<II", raw, off)
        chunks[t] = raw[off + 8: off + 8 + n]
        off += 8 + n
    return json.loads(chunks[0x4E4F534A]), chunks[0x004E4942]


def read(g, binb, i):
    a = g["accessors"][i]
    dt, size = COMP[a["componentType"]]
    k = NC[a["type"]]
    bv = g["bufferViews"][a["bufferView"]]
    stride = bv.get("byteStride", size * k)
    start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    buf = np.frombuffer(binb, np.uint8, count=stride * (a["count"] - 1) + size * k, offset=start)
    rows = np.lib.stride_tricks.as_strided(buf, (a["count"], size * k), (stride, 1))
    return np.frombuffer(rows.copy().tobytes(), dt).reshape(a["count"], k).astype(np.float64)


def prim(g, name):
    return next(m for m in g["meshes"] if m["name"] == name)["primitives"][0]


g, binb = load(src)
gc, binc = load(canon)
head, chead = prim(g, "Head"), prim(gc, "Head")
P = read(g, binb, head["attributes"]["POSITION"])
C = read(gc, binc, chead["attributes"]["POSITION"])
assert P.shape == C.shape, f"Head topology differs: {P.shape} vs {C.shape}"
uv_err = np.abs(read(g, binb, head["attributes"]["TEXCOORD_0"]) - read(gc, binc, chead["attributes"]["TEXCOORD_0"])).max()
assert uv_err < 1e-6, f"Head UVs differ ({uv_err}); vertex order is not the canonical one"
shift = P - C
teeth = prim(g, "GEO-Teeth")
T = read(g, binb, teeth["attributes"]["POSITION"])
T_sem = np.empty_like(T)
for k0 in range(0, len(T), 256):
    d2 = ((T[k0:k0 + 256, None, :] - P[None, :, :]) ** 2).sum(-1)
    nn = np.argpartition(d2, 8, axis=1)[:, :8]
    w = 1 / (np.sqrt(np.take_along_axis(d2, nn, 1)) + 1e-4)
    w /= w.sum(1, keepdims=True)
    T_sem[k0:k0 + 256] = T[k0:k0 + 256] - (shift[nn] * w[..., None]).sum(1)
report = {"head_shift_mm": {"median": float(np.median(np.linalg.norm(shift, axis=1)) * 1000),
                            "max": float(np.linalg.norm(shift, axis=1).max() * 1000)},
          "teeth_shift_mm_mean": (np.mean(T - T_sem, 0) * 1000).round(3).tolist()}

# Attribute pruning.
for k in [k for k in head["attributes"] if k.startswith("TEXCOORD_") and k != "TEXCOORD_0"]:
    del head["attributes"][k]
quantize = []
for m in g["meshes"]:
    for p in m["primitives"]:
        for t in p.get("targets", []):
            t.pop("NORMAL", None)
    if "Strands" in m["name"]:
        for p in m["primitives"]:
            n, uv = read(g, binb, p["attributes"]["NORMAL"]), read(g, binb, p["attributes"]["TEXCOORD_0"])
            tan = read(g, binb, p["attributes"]["TANGENT"]) if "TANGENT" in p["attributes"] else None
            assert uv.min() >= -1e-6 and uv.max() <= 1 + 1e-6, "strand UVs must lie in [0,1] for uint16"
            quantize.append((p, n, uv, tan))
            for k in ("NORMAL", "TEXCOORD_0", "TANGENT"):
                p["attributes"].pop(k, None)

# Rebuild the binary: copy every buffer view still referenced, then append the semantic accessors.
used_views = set()
referenced = set()
for m in g["meshes"]:
    for p in m["primitives"]:
        referenced.update(p["attributes"].values())
        if "indices" in p:
            referenced.add(p["indices"])
        for t in p.get("targets", []):
            referenced.update(t.values())
for s in g.get("skins", []):
    if "inverseBindMatrices" in s:
        referenced.add(s["inverseBindMatrices"])
for a_i in referenced:
    a = g["accessors"][a_i]
    if "bufferView" in a:
        used_views.add(a["bufferView"])
    if "sparse" in a:
        used_views.update((a["sparse"]["indices"]["bufferView"], a["sparse"]["values"]["bufferView"]))
for im in g.get("images", []):
    if im.get("name") not in images:
        used_views.add(im["bufferView"])
new_bin, views, remap = bytearray(), [], {}


def add_view(data, extra=None):
    while len(new_bin) % 4:
        new_bin.append(0)
    v = {"buffer": 0, "byteOffset": len(new_bin), "byteLength": len(data)}
    v.update(extra or {})
    new_bin.extend(data)
    views.append(v)
    return len(views) - 1


for vi, bv in enumerate(g["bufferViews"]):
    if vi not in used_views:
        continue
    o = bv.get("byteOffset", 0)
    remap[vi] = add_view(binb[o:o + bv["byteLength"]], {k: bv[k] for k in ("byteStride", "target") if k in bv})
for a in g["accessors"]:
    if "bufferView" in a:
        a["bufferView"] = remap.get(a["bufferView"], a["bufferView"])
    if "sparse" in a:
        for part in ("indices", "values"):
            a["sparse"][part]["bufferView"] = remap.get(a["sparse"][part]["bufferView"], -1)  # unreferenced: dropped below
for im in g.get("images", []):
    if im.get("name") not in images:
        im["bufferView"] = remap[im["bufferView"]]


def add_vec3(values):
    data = values.astype("<f4")
    view = add_view(data.tobytes(), {"target": 34962})
    g["accessors"].append({"bufferView": view, "componentType": 5126, "count": len(data), "type": "VEC3",
                           "min": data.min(0).tolist(), "max": data.max(0).tolist()})
    return len(g["accessors"]) - 1


head["attributes"]["_FACS_SEMANTIC"] = add_vec3(C)
teeth["attributes"]["_FACS_SEMANTIC"] = add_vec3(T_sem)
added = {head["attributes"]["_FACS_SEMANTIC"], teeth["attributes"]["_FACS_SEMANTIC"]}
for p, n, uv, tan in quantize:
    n8 = np.zeros((len(n), 4), np.int8)
    n8[:, :3] = np.clip(np.round(n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12) * 127), -127, 127)
    g["accessors"].append({"bufferView": add_view(n8.tobytes(), {"target": 34962, "byteStride": 4}),
                           "componentType": 5120, "normalized": True, "count": len(n), "type": "VEC3"})
    p["attributes"]["NORMAL"] = len(g["accessors"]) - 1
    u16 = np.round(np.clip(uv, 0, 1) * 65535).astype("<u2")
    g["accessors"].append({"bufferView": add_view(u16.tobytes(), {"target": 34962}),
                           "componentType": 5123, "normalized": True, "count": len(uv), "type": "VEC2"})
    p["attributes"]["TEXCOORD_0"] = len(g["accessors"]) - 1
    added |= {p["attributes"]["NORMAL"], p["attributes"]["TEXCOORD_0"]}
    if tan is not None:
        t8 = np.clip(np.round(np.column_stack((tan[:, :3] / np.maximum(np.linalg.norm(tan[:, :3], axis=1, keepdims=True), 1e-12), np.sign(tan[:, 3]))) * 127), -127, 127).astype(np.int8)
        g["accessors"].append({"bufferView": add_view(t8.tobytes(), {"target": 34962, "byteStride": 4}),
                               "componentType": 5120, "normalized": True, "count": len(tan), "type": "VEC4"})
        p["attributes"]["TANGENT"] = len(g["accessors"]) - 1
        added.add(p["attributes"]["TANGENT"])
if quantize:
    for key in ("extensionsUsed", "extensionsRequired"):
        g[key] = sorted(set(g.get(key, [])) | {"KHR_mesh_quantization"})
for name, path in images.items():
    im = next(im for im in g["images"] if im.get("name") == name)
    data = open(path, "rb").read()
    im["bufferView"] = add_view(data)
    im["mimeType"] = "image/jpeg" if path.lower().endswith((".jpg", ".jpeg")) else "image/png"
    report.setdefault("images", {})[name] = len(data)
# Accessors nothing references (the dropped attributes) would point at removed views: drop and renumber.
keep = sorted(referenced | added)
renumber = {old: new for new, old in enumerate(keep)}
g["accessors"] = [g["accessors"][i] for i in keep]
for m in g["meshes"]:
    for p in m["primitives"]:
        p["attributes"] = {k: renumber[v] for k, v in p["attributes"].items()}
        if "indices" in p:
            p["indices"] = renumber[p["indices"]]
        if "targets" in p:
            p["targets"] = [{k: renumber[v] for k, v in t.items()} for t in p["targets"]]
for s in g.get("skins", []):
    if "inverseBindMatrices" in s:
        s["inverseBindMatrices"] = renumber[s["inverseBindMatrices"]]
g["bufferViews"] = views
g["buffers"] = [{"byteLength": len(new_bin)}]
js = json.dumps(g, separators=(",", ":")).encode()
js += b" " * (-len(js) % 4)
while len(new_bin) % 4:
    new_bin.append(0)
out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(new_bin))
out += struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(new_bin), 0x004E4942) + bytes(new_bin)
open(dst, "wb").write(out)
report["bytes"] = len(out)
print(json.dumps(report))
assert len(out) <= 64 * 1024 * 1024, "over the 64 MiB model reader limit"

