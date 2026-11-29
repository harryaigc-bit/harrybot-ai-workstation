"""Project mapped anatomical curves; does not change geometry or render settings.

Blender: -- SOURCE.blend CURVE_MAP.json TRACKED_REFERENCE.json REPORT.json
Photo tracking and geometry contours need separate visual verification.
"""
import bpy,numpy as np,json,sys
from pathlib import Path
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
source,mapping,tracking,out=map(Path,sys.argv[sys.argv.index('--')+1:])
bpy.ops.wm.open_mainfile(filepath=str(source.resolve()));sc=bpy.context.scene;bpy.context.view_layer.update()
V=np.array([v.co[:] for v in bpy.data.objects['Head'].data.vertices])
curves=json.loads(mapping.read_text(encoding='utf-8'))['curves'];target=json.loads(tracking.read_text(encoding='utf-8'))
def resample(p,s):
 p=np.array(p);d=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))];d/=max(d[-1],1e-12)
 return np.column_stack([np.interp(s,d,p[:,k]) for k in range(2)])
report={'source':str(source),'camera':sc.camera.name,'width':1312,'height':1199,'curves':{}}
for name,ref in target.items():
 if name not in curves:continue
 definition=curves[name];ids=definition['head_ids'];projected=[]
 for i in ids:
  p=world_to_camera_view(sc,sc.camera,Vector(V[i]));projected.append([p.x*1312,(1-p.y)*1199])
 P=np.array(projected);d=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))];d/=max(d[-1],1e-12)
 a=resample(ref,d);b=resample(ref[::-1],d);T=a if np.linalg.norm(a-P,axis=1).sum()<np.linalg.norm(b-P,axis=1).sum() else b
 errors=np.linalg.norm(T-P,axis=1)
 report['curves'][name]={'head_ids':ids,'projected':P.tolist(),'targets':T.tolist(),'mean_error_px':float(errors.mean()),'max_error_px':float(errors.max()),'mapping_max_distance_mm':definition['max_distance_mm']}
out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps({n:{k:v for k,v in c.items() if k.endswith('_px')} for n,c in report['curves'].items()}))
