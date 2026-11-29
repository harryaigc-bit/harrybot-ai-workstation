"""Assemble the app head from the baked MetaHuman .blend and export the production GLB (Blender background).

  blender --background --factory-startup --disable-autoexec --python-exit-code 1 \
          --python build-facs-glb.py -- <baked.blend> <textures dir> <out.blend> <out.glb>

Objects and node names follow the runtime contract: one head mesh carrying all 132 CF01 morph targets,
followers (teeth+tongue, lashes) carrying only the targets that move them, and eyeballs parented to
FACS_EyePivot_L/R placed at the MetaHuman eye joints with identity rest rotation (glTF: face looks +Z).
"""
import bpy, json, os, sys
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
BAKED, TEX, OUT_BLEND, OUT_GLB = argv[:4]
# Exported MetaHuman material -> app object (absent = not shipped: saliva, tear line, cartilage).
PARTS = {"M_GrayTexture_Head": "Head", "M_GrayTexture_Teeth": "GEO-Teeth", "M_GrayTexture_Eyes": "GEO-Eye-L",
         "M_GrayTexture_Eyes_4": "GEO-Eye-R", "M_Hide_5": "GEO-EyeOcclusion", "M_Hide_6": "GEO-Eyelashes"}
EPS = 1e-6

bpy.ops.wm.open_mainfile(filepath=BAKED)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
src = next(o for o in bpy.data.objects if o.type == "MESH")
eye_world = {s: arm.matrix_world @ arm.data.bones[f"FACIAL_{s}_Eye"].head_local for s in "LR"}

# Detach from the armature, keeping the world placement, and drop skinning (the runtime is morph-only).
mw = src.matrix_world.copy()
src.parent = None
src.matrix_world = mw
for m in list(src.modifiers):
    src.modifiers.remove(m)
src.vertex_groups.clear()
bpy.data.objects.remove(arm, do_unlink=True)

# Split by material slot.
bpy.context.view_layer.objects.active = src
src.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.separate(type="MATERIAL")
bpy.ops.object.mode_set(mode="OBJECT")
objects = {}
for ob in [o for o in bpy.data.objects if o.type == "MESH"]:
    used = {ob.data.materials[p.material_index].name for p in ob.data.polygons}
    part = PARTS.get(next(iter(used))) if len(used) == 1 else None
    if part is None:
        bpy.data.objects.remove(ob, do_unlink=True)
        continue
    ob.name = ob.data.name = part
    objects[part] = ob

# The FBX armature carries the cm->m scale, so applying the object transforms yields metres
# (shape keys included); then put the eye midpoint at the origin.
centre = (eye_world["L"] + eye_world["R"]) / 2
for ob in objects.values():
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for ob in objects.values():
    ob.data.transform(Matrix.Translation(-centre), shape_keys=True)
eye_m = {s: eye_world[s] - centre for s in "LR"}

# Keep only morphs that move each follower; the head keeps the whole contract.
report = {}
for name, ob in objects.items():
    keys = ob.data.shape_keys
    if not keys:
        continue
    basis = np.empty(len(keys.key_blocks[0].data) * 3, dtype=np.float32)
    keys.key_blocks[0].data.foreach_get("co", basis)
    kept = []
    for kb in list(keys.key_blocks[1:]):
        co = np.empty_like(basis)
        kb.data.foreach_get("co", co)
        moving = np.abs(co - basis).max() > EPS
        # Eyeballs stay rigid: gaze rotates them through FACS_EyePivot_*, eyelids carry the closure.
        if name == "Head" or (moving and not name.startswith("GEO-Eye-")):
            kept.append(kb.name)
        else:
            ob.shape_key_remove(kb)
    if len(ob.data.shape_keys.key_blocks) == 1:
        ob.shape_key_clear()
    report[name] = {"verts": len(ob.data.vertices), "morphs": len(kept)}
print("PARTS", json.dumps(report))
assert report["Head"]["morphs"] == 132, "head must carry the 132-target contract"

