"""Continuous brow/temple/cheek/jaw fairing, evaluated as a 3D surface.

Blender -- SOURCE.blend FRESH_OUTPUT_DIR. Retains topology, UVs, named features,
relative FACS displacements and editable groom. Depth changes are inferred from
the supporting profile views; the frontal photo does not measure facial depth.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source))
head=bpy.data.objects['Head'];me=head.data;keys=me.shape_keys.key_blocks
def co(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
V=co(keys[0].data);x,y,z=V.T;me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles]);E=np.array([e.vertices[:] for e in me.edges]);a=np.r_[E[:,0],E[:,1]];b=np.r_[E[:,1],E[:,0]];degree=np.maximum(np.bincount(a,minlength=len(V)),1)
def mean(p):return np.column_stack([np.bincount(a,weights=p[b,j],minlength=len(V))/degree for j in range(p.shape[1])])
temple=np.exp(-.5*((np.abs(x)-.054)/.023)**2-.5*((y-.020)/.032)**2-.5*((z-.016)/.033)**2)
cheek=np.exp(-.5*((np.abs(x)-.045)/.018)**2-.5*((y-.009)/.034)**2-.5*((z+.047)/.027)**2)
jaw=np.exp(-.5*((np.abs(x)-.043)/.021)**2-.5*((y-.035)/.034)**2-.5*((z+.087)/.020)**2)
forehead=np.exp(-.5*(x/.045)**2-.5*((y+.006)/.020)**2-.5*((z-.035)/.024)**2)*smooth((z-.008)/.012)
submental=np.exp(-.5*(x/.032)**2-.5*((y-.021)/.028)**2-.5*((z+.110)/.018)**2)
weight=1-(1-temple)*(1-cheek)*(1-jaw)*(1-forehead)*(1-submental)
weight*=smooth((z+.130)/.020)*(1-smooth((z-.075)/.025))*(1-smooth((y-.070)/.025))
weight*=1-(1-smooth((np.abs(x)-.020)/.016))*(1-smooth((z-.010)/.018))*smooth((z+.112)/.026)
ear=smooth((np.abs(x)-.055)/.012)*smooth((y-.040)/.017)*(1-smooth((z-.006)/.020));weight*=1-ear
# Lock eyelid contact, lip contours and central nose. Smooth the protective
# boundary itself so the repair cannot introduce a new circular ridge.
curves=json.loads(Path('D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r7/identity-curve-map.json').read_text())['curves']
feature_ids=sorted(set(i for name,c in curves.items() if name.startswith('crv_') and ('eyelid' in name or 'lip' in name) for i in c['head_ids']))
dist=np.full(len(V),np.inf)
for p in V[feature_ids]:dist=np.minimum(dist,np.linalg.norm(V-p,axis=1))
weight*=smooth((dist-.003)/.008)
tree=BVHTree.FromPolygons(V.tolist(),tri.tolist(),all_triangles=True);external=np.zeros(len(V),bool)
for camera in [[0,-.75,0],[.55,-.55,0],[-.55,-.55,0],[.75,.025,-.025],[-.75,.025,-.025],[0,-.4,.65]]:
 camera=np.array(camera)
 for i in np.flatnonzero(weight>1e-7):
  ray=V[i]-camera;length=np.linalg.norm(ray);hit,_,_,_=tree.ray_cast(Vector(camera),Vector(ray/length),float(length+.001))
  if hit is not None and np.linalg.norm(np.array(hit)-V[i])<.0003:external[i]=True
# A binary visibility edge caused r57's one reversed ear triangle. Erode and
# diffuse its support across graph neighbours before any position update.
support=external.astype(float)
for _ in range(5):support=np.minimum(support,mean(support[:,None])[:,0])
weight*=smooth(support)
new=V.copy()
for _ in range(24):new+=.28*weight[:,None]*(mean(new)-new)
# Add shallow, broad convexity rather than only shrinking angular planes.
# Ray-aligned displacement preserves the registered front projection of this
# volume component; fairing above is independently measured in the report.
bulge=-.0016*np.exp(-.5*(x/.040)**2-.5*((z-.041)/.022)**2)
bulge+=.0012*np.exp(-.5*(x/.043)**2-.5*((z-.014)/.010)**2)
bulge-=.0018*np.exp(-.5*((np.abs(x)-.043)/.017)**2-.5*((z+.025)/.023)**2)
bulge*=weight*(1-smooth((y-.022)/.040))
C=np.array(bpy.context.scene.camera.location);depth=V[:,1]-C[1]
new[:,1]+=bulge;new[:,0]+=(x-C[0])*bulge/depth;new[:,2]+=(z-C[2])*bulge/depth
delta=new-V;movement=np.linalg.norm(delta,axis=1);assert movement.max()<.005
normal=lambda p:np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]])
n0,n1=normal(V),normal(new);flips=np.flatnonzero(np.einsum('ij,ij->i',n0,n1)<0)
print('GEOMETRY',json.dumps({'max_mm':float(movement.max()*1000),'flips':flips.tolist()}));assert not len(flips)
max_error=0
for k in keys:
 old=co(k.data);updated=(old+delta).astype(np.float32)
 if k!=keys[0]:max_error=max(max_error,float(np.abs((updated-new.astype(np.float32))-(old-V)).max()))
 k.data.foreach_set('co',updated.ravel());k.value=0
me.vertices.foreach_set('co',new.astype(np.float32).ravel());me.update();moved=movement>1e-9
norm=np.zeros_like(V)
for j in range(3):np.add.at(norm,tri[:,j],n1)
norm/=np.maximum(np.linalg.norm(norm,axis=1,keepdims=True),1e-15);lv=np.array([l.vertex_index for l in me.loops]);cn=np.array([n.vector[:] for n in me.corner_normals]);cn[moved[lv]]=norm[lv[moved[lv]]];me.normals_split_custom_set(cn.tolist())
assert max_error<6e-8
# Transfer rest correction to eyebrow meshes and to whole hair strands from
# their scalp roots, preserving every relative strand shape and FACS delta.
kd=KDTree(len(V))
for i,p in enumerate(V):kd.insert(p,i)
kd.balance()
def field(points):
 d=np.zeros_like(points)
 for i,p in enumerate(points):
  near=kd.find_n(p,4);ids=[n[1] for n in near];w=1/np.maximum([n[2] for n in near],.00001)**2;w/=w.sum();d[i]=w@delta[ids]
 return d
follower_reports=[]
for name in ['GEO-Eyebrows','GEO-Eyelashes']:
 ob=bpy.data.objects[name];ks=ob.data.shape_keys.key_blocks;B=co(ks[0].data);shift=field(B)
 for k in ks:k.data.foreach_set('co',(co(k.data)+shift).astype(np.float32).ravel());k.value=0
 ob.data.vertices.foreach_set('co',(B+shift).astype(np.float32).ravel());ob.data.update();follower_reports.append({'name':name,'max_shift_mm':float(np.linalg.norm(shift,axis=1).max()*1000)})
hair=bpy.data.objects['GEO-Reference-Short-Strands'];H=co(hair.data.vertices).reshape(-1,18,3);roots=H[:,:3].mean(1);shift=field(roots);hair.data.vertices.foreach_set('co',(H+shift[:,None,:]).astype(np.float32).ravel());hair.data.update()
def project(p):return np.column_stack((656+(p[:,0]-C[0])*1312*85/36/(p[:,1]-C[1]),599.5-(p[:,2]-C[2])*1312*85/36/(p[:,1]-C[1])))
pixel_move=np.linalg.norm(project(new)-project(V),axis=1);before_lap=np.linalg.norm(mean(V)-V,axis=1);after_lap=np.linalg.norm(mean(new)-new,axis=1)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'moved_vertices':int(moved.sum()),'max_displacement_mm':float(movement.max()*1000),'reversed_neutral_triangles':0,'max_relative_morph_error_m':max_error,'head_morphs':len(keys)-1,'feature_curve_max_displacement_mm':float(movement[feature_ids].max()*1000),'weighted_laplacian_before_mm':float(np.sum(before_lap*weight)/weight.sum()*1000),'weighted_laplacian_after_mm':float(np.sum(after_lap*weight)/weight.sum()*1000),'frontal_vertex_shift_px_percentiles':np.percentile(pixel_move[moved],[50,95,100]).tolist(),'followers':follower_reports,'max_groom_root_shift_mm':float(np.linalg.norm(shift,axis=1).max()*1000),'status':'geometric candidate; must inspect frontal identity and both oblique/profile views, gray and textured','depth_policy':'Inferred surface volume, not measured by the frontal reference'}
assert report['source_unchanged'];bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Facial_Volume.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Facial_Volume.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
(out/'facial-volume-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
