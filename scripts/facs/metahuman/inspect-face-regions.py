"""Read-only point/mesh audit in the locked portrait camera; no scene saves."""
import bpy, sys, json, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
bpy.ops.wm.open_mainfile(filepath=sys.argv[sys.argv.index('--')+1])
sc=bpy.context.scene; C=np.array(sc.camera.location); f=1312*sc.camera.data.lens/sc.camera.data.sensor_width
head=bpy.data.objects['Head'];me=head.data;me.calc_loop_triangles()
V=np.array([v.co[:] for v in me.vertices]);tri=np.array([t.vertices[:] for t in me.loop_triangles]);tree=BVHTree.FromPolygons(V.tolist(),tri.tolist(),all_triangles=True)
out={}
for label,p in {'left_crease_top':[601,649],'left_crease_middle':[595,680],'left_wing':[611,710],'left_nostril':[632,701],'tip':[666,680],'right_crease_top':[728,649],'right_wing':[731,710],'outer_eye':[495,538],'inner_eye':[595,543]}.items():
 d=Vector(((p[0]-656)/f,1,(599.5-p[1])/f));hit,n,face,dist=tree.ray_cast(Vector(C),d.normalized())
 out[label]={'pixel':p,'position':list(hit) if hit else None,'triangle':tri[face].tolist() if hit else None}
occ=bpy.data.objects['GEO-EyeOcclusion'];OV=np.array([v.co[:] for v in occ.data.vertices]);out['occlusion']={'bounds':[OV.min(0).tolist(),OV.max(0).tolist()],'vertices':len(OV),'attributes':[(a.name,a.domain,a.data_type) for a in occ.data.color_attributes]}
print('FACE_REGIONS '+json.dumps(out))
print('IMAGES '+json.dumps([{'name':im.name,'size':list(im.size),'path':im.filepath} for im in bpy.data.images]))
lash=bpy.data.objects['GEO-Eyelashes'];LV=np.array([v.co[:] for v in lash.data.vertices]);adj=[set() for _ in LV]
for e in lash.data.edges:
 a,b=e.vertices;adj[a].add(b);adj[b].add(a)
unseen=set(range(len(LV)));sizes=[]
while unseen:
 todo=[unseen.pop()];component=[]
 while todo:
  v=todo.pop();component.append(v)
  for n in adj[v]:
   if n in unseen:unseen.remove(n);todo.append(n)
 sizes.append(len(component))
print('LASH '+json.dumps({'vertices':len(LV),'matrix':list(map(list,lash.matrix_world)),'components':sizes,'targets':len(lash.data.shape_keys.key_blocks)-1}))