# The photo fit crumples the skin at each inner brow end (|x| ~1.5 cm, ~1 cm above the eye line: a few triangles
# folded over, normals pointing into the head or straight up; it shows in Unreal's renders too and read as a dark
# speck). Find the folded vertices there, relax the forward-facing skin within 9 mm of them (with a falloff) and
# move every shape key by the same offset so the morph displacements are unchanged.
head = objects["Head"]
hk = head.data.shape_keys.key_blocks
V0 = np.array([v.co for v in head.data.vertices])
Nrm = np.array([v.normal for v in head.data.vertices])
nbrs = [[] for _ in V0]
for e in head.data.edges:
    a, b = e.vertices
    nbrs[a].append(b); nbrs[b].append(a)
brow_skin = (np.abs(V0[:, 0]) > 0.005) & (np.abs(V0[:, 0]) < 0.025) & (V0[:, 2] > 0.007) & (V0[:, 2] < 0.03) & (V0[:, 1] < 0)
agree = np.array([Nrm[i] @ Nrm[nbrs[i]].mean(0) for i in range(len(V0))])
folded = np.nonzero(brow_skin & (agree < 0.3))[0]
front = (V0[:, 1] < 0) & (np.abs(V0[:, 0]) < 0.035) & (V0[:, 2] > 0.004)
w = np.zeros(len(V0))
for f in folded:
    d = np.linalg.norm(V0 - V0[f], axis=1)
    w = np.maximum(w, np.clip(1.2 - d / 0.0075, 0, 1) * front)
ring = np.nonzero(w > 0)[0]
V = V0.copy()
for _ in range(20):
    mean = np.array([V[nbrs[i]].mean(0) for i in ring])
    V[ring] += 0.6 * w[ring, None] * (mean - V[ring])
offset = V - V0
for kb in hk:
    co = np.empty(len(V0) * 3, dtype=np.float32); kb.data.foreach_get("co", co)
    kb.data.foreach_set("co", (co.reshape(-1, 3) + offset).astype(np.float32).ravel())
head.data.vertices.foreach_set("co", (V0 + offset).astype(np.float32).ravel())
head.data.update()
# The FBX carries Unreal's custom normals, which still point into the head at the folds; rebuild them there from the
# relaxed surface and keep Unreal's everywhere else.
# (Area-weighted from the relaxed faces in numpy: Blender's cached vertex normals are not refreshed by this edit.)
if head.data.has_custom_normals:
    loop_v = np.array([l.vertex_index for l in head.data.loops])
    cn = np.array([c.vector for c in head.data.corner_normals])
    vn = np.zeros_like(V)
    for p in head.data.polygons:
        pv = list(p.vertices)
        if not (w[pv] > 0).any():
            continue
        P = V[pv]
        fn = sum(np.cross(P[k] - P[0], P[k + 1] - P[0]) for k in range(1, len(pv) - 1))
        vn[pv] += fn
    vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)
    fix = np.isin(loop_v, ring)
    cn[fix] = vn[loop_v[fix]]
    head.data.normals_split_custom_set(cn.tolist())
print(f"inner-brow folds: {len(folded)} folded vertices {folded.tolist()}, {len(ring)} relaxed, "
      f"max move {np.linalg.norm(offset, axis=1).max() * 1000:.2f} mm")
# Default morph weights are exported as the shape-key values; the bake leaves them at 1, so reset to the neutral face.
for ob in objects.values():
    if ob.data.shape_keys:
        for kb in ob.data.shape_keys.key_blocks[1:]:
            kb.value = 0.0

# Eye pivots (identity rest rotation) at the eyeball geometric centre (the runtime rotates about it).
for s in "LR":
    ev = np.array([v.co for v in objects[f"GEO-Eye-{s}"].data.vertices])
    eye_m[s] = Vector(((ev.min(0) + ev.max(0)) / 2).tolist())
    piv = bpy.data.objects.new(f"FACS_EyePivot_{s}", None)
    bpy.context.scene.collection.objects.link(piv)
    piv.location = eye_m[s]
    eye = objects[f"GEO-Eye-{s}"]
    eye.parent = piv
    # piv.matrix_world is not refreshed until the depsgraph updates; the pivot is a pure translation.
    eye.matrix_parent_inverse = Matrix.Translation(-eye_m[s])


