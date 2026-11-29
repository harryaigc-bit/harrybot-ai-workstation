"""Read-only fixed-camera measurements for neutral and AU12 head poses.
Blender -- SOURCE.blend OUTPUT.json
"""
import bpy, json, sys, numpy as np
from pathlib import Path
source, output = map(Path, sys.argv[sys.argv.index('--')+1:])
bpy.ops.wm.open_mainfile(filepath=str(source.resolve()))
root = Path(__file__).resolve().parents[3]
curves = json.loads((root/'docs/m14/facs-reference-fit-20261105/visible-curve-map.json').read_text())['curves']
head = bpy.data.objects['Head']; keys = head.data.shape_keys.key_blocks
camera = bpy.context.scene.camera; C = np.array(camera.location)
assert abs(camera.data.lens-85)<.01
f = 1312*85/36
def coordinates(k):
 a=np.empty(len(k.data)*3,np.float32); k.data.foreach_get('co',a); return a.reshape(-1,3)
def project(p):
 return np.column_stack((656+(p[:,0]-C[0])*f/(p[:,1]-C[1]),599.5-(p[:,2]-C[2])*f/(p[:,1]-C[1])))
names=['pt_mouth_corner_l','pt_mouth_corner_r','pt_lip_upper_outer_m','pt_lip_lower_outer_m','pt_lip_upper_inner_m','pt_lip_lower_inner_m','crv_nostril_l','crv_nostril_r']
report={'source':str(source.resolve()),'camera':camera.name,'poses':{}}
for name in [keys[0].name,'AU12_B','AU12_L','AU12_R','AU6_B','AU26_B']:
 p=coordinates(keys[name]); projected=project(p)
 report['poses'][name]={n:{'ids':curves[n]['head_ids'],'pixels':projected[curves[n]['head_ids']].tolist(),'positions':p[curves[n]['head_ids']].tolist()} for n in names}
report['keys']=[k.name for k in keys]
output.write_text(json.dumps(report,indent=2));print('AUDIT '+str(output))
