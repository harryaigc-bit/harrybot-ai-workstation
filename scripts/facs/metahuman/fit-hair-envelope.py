"""Fit strand tips to measured frontal hair bounds; keep every root fixed.
Blender -- SOURCE.blend HAIR_MEASUREMENT.json FRESH_OUTPUT_DIR
Adds longitudinal strand UVs for portable anisotropic reflections. Rear shape inferred.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
source,measurement,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source));sc=bpy.context.scene
ob=bpy.data.objects['GEO-Reference-Short-Strands'];me=ob.data;assert not me.shape_keys
a=np.empty(len(me.vertices)*3,np.float32);me.vertices.foreach_get('co',a);V=a.reshape(-1,3).astype(float);assert len(V)%18==0
cam=sc.camera;C=np.array(cam.location);f=1312*cam.data.lens/cam.data.sensor_width;depth=V[:,1]-C[1];u=656+(V[:,0]-C[0])*f/depth;v=599.5-(V[:,2]-C[2])*f/depth
data=json.loads(measurement.read_text());rows=np.array([r['y'] for r in data['rows']]);before=np.array([r['model'] for r in data['rows']]);after=np.array([r['reference'] for r in data['rows']])
left=np.interp(v,rows,before[:,0]);right=np.interp(v,rows,before[:,1]);s=(u-left)/np.maximum(right-left,1)
desired=np.interp(v,rows,after[:,0])*(1-s)+np.interp(v,rows,after[:,1])*s
t=(np.arange(len(V))%18)//3/5
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
# Limit to the visible frontal half of the groom, with a smooth rear transition.
front=1-smooth((V[:,1]-.040)/.095)
vertical=smooth((v-55)/35)*(1-smooth((v-535)/50))
dx=np.clip((desired-u)*depth/f,-.012,.012)*smooth(t)*front*vertical
new=V.copy();new[:,0]+=dx;assert np.array_equal(new.reshape(-1,18,3)[:,:3],V.reshape(-1,18,3)[:,:3])
me.vertices.foreach_set('co',new.astype(np.float32).ravel());me.update()
uv=me.uv_layers.new(name='UV_Strand_Longitudinal');loop_vertex=np.array([l.vertex_index for l in me.loops]);local=loop_vertex%18
uvs=np.column_stack(((local//3)/5,(local%3)/3)).astype(np.float32)
# Each third quad crosses the tube seam: give its zero-angle loops v=1.
for p in me.polygons:
 if p.index%3==2:
  for li in p.loop_indices:
   if local[li]%3==0:uvs[li,1]=1
uv.data.foreach_set('uv',uvs.ravel());me.uv_layers.active=uv;uv.active_render=True
bs=next(n for n in me.materials[0].node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Roughness'].default_value=.5;bs.inputs['Specular IOR Level'].default_value=.35;bs.inputs['Anisotropic'].default_value=.65;bs.inputs['Anisotropic Rotation'].default_value=0
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Hair_Envelope.blend'))
for o in bpy.context.view_layer.objects:o.select_set((o.type=='MESH' and not o.hide_render) or o.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=bpy.data.objects['Head']
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Hair_Envelope_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'measurement':str(measurement),'strands':len(V)//18,'roots_unchanged':True,'max_lateral_tip_correction_mm':float(np.abs(dx).max()*1000),'head_targets':len(bpy.data.objects['Head'].data.shape_keys.key_blocks)-1,'anisotropy':.65,'roughness':.5,'status':'candidate; recapture frontal bounds and inspect side/back/tips'}
assert report['source_unchanged'];(out/'hair-envelope-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