# Textures for the web build: resize + JPEG where alpha is not needed; generated eye and lash maps.
RAW = os.path.join(os.path.dirname(TEX.rstrip("\\/")), "textures")
os.makedirs(TEX, exist_ok=True)


def load_px(name):
    im = bpy.data.images.load(os.path.join(RAW, name + ".png"))
    w, h = im.size
    px = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(im)
    return px


def save_px(px, name, size, fmt, colorspace="sRGB"):
    h, w = px.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=True)
    im.colorspace_settings.name = colorspace
    im.pixels.foreach_set(px.astype(np.float32).ravel())
    if size != w:
        im.scale(size, size)
    ext = ".jpg" if fmt == "JPEG" else ".png"
    im.filepath_raw = os.path.join(TEX, name + ext)
    im.file_format = fmt
    if fmt == "JPEG":
        bpy.context.scene.render.image_settings.quality = 88
    im.save(filepath=im.filepath_raw, quality=88) if fmt == "JPEG" else im.save(filepath=im.filepath_raw)
    bpy.data.images.remove(im)


def box_blur(img, r):
    out = img
    for axis in (0, 1):
        c = np.cumsum(np.pad(out, [(r + 1, r) if a == axis else (0, 0) for a in range(out.ndim)], mode="edge"), axis=axis)
        hi = np.take(c, np.arange(2 * r + 1, c.shape[axis]), axis=axis)
        lo = np.take(c, np.arange(0, c.shape[axis] - 2 * r - 1), axis=axis)
        out = (hi - lo) / (2 * r + 1)
    return out


# Face colour: the synthesized texture carries freckles/blemishes the clear-skinned reference does not have.
# Spots darker than their 2 cm-scale surroundings are pulled 90% toward the local mean; pores stay.
face = load_px("T_Face_Basecolor")
local = box_blur(box_blur(face[..., :3], 8), 8)
d = face[..., :3] - local
dl = d.mean(-1)
spot = np.clip((-dl - 0.012) / 0.03, 0, 1)[..., None]
face[..., :3] = local + d * (1 - 0.9 * spot)
# Red freckles and blotches are chroma, not luminance: keep each pixel's brightness but take 85% of its colour
# from the 2 cm-scale surroundings (lips and brows are larger than that, so they keep their own colour).
lum = face[..., :3].mean(-1, keepdims=True)
chroma = face[..., :3] / np.maximum(lum, 1e-4)
chroma_local = box_blur(box_blur(chroma, 10), 10)
face[..., :3] = lum * (chroma_local + 0.15 * (chroma - chroma_local))
# Tone toward the reference photo's light yellow-beige skin, calibrated on in-app captures at eye-aligned points
# (round 1: cheeks pink; a stronger blue cut made them orange-red, G/R 0.71 and B/R 0.59 against the photo's 0.77 and
# 0.66); per-channel gain in linear light.
lin = np.clip(face[..., :3], 0, 1) ** 2.2
lin *= np.array([0.92, 0.96, 0.84])
# Lips: the reference's are muted and close to the skin tone; soft UV ellipse around the mouth, weighted by
# how much redder than the surrounding skin each pixel is.
H, W = lin.shape[:2]
yy, xx = np.mgrid[0:H, 0:W]
u, v = (xx + 0.5) / W, 1 - (yy + 0.5) / H                       # v top-down like the image (pixel rows run bottom-up)
ell = np.clip(1.6 - np.hypot((u - 0.5) / 0.11, (v - 0.585) / 0.055), 0, 1)
red = lin[..., 0] / np.maximum(lin[..., 1], 1e-4)
lip = ell * np.clip((red - np.percentile(red[ell > 0.5], 30)) / 0.25, 0, 1)
lin *= 1 - lip[..., None] * (1 - np.array([0.62, 0.55, 0.58]))
face[..., :3] = lin ** (1 / 2.2)
save_px(face, "face_basecolor", 2048, "JPEG", "sRGB")

