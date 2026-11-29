"""Fit visible groom colour to the photo, with softer dielectric reflections.
Blender -- SOURCE.blend REFERENCE.png FRESH_OUTPUT_DIR.
This is approximate texture transfer; captured illumination is not measured albedo.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
args=sys.argv[sys.argv.index('--')+1:];source,reference,out=map(lambda p:Path(p).resolve(),args[:3]);calibration=Path(args[3]).resolve() if len(args)>3 else None;assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source));sc=bpy.context.scene
ob=bpy.data.objects['GEO-Reference-Short-Strands'];me=ob.data;a=np.empty(len(me.vertices)*3,np.float32);me.vertices.foreach_get('co',a);V=a.reshape(-1,3).astype(float)
photo=bpy.data.images.load(str(reference),check_existing=True);w,h=photo.size;p=np.empty(w*h*4,np.float32);photo.pixels.foreach_get(p);rgb=p.reshape(h,w,4)[::-1,:,:3]
# A small footprint approximates the group of physical hairs represented by
# each portable triangular strand. It avoids sampling isolated bright pixels.
rgb=sum(np.roll(np.roll(rgb,dy,0),dx,1) for dy in range(-1,2) for dx in range(-1,2))/9
calibrated=None;calibration_report=None
if calibration:
 def pixels(path):
  im=bpy.data.images.load(str(path),check_existing=False);a=np.empty(w*h*4,np.float32);im.pixels.foreach_get(a);return a.reshape(h,w,4)[::-1,:,:3]
 black=pixels(calibration/'hair-linear-0.png');white=pixels(calibration/'hair-linear-1.png');gray=pixels(calibration/'hair-linear-0.18.png')
 desired=np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
 input_mat=np.array([[.59719,.35458,.04823],[.076,.90834,.01566],[.02840,.13383,.83777]])
 output_mat=np.array([[1.60475,-.53108,-.07367],[-.10208,1.10813,-.00605],[-.00327,-.07276,1.07602]])
 yy=np.clip(desired@np.linalg.inv(output_mat).T,0,.995);aa=.983729*yy-1;bb=.432951*yy-.0245786;cc=.238081*yy+.000090537
 vv=(-bb-np.sqrt(np.maximum(bb*bb-4*aa*cc,0)))/(2*aa);radiance=np.maximum(vv@np.linalg.inv(input_mat).T*.6,0)
 calibrated=np.clip((radiance*.25-black)/np.maximum(white-black,.015),.0015,.15)
 calibration_report={'directory':str(calibration),'response_linearity_p95':float(np.percentile(np.abs(gray-(black+.18*(white-black))),95)),'albedo_clamp':[.0015,.15]}
C=np.array(sc.camera.location);f=w*sc.camera.data.lens/sc.camera.data.sensor_width;d=V[:,1]-C[1];uv=np.column_stack((w/2+(V[:,0]-C[0])*f/d,h/2-(V[:,2]-C[2])*f/d))
lo=np.floor(uv).astype(int);t=uv-lo;lo=np.clip(lo,[0,0],[w-2,h-2]);x,y=lo.T
colour=(rgb[y,x]*(1-t[:,0,None])+rgb[y,x+1]*t[:,0,None])*(1-t[:,1,None])+(rgb[y+1,x]*(1-t[:,0,None])+rgb[y+1,x+1]*t[:,0,None])*t[:,1,None]
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
weight=(1-smooth((V[:,1]-.04)/.085))*(1-smooth((colour.max(1)-.19)/.09))
weight*=((uv[:,0]>300)&(uv[:,0]<1030)&(uv[:,1]>40)&(uv[:,1]<550))
linear=np.where(colour<=.04045,colour/12.92,((colour+.055)/1.055)**2.4)
albedo=np.clip(linear*1.15,.0015,.06)
if calibrated is not None:
 albedo=(calibrated[y,x]*(1-t[:,0,None])+calibrated[y,x+1]*t[:,0,None])*(1-t[:,1,None])+(calibrated[y+1,x]*(1-t[:,0,None])+calibrated[y+1,x+1]*t[:,0,None])*t[:,1,None]
albedo=albedo*weight[:,None]+np.array([.0035,.0027,.002])* (1-weight[:,None])
attr=me.color_attributes.new(name='ReferenceHairColour',type='FLOAT_COLOR',domain='POINT');attr.data.foreach_set('color',np.column_stack((albedo,np.ones(len(V)))).astype(np.float32).ravel());me.color_attributes.active_color=attr
mat=me.materials[0];nt=mat.node_tree;bs=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED');node=nt.nodes.new('ShaderNodeVertexColor');node.layer_name=attr.name;nt.links.new(node.outputs['Color'],bs.inputs['Base Color']);bs.inputs['Roughness'].default_value=.72;bs.inputs['Specular IOR Level'].default_value=.10;bs.inputs['Anisotropic'].default_value=.65
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Hair_Appearance.blend'))
for o in bpy.context.view_layer.objects:o.select_set((o.type=='MESH' and not o.hide_render) or o.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=bpy.data.objects['Head']
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Hair_Appearance_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'reference':str(reference),'reference_sha256':hashlib.sha256(reference.read_bytes()).hexdigest(),'projected_vertices':int((weight>.5).sum()),'geometry_unchanged':True,'roughness':.72,'specular_ior_level':.10,'renderer_calibration':calibration_report,'limitations':['Single frontal photograph includes lighting; colour transfer is approximate.','Side and rear colours blend to neutral black; not independently measured.'],'status':'candidate; review actual renderer and multiview before acceptance'}
assert report['source_unchanged'];(out/'hair-appearance-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
