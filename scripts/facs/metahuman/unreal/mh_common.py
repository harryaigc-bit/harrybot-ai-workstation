"""Shared helpers executed inside Unreal Editor (MetaHuman Creator, UE 5.8)."""
import json, os, struct
import unreal

SCRIPTS = r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts"
DATA = os.path.join(SCRIPTS, "data")
CHAR_PATH = "/Game/FacsHead/MH_FacsHead_A"
EXPORT_PATH = "/Game/FacsHead/Readback"
SUB = unreal.get_editor_subsystem(unreal.MetaHumanCharacterEditorSubsystem)
os.makedirs(DATA, exist_ok=True)


def get_character(create=True):
    asset = unreal.EditorAssetLibrary.load_asset(CHAR_PATH) if unreal.EditorAssetLibrary.does_asset_exist(CHAR_PATH) else None
    if asset is None and create:
        tools = unreal.AssetToolsHelpers.get_asset_tools()
        asset = tools.create_asset("MH_FacsHead_A", "/Game/FacsHead", unreal.MetaHumanCharacter,
                                   unreal.new_object(type=unreal.MetaHumanCharacterFactoryNew))
        unreal.EditorAssetLibrary.save_loaded_asset(asset)
    if asset is None:
        raise RuntimeError("character asset missing")
    if not SUB.is_object_added_for_editing(asset):
        if not SUB.try_add_object_to_edit(asset):
            raise RuntimeError("try_add_object_to_edit failed")
    return asset


def write_json(name, obj):
    with open(os.path.join(DATA, name), "w", encoding="utf-8") as f:
        json.dump(obj, f)


def write_f32(name, flat):
    with open(os.path.join(DATA, name), "wb") as f:
        f.write(struct.pack("<%df" % len(flat), *flat))


def read_f32(name):
    with open(os.path.join(DATA, name), "rb") as f:
        b = f.read()
    return list(struct.unpack("<%df" % (len(b) // 4), b))


def export_head_vertices(character, tag):
    """Export the current head as a skeletal mesh and dump its LOD0 vertex positions (float32 xyz)."""
    params = unreal.MetaHumanGeometryExportParams()
    params.project_path = EXPORT_PATH
    params.head_skeletal_mesh = True
    params.body_skeletal_mesh = False
    params.full_body_skeletal_mesh = False
    params.overwrite_existing_assets = True
    unreal.MetaHumanCharacterExportBlueprintLibrary.export_geometry(character, params)
    meshes = [p for p in unreal.EditorAssetLibrary.list_assets(EXPORT_PATH, recursive=True)
              if isinstance(unreal.EditorAssetLibrary.load_asset(p), unreal.SkeletalMesh)]
    head = [p for p in meshes if "face" in p.lower() or "head" in p.lower()] or meshes
    if not head:
        raise RuntimeError("no exported head skeletal mesh under " + EXPORT_PATH)
    mesh = unreal.EditorAssetLibrary.load_asset(head[0])
    res = unreal.MetaHumanCharacterEditorSubsystem.get_mesh_data_for_conforming(mesh)
    if not res:
        raise RuntimeError("get_mesh_data_for_conforming failed")
    verts, tris = res
    flat = []
    for v in verts:
        flat += [v.x, v.y, v.z]
    write_f32(f"head_{tag}.f32", flat)
    unreal.log(f"[facs] exported {len(verts)} head vertices, {len(tris)//3} triangles from {head[0]}")
    return head[0], len(verts), len(tris) // 3
