"""Export the candidate's materials as project assets, then write every texture they use to PNG."""
import sys, importlib, os, json
sys.path.insert(0, r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts")
import unreal
import mh_common as mh
importlib.reload(mh)

OUT = r"E:\hairuibo-metahuman\export\candidate-a\textures"
DST = "/Game/FacsHead/Materials"
os.makedirs(OUT, exist_ok=True)
eal = unreal.EditorAssetLibrary
ch = mh.get_character(create=False)
p = unreal.MetaHumanMaterialsExportParams()
p.project_path = DST
p.apply_as_overrides = False
unreal.MetaHumanCharacterExportBlueprintLibrary.export_materials(ch, p)

report = {"materials": {}, "textures": {}}
seen = set()
for path in eal.list_assets(DST, recursive=True):
    a = eal.load_asset(path)
    if isinstance(a, unreal.MaterialInterface):
        params = {}
        for info in unreal.MaterialEditingLibrary.get_texture_parameter_names(a) if hasattr(unreal.MaterialEditingLibrary, "get_texture_parameter_names") else []:
            pass
        if isinstance(a, unreal.MaterialInstance):
            for tp in a.get_editor_property("texture_parameter_values"):
                tex = tp.get_editor_property("parameter_value")
                if tex:
                    params[str(tp.get_editor_property("parameter_info").get_editor_property("name"))] = tex.get_path_name()
        report["materials"][path] = params
for mat_params in report["materials"].values():
    for name, tex_path in mat_params.items():
        if tex_path in seen:
            continue
        seen.add(tex_path)
        tex = unreal.load_asset(tex_path)
        # Transient textures have no source data and crash the PNG exporter (engine check), so skip them.
        if not isinstance(tex, unreal.Texture2D) or "Transient" in tex_path:
            report["textures"][tex_path] = {"skipped": "transient or not 2D"}
            continue
        fname = os.path.join(OUT, tex.get_name() + ".png")
        t = unreal.AssetExportTask()
        t.object, t.filename, t.automated, t.replace_identical, t.prompt = tex, fname, True, True, False
        try:
            ok = unreal.Exporter.run_asset_export_task(t)
        except Exception as e:
            ok = f"error {e}"
        report["textures"][tex_path] = {"file": fname, "ok": ok, "size": [tex.blueprint_get_size_x(), tex.blueprint_get_size_y()]}
json.dump(report, open(os.path.join(OUT, "textures.json"), "w"), indent=1)
print(json.dumps({k: len(v) for k, v in report.items()}))
for m, prm in report["materials"].items():
    print(m.split("/")[-1], sorted(prm))
