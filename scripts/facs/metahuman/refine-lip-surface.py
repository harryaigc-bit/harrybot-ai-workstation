"""Repair diagnosed outer-lip folds while preserving topology and the FACS inventory.

Blender background: -- SOURCE.blend OUT_DIR [iterations=20] [radius_mm=3.5]
No installation. Review the close-ups and expression renders before accepting.
"""
import sys,json,hashlib
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args=sys.argv[sys.argv.index('--')+1:]
source,out=map(lambda p:Path(p).resolve(),args[:2])
iterations=int(args[2]) if len(args)>2 else 20
radius=float(args[3])/1000 if len(args)>3 else .0035
out.mkdir(parents=True,exist_ok=True)
assert not (out/'MH_Lip_Repair.blend').exists(), 'Use a fresh version directory'
source_sha=hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source))
head=bpy.data.objects['Head'];me=head.data;keys=me.shape_keys.key_blocks
assert len(keys)==133
def coords(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
V0=coords(keys[0]);me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles])
adj=[[] for _ in V0]
for e in me.edges:
 a,b=e.vertices;adj[a].append(b);adj[b].append(a)
def normals(V):
 T=V[tri];f=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]);n=np.zeros_like(V)
 for j in range(3):np.add.at(n,tri[:,j],f)
 n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-15)
 return f,n
# Outer lip only. The central contact line is excluded from smoothing.
region=(np.abs(V0[:,0])<.028)&(V0[:,2]>-.084)&(V0[:,2]<-.05)&(V0[:,1]<-.015)
contact=(np.abs(V0[:,2]+.068)<.002)&(np.abs(V0[:,0])<.021)
tree=BVHTree.FromPolygons(V0.tolist(),tri.tolist(),all_triangles=True)
visible=np.zeros(len(V0),bool)
for i in np.nonzero(region)[0]:
 p=V0[i];h,_,_,_=tree.ray_cast(Vector((p[0],-.3,p[2])),Vector((0,1,0)),.6)
 visible[i]=h is not None and abs(h[1]-p[1])<.001
region &= visible & ~contact
def folds(V):
 f,_=normals(V);f/=np.maximum(np.linalg.norm(f,axis=1,keepdims=True),1e-15)
 tree=BVHTree.FromPolygons(V.tolist(),tri.tolist(),all_triangles=True)
 candidates=np.nonzero(np.all(region[tri],axis=1)&(f[:,1]>.1))[0];found=[]
 for i in candidates:
  c=V[tri[i]].mean(0);h,_,_,_=tree.ray_cast(Vector((c[0],-.3,c[2])),Vector((0,1,0)),.6)
  if h is not None and abs(h[1]-c[1])<.001:found.append(int(i))
 return found
bad_before=folds(V0)
seeds=np.unique(tri[bad_before])
assert len(seeds)>0,'No diagnosed outer-lip fold found'
weight=np.zeros(len(V0))
for seed in seeds:
 d=np.linalg.norm(V0-V0[seed],axis=1)
 weight=np.maximum(weight,np.clip(1-d/radius,0,1)**2*region)
ring=np.nonzero(weight>0)[0]
def repair(V):
 P=V.copy()
 for _ in range(iterations):
  mean=np.array([P[adj[i]].mean(0) for i in ring])
  P[ring]+=.5*weight[ring,None]*(mean-P[ring])
 return P
V=repair(V0);offset=V-V0
max_move=np.linalg.norm(offset,axis=1).max()
assert max_move<.0035, 'Unexpected large lip movement'
assert len(ring)<1500,'Repair expanded outside local lip surface'
before_degenerate=int((np.linalg.norm(normals(V0)[0],axis=1)<1e-12).sum())
after_degenerate=int((np.linalg.norm(normals(V)[0],axis=1)<1e-12).sum())
assert after_degenerate<=before_degenerate
max_delta_change=0
for k in keys:
 old=coords(k);new=repair(old)
 if k.name!='Basis':max_delta_change=max(max_delta_change,float(np.linalg.norm((new-V)-(old-V0),axis=1).max()))
 k.data.foreach_set('co',new.astype(np.float32).ravel())
