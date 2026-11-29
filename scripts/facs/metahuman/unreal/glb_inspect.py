"""Inspect a GLB: meshes, morph target names, nodes; optional per-target displacement centroid.

Usage: python -I glb_inspect.py <file.glb> [TARGET_NAME ...]
"""
import json, struct, sys
import numpy as np

path = sys.argv[1]
raw = open(path, "rb").read()
magic, ver, length = struct.unpack_from("<III", raw, 0)
off, chunks = 12, {}
while off < length:
    clen, ctype = struct.unpack_from("<II", raw, off)
    chunks[ctype] = raw[off + 8: off + 8 + clen]
    off += 8 + clen
gltf = json.loads(chunks[0x4E4F534A])
binb = chunks.get(0x004E4942, b"")
COMP = {5126: ("<f4", 4), 5125: ("<u4", 4), 5123: ("<u2", 2), 5121: ("<u1", 1)}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def accessor(i):
    a = gltf["accessors"][i]
    n, k = a["count"], NC[a["type"]]
    dt, size = COMP[a["componentType"]]
    if "bufferView" in a:
        bv = gltf["bufferViews"][a["bufferView"]]
        start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = bv.get("byteStride", size * k)
        if stride == size * k:
            out = np.frombuffer(binb, dtype=dt, count=n * k, offset=start).reshape(n, k).astype(np.float64)
        else:
            out = np.stack([np.frombuffer(binb, dtype=dt, count=k, offset=start + j * stride) for j in range(n)]).astype(np.float64)
    else:
        out = np.zeros((n, k))
    if "sparse" in a:
        sp = a["sparse"]
        idt, isz = COMP[sp["indices"]["componentType"]]
        ibv = gltf["bufferViews"][sp["indices"]["bufferView"]]
        idx = np.frombuffer(binb, dtype=idt, count=sp["count"], offset=ibv.get("byteOffset", 0) + sp["indices"].get("byteOffset", 0))
        vbv = gltf["bufferViews"][sp["values"]["bufferView"]]
        vals = np.frombuffer(binb, dtype=dt, count=sp["count"] * k, offset=vbv.get("byteOffset", 0) + sp["values"].get("byteOffset", 0)).reshape(-1, k)
        out[idx] = vals
    return out


print("asset:", gltf.get("asset"), "| bin bytes:", len(binb))
for mi, m in enumerate(gltf["meshes"]):
    names = m.get("extras", {}).get("targetNames", [])
    prims = m["primitives"]
    nv = gltf["accessors"][prims[0]["attributes"]["POSITION"]]["count"]
    print(f"mesh {mi} {m.get('name')}: prims={len(prims)} verts={nv} targets={len(names)} attrs={list(prims[0]['attributes'])}")
print("nodes:", [n.get("name") for n in gltf["nodes"]][:60])
print("materials:", [m.get("name") for m in gltf.get("materials", [])])
print("images:", [(im.get("name"), im.get("mimeType")) for im in gltf.get("images", [])])
for want in sys.argv[2:]:
    for m in gltf["meshes"]:
        names = m.get("extras", {}).get("targetNames", [])
        if want in names:
            t = names.index(want)
            p = m["primitives"][0]
            base = accessor(p["attributes"]["POSITION"])
            d = accessor(p["targets"][t]["POSITION"])
            mag = np.linalg.norm(d, axis=1)
            sel = mag > mag.max() * 0.2
            c = base[sel].mean(0)
            print(f"{m.get('name')}/{want}: max {mag.max():.4f}, moved centroid {c.round(4)}, head centre x {base[:,0].mean():.4f}")