for raw, out, size, cs in [("T_Face_Normal", "face_normal", 2048, "Non-Color"),
                           ("T_Teeth_BaseColor", "teeth_basecolor", 1024, "sRGB"),
                           ("T_Teeth_Normal", "teeth_normal", 1024, "Non-Color")]:
    save_px(load_px(raw), out, size, "JPEG", cs)

# Lashes: black strands, coverage (red channel) as alpha.
cov = load_px("T_Eyelashes_L_SlightCurl_Coverage")
lash = np.zeros_like(cov); lash[..., :3] = 0.015; lash[..., 3] = cov[..., 0]
save_px(lash, "eyelashes_basecolor", 1024, "PNG")

# Eye colour: calibrate UV radius against the angle from the eyeball's forward axis (face looks -Y in Blender).
eye = objects["GEO-Eye-L"]
me_e = eye.data
uv = np.array([d.uv for d in me_e.uv_layers.active.data])
loop_v = np.array([l.vertex_index for l in me_e.loops])
co = np.array([v.co for v in me_e.vertices])[loop_v] - np.array(eye_m["L"])
ang = np.degrees(np.arccos(np.clip(-co[:, 1] / np.linalg.norm(co, axis=1), -1, 1)))
front = ang < 2
uv0 = uv[front].mean(0)
r_uv = np.linalg.norm(uv - uv0, axis=1)
sel = ang < 45
k = np.polyfit(ang[sel], r_uv[sel], 1)
IRIS_DEG, PUPIL_DEG = 28.5, 8.5          # adult iris ~12 mm on a ~24 mm eyeball; mid-size pupil
r_iris, r_pupil = np.polyval(k, IRIS_DEG), np.polyval(k, PUPIL_DEG)
print("EYE_UV", {"centre": uv0.round(4).tolist(), "r_iris": round(float(r_iris), 4), "r_pupil": round(float(r_pupil), 4)})
N = 1024
yy, xx = np.mgrid[0:N, 0:N]
u, v = (xx + 0.5) / N, (yy + 0.5) / N
r = np.hypot(u - uv0[0], v - uv0[1])
th = np.arctan2(v - uv0[1], u - uv0[0])
mask = load_px("T_Iris_G_M")[..., 0]
mr = np.clip(r / r_iris, 0, 1) * 0.47     # the iris pattern fills ~0.47 of its texture radius
mx = np.clip((0.5 + mr * np.cos(th)) * mask.shape[1], 0, mask.shape[1] - 1).astype(int)
my = np.clip((0.5 + mr * np.sin(th)) * mask.shape[0], 0, mask.shape[0] - 1).astype(int)
pattern = mask[my, mx]
# The photo's sclera is a shaded off-white, darkest where it meets the lids (the app has no eye-occlusion
# shading pass), not the bright white a uniform albedo gives under the app's key light.
sclera = np.array([0.74, 0.69, 0.65]) * (1 - 0.4 * np.clip((r - r_iris) / (2.2 * r_iris), 0, 1) ** 0.8)[..., None]
iris = np.array([0.17, 0.095, 0.06]) * (0.55 + 0.7 * pattern)[..., None]
limbus = np.clip((r - 0.82 * r_iris) / (0.18 * r_iris), 0, 1)[..., None]
iris = iris * (1 - 0.65 * limbus)
col = np.where((r < r_iris)[..., None], iris, sclera)
col = np.where((r < r_pupil)[..., None], np.array([0.01, 0.01, 0.01]), col)
eye_px = np.concatenate([col, np.ones((N, N, 1))], -1)
save_px(eye_px, "eye_basecolor", 1024, "JPEG")


# Materials.
def image(name):
    for ext in (".png", ".jpg", ".jpeg"):
        p = os.path.join(TEX, name + ext)
        if os.path.exists(p):
            return bpy.data.images.load(p)
    return None


