"""Small source-registered mouth placement refinement, preserving morph deltas.

Blender background: -- SOURCE.blend OUT_DIR
Manual frontal landmarks are approximate (+/-3 px), not an automatic image fit.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
from mathutils import Vector
source,out=map(lambda x:Path(x).resolve(),sys.argv[sys.argv.index('--')+1:])
out.mkdir(parents=True,exist_ok=True)
assert not (out/'MH_Mouth_Fit.blend').exists()
sha=hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source))
def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
def falloff(x,inner,outer):
 t=np.clip((np.abs(x)-inner)/(outer-inner),0,1);return 1-t*t*(3-2*t)
def offset(V):
 dz=V[:,2]+.0684
 weight=falloff(V[:,0],.027,.050)*falloff(dz,.013,.027)*falloff(V[:,1]+.01,.04,.07)
 d=np.zeros_like(V)
 d[:,0]=-.07*V[:,0]+.00055
 d[:,2]=.0031+np.where(dz>=0,-.20,.06)*dz
 return d*weight[:,None]
reports=[]
for name in ['Head','GEO-Teeth']:
 ob=bpy.data.objects[name];keys=ob.data.shape_keys.key_blocks;V=co(keys[0]);d=offset(V)
 max_error=0
 for key in keys:
  original=co(key);updated=(original+d).astype(np.float32)
  if key.name!='Basis':max_error=max(max_error,float(np.max(np.abs((updated-(V+d).astype(np.float32))-(original-V)))))
  key.data.foreach_set('co',updated.ravel());key.value=0
 ob.data.vertices.foreach_set('co',(V+d).astype(np.float32).ravel());ob.data.update()
 # Update custom normals in the changed volume; UVs and all vertex indices stay fixed.
 me=ob.data;me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles]);P=V+d
 f=np.cross(P[tri[:,1]]-P[tri[:,0]],P[tri[:,2]]-P[tri[:,0]]);norm=np.zeros_like(P)
 for j in range(3):np.add.at(norm,tri[:,j],f)
 norm/=np.maximum(np.linalg.norm(norm,axis=1,keepdims=True),1e-15)
 lv=np.array([l.vertex_index for l in me.loops]);cn=np.array([n.vector[:] for n in me.corner_normals]);changed=np.linalg.norm(d,axis=1)>1e-9
 cn[changed[lv]]=norm[lv[changed[lv]]];me.normals_split_custom_set(cn.tolist())
 beforef=np.cross(V[tri[:,1]]-V[tri[:,0]],V[tri[:,2]]-V[tri[:,0]])
 assert int((np.linalg.norm(f,axis=1)<1e-12).sum())<=int((np.linalg.norm(beforef,axis=1)<1e-12).sum())
 assert max_error<3e-8
 reports.append({'mesh':name,'max_move_mm':float(np.linalg.norm(d,axis=1).max()*1000),'morph_delta_max_error_m':max_error,'vertices_moved':int(changed.sum())})
sc=bpy.context.scene;sc.camera=bpy.data.objects['CAM-Multiview-front']
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Mouth_Fit.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set(ob.type=='MESH' or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=bpy.data.objects['Head']
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Mouth_Fit_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,
 export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,
 export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False)
for view in ['front','left-profile','right-profile']:
 sc.camera=bpy.data.objects['CAM-Multiview-'+view];sc.render.filepath=str(out/('neutral-'+view+'.png'));bpy.ops.render.render(write_still=True)
cam=bpy.data.objects['CAM-Multiview-front'];cam.location=(0,-1,-.067)
cam.rotation_euler=(Vector((0,0,-.067))-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=.075
sc.camera=cam;sc.render.resolution_x=1000;sc.render.resolution_y=700
for name,weights in [('neutral',{}),('smile50',{'AU12_B':.5}),('jaw50',{'AU26_B':.5}),('press50',{'AU24_B':.5})]:
 for ob in bpy.data.objects:
  if ob.type=='MESH' and ob.data.shape_keys:
   for k in ob.data.shape_keys.key_blocks[1:]:k.value=weights.get(k.name,0)
 sc.render.filepath=str(out/(name+'-mouth.png'));bpy.ops.render.render(write_still=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,
 'reference_policy':'original front; inferred profiles are soft depth guidance',
 'manual_registered_landmarks_px':{'reference_corners':[[578,807],[759,809]],'candidate_before_corners':[[569,825],[763,826]],
 'reference_mid_contact':[670,807],'candidate_before_mid_contact':[666,820],'uncertainty_px':3},
 'adjustment':{'width_factor':.93,'shift_x_mm':.55,'shift_z_mm':3.1,'upper_height_factor':.8,'lower_height_factor':1.06},
 'meshes':reports,'limitation':'manual low-dimensional refinement, not automatic fitting or a likeness certificate'}
assert report['source_unchanged'];(out/'mouth-fit-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps(report))
