"""Refine lash coverage and brow placement against the fixed frontal reference.
Blender -- SOURCE.blend FRESH_OUTPUT_DIR. All head poses remain unchanged.
"""
import bpy,numpy as np,sys,json,hashlib
from pathlib import Path
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source))
def co(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
head=bpy.data.objects['Head'];before=[co(k.data) for k in head.data.shape_keys.key_blocks]
for name,alpha_scale in [('MH_Eyelashes',1),('MH_Eyebrows',.55)]:
 mat=bpy.data.materials[name];node=next(n for n in mat.node_tree.nodes if n.type=='TEX_IMAGE');im=node.image;w,h=im.size
 a=np.empty(w*h*4,np.float32);im.pixels.foreach_get(a);a=a.reshape(h,w,4)
 if name=='MH_Eyelashes':
  # Keep antialiased coverage; discard the weak background instead of turning
  # every partially covered texel into an opaque polygon with alpha MASK.
  a[:,:,3]=np.clip((a[:,:,3]-.035)/.965,0,1)**1.5
 else:
  a[:,:,3]*=alpha_scale;a[:,:,:3]*=np.array([1,.84,.72])
 tex=bpy.data.images.new(name+'_reference_coverage',w,h,alpha=True);tex.colorspace_settings.name=im.colorspace_settings.name;tex.pixels.foreach_set(a.ravel());tex.filepath_raw=str(out/(name+'.png'));tex.file_format='PNG';tex.save();tex.pack();node.image=tex
 bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Roughness'].default_value=.85;bs.inputs['Specular IOR Level'].default_value=.1
brow=bpy.data.objects['GEO-Eyebrows'];keys=brow.data.shape_keys.key_blocks;V=co(keys[0].data);C=np.array(bpy.context.scene.camera.location);f=1312*85/36;d=V[:,1]-C[1];u=656+(V[:,0]-C[0])*f/d
# Match the reference's shorter lateral tails; preserve the medial brow roots.
target=np.where(u<656,620+(u-620)*(168/190),716+(u-716)*(160/180));offset=np.zeros_like(V);offset[:,0]=(target-u)*d/f
for key in keys:key.data.foreach_set('co',(co(key.data)+offset).astype(np.float32).ravel());key.value=0
brow.data.vertices.foreach_set('co',co(keys[0].data).astype(np.float32).ravel());brow.data.update()
assert all(np.array_equal(v,co(k.data)) for v,k in zip(before,head.data.shape_keys.key_blocks))
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Eye_Framing.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Eye_Framing_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'head_poses_unchanged':True,'brow_poses':len(keys)-1,'brow_max_move_mm':float(np.linalg.norm(offset,axis=1).max()*1000),'brow_alpha_scale':.55,'lash_alpha_floor':.035,'status':'candidate: verify before use'}
assert report['source_unchanged'];(out/'eye-framing-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
