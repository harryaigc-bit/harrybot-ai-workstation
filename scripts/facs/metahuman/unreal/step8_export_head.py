"""Export the rigged candidate's head skeletal mesh (FBX) and its synthesized face textures (PNG)."""
import sys, importlib, os, json
sys.path.insert(0, r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts")
import unreal
import mh_common as mh
importlib.reload(mh)

OUT = r"E:\hairuibo-metahuman\export\candidate-a"
os.makedirs(OUT, exist_ok=True)
ch = mh.get_character(create=False)

params = unreal.MetaHumanGeometryExportParams()
params.project_path = "/Game/FacsHead/Export"
params.head_skeletal_mesh = True
params.body_skeletal_mesh = False
params.full_body_skeletal_mesh = False
params.overwrite_existing_assets = True
unreal.MetaHumanCharacterExportBlueprintLibrary.export_geometry(ch, params)
heads = [p for p in unreal.EditorAssetLibrary.list_assets("/Game/FacsHead/Export", recursive=True)
         if isinstance(unreal.EditorAssetLibrary.load_asset(p), unreal.SkeletalMesh)]
mesh = unreal.EditorAssetLibrary.load_asset(heads[0])
info = {"mesh": heads[0], "materials": [str(m.get_editor_property("material_slot_name")) for m in mesh.materials],
        "bones": mesh.skeleton.get_editor_property("bone_tree").__len__() if hasattr(mesh.skeleton, "bone_tree") else None}

task = unreal.AssetExportTask()
task.object = mesh
task.filename = os.path.join(OUT, "head.fbx")
task.automated = True
task.replace_identical = True
task.prompt = False
opt = unreal.FbxExportOption()
opt.set_editor_property("export_morph_targets", True)
opt.set_editor_property("level_of_detail", False)
opt.set_editor_property("collision", False)
opt.set_editor_property("ascii", False)
opt.set_editor_property("force_front_x_axis", False)
task.options = opt
info["fbx_ok"] = unreal.Exporter.run_asset_export_task(task)

# Face textures come from step10 (export_materials): exporting the transient synthesized textures here asserts in
# the texture exporter and takes the editor down.
json.dump(info, open(os.path.join(OUT, "export_info.json"), "w"), indent=1)
print(json.dumps(info, indent=1))
