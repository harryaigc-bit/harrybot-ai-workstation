"""Apply measured lateral silhouette offsets in the fixed portrait camera.
Blender -- SOURCE.blend OUTLINE_MEASUREMENT.json FRESH_OUTPUT_DIR
Interior fade and unseen depth remain modeling assumptions; no camera changes.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
source,measurement,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source));sc=bpy.context.scene;cam=sc.camera
assert cam.data.type=='PERSP' and abs(cam.data.lens-85)<.01
def co(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
head=bpy.data.objects['Head'];me=head.data;keys=me.shape_keys.key_blocks;V=co(keys[0].data);C=np.array(cam.location);f=1312*cam.data.lens/cam.data.sensor_width
depth=V[:,1]-C[1];u=656+(V[:,0]-C[0])*f/depth;v=599.5-(V[:,2]-C[2])*f/depth
data=json.loads(measurement.read_text());rows=np.array([r['y'] for r in data['rows']]);shift=-np.array([r['signed_error_px'] for r in data['rows']])
px=np.where(u<665,np.interp(v,rows,shift[:,0]),np.interp(v,rows,shift[:,1]))
mask=smooth((v-680)/60)*(1-smooth((v-1000)/100))*smooth((np.abs(u-665)-140)/50)
delta=np.zeros_like(V);delta[:,0]=px*depth/f*mask;new=V+delta;assert np.linalg.norm(delta,axis=1).max()<.005
me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles]);normal=lambda p:np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]])
n0,n1=normal(V),normal(new);flips=int((np.einsum('ij,ij->i',n0,n1)<0).sum());assert flips==0,flips
err=0
for k in keys:
 old=co(k.data);updated=(old+delta).astype(np.float32)
 if k!=keys[0]:err=max(err,float(np.abs((updated-new.astype(np.float32))-(old-V)).max()))
 k.data.foreach_set('co',updated.ravel());k.value=0
me.vertices.foreach_set('co',new.astype(np.float32).ravel());me.update();moved=np.linalg.norm(delta,axis=1)>1e-9
N=np.zeros_like(V)
for j in range(3):np.add.at(N,tri[:,j],n1)
N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-15);lv=np.array([l.vertex_index for l in me.loops]);cn=np.array([n.vector[:] for n in me.corner_normals]);cn[moved[lv]]=N[lv[moved[lv]]];me.normals_split_custom_set(cn.tolist());assert err<6e-8
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Portrait_Silhouette.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Portrait_Silhouette_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'measurement':str(measurement),'moved_vertices':int(moved.sum()),'max_offset_mm':float(np.linalg.norm(delta,axis=1).max()*1000),'morph_delta_error_m':err,'flipped_faces':flips,'head_targets':len(keys)-1,'status':'candidate; recapture silhouette and reproject skin before acceptance'}
assert report['source_unchanged'];(out/'silhouette-fit-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
