"""Render the candidate's review views. RENDER_PREFIX / RENDER_VIEWS come from data/render_job.json."""
import sys, importlib, json, os
sys.path.insert(0, r"E:\hairuibo-metahuman\HairuiboFacsHead\Scripts")
import unreal
import mh_common as mh, mh_render as rr
importlib.reload(mh); importlib.reload(rr)

job = json.load(open(os.path.join(mh.DATA, "render_job.json")))
mh.CHAR_PATH = job.get("char", mh.CHAR_PATH)
ch = mh.get_character(create=False)
rr.ensure_level(job.get("lighting", "app"))
actor = rr.spawn(ch, mh.SUB)
face = rr.face_center(actor)
for view in job.get("views", ["front", "side"]):
    print(rr.capture(f"{job['prefix']}_{view}", face, view, half_height=job.get("half_height", 13.5)))
