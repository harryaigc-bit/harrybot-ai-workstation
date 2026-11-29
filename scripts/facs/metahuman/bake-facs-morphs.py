"""Bake the CF01 FACS morph contract onto an exported MetaHuman head (Blender background script).

  blender --background --factory-startup --disable-autoexec --python-exit-code 1 \
          --python bake-facs-morphs.py -- <head.fbx> <joints.json> <poses.json> <out.blend> [--inspect]

joints.json : Unreal capture of every facial joint (world == component space, cm, UE axes) per pose
poses.json  : build-pose-plan.py output (pose curves + per-morph recipe)

Skinning is evaluated in numpy with the FBX's own vertex groups: for each joint the pose delta
D = T_pose * T_neutral^-1 (UE space) is carried into Blender armature space with the similarity C fitted from
the neutral joint positions, blended per vertex by its skin weights, and applied to the bind positions.
"""
import bpy, bmesh, json, sys, math
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
FBX, JOINTS, POSES, OUT = argv[:4]
INSPECT = "--inspect" in argv
MIDLINE_BLEND_CM = 1.0
MIN_DELTA_CM = 1e-4

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=FBX, automatic_bone_orientation=False, ignore_leaf_bones=False)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
src = next(o for o in bpy.data.objects if o.type == "MESH")
me = src.data
V_local = np.array([v.co for v in me.vertices], dtype=np.float64)
# Skinning works in armature space; shape keys are written back in the mesh's local space.
L2A = np.array(arm.matrix_world.inverted() @ src.matrix_world)
A2L = np.linalg.inv(L2A)
V0 = V_local @ L2A[:3, :3].T + L2A[:3, 3]

# Material slot inventory (which DNA mesh is which).
mat_of_vert = np.full(len(V0), -1)
for p in me.polygons:
    mat_of_vert[list(p.vertices)] = p.material_index
slots = []
for i, m in enumerate(me.materials):
    sel = mat_of_vert == i
    if sel.any():
        lo, hi = V0[sel].min(0), V0[sel].max(0)
        slots.append({"slot": i, "material": m.name, "verts": int(sel.sum()), "min": lo.round(2).tolist(), "max": hi.round(2).tolist()})
print("SLOTS", json.dumps(slots))
if INSPECT:
    sys.exit(0)

J = json.load(open(JOINTS))
plan = json.load(open(POSES))
bones = J["bones"]
poses = {k: np.array(v, dtype=np.float64) for k, v in J["poses"].items()}


def trs(rows):
    """UE FTransform rows [tx,ty,tz,qx,qy,qz,qw,sx,sy,sz] -> 4x4 matrices (column vectors)."""
    t, q, s = rows[:, 0:3], rows[:, 3:7], rows[:, 7:10]
    x, y, z, w = q[:, 0], q[:, 1], q[:, 2], q[:, 3]
    R = np.stack([
        np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
        np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
        np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1)], 1)
    M = np.zeros((len(rows), 4, 4))
    M[:, :3, :3] = R * s[:, None, :]
    M[:, :3, 3] = t
    M[:, 3, 3] = 1
    return M


# Similarity C: UE space -> Blender armature space, fitted on the neutral joint positions.
ue_pos = poses["neutral"][:, :3]
bl_pos = np.array([arm.data.bones[b].head_local if b in arm.data.bones else (np.nan,) * 3 for b in bones])
# Joints Unreal does not evaluate for this rig read back as all-zero transforms; Unreal skins their vertices
# with the rest pose, so they get an identity delta here.
evaluated = np.linalg.norm(poses["neutral"][:, :3], axis=1) > 1e-6
print(f"evaluated joints: {int(evaluated.sum())}/{len(bones)}")
# Only facial joints: body joints (pelvis, spine) follow the body type of the spawned actor and never move here.
ok = ~np.isnan(bl_pos).any(1) & evaluated & np.array([b.startswith("FACIAL_") or b == "head" for b in bones])
A, B = ue_pos[ok], bl_pos[ok]
ma, mb = A.mean(0), B.mean(0)
H = (A - ma).T @ (B - mb)
U, S, Vt = np.linalg.svd(H)
Rm = (U @ Vt).T                       # allows a reflection (UE is left-handed)
scale = S.sum() / ((A - ma) ** 2).sum()
C = np.eye(4); C[:3, :3] = scale * Rm; C[:3, 3] = mb - scale * Rm @ ma
resid = np.linalg.norm((A @ (scale * Rm).T + C[:3, 3]) - B, axis=1)
print(f"C fit: scale {scale:.5f}, det {np.linalg.det(Rm):+.0f}, joint residual mean {resid.mean():.4f} max {resid.max():.4f} cm")
assert resid.max() < 0.05, "Unreal joints and FBX bones do not line up"
Cinv = np.linalg.inv(C)

