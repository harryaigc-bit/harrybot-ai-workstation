import unreal, os
OUT = r"E:\hairuibo-metahuman\export\candidate-a\textures"
for p in ["/MetaHumanCharacter/Lookdev_UHM/Teeth/Textures/T_Teeth_BaseColor", "/MetaHumanCharacter/Lookdev_UHM/Teeth/Textures/T_Teeth_Normal"]:
    tex = unreal.load_asset(p)
    t = unreal.AssetExportTask()
    t.object, t.filename, t.automated, t.replace_identical, t.prompt = tex, os.path.join(OUT, tex.get_name() + ".png"), True, True, False
    print(p, unreal.Exporter.run_asset_export_task(t), tex.blueprint_get_size_x())