def material(name, base=None, normal=None, rough=None, color=(0.8, 0.8, 0.8, 1), roughness=0.5, alpha=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = roughness
    if base is not None:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = base
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha == "texture":
            nt.links.new(t.outputs["Alpha"], bsdf.inputs["Alpha"])
    if normal is not None:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = normal; t.image.colorspace_settings.name = "Non-Color"
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if rough is not None:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = rough; t.image.colorspace_settings.name = "Non-Color"
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    if isinstance(alpha, float):
        bsdf.inputs["Alpha"].default_value = alpha
    return m


mats = {
    "Head": material("MH_Skin", image("face_basecolor"), image("face_normal"), image("face_roughness"), roughness=0.68),
    "GEO-Teeth": material("MH_Teeth", image("teeth_basecolor"), image("teeth_normal"), color=(0.85, 0.78, 0.72, 1), roughness=0.35),
    "GEO-Eye-L": material("MH_Eye", image("eye_basecolor"), color=(0.25, 0.15, 0.1, 1), roughness=0.08),
    "GEO-Eyelashes": material("MH_Eyelashes", image("eyelashes_basecolor"), color=(0.02, 0.015, 0.012, 1), roughness=0.6, alpha="texture" if image("eyelashes_basecolor") else 0.9),
}
mats["GEO-Eye-R"] = mats["GEO-Eye-L"]
# Wet eye surface (exported as KHR_materials_clearcoat); subdued oral highlights so the tongue keeps its colour.
eye_bsdf = mats["GEO-Eye-L"].node_tree.nodes["Principled BSDF"]
eye_bsdf.inputs["Coat Weight"].default_value = 0.9
eye_bsdf.inputs["Coat Roughness"].default_value = 0.06
mats["GEO-Teeth"].node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0.1
# Softer skin relief: at full strength the synthesized normal map reads as acne-like bumps under the app's key light.
next(n for n in mats["Head"].node_tree.nodes if n.type == "NORMAL_MAP").inputs["Strength"].default_value = 0.35
# Eye occlusion (MetaHuman's eye shell): a dark, translucent film over the eyeball that is strongest at the lid
# margins, so the eye reads as set into the lids instead of a bright ball. Alpha is per vertex (COLOR_0 alpha).
mats["GEO-EyeOcclusion"] = material("MH_EyeOcclusion", color=(0.035, 0.022, 0.018, 1), roughness=1.0)
for name, ob in objects.items():
    ob.data.materials.clear()
    ob.data.materials.append(mats[name])
for name in ("GEO-Eyelashes", "GEO-EyeOcclusion"):
    if hasattr(mats[name], "surface_render_method"):
        mats[name].surface_render_method = "BLENDED"

# Oral/crease occlusion: Cycles AO baked to vertex colours on head and teeth (teeth, tongue and lips occlude each
# other), shipped as COLOR_0 multiplied into base colour so the mouth interior is not lit like the face.
# Unreal's export carries its own vertex colours; drop them so the AO is the only COLOR_0 (Three reads COLOR_0 only).
for ob in objects.values():
    while ob.data.color_attributes:
        ob.data.color_attributes.remove(ob.data.color_attributes[0])

# Eye occlusion alpha: falls off with distance from the shell's open border (where it tucks under the lids).
occ = objects["GEO-EyeOcclusion"]
edge_faces = {}
for p in occ.data.polygons:
    for ek in p.edge_keys:
        edge_faces[ek] = edge_faces.get(ek, 0) + 1
border = np.array(sorted({v for ek, n in edge_faces.items() if n == 1 for v in ek}))
OV = np.array([v.co for v in occ.data.vertices])
dist = np.sqrt(((OV[:, None, :] - OV[None, border, :]) ** 2).sum(-1)).min(1)
alpha = 0.7 * np.exp(-dist / 0.0016)
ca = occ.data.color_attributes.new("Occlusion", "BYTE_COLOR", "POINT")
ca.data.foreach_set("color", np.stack([np.ones_like(alpha)] * 3 + [alpha], 1).astype(np.float32).ravel())
# The render colour still names Unreal's removed attribute; unless it points here the exporter writes a white
# COLOR_0 and this one as COLOR_1, which Three ignores.
occ.data.color_attributes.active_color = ca
occ.data.color_attributes.render_color_index = occ.data.color_attributes.active_color_index
nt = mats["GEO-EyeOcclusion"].node_tree
attr = nt.nodes.new("ShaderNodeVertexColor"); attr.layer_name = "Occlusion"
nt.links.new(attr.outputs["Alpha"], nt.nodes["Principled BSDF"].inputs["Alpha"])
print(f"eye occlusion: {len(OV)} vertices, {len(border)} on the border, alpha {alpha.min():.2f}..{alpha.max():.2f}, "
      f"border distance max {dist.max() * 1000:.1f} mm")
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.samples = 64
sc.world = sc.world or bpy.data.worlds.new("World")
sc.world.light_settings.distance = 0.03
# Bake with the mouth wide open (AU27, ~3 cm): with a closed mouth the teeth and tongue are fully occluded and
# would ship black; teeth darkening is capped at 60% so a half-open mouth still shows them.
for name in ("Head", "GEO-Teeth"):
    objects[name].data.shape_keys.key_blocks["AU27_B"].value = 1.0
for name, strength in (("Head", 0.85), ("GEO-Teeth", 0.6)):
    ob = objects[name]
    ca = ob.data.color_attributes.new("AO", "BYTE_COLOR", "POINT")
    ob.data.color_attributes.active_color = ca
    for o in bpy.context.view_layer.objects:
        o.select_set(o is ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    ao = np.empty(len(ca.data) * 4, dtype=np.float32)
    ca.data.foreach_get("color", ao)
    ao = ao.reshape(-1, 4)
    ao[:, :3] = 1 - strength * (1 - ao[:, :3])
    if name == "Head":
        # The head's own interior makes whole-face AO patchy; keep it only for the mouth interior: vertices behind
        # the lip front, inside the mouth region, whose normals face the mouth axis (outer cheeks face away).
        # Interior = a ray cast outward along the normal hits head or teeth within 5 cm (outer skin escapes).
        from mathutils.bvhtree import BVHTree
        import bmesh as _bm
        bm = _bm.new()
        for part in ("Head", "GEO-Teeth"):
            bm.from_mesh(objects[part].data)
        tree = BVHTree.FromBMesh(bm)
        bm.free()
        V = np.array([v.co for v in ob.data.vertices]); N = np.array([v.normal for v in ob.data.vertices])
        teeth_v = np.array([v.co for v in objects["GEO-Teeth"].data.vertices])
        mz = np.median(teeth_v[:, 2])
        # Stop below the nose: the nostril interiors would otherwise bake to jagged black holes at this vertex
        # density (the texture already paints them dark).
        region = (np.abs(V[:, 0]) < 0.045) & (V[:, 2] - mz > -0.04) & (V[:, 2] - mz < 0.015)
        inside = np.zeros(len(V), dtype=bool)
        for i in np.nonzero(region)[0]:
            n = Vector(N[i].tolist())
            hit = tree.ray_cast(Vector(V[i].tolist()) + n * 0.0005, n, 0.05)
            inside[i] = hit[0] is not None
        ao[~inside, :3] = 1.0
        print(f"AO mouth interior vertices: {int(inside.sum())}")
    ca.data.foreach_set("color", ao.ravel())
    print(f"AO {name}: min {ao[:, 0].min():.3f} mean {ao[:, 0].mean():.3f}")
    nt = mats[name].node_tree
    bsdf = nt.nodes["Principled BSDF"]
    attr = nt.nodes.new("ShaderNodeVertexColor"); attr.layer_name = "AO"
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    src = bsdf.inputs["Base Color"].links[0].from_socket if bsdf.inputs["Base Color"].links else None
    if src is not None:
        nt.links.new(src, mix.inputs["A"])
    nt.links.new(attr.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
for name in ("Head", "GEO-Teeth"):
    objects[name].data.shape_keys.key_blocks["AU27_B"].value = 0.0

bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format="GLB", use_selection=False, export_apply=False,
                          export_morph=True, export_morph_normal=True, export_try_sparse_sk=True,
                          export_skins=False, export_animations=False, export_yup=True,
                          export_vertex_color="MATERIAL", export_image_format="AUTO", export_extras=False)
print("GLB", OUT_GLB, os.path.getsize(OUT_GLB))




