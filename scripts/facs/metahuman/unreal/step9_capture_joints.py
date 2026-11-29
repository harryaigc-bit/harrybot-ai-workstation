"""Capture component-space facial joint transforms for every pose in data/poses.json (joints-only RigLogic rig).

All poses are keyed into one AnimSequence (pose i at time i/30 s); the face component samples each time,
RigLogic evaluates, and every bone's component-space transform is recorded. Output: data/joints.json."""
import sys, importlib, json, os
sys.path.insert(0, r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts")
import unreal
import mh_common as mh, mh_render as rr
importlib.reload(mh); importlib.reload(rr)

plan = json.load(open(os.path.join(mh.DATA, "poses.json")))
names = list(plan["poses"])
ROM = "/MetaHumanCharacter/Optional/Animation/TemplateAnimations/Technical_Loops/FaceROM/mhc_mh001_fmn_rom_face"
PATH = "/Game/FacsHead/Poses/PosePlan"
eal = unreal.EditorAssetLibrary
FPS = 30.0

rom_curves = {str(n).lower() for n in unreal.AnimationLibrary.get_animation_curve_names(
    eal.load_asset(ROM), unreal.RawCurveTrackTypes.RCT_FLOAT)}
used = sorted({c for p in plan["poses"].values() for c in p})
missing = [c for c in used if c.lower() not in rom_curves]
if missing:
    raise RuntimeError(f"unknown MetaHuman controls: {missing}")

for h in getattr(unreal, "_facs_tick_handles", []):
    try:
        unreal.unregister_slate_post_tick_callback(h)
    except Exception:
        pass
unreal._facs_tick_handles = []

import hashlib
times = [i / FPS for i in range(len(names))]
plan_hash = hashlib.sha256(json.dumps(plan["poses"], sort_keys=True).encode()).hexdigest()
hash_file = os.path.join(mh.DATA, "poseplan_anim.sha256")
fresh = eal.does_asset_exist(PATH) and os.path.exists(hash_file) and open(hash_file).read() == plan_hash
anim = eal.load_asset(PATH) if eal.does_asset_exist(PATH) else eal.duplicate_asset(ROM, PATH)
if not fresh:
    # Rebuilding triggers asynchronous animation compression; sampling before it finishes returns stale curves.
    # So a rebuild run stops here and the capture is run again once compression has completed.
    unreal.AnimationLibrary.remove_all_curve_data(anim)
    for c in used:
        unreal.AnimationLibrary.add_curve(anim, c, unreal.RawCurveTrackTypes.RCT_FLOAT, False)
        unreal.AnimationLibrary.add_float_curve_keys(anim, c, times, [plan["poses"][n].get(c, 0.0) for n in names])
    eal.save_loaded_asset(anim)
    open(hash_file, "w").write(plan_hash)
    raise SystemExit("pose animation rebuilt; run the capture again after compression finishes")

ch = mh.get_character(create=False)
actor = rr.spawn(ch, mh.SUB)
face = [c for c in actor.get_components_by_class(unreal.SkeletalMeshComponent) if c.get_name() == "Face"][0]
face.set_update_animation_in_editor(True)
face.set_forced_lod(1)  # LOD0: lower LODs only evaluate a subset of facial joints (others read back as zero)
face.set_component_tick_enabled(True)
face.override_animation_data(anim, False, True, 0.0, 0.0)  # playing at rate 0 keeps the anim graph evaluating
bones = [str(face.get_bone_name(i)) for i in range(face.get_num_bones())]
out = {"bones": bones, "fps": FPS, "poses": {}}
state = {"i": 0, "wait": 0, "busy": False}
done_file = os.path.join(mh.DATA, "joints.done")
if os.path.exists(done_file):
    os.remove(done_file)


def tick(dt):
    if state["busy"]:
        return
    state["busy"] = True
    try:
        i = state["i"]
        if state["wait"] == 0:
            # The evaluated pose only refreshes when the anim is re-applied, and re-applying keeps the last
            # set_position (its own position argument is ignored), so set the playhead first.
            face.set_position(times[i], False)
            face.override_animation_data(anim, False, True, times[i], 0.0)
        state["wait"] += 1
        if state["wait"] < 15:
            return
        rec = []
        for b in bones:
            t = face.get_socket_transform(b, unreal.RelativeTransformSpace.RTS_WORLD)  # actor at origin: world == component
            q, p, s = t.rotation, t.translation, t.scale3d
            rec.append([p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z])
        out["poses"][names[i]] = rec
        state["i"] += 1
        state["wait"] = 0
        if state["i"] >= len(names):
            unreal.unregister_slate_post_tick_callback(state["h"])
            json.dump(out, open(os.path.join(mh.DATA, "joints.json"), "w"))
            open(done_file, "w").write(str(len(names)))
            unreal.log(f"[facs] captured {len(names)} poses x {len(bones)} bones")
    finally:
        state["busy"] = False


state["h"] = unreal.register_slate_post_tick_callback(tick)
unreal._facs_tick_handles.append(state["h"])
print("capturing", len(names), "poses,", len(bones), "bones,", len(used), "controls")






