"""Read-only projection of original inner and mapped outer eyelid boundaries.
Blender -- SOURCE.blend OUTPUT.json
"""
import bpy,numpy as np,json,sys
from pathlib import Path
args=sys.argv[sys.argv.index('--')+1:];source,out=map(Path,args[:2]);bpy.ops.wm.open_mainfile(filepath=str(source.resolve()))
root=Path(__file__).resolve().parents[3]
original=json.loads(Path('D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r7/identity-curve-map.json').read_text())['curves']
visible=json.loads((root/'docs/m14/facs-reference-fit-20261105/visible-curve-map.json').read_text())['curves']
head=bpy.data.objects['Head'];V=np.array([v.co[:] for v in head.data.vertices]);C=np.array(bpy.context.scene.camera.location);f=1312*85/36
if len(args)>2 and args[2]=='closed':
 basis=V.copy()
 for name in ['EyeClose_L','EyeClose_R']:V+=np.array([v.co[:] for v in head.data.shape_keys.key_blocks[name].data])-basis
def project(p):return np.column_stack((656+(p[:,0]-C[0])*f/(p[:,1]-C[1]),599.5-(p[:,2]-C[2])*f/(p[:,1]-C[1])))
report={'source':str(source.resolve()),'pose':args[2] if len(args)>2 else 'neutral','curves':{}}
for side in ['l','r']:
 for part in ['upper','lower']:
  name='crv_eyelid_'+part+'_'+side
  for label,mapping in [('original',original),('visible',visible)]:
   ids=mapping[name]['head_ids'];p=V[ids]
   report['curves'][label+'_'+name]={'ids':ids,'xyz':p.tolist(),'pixels':project(p).tolist()}
out.write_text(json.dumps(report,indent=2));print('AUDIT '+str(out))