# Skin weights: vertices x bones (dense float32 is fine at this size).
bindex = {b: i for i, b in enumerate(bones)}
W = np.zeros((len(V0), len(bones)), dtype=np.float32)
gname = {g.index: g.name for g in src.vertex_groups}
for v in me.vertices:
    for g in v.groups:
        bi = bindex.get(gname[g.group])
        if bi is not None and g.weight > 0:
            W[v.index, bi] = g.weight
wsum = W.sum(1)
print(f"skin weights: {int((wsum > 0).sum())}/{len(V0)} weighted vertices, sum range {wsum[wsum>0].min():.3f}..{wsum.max():.3f}")
W[wsum > 0] /= wsum[wsum > 0, None]
Vh = np.hstack([V0, np.ones((len(V0), 1))])
Nm = trs(poses["neutral"])
Nm[~evaluated] = np.eye(4)
Nm_inv = np.linalg.inv(Nm)


def skin(name):
    D = trs(poses[name]) @ Nm_inv                     # UE-space pose deltas per joint
    D[~evaluated] = np.eye(4)
    Db = C[None] @ D @ Cinv[None]                     # into Blender armature space
    Mv = (W @ Db.reshape(len(bones), 16).astype(np.float32)).reshape(-1, 4, 4)
    out = np.einsum("vij,vj->vi", Mv, Vh)[:, :3]
    unweighted = wsum == 0
    out[unweighted] = V0[unweighted]
    return out


# UE x of each vertex (character's left is +x) for midline splits.
x_ue = (Vh @ Cinv.T)[:, 0]
side_w = {"L": np.clip(0.5 + x_ue / MIDLINE_BLEND_CM, 0, 1)}
side_w["R"] = 1 - side_w["L"]

cache = {}


def pose_delta(p):
    if p not in cache:
        cache[p] = skin(p) - V0
    return cache[p]


deltas = {}
for target, r in plan["morphs"].items():
    if "pose" in r:
        deltas[target] = pose_delta(r["pose"])
for target, r in plan["morphs"].items():
    if "split" in r:
        deltas[target] = pose_delta(r["split"]) * side_w[r["side"]][:, None]
for target, r in plan["morphs"].items():
    if "combo" in r:
        a, b = r["minus"]
        deltas[target] = pose_delta(r["combo"]) - deltas[a] - deltas[b]
report = {t: float(np.linalg.norm(d, axis=1).max()) for t, d in deltas.items()}
print("MORPH_MAX_CM", json.dumps({k: round(v, 3) for k, v in sorted(report.items())}))

# Shape keys on the full mesh, then split by material into named objects (keys follow the split).
src.shape_key_add(name="Basis", from_mix=False)
for target in plan["morphs"]:
    kb = src.shape_key_add(name=target, from_mix=False)
    d = deltas[target]
    d[np.linalg.norm(d, axis=1) < MIN_DELTA_CM] = 0
    kb.data.foreach_set("co", (V_local + d @ A2L[:3, :3].T).astype(np.float32).ravel())
json.dump({"C": C.tolist(), "morph_max_cm": report, "slots": slots}, open(OUT.replace(".blend", "_bake_report.json"), "w"), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print("saved", OUT)
