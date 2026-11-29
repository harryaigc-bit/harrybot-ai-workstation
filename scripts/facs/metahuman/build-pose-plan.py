"""Expand au-control-map.json + correctives.json into the pose plan used by the Unreal joint capture and the
Blender bake.

Usage: python -I build-pose-plan.py <au-control-map.json> <correctives.json> <out poses.json>

Output: {"poses": {pose_name: {curve: value}}, "morphs": {target: recipe}}
recipes: {"pose": p}                              -> pose p minus neutral
         {"split": p, "side": "L"|"R"}            -> (pose p minus neutral) weighted to one side of the midline
         {"combo": p, "minus": [m1, m2]}          -> pose p minus neutral minus morphs m1 and m2 (product corrective)
"""
import json, sys

amap = json.load(open(sys.argv[1], encoding="utf-8"))
rules = json.load(open(sys.argv[2], encoding="utf-8"))["mappings"]
SIDES = {"L": ["L"], "R": ["R"], "B": ["L", "R"]}


def curves(controls, side):
    out = {}
    for ctl in controls:
        if ctl["s"] == "":
            names = [ctl["c"]]
        elif ctl["s"] == "UD":
            names = [f"{ctl['c']}{ud}{lr}" for ud in "UD" for lr in SIDES[side]]
        else:  # "LR" or a fixed single side
            names = [f"{ctl['c']}{lr}" for lr in (SIDES[side] if ctl["s"] == "LR" else [ctl["s"]])]
        for n in names:
            out["CTRL_expressions_" + n] = ctl["v"]
    return out


poses = {"neutral": {}}
morphs = {}
for target, controls in amap["eyeClose"].items():
    poses[target] = curves(controls, "B")
    morphs[target] = {"pose": target}
for au, spec in amap["aus"].items():
    if spec.get("split"):
        poses[f"{au}_B"] = curves(spec["controls"], "B")
        morphs[f"{au}_B"] = {"pose": f"{au}_B"}
        for side in "LR":
            morphs[f"{au}_{side}"] = {"split": f"{au}_B", "side": side}
    else:
        for side in "LRB":
            poses[f"{au}_{side}"] = curves(spec["controls"], side)
            morphs[f"{au}_{side}"] = {"pose": f"{au}_{side}"}
for rule in rules:
    a, b = rule["multiply"]
    combo = dict(poses[morphs[a]["pose"]])
    src_b = morphs[b].get("pose") or morphs[b]["split"]
    for k, v in poses[src_b].items():
        combo[k] = max(combo.get(k, 0.0), v)
    if "split" in morphs[b]:
        raise SystemExit(f"corrective {rule['target']} combines a split AU; not supported")
    name = "combo_" + rule["target"]
    poses[name] = combo
    morphs[rule["target"]] = {"combo": name, "minus": [a, b]}
json.dump({"poses": poses, "morphs": morphs}, open(sys.argv[3], "w"), indent=1)
print(f"{len(poses)} poses, {len(morphs)} morph targets")
