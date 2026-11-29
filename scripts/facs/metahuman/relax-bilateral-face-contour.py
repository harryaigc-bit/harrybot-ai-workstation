"""Fair both cheek-to-jaw surfaces into continuous arcs.
Blender -- SOURCE.blend FRESH_OUTPUT_DIR. Fixed reference camera and topology.
All relative head morph displacements are preserved; no camera changes.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source))
head=bpy.data.objects['Head'];me=head.data;keys=me.shape_keys.key_blocks
def co(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
V=co(keys[0].data);x,y,z=V.T
# Broader transition than r47: avoid introducing a second crease at the edge
# of a small displacement brush. Keep mouth, centre chin and ear stationary.
weight=np.exp(-.5*((np.abs(x)-.047)/.024)**2-.5*((y-.026)/.040)**2-.5*((z+.078)/.030)**2)
weight*=smooth((np.abs(x)-.023)/.018)*smooth((z+.128)/.020)*(1-smooth((z+.045)/.020))
weight*=smooth((y+.018)/.018)*(1-smooth((y-.070)/.030))
# Restrict smoothing to externally visible skin; an Euclidean brush also
# reaches the oral cavity beneath the cheek and must not collapse it.
from mathutils import Vector
from mathutils.bvhtree import BVHTree
me.calc_loop_triangles()
tri_visibility=np.array([t.vertices[:] for t in me.loop_triangles])
tree=BVHTree.FromPolygons(V.tolist(),tri_visibility.tolist(),all_triangles=True)
external=np.zeros(len(V),bool)
for camera in [np.array(bpy.context.scene.camera.location),np.array([.7,.02,-.04]),np.array([-.7,.02,-.04]),np.array([.5,-.5,-.04]),np.array([-.5,-.5,-.04])]:
 for i in np.flatnonzero(weight>1e-8):
  direction=V[i]-camera;length=np.linalg.norm(direction)
  hit,_,_,_=tree.ray_cast(Vector(camera),Vector(direction/length),float(length+.001))
  if hit is not None and np.linalg.norm(np.array(hit)-V[i])<.00025:external[i]=True
weight*=external
new=V.copy()
edges=np.array([e.vertices[:] for e in me.edges]);a=np.r_[edges[:,0],edges[:,1]];b=np.r_[edges[:,1],edges[:,0]];degree=np.bincount(a,minlength=len(V))
def laplace(p):
 return np.column_stack([np.bincount(a,weights=p[b,i],minlength=len(V))/np.maximum(degree,1) for i in range(3)])-p
before_curve=np.linalg.norm(laplace(V),axis=1)
for _ in range(30):
 new+=.3*weight[:,None]*laplace(new)
after_curve=np.linalg.norm(laplace(new),axis=1)
delta=new-V;d=np.linalg.norm(delta,axis=1);print('LARGEST '+json.dumps([{'id':int(i),'position':V[i].tolist(),'delta_mm':(delta[i]*1000).tolist(),'degree':int(degree[i])} for i in np.argsort(d)[-5:]]));moved=np.linalg.norm(delta,axis=1)>1e-9;assert not moved[np.abs(x)<=.023].any();assert np.linalg.norm(delta,axis=1).max()<.005
me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles]);normal=lambda p:np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]])
n0,n1=normal(V),normal(new);flips=np.flatnonzero(np.einsum('ij,ij->i',n0,n1)<0)
print('FLIPPED '+json.dumps([{'face':int(i),'ids':tri[i].tolist(),'before':V[tri[i]].tolist(),'weight':weight[tri[i]].tolist()} for i in flips[:10]]))
assert not len(flips)
maxerr=0
for key in keys:
 old=co(key.data);updated=(old+delta).astype(np.float32)
 if key!=keys[0]:maxerr=max(maxerr,float(np.abs((updated-new.astype(np.float32))-(old-V)).max()))
 key.data.foreach_set('co',updated.ravel());key.value=0
me.vertices.foreach_set('co',new.astype(np.float32).ravel());me.update()
N=np.zeros_like(V)
for j in range(3):np.add.at(N,tri[:,j],n1)
N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-15);lv=np.array([l.vertex_index for l in me.loops]);cn=np.array([n.vector[:] for n in me.corner_normals]);cn[moved[lv]]=N[lv[moved[lv]]];me.normals_split_custom_set(cn.tolist());assert maxerr<6e-8
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Bilateral_Contour.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Bilateral_Contour_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'review_request':'Both sides need continuous cheek-to-jaw arcs, without angular corners','anatomical_side':'bilateral','moved_vertices':int(moved.sum()),'max_displacement_mm':float(np.linalg.norm(delta,axis=1).max()*1000),'morph_delta_error_m':maxerr,'reversed_neutral_faces':0,'head_targets':len(keys)-1,'weighted_laplacian_before_mm':float(np.sum(before_curve*weight)/weight.sum()*1000),'weighted_laplacian_after_mm':float(np.sum(after_curve*weight)/weight.sum()*1000),'sides':{s:{'moved_vertices':int(np.count_nonzero(moved&mask)),'max_displacement_mm':float(d[mask].max()*1000),'weighted_laplacian_before_mm':float(np.sum(before_curve[mask]*weight[mask])/weight[mask].sum()*1000),'weighted_laplacian_after_mm':float(np.sum(after_curve[mask]*weight[mask])/weight[mask].sum()*1000)} for s,mask in [('left',x>0),('right',x<0)]},'status':'candidate; geometry smoothness is not final visual acceptance'}
assert report['source_unchanged'];(out/'bilateral-contour-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))




