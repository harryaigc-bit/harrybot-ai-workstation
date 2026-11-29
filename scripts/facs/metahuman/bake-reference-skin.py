"""Bake calibrated front-photo colour into the existing facial UV map.

Blender: -- SOURCE.blend REFERENCE.png FRESH_OUTPUT_DIR
Uses a low-order lighting estimate on skin-only samples; this is approximate
inverse rendering, not a claim of measured albedo. No geometry or pose edits.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree

def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def linear(rgb):return np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
def sample(image,uv):
 w,h=image.size;pixels=np.empty(w*h*4,np.float32);image.pixels.foreach_get(pixels);pixels=pixels.reshape(h,w,4)
 q=np.clip(uv,0,1)*np.array([w-1,h-1]);lo=np.floor(q).astype(int);hi=np.minimum(lo+1,[w-1,h-1]);t=q-lo
 return ((pixels[lo[:,1],lo[:,0],:3]*(1-t[:,0,None])+pixels[lo[:,1],hi[:,0],:3]*t[:,0,None])*(1-t[:,1,None])
       +(pixels[hi[:,1],lo[:,0],:3]*(1-t[:,0,None])+pixels[hi[:,1],hi[:,0],:3]*t[:,0,None])*t[:,1,None])
def pose_hash():
 h=hashlib.sha256()
 for ob in sorted(bpy.data.objects,key=lambda x:x.name):
  if ob.type=='MESH' and ob.data.shape_keys:
   for k in ob.data.shape_keys.key_blocks:
    a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);h.update(ob.name.encode());h.update(k.name.encode());h.update(a.tobytes())
 return h.hexdigest()
args=sys.argv[sys.argv.index('--')+1:]
source,reference,out=map(lambda p:Path(p).resolve(),args[:3]);calibration=Path(args[3]).resolve() if len(args)>3 else None
bake_size=int(args[4]) if len(args)>4 else 2048
assert bake_size in [2048,4096]
bake_method=args[5] if len(args)>5 else 'cycles'
assert bake_method in ['cycles','analytic']
bake_region=args[6] if len(args)>6 else 'full'
assert bake_region in ['full','nasal']
assert bake_region=='full' or (calibration is not None and bake_method=='analytic')
assert not out.exists();out.mkdir(parents=True)
source_sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source));sc=bpy.context.scene;camera=sc.camera
assert camera.data.type=='PERSP' and abs(camera.data.lens-85)<.01
before_pose=pose_hash();head=bpy.data.objects['Head'];me=head.data;original_uv=me.uv_layers.active;original_uv_name=original_uv.name
uv_before=np.array([d.uv[:] for d in original_uv.data]);uv_hash=hashlib.sha256(uv_before.tobytes()).hexdigest()
V=np.array([v.co[:] for v in me.vertices]);N=np.array([v.normal[:] for v in me.vertices]);me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles])
C=np.array(camera.location);f=1312*camera.data.lens/camera.data.sensor_width;depth=V[:,1]-C[1]
pixels=np.column_stack((656+(V[:,0]-C[0])*f/depth,599.5-(V[:,2]-C[2])*f/depth));UV=np.column_stack((pixels[:,0]/1312,1-pixels[:,1]/1199))
photo=bpy.data.images.load(str(reference),check_existing=True);photo.pack();rgb=linear(sample(photo,UV))
view=C-V;distance=np.linalg.norm(view,axis=1);view/=distance[:,None];facing=np.einsum('ij,ij->i',view,N)
tree=BVHTree.FromPolygons(V.tolist(),tri.tolist(),all_triangles=True);visible=np.zeros(len(V),bool)
for i in np.nonzero((facing>-.1)&(depth>0))[0]:
 hit,_,_,_=tree.ray_cast(Vector(C),Vector(-view[i]),float(distance[i]+.002))
 visible[i]=hit is not None and np.linalg.norm(np.array(hit)-V[i])<.0008
px,py=pixels.T
skin_roi=(((px>460)&(px<860)&(py>310)&(py<425))
          |((px>425)&(px<530)&(py>590)&(py<700))
          |((px>810)&(px<915)&(py>590)&(py<700))
          |((px>590)&(px<740)&(py>875)&(py<915))) & visible & (facing>.5)
assert skin_roi.sum()>60
nx,ny,nz=N.T
SH=np.column_stack((np.ones(len(V)),nx,ny,nz,nx*ny,nx*nz,ny*nz,nx*nx-ny*ny,3*nz*nz-1))
A=SH[skin_roi];observed=rgb[skin_roi];regularization=.1
coef=np.linalg.solve(A.T@A+np.eye(9)*regularization,A.T@observed)
predicted=SH@coef;skin_albedo=np.array([.34,.185,.11])
# Fit brightness, not a separate hue transform at every normal. Independent RGB
# extrapolation produced blue/purple lips, nostrils and jaw boundaries in r13.
# Bound the estimate outside the sampled skin normals; it is not measured light.
luma=np.array([.2126,.7152,.0722]);median_skin=np.median(observed,axis=0)
illumination=np.clip((predicted@luma)/(median_skin@luma),.75,1.3)
gain=np.clip((skin_albedo/median_skin)[None,:]/illumination[:,None],.35,1.5)
# The measured response permits tighter projection around the nasal folds, but
# a tight fade across the entire face stretches front pixels over temples.
broad_fade=smooth((facing-.15)/.5)
nasal=(1-smooth((np.abs(V[:,0])-.018)/.014))*smooth((V[:,2]+.048)/.006)*(1-smooth((V[:,2]+.018)/.012))
blend=(broad_fade*(1-nasal)+smooth((facing-.025)/.18)*nasal)*visible if calibration else broad_fade*visible
# The right jaw was reshaped after earlier colour bakes. A broad grazing-angle
# fallback retains the old painted jaw shadow and makes the rounded surface
# look creased. Recalibrate only its visible frontal transition; leave inferred
# side/ear colour on the authored fallback.
jaw_front=smooth((px-730)/70)*(1-smooth((px-900)/45))*smooth((py-790)/55)*(1-smooth((py-970)/65))
if calibration:
 blend=blend*(1-jaw_front)+visible*jaw_front
blend*=smooth((py-220)/45)*(1-smooth((py-940)/100))*smooth((px-310)/30)*(1-smooth((px-990)/30))
# Do not project the gray backdrop or shirt onto a geometry boundary.
skin_colour=(rgb[:,0]>rgb[:,1]*1.025)&(rgb[:,0]>rgb[:,2]*1.04)
blend*=skin_colour
mat=me.materials[0];base=next(n for n in mat.node_tree.nodes if n.type=='TEX_IMAGE' and n.image and 'basecolor' in n.image.name)
old_image=base.image
lv=np.array([l.vertex_index for l in me.loops]);old_per_loop=linear(sample(old_image,uv_before));old_per_vertex=np.zeros_like(V);count=np.zeros(len(V))
np.add.at(old_per_vertex,lv,old_per_loop);np.add.at(count,lv,1);old_per_vertex/=np.maximum(count[:,None],1)
tone=np.clip(skin_albedo/np.median(old_per_vertex[skin_roi],axis=0),.35,2)
renderer_report=None;pixel_mask=None;clean_image=None;clean_tone=None;lid_mask=np.zeros(len(V));side_mask=np.zeros(len(V))
if calibration:
 def pixels_of(im):
  a=np.empty(im.size[0]*im.size[1]*4,np.float32);im.pixels.foreach_get(a);return a.reshape(im.size[1],im.size[0],4)[:,:,:3]
 black=pixels_of(bpy.data.images.load(str(calibration/'skin-linear-0.png')))
 white=pixels_of(bpy.data.images.load(str(calibration/'skin-linear-1.png')))
 gray=pixels_of(bpy.data.images.load(str(calibration/'skin-linear-0.18.png')))
 reference_rgb=pixels_of(photo);desired=linear(reference_rgb)
 # Exact inverse of Three 0.180 ACESFilmicToneMapping (exposure 1). Matrices
 # below are mathematical rows; the GLSL constructor lists their columns.
 input_mat=np.array([[.59719,.35458,.04823],[.076,.90834,.01566],[.02840,.13383,.83777]])
 output_mat=np.array([[1.60475,-.53108,-.07367],[-.10208,1.10813,-.00605],[-.00327,-.07276,1.07602]])
 y=np.clip(desired@np.linalg.inv(output_mat).T,0,.995)
 a=.983729*y-1;b=.432951*y-.0245786;c=.238081*y+.000090537
 v=(-b-np.sqrt(np.maximum(b*b-4*a*c,0)))/(2*a)
 radiance=np.maximum(v@np.linalg.inv(input_mat).T*.6,0)
 diffuse=np.maximum(white-black,.015)
 albedo=np.clip((radiance*.25-black)/diffuse,.001,.85)
 # Vertex visibility alone cannot prevent background/eye pixels inside a
 # projected triangle from entering its UV bake. Reject them per texel, and
 # reject pixels for which no head response was measured.
 yy,xx=np.mgrid[:1199,:1312];yy=1198-yy
 # Dark brow hairs and lip creases are valid surface colours, although they
 # do not satisfy a red-skin classifier. Within the interior face, trust the
 # measured head response. Keep the colour gate near background boundaries.
 interior=((xx-665)/225)**2+((yy-610)/335)**2<1
 skin_colour=(reference_rgb[:,:,0]>reference_rgb[:,:,1]*1.025)&(reference_rgb[:,:,0]>reference_rgb[:,:,2]*1.04)
 confidence=(skin_colour|interior)&((white-black).max(2)>.025)
 tracking_path=Path(__file__).resolve().parents[3]/'docs/m14/facs-reference-fit-20261105/reference-tracking.json'
 tracking=json.loads(tracking_path.read_text(encoding='utf-8'))
 for side in ['l','r']:
  upper=np.array(tracking['crv_eyelid_upper_'+side]);lower=np.array(tracking['crv_eyelid_lower_'+side])
  if np.linalg.norm(upper[-1]-lower[0])>np.linalg.norm(upper[-1]-lower[-1]):lower=lower[::-1]
  polygon=np.vstack((upper,lower));inside=np.zeros(xx.shape,bool)
  for a,b in zip(polygon,np.roll(polygon,-1,axis=0)):
   inside^=((a[1]>yy)!=(b[1]>yy))&(xx<(b[0]-a[0])*(yy-a[1])/(b[1]-a[1]+1e-12)+a[0])
  inside=np.logical_or.reduce([np.roll(np.roll(inside,dy,0),dx,1) for dx in range(-2,3) for dy in range(-2,3)])
  confidence&=~inside
 confidence=np.logical_and.reduce([np.roll(np.roll(confidence,dy,0),dx,1) for dx in range(-1,2) for dy in range(-1,2)])
 pixel_mask=bpy.data.images.new('Reference-Projection-Confidence',1312,1199,alpha=False);pixel_mask.colorspace_settings.name='Non-Color'
 pixel_mask.pixels.foreach_set(np.dstack((confidence,confidence,confidence,np.ones_like(confidence))).astype(np.float32).ravel());pixel_mask.pack()
 # A rejected projection must fall back to clean authored skin, not a prior
 # bake which already contains gray backdrop or white eye-edge contamination.
 clean_image=bpy.data.images.get('face_basecolor.jpg');assert clean_image is not None
 clean_loop=linear(sample(clean_image,uv_before));clean_vertex=np.zeros_like(V);np.add.at(clean_vertex,lv,clean_loop);clean_vertex/=np.maximum(count[:,None],1)
 clean_tone=np.clip(np.median(old_per_vertex[skin_roi],axis=0)/np.median(clean_vertex[skin_roi],axis=0),.35,2)
 curve_path=Path(__file__).resolve().parents[3]/'docs/m14/facs-reference-fit-20261105/visible-curve-map.json'
 curves=json.loads(curve_path.read_text(encoding='utf-8'))['curves']
 ids=np.array(list(set(i for side in ['l','r'] for i in curves['crv_eyelid_upper_'+side]['head_ids'])))
 distance=np.sqrt(((V[:,None,:]-V[ids][None,:,:])**2).sum(2)).min(1)
 lid_mask=(1-smooth((distance-.002)/.003))*(1-smooth((V[:,1]-.010)/.008))
 lower_ids=np.array(list(set(i for side in ['l','r'] for i in curves['crv_eyelid_lower_'+side]['head_ids'])))
 lower_distance=np.sqrt(((V[:,None,:]-V[lower_ids][None,:,:])**2).sum(2)).min(1)
 lower_mask=(1-smooth((lower_distance-.00045)/.0012))*(1-smooth((V[:,1]-.010)/.008))
 lid_mask=np.maximum(lid_mask,lower_mask)
 # The neutral photograph cannot observe the folded upper lid. Compensation
 # beneath alpha lashes produces painted white streaks when the lid unfolds.
 # Preserve authored, tone-matched skin in that narrow deformation region.
 blend*=1-lid_mask
 ear=smooth((np.abs(V[:,0])-.057)/.010)*smooth((V[:,1]-.040)/.018)*(1-smooth((V[:,2]-.010)/.025))
 blend*=1-ear
 ao_loop=sample(bpy.data.images['scalp_hair_occlusion'],uv_before).mean(1);ao_vertex=np.zeros(len(V));np.add.at(ao_vertex,lv,ao_loop);ao_vertex/=np.maximum(count,1)
 side_mask=np.maximum(ear,1-smooth((facing-.2)/.4))*smooth((ao_vertex-.15)/.6)
 side_mask*=1-jaw_front
 # Replace only desaturated contamination in the old UV map. Replacing the
 # entire fallback with the original skin created a visible side-face seam.
 def match_size(a,height,width):
  if a.shape[:2]==(height,width):return a
  result=np.empty((height,width,a.shape[2]),np.float32);old_h,old_w=a.shape[:2]
  for start in range(0,height,64):
   yy,xx=np.mgrid[start:min(start+64,height),:width];q=np.column_stack(((xx.ravel()+.5)/width*old_w-.5,(yy.ravel()+.5)/height*old_h-.5));lo=np.floor(q).astype(int);t=q-lo;hi=np.clip(lo+1,[0,0],[old_w-1,old_h-1]);lo=np.clip(lo,[0,0],[old_w-1,old_h-1])
   value=(a[lo[:,1],lo[:,0]]*(1-t[:,0,None])+a[lo[:,1],hi[:,0]]*t[:,0,None])*(1-t[:,1,None])+(a[hi[:,1],lo[:,0]]*(1-t[:,0,None])+a[hi[:,1],hi[:,0]]*t[:,0,None])*t[:,1,None]
   result[start:start+yy.shape[0]]=value.reshape(yy.shape[0],width,a.shape[2])
  return result
 old_rgb=linear(pixels_of(old_image));original_rgb=match_size(linear(pixels_of(clean_image)),*old_rgb.shape[:2])*clean_tone
 saturation=(old_rgb[:,:,0]-old_rgb[:,:,2])/np.maximum(old_rgb[:,:,0],.001)
 contamination=(1-smooth((saturation-.18)/.23))*smooth((old_rgb.mean(2)-.025)/.06)
 scalp_ao=match_size(pixels_of(bpy.data.images['scalp_hair_occlusion']),*old_rgb.shape[:2])[:,:,0]
 contamination*=smooth((scalp_ao-.15)/.6)
 fallback_rgb=old_rgb*(1-contamination[:,:,None])+original_rgb*contamination[:,:,None]
 if bake_region=='nasal':
  # A local geometry repair needs a local registration update. Preserve the
  # accepted temple/neck fallback and every other UV region exactly.
  fallback_rgb=old_rgb
  region=(1-smooth((np.abs(V[:,0])-.022)/.014))*smooth((V[:,2]+.055)/.010)*(1-smooth((V[:,2]+.008)/.018))
  blend*=region
  lid_mask[:]=0;side_mask[:]=0
 clean_image=bpy.data.images.new('Reference-Clean-UV-Fallback',old_image.size[0],old_image.size[1],alpha=False);clean_image.colorspace_settings.name='Non-Color'
 clean_image.pixels.foreach_set(np.dstack((fallback_rgb,np.ones(fallback_rgb.shape[:2]))).astype(np.float32).ravel());clean_image.pack()
 linearity=np.abs(gray-(black+.18*(white-black)))
 # All calibration images must use the exact same fitted portrait camera.
 assert black.shape==reference_rgb.shape==white.shape==gray.shape
 assert np.percentile(linearity,95)<.012,'Response passes are not linear/aligned'
 corrected=bpy.data.images.new('Reference-Renderer-Calibrated-Albedo',1312,1199,alpha=False)
 corrected.colorspace_settings.name='Non-Color';corrected.pixels.foreach_set(np.concatenate((albedo,np.ones((*albedo.shape[:2],1))),axis=2).astype(np.float32).ravel());corrected.pack();photo=corrected
 gain[:]=1;tone[:]=1
 renderer_report={'directory':str(calibration),'radiance_scale':.25,'response_linearity_p95':float(np.percentile(linearity,95)),'response_linearity_max':float(linearity.max()),'method':'Invert current Three ACES; subtract measured specular pass; divide by measured unit-albedo diffuse response. UV-baked, no runtime projection.','clamp':[.001,.85],'confidence_pixels':int(confidence.sum()),'clean_fallback_image':clean_image.name,'clean_fallback_tone':clean_tone.tolist()}
for name,values in [('PHOTO_GAIN',gain),('PHOTO_BLEND',np.repeat(blend[:,None],3,axis=1)),('PHOTO_CLEAN_LIDS',np.repeat(np.maximum(lid_mask,side_mask)[:,None],3,axis=1))]:
 attr=me.color_attributes.new(name=name,type='FLOAT_COLOR',domain='POINT');attr.data.foreach_set('color',np.column_stack((values,np.ones(len(V)))).astype(np.float32).ravel())
photo_uv=me.uv_layers.get('UV_ReferencePhoto') or me.uv_layers.new(name='UV_ReferencePhoto');photo_uv.data.foreach_set('uv',UV[lv].astype(np.float32).ravel());me.uv_layers.active=original_uv;original_uv.active_render=True
temporary=bpy.data.materials.new('MAT-ReferencePhoto-Bake');temporary.use_nodes=True;nt=temporary.node_tree;nt.nodes.clear()
output=nt.nodes.new('ShaderNodeOutputMaterial');emission=nt.nodes.new('ShaderNodeEmission');nt.links.new(emission.outputs['Emission'],output.inputs['Surface'])
uv=nt.nodes.new('ShaderNodeUVMap');uv.uv_map=photo_uv.name
pt=nt.nodes.new('ShaderNodeTexImage');pt.image=photo;pt.extension='EXTEND';nt.links.new(uv.outputs['UV'],pt.inputs['Vector'])
ga=nt.nodes.new('ShaderNodeAttribute');ga.attribute_name='PHOTO_GAIN'
correct=nt.nodes.new('ShaderNodeMixRGB');correct.blend_type='MULTIPLY';correct.inputs[0].default_value=1;nt.links.new(pt.outputs['Color'],correct.inputs[1]);nt.links.new(ga.outputs['Color'],correct.inputs[2])
old=nt.nodes.new('ShaderNodeTexImage');old.image=old_image
ou=nt.nodes.new('ShaderNodeUVMap');ou.uv_map=original_uv_name;nt.links.new(ou.outputs['UV'],old.inputs['Vector'])
under=nt.nodes.new('ShaderNodeMixRGB');under.blend_type='MULTIPLY';under.inputs[0].default_value=1;under.inputs[2].default_value=(*tone,1);nt.links.new(old.outputs['Color'],under.inputs[1])
if clean_image:
 clean=nt.nodes.new('ShaderNodeTexImage');clean.image=clean_image;nt.links.new(ou.outputs['UV'],clean.inputs['Vector'])
 under=clean
 authored=nt.nodes.new('ShaderNodeTexImage');authored.image=bpy.data.images['face_basecolor.jpg'];nt.links.new(ou.outputs['UV'],authored.inputs['Vector'])
 tint=nt.nodes.new('ShaderNodeMixRGB');tint.blend_type='MULTIPLY';tint.inputs[0].default_value=1;tint.inputs[2].default_value=(*clean_tone,1);nt.links.new(authored.outputs['Color'],tint.inputs[1])
 lid_attr=nt.nodes.new('ShaderNodeAttribute');lid_attr.attribute_name='PHOTO_CLEAN_LIDS'
 lid_fallback=nt.nodes.new('ShaderNodeMixRGB');nt.links.new(lid_attr.outputs['Color'],lid_fallback.inputs[0]);nt.links.new(clean.outputs['Color'],lid_fallback.inputs[1]);nt.links.new(tint.outputs['Color'],lid_fallback.inputs[2]);under=lid_fallback
mask=nt.nodes.new('ShaderNodeAttribute');mask.attribute_name='PHOTO_BLEND'
mask_output=mask.outputs['Color']
if pixel_mask:
 confidence_node=nt.nodes.new('ShaderNodeTexImage');confidence_node.image=pixel_mask;nt.links.new(uv.outputs['UV'],confidence_node.inputs['Vector'])
 multiply=nt.nodes.new('ShaderNodeMath');multiply.operation='MULTIPLY';nt.links.new(mask_output,multiply.inputs[0]);nt.links.new(confidence_node.outputs['Color'],multiply.inputs[1]);mask_output=multiply.outputs[0]
mix=nt.nodes.new('ShaderNodeMixRGB');mix.blend_type='MIX';nt.links.new(mask_output,mix.inputs[0]);nt.links.new(under.outputs['Color'],mix.inputs[1]);nt.links.new(correct.outputs['Color'],mix.inputs[2]);nt.links.new(mix.outputs['Color'],emission.inputs['Color'])
baked=bpy.data.images.new('face_basecolor_reference_'+out.name,bake_size,bake_size,alpha=False);baked.colorspace_settings.name='sRGB'
target=nt.nodes.new('ShaderNodeTexImage');target.image=baked;nt.nodes.active=target
me.materials[0]=temporary
for ob in bpy.context.view_layer.objects:ob.select_set(False)
head.select_set(True);bpy.context.view_layer.objects.active=head
engine=sc.render.engine;samples=sc.cycles.samples;device=sc.cycles.device
sc.render.engine='CYCLES';sc.cycles.device='CPU';sc.cycles.samples=1
bake_report={'method':'Cycles EMIT','size':bake_size}
if bake_method=='analytic':
 assert calibration is not None
 import importlib.util
 spec=importlib.util.spec_from_file_location('analytic_skin_bake',Path(__file__).with_name('analytic-skin-bake.py'));module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
 tri_uv=np.array([[original_uv.data[i].uv[:] for i in t.loops] for t in me.loop_triangles])
 linear_bake,bake_report=module.raster(bake_size,tri,tri_uv,UV,blend,np.maximum(lid_mask,side_mask),pixels_of(photo),pixels_of(pixel_mask),pixels_of(clean_image),linear(pixels_of(bpy.data.images['face_basecolor.jpg']))*clean_tone)
 srgb=np.where(linear_bake<=.0031308,linear_bake*12.92,1.055*np.maximum(linear_bake,0)**(1/2.4)-.055)
 baked.pixels.foreach_set(np.concatenate((srgb,np.ones((bake_size,bake_size,1),np.float32)),axis=2).astype(np.float32).ravel())
else:
 bpy.ops.object.bake(type='EMIT',margin=16,use_clear=True)
baked.filepath_raw=str(out/'face_basecolor_reference.png');baked.file_format='PNG';baked.save();baked.pack()
me.materials[0]=mat;base.image=baked
sc.render.engine=engine;sc.cycles.samples=samples;sc.cycles.device=device
for name in ['PHOTO_GAIN','PHOTO_BLEND','PHOTO_CLEAN_LIDS']:me.color_attributes.remove(me.color_attributes[name])
# Preserve the bake recipe material for inspection, but final export uses a normal PBR image input.
temporary.use_fake_user=True
assert before_pose==pose_hash();assert uv_hash==hashlib.sha256(np.array([d.uv[:] for d in me.uv_layers[original_uv_name].data]).tobytes()).hexdigest()
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Photo_Skin.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/('MH_Photo_Skin.glb' if bake_region=='nasal' else 'MH_Photo_Skin_raw.glb')),export_format='GLB',use_selection=True,export_apply=False,
 export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,
 export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
for view,cam in ([] if bake_region=='nasal' else [('portrait-front',camera),('left-profile',bpy.data.objects['CAM-Multiview-left-profile']),('right-profile',bpy.data.objects['CAM-Multiview-right-profile'])]):
 sc.camera=cam;sc.render.filepath=str(out/(view+'.png'));bpy.ops.render.render(write_still=True)
report={'source':str(source),'source_sha256':source_sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==source_sha,'reference':str(reference),'reference_sha256':hashlib.sha256(reference.read_bytes()).hexdigest(),'photo_visible_vertices':int((blend>.1).sum()),'skin_lighting_samples':int(skin_roi.sum()),'skin_albedo_linear':skin_albedo.tolist(),'base_tone_multiplier':tone.tolist(),'lighting_coefficients':coef.tolist(),'renderer_calibration':renderer_report,'photo_skin_median_linear':np.median(observed,axis=0).tolist(),'original_albedo_skin_median_linear':np.median(old_per_vertex[skin_roi],axis=0).tolist(),'poses_unchanged':pose_hash()==before_pose,'pose_hash':before_pose,'original_uv_unchanged':True,'limitations':['Single-view approximate inverse rendering; residual photo illumination may remain.','Side/back retain original texture (tone-matched only for the normal-based lighting estimate).','Geometry, shading and appearance require independent multiview and Electron review.']}
report['bake']=bake_report
report['region']=bake_region
assert report['source_unchanged'];(out/'skin-bake-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print('RESULT '+json.dumps(report))
