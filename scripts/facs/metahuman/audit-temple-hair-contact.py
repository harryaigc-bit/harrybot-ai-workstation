"""Read-only signed nearest-surface check of temple strand centre lines.
Blender -- BEFORE.blend AFTER.blend REPORT.json. Negative means under scalp.
This is a local contact diagnostic, not a full watertight collision proof.
"""
import bpy,numpy as np,sys,json
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
before,after,out=map(Path,sys.argv[sys.argv.index('--')+1:]);reports=[];values=[]
for source in [before,after]:
 bpy.ops.wm.open_mainfile(filepath=str(source.resolve()));head=bpy.data.objects['Head'];me=head.data;me.calc_loop_triangles();V=np.array([v.co[:] for v in me.vertices]);T=[t.vertices[:] for t in me.loop_triangles]
 tree=BVHTree.FromPolygons(V.tolist(),T,all_triangles=True);hair=bpy.data.objects['GEO-Reference-Short-Strands'];a=np.empty(len(hair.data.vertices)*3,np.float32);hair.data.vertices.foreach_get('co',a);S=a.reshape(-1,6,3,3).mean(2);roots=S[:,0]
 if not values:mask=(np.abs(roots[:,0])>.045)&(roots[:,2]<.065)&(roots[:,2]>-.035)&(roots[:,1]<.090)
 points=S[mask,1:].reshape(-1,3);signed=[]
 for p in points:
  q,n,_,distance=tree.find_nearest(Vector(p));signed.append(float(np.dot(p-np.array(q),np.array(n))))
 signed=np.array(signed);values.append(signed)
 reports.append({'source':str(source.resolve()),'strands':int(mask.sum()),'centre_samples':len(points),'under_scalp_more_than_0_3mm':int((signed<-.0003).sum()),'under_scalp_more_than_1mm':int((signed<-.001).sum()),'minimum_signed_distance_mm':float(signed.min()*1000),'median_signed_distance_mm':float(np.median(signed)*1000)})
report={'samples':reports,'new_penetrations_more_than_0_3mm':int(((values[0]>=-.0003)&(values[1]<-.0003)).sum()),'recovered_penetrations_more_than_0_3mm':int(((values[0]<-.0003)&(values[1]>=-.0003)).sum())}
out.write_text(json.dumps(report,indent=2));print(json.dumps(report))
