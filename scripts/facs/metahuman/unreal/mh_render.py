"""Fixed-camera review renders of MetaHuman characters (runs inside Unreal Editor).

Camera: 28 deg vertical FOV like the desktop app's head preview; grey background (#858585);
soft key light from upper left-front plus sky fill. Same framing for every render.
"""
import math, os
import unreal

RENDER_DIR = r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts\renders"
os.makedirs(RENDER_DIR, exist_ok=True)
EAS = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
LES = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
LEVEL = "/Game/FacsHead/ReviewLevel"
TAG = "facs_review"
EXPOSURE_BIAS = -0.7 # manual exposure compensation (EV); fixed across renders so they stay comparable


LIGHTING = {
    # app: like the desktop preview (key from the viewer's upper left, modest fill)
    "app": {"pitch": -35, "yaw": -120, "key": 3.5, "angle": 8.0, "sky": 1.2},
    # photo: soft, nearly frontal studio light like the reference photograph
    "photo": {"pitch": -18, "yaw": -100, "key": 2.2, "angle": 30.0, "sky": 2.2},
}


def backdrop_material():
    """Mid-grey backdrop (BasicShapeMaterial instance) so the background reads like the app's #858585."""
    path = "/Game/FacsHead/M_Backdrop_Grey"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    mi = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        "M_Backdrop_Grey", "/Game/FacsHead", unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mi.set_editor_property("parent", unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/BasicShapeMaterial"))
    unreal.MaterialEditingLibrary.set_material_instance_vector_parameter_value(mi, "Color", unreal.LinearColor(0.12, 0.12, 0.12, 1))
    unreal.EditorAssetLibrary.save_loaded_asset(mi)
    return mi


def ensure_level(lighting="app"):
    if not unreal.EditorAssetLibrary.does_asset_exist(LEVEL):
        LES.new_level(LEVEL)
    else:
        LES.load_level(LEVEL)
    for a in EAS.get_all_level_actors():
        if TAG in [str(t) for t in a.tags]:
            continue
        if isinstance(a, (unreal.DirectionalLight, unreal.SkyLight, unreal.SceneCapture2D, unreal.StaticMeshActor, unreal.PostProcessVolume)):
            a.destroy_actor()
    rig = {}
    key = EAS.spawn_actor_from_class(unreal.DirectionalLight, unreal.Vector(0, 0, 400), unreal.Rotator(0, 0, 0))
    # Light travels toward -Y (onto the face, which looks along +Y), from the character's upper right = viewer's upper left.
    L = LIGHTING[lighting]
    key.set_actor_rotation(unreal.Rotator(roll=0, pitch=L["pitch"], yaw=L["yaw"]), False)
    lc = key.get_component_by_class(unreal.DirectionalLightComponent)
    lc.set_intensity(L["key"])
    lc.set_editor_property("light_source_angle", L["angle"])
    sky = EAS.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0, 0, 300), unreal.Rotator(0, 0, 0))
    sc = sky.get_component_by_class(unreal.SkyLightComponent)
    sc.set_editor_property("source_type", unreal.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP)
    sc.set_editor_property("lower_hemisphere_is_black", False)
    sc.set_editor_property("lower_hemisphere_color", unreal.LinearColor(0.45, 0.45, 0.45, 1))
    sc.set_intensity(L["sky"])
    sc.recapture_sky()
    # Grey backdrop wall behind the head (a thin cube, so orientation cannot flip it edge-on).
    bg = EAS.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, -450, 160), unreal.Rotator(0, 0, 0))
    smc = bg.static_mesh_component
    smc.set_static_mesh(unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cube"))
    bg.set_actor_scale3d(unreal.Vector(40, 0.1, 40))
    smc.set_material(0, backdrop_material())
    bg2 = EAS.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(-450, 0, 160), unreal.Rotator(0, 0, 0))
    bg2.static_mesh_component.set_static_mesh(unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cube"))
    bg2.set_actor_scale3d(unreal.Vector(0.1, 40, 40))
    bg2.static_mesh_component.set_material(0, backdrop_material())
    for a in (key, sky, bg, bg2):
        a.tags = [unreal.Name(TAG)]
    return rig


def spawn(character, sub):
    # Remove every earlier preview actor (tagged or not): overlapping copies z-fight and keep old poses.
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    for a in unreal.GameplayStatics.get_all_actors_of_class(world, unreal.Actor):
        if "mh_review" in [str(t) for t in a.tags] or "MetaHuman" in a.get_class().get_name():
            a.destroy_actor()
    # Single-frame poses would otherwise keep shadows cached from the previous (neutral) pose.
    unreal.SystemLibrary.execute_console_command(world, "r.Shadow.Virtual.Cache 0")
    # Attach the character's wardrobe (hair, brows, lashes) the way Creator's own preview does.
    sub.assemble_for_preview(character)
    actor = sub.spawn_meta_human_actor(character, True)
    actor.tags = [unreal.Name("mh_review")]
    actor.set_actor_location(unreal.Vector(0, 0, 0), False, False)
    actor.set_actor_rotation(unreal.Rotator(0, 0, 0), False)
    return actor


def face_center(actor):
    """Framing target from the eye joints (head height differs between body types):
    3 cm below the eyes, 4 cm behind them, i.e. around the nose bridge / head centre."""
    for comp in actor.get_components_by_class(unreal.SkeletalMeshComponent):
        if comp.get_name() == "Face":
            l, r = comp.get_socket_location("FACIAL_L_Eye"), comp.get_socket_location("FACIAL_R_Eye")
            return unreal.Vector((l.x + r.x) / 2, (l.y + r.y) / 2 - 4.0, (l.z + r.z) / 2 - 3.0)
    raise RuntimeError("no Face skeletal mesh component on " + actor.get_name())


def capture(name, look_at, view="front", fov=28.0, distance=None, res=1200, half_height=17.0):
    """Render a view. look_at: world point (face centre). view: front|side|three_quarter."""
    if distance is None:
        distance = half_height / math.tan(math.radians(fov / 2))
    yaw_deg = {"front": 0.0, "side": 90.0, "three_quarter": 35.0}[view]
    ang = math.radians(yaw_deg)
    # Face looks along +Y; front camera sits at +Y looking back toward -Y. Side camera on the character's left (+X).
    cam_pos = unreal.Vector(look_at.x + distance * math.sin(ang), look_at.y + distance * math.cos(ang), look_at.z)
    rot = unreal.MathLibrary.find_look_at_rotation(cam_pos, look_at)
    for a in EAS.get_all_level_actors():
        if isinstance(a, unreal.SceneCapture2D):
            a.destroy_actor()
    cap = EAS.spawn_actor_from_class(unreal.SceneCapture2D, cam_pos, rot)
    comp = cap.capture_component2d
    rt = unreal.RenderingLibrary.create_render_target2d(unreal.EditorLevelLibrary.get_editor_world(), res, res,
                                                       unreal.TextureRenderTargetFormat.RTF_RGBA8_SRGB)
    comp.set_editor_property("texture_target", rt)
    comp.set_editor_property("fov_angle", fov)
    comp.set_editor_property("capture_source", unreal.SceneCaptureSource.SCS_FINAL_TONE_CURVE_HDR)
    comp.set_editor_property("capture_every_frame", False)
    comp.set_editor_property("always_persist_rendering_state", True)
    pp = comp.get_editor_property("post_process_settings")
    pp.set_editor_property("override_auto_exposure_method", True)
    pp.set_editor_property("auto_exposure_method", unreal.AutoExposureMethod.AEM_MANUAL)
    pp.set_editor_property("override_auto_exposure_bias", True)
    pp.set_editor_property("auto_exposure_bias", EXPOSURE_BIAS)
    pp.set_editor_property("override_auto_exposure_apply_physical_camera_exposure", True)
    pp.set_editor_property("auto_exposure_apply_physical_camera_exposure", False)
    comp.set_editor_property("post_process_settings", pp)
    comp.set_editor_property("post_process_blend_weight", 1.0)
    for _ in range(3):  # let hair/temporal effects settle
        comp.capture_scene()
    unreal.RenderingLibrary.export_render_target(unreal.EditorLevelLibrary.get_editor_world(), rt, RENDER_DIR, name + ".png")
    cap.destroy_actor()
    return os.path.join(RENDER_DIR, name + ".png")


