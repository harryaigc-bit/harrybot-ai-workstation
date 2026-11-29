"""Build constant-pose face animations (RigLogic control curves) and render each pose.

Phase is chosen by data/pose_job.json: {"phase": "setup", "pose": name} spawns the actor and applies the pose;
{"phase": "capture", "pose": name, "prefix": ...} renders it (in a later call, so the editor ticks the animation).
"""
import sys, importlib, json, os
sys.path.insert(0, r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts")
import unreal
import mh_common as mh, mh_render as rr
importlib.reload(mh); importlib.reload(rr)

POSES = {
    "neutral": {},
    "eyes_closed": {"CTRL_expressions_eyeBlinkL": 1.0, "CTRL_expressions_eyeBlinkR": 1.0},
    "smile": {"CTRL_expressions_mouthCornerPullL": 1.0, "CTRL_expressions_mouthCornerPullR": 1.0,
              "CTRL_expressions_eyeCheekRaiseL": 0.4, "CTRL_expressions_eyeCheekRaiseR": 0.4},
    "mouth_open": {"CTRL_expressions_jawOpen": 1.0},
}
ROM = "/MetaHumanCharacter/Optional/Animation/TemplateAnimations/Technical_Loops/FaceROM/mhc_mh001_fmn_rom_face"
POSE_DIR = "/Game/FacsHead/Poses/"
eal = unreal.EditorAssetLibrary
job = json.load(open(os.path.join(mh.DATA, "pose_job.json"), encoding="utf-8-sig"))


def pose_anim(name):
    path = POSE_DIR + "Pose_" + name
    anim = eal.load_asset(path) if eal.does_asset_exist(path) else eal.duplicate_asset(ROM, path)
    unreal.AnimationLibrary.remove_all_curve_data(anim)
    length = anim.get_editor_property("sequence_length") if hasattr(anim, "sequence_length") else unreal.AnimationLibrary.get_sequence_length(anim)
    for curve, value in POSES[name].items():
        unreal.AnimationLibrary.add_curve(anim, curve, unreal.RawCurveTrackTypes.RCT_FLOAT, False)
        unreal.AnimationLibrary.add_float_curve_keys(anim, curve, [0.0, length], [value, value])
    eal.save_loaded_asset(anim)
    return anim


def face_component(actor):
    for comp in actor.get_components_by_class(unreal.SkeletalMeshComponent):
        if comp.get_name() == "Face":
            return comp
    raise RuntimeError("no Face component")


# Callbacks from earlier runs live on in the editor's Python; remove them before registering a new one.
for h in getattr(unreal, "_facs_tick_handles", []):
    try:
        unreal.unregister_slate_post_tick_callback(h)
    except Exception:
        pass
unreal._facs_tick_handles = []
rr.ensure_level(job.get("lighting", "app"))
ch = mh.get_character(create=False)
queue = list(job["poses"])
state = {"actor": None, "frames": 0, "handle": None}
done_file = os.path.join(mh.DATA, "pose_job.done")
if os.path.exists(done_file):
    os.remove(done_file)


# Build (and save) every pose asset before the tick callback exists: saving pumps Slate.
anims = {p: pose_anim(p) for p in queue}


def start(pose):
    actor = rr.spawn(ch, mh.SUB)
    face = face_component(actor)
    face.set_update_animation_in_editor(True)
    face.set_component_tick_enabled(True)
    # Keeps the face AnimBP + RigLogic post-process graph; plays the pose curves through it.
    face.override_animation_data(anims[pose], True, True, 0.0, 1.0)
    state.update(actor=actor, frames=0, pose=pose)


def tick(dt):
    # Wait some editor frames so the face animation and RigLogic are evaluated before capturing.
    if state.get("busy"):
        return  # exporting a render pumps Slate, which re-enters this callback
    state["frames"] += 1
    if state["frames"] < 30:
        return
    state["busy"] = True
    try:
        target = rr.face_center(state["actor"])
        for view in job.get("views", ["front"]):
            unreal.log("[facs] " + rr.capture(f"{job['prefix']}_{state['pose']}_{view}", target, view,
                                              half_height=job.get("half_height", 13.5)))
    except Exception as e:
        unreal.log_error(f"[facs] capture failed: {e}")
    if queue:
        try:
            start(queue.pop(0))
            state["busy"] = False
            return
        except Exception as e:
            unreal.log_error(f"[facs] pose setup failed: {e}")
    if True:
        unreal.unregister_slate_post_tick_callback(state["handle"])
        open(done_file, "w").write("ok")


start(queue.pop(0))
state["handle"] = unreal.register_slate_post_tick_callback(tick)
unreal._facs_tick_handles.append(state["handle"])
print("queued", job["poses"])