me.vertices.foreach_set('co',V.astype(np.float32).ravel());me.update()
# Repair custom normals only around moved vertices.
_,N=normals(V);lv=np.array([l.vertex_index for l in me.loops]);cn=np.array([c.vector[:] for c in me.corner_normals])
touched=set(ring.tolist())
for i in ring:touched.update(adj[i])
mask=np.isin(lv,list(touched));cn[mask]=N[lv[mask]];me.normals_split_custom_set(cn.tolist())
bad_after=folds(V)
assert not bad_after, 'Outer-lip folds remain; reject this repair before export'
# The original AO bake classified folded exterior triangles as mouth interior.
# Repaired geometry cannot remove those dark vertex colours. Clear only visible
# exterior lip samples; retain the oral cavity's baked shading.
ao=me.color_attributes.get('AO');ao_cleared=0
if ao is not None:
 assert ao.domain=='POINT'
 values=np.empty(len(ao.data)*4,np.float32);ao.data.foreach_get('color',values);values=values.reshape(-1,4)
 tree=BVHTree.FromPolygons(V.tolist(),tri.tolist(),all_triangles=True)
 exterior=(np.abs(V[:,0])<.035)&(V[:,2]>-.09)&(V[:,2]<-.048)&(V[:,1]<-.014)&(N[:,1]<-.15)
 for i in np.nonzero(exterior)[0]:
  p=V[i];h,_,_,_=tree.ray_cast(Vector((p[0],-.3,p[2])),Vector((0,1,0)),.6)
  if h is not None and abs(h[1]-p[1])<.0006 and values[i,:3].min()<.999:
   values[i,:3]=1;ao_cleared+=1
 ao.data.foreach_set('color',values.ravel())
report={'source':str(source),'source_sha256':source_sha,'head_targets':len(keys)-1,
 'iterations':iterations,'radius_mm':radius*1000,'fold_triangles_before':bad_before,'fold_triangles_after':bad_after,
 'seed_count':len(seeds),'edited_vertices':len(ring),'max_neutral_move_mm':float(max_move*1000),
 'max_morph_delta_change_mm':max_delta_change*1000,'degenerate_before':before_degenerate,'degenerate_after':after_degenerate,
 'contact_vertices_moved':int((np.linalg.norm(offset,axis=1)[contact]>1e-10).sum()),
 'exterior_lip_ao_vertices_cleared':ao_cleared}
sc=bpy.context.scene
meshes=[o for o in bpy.data.objects if o.type=='MESH']
def pose(weights):
 for ob in meshes:
  if ob.data.shape_keys:
   for k in ob.data.shape_keys.key_blocks[1:]:k.value=weights.get(k.name,0)
pose({});sc.camera=bpy.data.objects['CAM-Multiview-front']
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Lip_Repair.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set(ob.type=='MESH' or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Lip_Repair_raw.glb'),export_format='GLB',use_selection=True,
 export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,
 export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False)
for view in ['front','left-profile']:
 sc.camera=bpy.data.objects['CAM-Multiview-'+view];sc.render.filepath=str(out/('neutral-'+view+'.png'));bpy.ops.render.render(write_still=True)
cam=bpy.data.objects['CAM-Multiview-front'];cam.location=(0,-1,-.067)
cam.rotation_euler=(Vector((0,0,-.067))-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.075
sc.camera=cam;sc.render.resolution_x=1000;sc.render.resolution_y=700
for name,weights in [('neutral',{}),('smile50',{'AU12_B':.5}),('jaw50',{'AU26_B':.5}),('press50',{'AU24_B':.5})]:
 pose(weights);sc.render.filepath=str(out/(name+'-mouth.png'));bpy.ops.render.render(write_still=True)
report['source_unchanged']=hashlib.sha256(source.read_bytes()).hexdigest()==source_sha
assert report['source_unchanged'];assert report['contact_vertices_moved']==0
(out/'lip-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if not isinstance(v,list)}))
print('FOLDS',len(bad_before),len(bad_after))
