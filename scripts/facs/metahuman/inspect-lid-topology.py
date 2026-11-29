"""Read-only eyelid geometry dump; Blender -- SOURCE OUTPUT.npz."""
import bpy, numpy as np, json, sys
from pathlib import Path
source,out=map(Path,sys.argv[sys.argv.index('--')+1:])
bpy.ops.wm.open_mainfile(filepath=str(source.resolve()))
head=bpy.data.objects['Head']; me=head.data; me.calc_loop_triangles()
def coords(k):return np.array([v.co[:] for v in k.data])
keys=me.shape_keys.key_blocks
V=coords(keys[0]); P=coords(keys['EyeClose_L'])+coords(keys['EyeClose_R'])-V
C=np.array(bpy.context.scene.camera.location); f=1312*85/36
def project(p):return np.column_stack((656+(p[:,0]-C[0])*f/(p[:,1]-C[1]),599.5-(p[:,2]-C[2])*f/(p[:,1]-C[1])))
curves=json.loads(Path('D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r7/identity-curve-map.json').read_text())['curves']
report={}
for name,entry in curves.items():
 if 'eyelid' not in name or not name.startswith('crv_'):continue
 ids=entry['head_ids'];report[name]={'ids':ids,'neutral_pixels':project(V[ids]).tolist(),'closed_pixels':project(P[ids]).tolist(),'neutral_xyz':V[ids].tolist(),'closed_xyz':P[ids].tolist()}
out.with_suffix('.json').write_text(json.dumps(report,indent=2))
np.savez_compressed(out,V=V,P=P,tri=np.array([t.vertices[:] for t in me.loop_triangles]),edges=np.array([e.vertices[:] for e in me.edges]),C=C)
print('DUMP',out)
