"""Quick EEVEE check renders of an app .blend: front/side neutral plus a few shape-key states.

  blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python render-check.py -- <app.blend> <out dir> [KEY=VALUE ...]
"""
import bpy, os, sys, math
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
BLEND, OUT = argv[0], argv[1]
states = [("neutral", {})] + [(a.split("=")[0], {k: 1.0 for k in a.split("=")[1].split("+")}) for a in argv[2:]]
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=BLEND)
sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
sc.render.resolution_x = sc.render.resolution_y = 900
sc.render.film_transparent = False
world = bpy.data.worlds.new("w"); sc.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.24, 0.24, 0.24, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.9
sun = bpy.data.objects.new("key", bpy.data.lights.new("key", "SUN")); sc.collection.objects.link(sun)
sun.data.energy = 3.0; sun.rotation_euler = (math.radians(60), 0, math.radians(-35))
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
cam.data.angle = math.radians(28)


def look(pos, target=Vector((0, 0, -0.03))):
    cam.location = pos
    cam.rotation_euler = (target - Vector(pos)).to_track_quat("-Z", "Y").to_euler()


meshes = [o for o in bpy.data.objects if o.type == "MESH"]
for name, keys in states:
    for ob in meshes:
        if ob.data.shape_keys:
            for kb in ob.data.shape_keys.key_blocks[1:]:
                kb.value = keys.get(kb.name, 0.0)
    for view, pos in [("front", (0, -0.62, -0.03)), ("side", (0.62, 0, -0.03))] if name == "neutral" else [("front", (0, -0.62, -0.03))]:
        look(pos)
        sc.render.filepath = os.path.join(OUT, f"{name}_{view}.png")
        bpy.ops.render.render(write_still=True)
print("rendered", [s[0] for s in states])
