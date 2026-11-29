"""Export hair/eyebrow card meshes, their atlases and the groom template head (FBX/PNG) for the web build.

data/cards_job.json picks the grooms: {"hair": ["Hair_S_BrushCut", ...], "brows": ["Eyebrows_S_FlatThin", ...]}.
Each groom goes to cards/options/<groom>.fbx + <groom>_atlas_attr.png; the first of each list is also written as
cards/hair_cards.fbx / brow_cards.fbx (+ atlases), which add-hair-cards.py reads.
"""
import unreal, os, json, shutil
OUT = r"E:\hairuibo-metahuman\export\candidate-a\cards"
OPT = os.path.join(OUT, "options")
os.makedirs(OPT, exist_ok=True)
G = "/MetaHumanCharacter/Optional/Grooms"
job = json.load(open(r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts\data\cards_job.json", encoding="utf-8-sig"))


def export(asset_path, filename, fbx=True):
    a = unreal.load_asset(asset_path)
    if a is None:
        return "missing"
    t = unreal.AssetExportTask()
    t.object, t.filename, t.automated, t.replace_identical, t.prompt = a, filename, True, True, False
    if fbx:
        t.options = unreal.FbxExportOption()
    return [a.get_class().get_name(), unreal.Exporter.run_asset_export_task(t)]


report = {"groom_head": export(f"{G}/GroomMesh/MH_Groom_Head", os.path.join(OUT, "groom_head.fbx"))}
for kind, folder, primary in (("hair", "Hair", "hair"), ("brows", "Eyebrows", "brow")):
    for i, name in enumerate(job[kind]):
        base = f"{G}/GroomAssets/{folder}/{name}/{name}"
        fbx, png = os.path.join(OPT, name + ".fbx"), os.path.join(OPT, name + "_atlas_attr.png")
        report[name] = [export(base + "_CardsMesh_Group0_LOD0", fbx), export(base + "_CardsAtlas_Attribute", png, fbx=False)]
        if i == 0 and os.path.exists(fbx) and os.path.exists(png):
            shutil.copyfile(fbx, os.path.join(OUT, f"{primary}_cards.fbx"))
            shutil.copyfile(png, os.path.join(OUT, f"{primary}_atlas_attr.png"))
json.dump(report, open(os.path.join(OUT, "cards.json"), "w"), indent=1)
print(report)
