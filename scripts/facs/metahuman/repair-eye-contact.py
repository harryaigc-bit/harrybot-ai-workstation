"""Seat the contact shell on the globe in all poses; prevent it painting over lids.
Blender -- SOURCE.blend FRESH_OUTPUT_DIR
Export must set MH_Eyelashes=MASK:0.2 to reject translucent card backgrounds.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source));bpy.context.view_layer.update()
def co(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
head=bpy.data.objects['Head'];head_before=[co(k.data) for k in head.data.shape_keys.key_blocks]
shell=bpy.data.objects['GEO-EyeOcclusion'];keys=shell.data.shape_keys.key_blocks;spheres={}
for side,sign in [('L',1),('R',-1)]:
 eye=bpy.data.objects['GEO-Eye-'+side];V=np.array([eye.matrix_world@v.co for v in eye.data.vertices]);center=(V.min(0)+V.max(0))/2
 radius=float(np.median(np.linalg.norm(V-center,axis=1)));spheres[sign]=(center,radius)
changes=[]
for key in keys:
 old=co(key.data);new=old.copy()
 for sign,(center,radius) in spheres.items():
  ids=np.nonzero(np.sign(old[:,0])==sign)[0];q=old[ids];r2=(q[:,0]-center[0])**2+(q[:,2]-center[2])**2
  # Outside the globe silhouette, place the patch behind the head. Within it,
  # it is just 0.08 mm ahead of the wet eye surface, never a plate over skin.
  new[ids,1]=center[1]-np.sqrt(np.maximum(radius*radius-r2,0))-.00008
 key.data.foreach_set('co',new.astype(np.float32).ravel());key.value=0
 changes.append({'pose':key.name,'max_move_mm':float(np.linalg.norm(new-old,axis=1).max()*1000)})
shell.data.vertices.foreach_set('co',co(keys[0].data).astype(np.float32).ravel());shell.data.update()
# The lower contact should be a fine wet rim. The original 0.85 opaque broad
# band covered the lower lid after the aperture fit; reduce its optical density.
attr=shell.data.color_attributes['Occlusion'];a=np.empty(len(attr.data)*4,np.float32);attr.data.foreach_get('color',a);a=a.reshape(-1,4);a[:,3]*=.7;attr.data.foreach_set('color',a.ravel())
mat=bpy.data.materials['MH_Eye'];node=next(n for n in mat.node_tree.nodes if n.type=='TEX_IMAGE');im=node.image;w,h=im.size
a=np.empty(w*h*4,np.float32);im.pixels.foreach_get(a);a=a.reshape(h,w,4);yy,xx=np.mgrid[:h,:w];r=np.sqrt(((xx+.5)/w-.473799496)**2+((yy+.5)/h-.505034121)**2)
weight=np.clip((.175-r)/.012,0,1);a[:,:,:3]*=(1-.28*weight[:,:,None])
image=bpy.data.images.new('eye_basecolor_reference_dark',w,h,alpha=True);image.colorspace_settings.name=im.colorspace_settings.name;image.pixels.foreach_set(a.ravel());image.filepath_raw=str(out/'eye_basecolor_reference.png');image.file_format='PNG';image.save();image.pack();node.image=image
bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Coat Weight'].default_value=0;bs.inputs['IOR'].default_value=1.376;bs.inputs['Roughness'].default_value=.09
assert all(np.array_equal(v,co(k.data)) for v,k in zip(head_before,head.data.shape_keys.key_blocks))
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Eye_Contact.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Eye_Contact_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'shell_poses':changes,'head_poses_unchanged':True,'iris_rgb_multiplier':.72,'shell_alpha_multiplier':.7,'status':'candidate; must verify eye opening, closure, gaze and recalibrate surrounding skin'}
assert report['source_unchanged'];(out/'eye-contact-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
