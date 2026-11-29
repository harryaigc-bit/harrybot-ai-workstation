"""Reduce excessive upper-vermilion overhang while retaining the frontal curves.

Blender: -- SOURCE.blend CURVE_MAP.json FRESH_OUTPUT_DIR [strength=.75]
Depth is inferred from profile guidance, not measured from the single frontal photo.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
args=sys.argv[sys.argv.index('--')+1:];source,mapping,out=map(lambda p:Path(p).resolve(),args[:3]);strength=float(args[3]) if len(args)>3 else .75
assert not out.exists();out.mkdir(parents=True);sha=hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source));sc=bpy.context.scene;camera=sc.camera;head=bpy.data.objects['Head'];me=head.data;keys=me.shape_keys.key_blocks
def co(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
V=co(keys[0].data);curves=json.loads(mapping.read_text())['curves']
def curve(names):
 p=V[list(set(i for n in names for i in curves[n]['head_ids']))];return p[np.argsort(p[:,0])]
outer=curve(['crv_lip_upper_outer_l','crv_lip_upper_outer_r','crv_lip_philtrum_l','crv_lip_philtrum_r'])
inner=curve(['crv_lip_upper_inner_l','crv_lip_upper_inner_r'])
x,y,z=V.T;zi=np.interp(x,inner[:,0],inner[:,2]);zo=np.interp(x,outer[:,0],outer[:,2]);yi=np.interp(x,inner[:,0],inner[:,1]);yo=np.interp(x,outer[:,0],outer[:,1])
h=np.clip((z-zi)/np.maximum(zo-zi,.0005),0,1);front=(1-h)*yi+h*yo-.0018*np.sin(np.pi*h)
fade=np.clip((.023-np.abs(x))/.006,0,1);fade=fade*fade*(3-2*fade)
dy=np.minimum(np.maximum(front-y,0)*strength,.004)*np.sin(np.pi*h)*fade
dy[(z<=zi)|(z>=zo)|(zo-zi<.001)]=0
# Projective depth move keeps each original frontal vertex coordinate fixed.
delta=np.zeros_like(V);delta[:,1]=dy;ratio=(y+dy-camera.location.y)/(y-camera.location.y)
delta[:,0]=(x-camera.location.x)*(ratio-1);delta[:,2]=(z-camera.location.z)*(ratio-1)
new=V+delta;me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles])
normal=lambda p:np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]])
n0=normal(V);n1=normal(new);flips=int((np.einsum('ij,ij->i',n0,n1)<0).sum());assert flips==0,flips
err=0
for k in keys:
 old=co(k.data);updated=(old+delta).astype(np.float32)
 if k!=keys[0]:err=max(err,float(np.abs((updated-new.astype(np.float32))-(old-V)).max()))
 k.data.foreach_set('co',updated.ravel());k.value=0
me.vertices.foreach_set('co',new.astype(np.float32).ravel());me.update();moved=np.linalg.norm(delta,axis=1)>1e-9
N=np.zeros_like(V)
for j in range(3):np.add.at(N,tri[:,j],n1)
N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-15);lv=np.array([l.vertex_index for l in me.loops]);cn=np.array([n.vector[:] for n in me.corner_normals]);cn[moved[lv]]=N[lv[moved[lv]]];me.normals_split_custom_set(cn.tolist())
assert err<3e-8
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Lip_Profile.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set(ob.type=='MESH' or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Lip_Profile_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,
 export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,
 export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False)
for label,cam,pose in [('portrait-front',camera,{}),('left-profile',bpy.data.objects['CAM-Multiview-left-profile'],{}),('smile-front',camera,{'AU12_B':1}),('press-front',camera,{'AU24_B':1})]:
 for ob in bpy.data.objects:
  if ob.type=='MESH' and ob.data.shape_keys:
   for k in ob.data.shape_keys.key_blocks[1:]:k.value=pose.get(k.name,0)
 sc.camera=cam;sc.render.filepath=str(out/(label+'.png'));bpy.ops.render.render(write_still=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'strength':strength,'edited_vertices':int(moved.sum()),'max_depth_move_mm':float(dy.max()*1000),'morph_delta_error_m':err,'flipped_faces':flips,'reference_policy':'frontal projection preserved; profile depth is inferred'}
assert report['source_unchanged'];(out/'lip-profile-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps(report))
