"""Create MH_FacsHead_A from the Aera preset with face coefficients blended 50/50 with Tuya; read back 'base'."""
import sys, importlib, json, os
sys.path.insert(0, r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts")
import unreal
import mh_common as mh
importlib.reload(mh)

BLEND = {"Aera": 0.5, "Tuya": 0.5}
eal = unreal.EditorAssetLibrary
for p in (mh.CHAR_PATH, mh.EXPORT_PATH):
    if eal.does_asset_exist(p) or eal.does_directory_exist(p):
        obj = eal.load_asset(p) if eal.does_asset_exist(p) else None
        if obj is not None and mh.SUB.is_object_added_for_editing(obj):
            mh.SUB.remove_object_to_edit(obj)
        (eal.delete_asset if eal.does_asset_exist(p) else eal.delete_directory)(p)

coeff_sets = {}
for name in BLEND:
    src = eal.load_asset("/Game/FacsHead/Presets/" + name)
    if not mh.SUB.is_object_added_for_editing(src):
        mh.SUB.try_add_object_to_edit(src)
    coeff_sets[name] = list(mh.SUB.get_face_model_coefficients(src))
    mh.SUB.remove_object_to_edit(src)
n = len(next(iter(coeff_sets.values())))
blended = [sum(BLEND[k] * coeff_sets[k][i] for k in BLEND) for i in range(n)]

if not eal.duplicate_asset("/Game/FacsHead/Presets/Aera", mh.CHAR_PATH):
    raise RuntimeError("duplicate failed")
ch = mh.get_character(create=False)
mh.SUB.set_face_model_coefficients(ch, blended)
mh.SUB.commit_face_state(ch)
eal.save_loaded_asset(ch)
mh.write_json("state_base.json", {"blend": BLEND, "coefficients": blended})
print(mh.export_head_vertices(ch, "base"))
