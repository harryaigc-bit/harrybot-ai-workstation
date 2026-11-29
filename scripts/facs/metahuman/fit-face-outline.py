"""Local ear/chin refinement using the fixed 85 mm reference review camera.

Blender: -- SOURCE.blend FRESH_OUTPUT_DIR
All poses receive the same rest-shape offset. Topology and UVs stay fixed.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def co(data):
 v=np.empty(len(data)*3,np.float32);data.foreach_get('co',v);return v.reshape(-1,3).astype(float)
def field(v):
 x,y,z=v.T;d=np.zeros_like(v)
 ear=smooth((np.abs(x)-.063)/.012)*smooth((y-.044)/.015)*smooth((z+.068)/.016)*(1-smooth((z-.012)/.022))
 d[:,0]=-.003*np.sign(x)*ear
 d[:,2]=-.12*(z+.048)*ear
 chin=smooth((-z-.077)/.023)*(1-smooth((-z-.122)/.033))*(1-smooth((y-.026)/.049))*(1-smooth((np.abs(x)-.045)/.030))
 d[:,2]+=.0055*chin
 return d
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:])
assert not out.exists();out.mkdir(parents=True);sha=hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source));sc=bpy.context.scene;camera=sc.camera
assert camera.data.type=='PERSP' and abs(camera.data.lens-85)<.01
reports=[]
for ob in bpy.data.objects:
 if ob.type!='MESH':continue
 me=ob.data;keys=me.shape_keys.key_blocks if me.shape_keys else None
 V=co(keys[0].data if keys else me.vertices)
 mw=np.array(ob.matrix_world);world=V@mw[:3,:3].T+mw[:3,3];delta_world=field(world);delta=delta_world@np.linalg.inv(mw[:3,:3]).T
 moved=np.linalg.norm(delta,axis=1)>1e-10
 if not moved.any():continue
 me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles]);new=V+delta
 normal=lambda p:np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]])
 oldn=normal(V);newn=normal(new);olddeg=int((np.linalg.norm(oldn,axis=1)<1e-12).sum());newdeg=int((np.linalg.norm(newn,axis=1)<1e-12).sum())
 flips=int((np.einsum('ij,ij->i',oldn,newn)<0).sum());assert newdeg<=olddeg;assert flips==0,(ob.name,flips)
 err=0
 if keys:
  for k in keys:
   original=co(k.data);updated=(original+delta).astype(np.float32)
   if k!=keys[0]:err=max(err,float(np.max(np.abs((updated-new.astype(np.float32))-(original-V)))))
   k.data.foreach_set('co',updated.ravel());k.value=0
 me.vertices.foreach_set('co',new.astype(np.float32).ravel());me.update()
 if ob.name in ['Head','GEO-Teeth']:
  norm=np.zeros_like(V)
  for j in range(3):np.add.at(norm,tri[:,j],newn)
  norm/=np.maximum(np.linalg.norm(norm,axis=1,keepdims=True),1e-15)
  lv=np.array([l.vertex_index for l in me.loops]);cn=np.array([n.vector[:] for n in me.corner_normals]);cn[moved[lv]]=norm[lv[moved[lv]]];me.normals_split_custom_set(cn.tolist())
 assert err<6e-8
 reports.append({'mesh':ob.name,'vertices_moved':int(moved.sum()),'max_offset_mm':float(np.linalg.norm(delta_world,axis=1).max()*1000),'morph_delta_error_m':err,'flips':flips,'degenerate_before':olddeg,'degenerate_after':newdeg})
assert len(bpy.data.objects['Head'].data.shape_keys.key_blocks)==133
bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Outline_Fit.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set(ob.type=='MESH' or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=bpy.data.objects['Head']
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Outline_Fit_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,
 export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,
 export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False)
for name,cam,weights in [('portrait-front',camera,{}),('left-profile',bpy.data.objects['CAM-Multiview-left-profile'],{}),('jaw-front',camera,{'AU26_B':1}),('smile-front',camera,{'AU12_B':1})]:
 for ob in bpy.data.objects:
  if ob.type=='MESH' and ob.data.shape_keys:
   for k in ob.data.shape_keys.key_blocks[1:]:k.value=weights.get(k.name,0)
 sc.camera=cam;sc.render.filepath=str(out/(name+'.png'));bpy.ops.render.render(write_still=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'head_targets':132,'parameters':{'ear_tuck_mm':3,'ear_height_scale':.88,'ear_anchor_z_m':-.048,'chin_raise_mm':5.5},'meshes':reports,'status':'intermediate candidate; identity acceptance pending'}
assert report['source_unchanged'];(out/'outline-fit-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps(report))
