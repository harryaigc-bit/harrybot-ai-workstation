"""Apply data/target_<IN>.f32 with FitStateToTargetVertices, then read back head_<OUT>.f32.

Set FIT_IN / FIT_OUT / FIT_CHAR before exec (ue_exec wrapper writes them)."""
import sys, importlib, json, os
sys.path.insert(0, r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts")
import unreal
import mh_common as mh
importlib.reload(mh)

cfg = json.load(open(os.path.join(mh.DATA, "fit_job.json")))
mh.CHAR_PATH = cfg["char"]
character = mh.get_character(create=False)
flat = mh.read_f32(f"target_{cfg['in']}.f32")
head = [unreal.Vector(flat[i], flat[i + 1], flat[i + 2]) for i in range(0, len(flat), 3)]
params = unreal.MetaHumanCharacterFitToVerticesParams()
opts = params.options
opts.alignment_options = unreal.MetaHumanAlignmentOptions.NONE  # target is built in the head's own space
opts.adapt_neck = True
opts.disable_high_frequency_delta = cfg.get("disable_hf", True)
params.options = opts
params.head_vertices = head
ok = mh.SUB.fit_state_to_target_vertices(character, params)
if not ok:
    raise RuntimeError("fit_state_to_target_vertices returned False")
mh.SUB.commit_face_state(character)
unreal.EditorAssetLibrary.save_loaded_asset(character)
print(mh.export_head_vertices(character, cfg["out"]))
