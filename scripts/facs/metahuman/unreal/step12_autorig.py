"""Joints-only auto-rig (Epic cloud service) for the current face state, then save."""
import unreal
sub = unreal.get_editor_subsystem(unreal.MetaHumanCharacterEditorSubsystem)
ch = unreal.EditorAssetLibrary.load_asset("/Game/FacsHead/MH_FacsHead_A")
if not sub.is_object_added_for_editing(ch):
    print("add for editing:", sub.try_add_object_to_edit(ch))
p = unreal.MetaHumanCharacterAutoRiggingRequestParams()
p.set_editor_property("rig_type", unreal.MetaHumanRigType.JOINTS_ONLY)
p.set_editor_property("blocking", True)
p.set_editor_property("report_progress", True)
sub.request_auto_rigging(ch, p)
unreal.EditorAssetLibrary.save_loaded_asset(ch)
print("autorig request returned; saved")
