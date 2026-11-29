"""Make Creator's default preview animation ("Idle") play one review pose, then reopen the character.

Pose name comes from data/review_pose.txt. Creator's template table list is changed for this editor session only
(not written to config); 'restore' puts Epic's tables back."""
import os, json
import unreal

DATA = r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts\data"
pose = open(os.path.join(DATA, "review_pose.txt"), encoding="utf-8-sig").read().strip()
CHAR = "/Game/FacsHead/MH_FacsHead_A"
DT = "/Game/FacsHead/DT_ReviewPoses"
EPIC = ["/MetaHumanCharacter/Animation/TemplateAnimations/DT_MH_TemplateAnimations.DT_MH_TemplateAnimations",
        "/MetaHumanCharacter/Optional/Animation/TemplateAnimations/DT_MH_TemplateAnimations.DT_MH_TemplateAnimations"]
BODY_IDLE = "/MetaHumanCharacter/Optional/Animation/TemplateAnimations/Technical_Loops/Idle/mhc_mh001_fmn_b_idle.mhc_mh001_fmn_b_idle"
eal = unreal.EditorAssetLibrary
aes = unreal.get_editor_subsystem(unreal.AssetEditorSubsystem)
ch = eal.load_asset(CHAR)
aes.close_all_editors_for_asset(ch)
sub = unreal.get_editor_subsystem(unreal.MetaHumanCharacterEditorSubsystem)
if sub.is_object_added_for_editing(ch):
    sub.remove_object_to_edit(ch)

st = unreal.get_default_object(unreal.MetaHumanCharacterEditorSettings)
if pose == "restore":
    st.set_editor_property("template_animation_data_table_assets", [unreal.SoftObjectPath(p) for p in EPIC])
else:
    if not eal.does_asset_exist(DT):
        eal.duplicate_asset(EPIC[1].split(".")[0], DT)
    dt = eal.load_asset(DT)
    face = f"/Game/FacsHead/Poses/Pose_{pose}.Pose_{pose}"
    rows = [{"Name": "Idle", "FaceAnimation": face, "BodyAnimation": "None"}]  # still body: no sway between captures
    unreal.DataTableFunctionLibrary.fill_data_table_from_json_string(dt, json.dumps(rows))
    eal.save_loaded_asset(dt)
    st.set_editor_property("template_animation_data_table_assets", [unreal.SoftObjectPath(DT + ".DT_ReviewPoses")])
aes.open_editor_for_assets([ch])
print("review pose:", pose)

