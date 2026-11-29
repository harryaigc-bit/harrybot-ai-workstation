"""Skin tone, eye colour and makeup for the candidate (values in data/appearance.json)."""
import sys, importlib, json, os
sys.path.insert(0, r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts")
import unreal
import mh_common as mh
importlib.reload(mh)

cfg = json.load(open(os.path.join(mh.DATA, "appearance.json"), encoding="utf-8-sig"))
ch = mh.get_character(create=False)

skin = ch.skin_settings
skin.skin.u, skin.skin.v = cfg["skin_lightness"], cfg["skin_redness"]
for k, v in cfg.get("skin_extra", {}).items():
    try:
        skin.skin.set_editor_property(k, v)
    except Exception as e:  # property names differ between versions; report rather than guess
        unreal.log_warning(f"[facs] skin property {k}: {e}")
mh.SUB.commit_skin_settings(ch, skin)

eyes = ch.eyes_settings
for eye in (eyes.eye_left, eyes.eye_right):
    eye.iris.primary_color_u = eye.iris.secondary_color_u = cfg["iris_temperature"]
    eye.iris.primary_color_v = eye.iris.secondary_color_v = cfg["iris_brightness"]
mh.SUB.commit_eyes_settings(ch, eyes)

makeup = ch.makeup_settings
for section in ("foundation", "eyes", "blush", "lips"):
    s = getattr(makeup, section, None)
    if s is not None:
        for flag in ("apply_foundation", "type"):
            pass
mh.SUB.commit_makeup_settings(ch, makeup)
unreal.EditorAssetLibrary.save_loaded_asset(ch)
print("skin", skin.skin.u, skin.skin.v, "| skin props:", [p for p in dir(skin.skin) if not p.startswith("_")][:40])
print("makeup:", [p for p in dir(makeup) if not p.startswith("_")][:20])
