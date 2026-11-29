import sys, os, importlib
sys.path.insert(0, r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts")
import unreal
import mh_common as mh
importlib.reload(mh)

W, H = 1312, 1199
with open(os.path.join(mh.DATA, "reference_bgra.raw"), "rb") as f:
    raw = f.read()
pixels = [unreal.Color(raw[i + 2], raw[i + 1], raw[i], raw[i + 3]) for i in range(0, len(raw), 4)]
unreal.log(f"[facs] reference pixels {len(pixels)}")

tracked = mh.SUB.track_face_landmarks_from_image(pixels, W, H)
if not tracked:
    raise RuntimeError("tracker found no face in the reference photo")
curves = {str(k): [[p.x, p.y] for p in v.tracking_points] for k, v in tracked.items()}
mh.write_json("reference_tracking.json", curves)
unreal.log(f"[facs] tracked {len(curves)} curves: " + ", ".join(sorted(curves)))

character = mh.get_character()
coeffs = list(mh.SUB.get_face_model_coefficients(character))
landmarks = [[v.x, v.y, v.z] for v in mh.SUB.get_face_landmarks(character)]
mh.write_json("state_initial.json", {"coefficients": coeffs, "landmarks": landmarks})
unreal.log(f"[facs] face model coefficients {len(coeffs)}, landmarks {len(landmarks)}")
print(mh.export_head_vertices(character, "initial"))
