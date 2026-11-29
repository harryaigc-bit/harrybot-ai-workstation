"""Derive the manual-authoring revision from the retained CF01 source.

Run with Blender 5.2 --background --factory-startup --disable-autoexec
--python-exit-code 1 --python this.py -- --source ORIGINAL.blend --out NEW_DIR.
Follow with compact-cf01-gltf.mjs using the original shipped GLB for textures.
See docs/m14/M14_FACS_MANUAL_REPAIR_REPORT.md for calibration and limitations.
"""
import bpy, numpy as np, json, os, hashlib, argparse, sys
from pathlib import Path
from mathutils import Vector

parser=argparse.ArgumentParser()
parser.add_argument('--source',required=True)
parser.add_argument('--out',required=True)
parser.add_argument('--skip-renders',action='store_true')
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
source=os.path.realpath(args.source)
OUT=os.path.realpath(args.out)
assert bpy.app.background, 'Use a headless factory-startup process'
assert not Path(source).is_relative_to(Path(OUT)), 'Output must not contain the retained source'
assert not Path(OUT).is_relative_to(Path(source).parent), 'Keep retained production directory read-only'
with open(source,'rb')as f:source_sha=hashlib.file_digest(f,'sha256').hexdigest()
assert source_sha=='88525a053539c4ad26868f0f8d076f9f4dab9d947f61f5c33d39aa5a20550623', 'Unexpected source revision'
os.makedirs(OUT,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=source,load_ui=False,use_scripts=False)
head=bpy.data.objects['Head']; keys=head.data.shape_keys.key_blocks
def coords(k):
 a=np.empty(len(k.data)*3,dtype=np.float32); k.data.foreach_get('co',a); return a.reshape(-1,3).copy()
def put(k,a):
 assert np.isfinite(a).all()
 k.data.foreach_set('co',np.asarray(a,dtype=np.float32).ravel())
base=coords(keys[0]); mat=np.array(head.matrix_world); linear=mat[:3,:3]; inv=np.linalg.inv(linear)
world=base@linear.T+mat[:3,3]; width=np.ptp(world[:,0])
original={k.name:coords(k)-base for k in keys}
# The old lip seal switches direction abruptly at the lip centre and crosses
# the closure plane. Bound its vertical travel by distance to that plane.
closure=original['AU24_B']@linear.T
centre=.04487; cap=np.abs(closure[:,2]); travel=np.abs(world[:,2]-centre)
ratio=np.minimum(1,travel/np.maximum(cap,1e-12))
# The source's broad Gaussian also collapses cheek vertices outside the actual
# lip corners. Fade the seal before that region instead of drawing a cheek seam.
edge=np.clip((np.abs(world[:,0])-.0048)/.0020,0,1)
lip_mask=1-edge*edge*(3-2*edge)
ratio*=lip_mask
closure*=ratio[:,None]
# Only a partial seal belongs in the neutral mesh. Identical offsets in every
# key preserve the relative coordinate system for unrelated actions.
neutral=closure*.45
neutral_local=neutral@inv.T
gains={1:1.6,2:1.6,4:1.5,7:2.2,12:5,14:2.2,17:1.8,25:2.5}
metrics={}
for k in keys:
 d=original[k.name].copy()
 if k.name.startswith('AU'):
  au=int(k.name.split('_')[0][2:]); gain=gains.get(au,1)
  d*=gain
  if au==12:
   dw=d@linear.T; dw[:,2]*=2.5; d=dw@inv.T
  if au==24:
   # Retain original L/R masks; B remains the sum of unilateral targets.
   d=original[k.name]*ratio[:,None]*.55
  if au==25:
   # The retained AU25_R contains an unrelated large upper-lip displacement.
   # Derive both sides from the clean bilateral parting sculpt instead; a smooth
   # anatomical midline guarantees L+R=B without a hard central crease.
   d=original['AU25_B']*gain-neutral_local
   side=np.clip(.5+world[:,0]/.0016,0,1)
   side=side*side*(3-2*side)
   if k.name.endswith('_L'):d*=side[:,None]
   if k.name.endswith('_R'):d*=(1-side)[:,None]
 elif k.name.startswith('CORR_'):
  au=int(k.name.split('_AU')[1].split('_')[0]); d*=gains.get(au,1)
 put(k,base+neutral_local+d)
 if k.name!='Basis':metrics[k.name]={'beforeMaxPercent':float(100*np.linalg.norm(original[k.name]@linear.T,axis=1).max()/width),'afterMaxPercent':float(100*np.linalg.norm(d@linear.T,axis=1).max()/width)}
head.data.vertices.foreach_set('co',np.asarray(base+neutral_local,dtype=np.float32).ravel())
head.data.update()
# Rigid oral components stay rigid, including their jaw-open shapes. Translating
# the object carries every jaw state together, without warping tooth surfaces.
for name in ['GEO-Teeth-Upper','GEO-Teeth-Lower']:
 bpy.data.objects[name].location.y-=float(width*.040)
for name,roughness in [('CF01_Source_Teeth',.38),('CF01_Source_Tongue',.5)]:
 material=bpy.data.materials[name]; shader=next(n for n in material.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
 for link in list(shader.inputs['Roughness'].links):material.node_tree.links.remove(link)
 shader.inputs['Roughness'].default_value=roughness
 for node in material.node_tree.nodes:
  if node.type=='NORMAL_MAP':node.inputs['Strength'].default_value=.3
pivots=[]
for side in ['L','R']:
 eye=bpy.data.objects['GEO-Eye-'+side]
 eye.location.y+=float(width*.015)
 bpy.context.view_layer.update()
 vertices=np.array([list(eye.matrix_world@v.co) for v in eye.data.vertices])
 centre_eye=(vertices.min(axis=0)+vertices.max(axis=0))/2
 pivot=bpy.data.objects.new('FACS_EyePivot_'+side,None); bpy.context.collection.objects.link(pivot)
 # The exporter converts mesh data and conjugates object transforms into glTF
 # axes. An identity Blender empty becomes identity in glTF (+Y up/+Z forward).
 pivot.location=centre_eye; pivot.rotation_euler=(0,0,0)
 bpy.context.view_layer.update(); saved=eye.matrix_world.copy()
 eye.parent=pivot; eye.matrix_world=saved
 pivots.append(pivot)
head['CF01_AUTHORING_REVISION']='manual-expression-v2'
head['CF01_RELEASE_STATUS']='MANUAL_AUTHORING_REVISION'
head['CF01_REPAIR_SOURCE_SHA256']=source_sha
head['CF01_REPAIR_NOTES']='Localized non-crossing lip seal; neutral aperture reduction; calibrated weak AUs; centered gaze pivots; modest eye/teeth depth correction. Canonical inventory unchanged.'
bpy.context.view_layer.update()
meshes=[o for o in bpy.data.objects if o.type=='MESH']
assert len(meshes)==6 and len(keys)==133
for o in bpy.context.selected_objects:o.select_set(False)
for o in meshes+pivots:o.select_set(True)
# Preserve the editable working scene before posing for diagnostic renders.
bpy.ops.wm.save_as_mainfile(filepath=OUT+'/CF01_Authoring_v2.blend')
# MATERIAL mode cannot recognize the source's diffuse * vertex-AO node chain:
# it emits a white COLOR_0 and puts real occlusion in COLOR_1, which Three's
# standard material ignores. ACTIVE emits the actual occlusion as COLOR_0.
bpy.ops.export_scene.gltf(filepath=OUT+'/CF01_Authoring_v2_raw.glb',export_format='GLB',use_selection=True,export_yup=True,export_morph=True,export_morph_normal=True,export_animations=False,export_extras=True,export_apply=False,export_vertex_color='ACTIVE',export_all_vertex_colors=False)
with open(OUT+'/metrics.json','w')as f:json.dump({'headWidth':float(width),'eyeRecession':float(width*.015),'teethAdvance':float(width*.04),'morphs':metrics},f,indent=2)
if args.skip_renders:
 print('REPAIR_EXPORT '+json.dumps({'out':OUT,'sourceSha256':source_sha,'headTargets':len(keys)-1}))
 sys.exit(0)
# Diagnostic poses use the same geometry, textures, camera and lighting.
for o in meshes:
 if o.data.shape_keys and o.data.shape_keys.animation_data:
  for drv in o.data.shape_keys.animation_data.drivers:drv.mute=True
scene=bpy.context.scene; scene.render.engine='BLENDER_EEVEE'; scene.render.resolution_x=650; scene.render.resolution_y=700; scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'; scene.render.film_transparent=False
cam=scene.camera; cam.data.type='ORTHO'; cam.data.ortho_scale=.060
poses={'neutral':{},'smile':{'AU12_B':1},'press':{'AU24_B':1},'open':{'AU26_B':1},'closed':{'EyeClose_L':1,'EyeClose_R':1},'compound':{'AU6_B':1,'AU12_B':1,'AU26_B':.5}}
for label,pose in poses.items():
 for o in meshes:
  if o.data.shape_keys:
   for k in o.data.shape_keys.key_blocks:k.value=pose.get(k.name,0)
 for view,pos in [('front',(0,-.16,.050)),('side',(.16,-.003,.050))]:
  cam.location=pos; target=Vector((0,-.003,.050)); cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
  bpy.context.view_layer.update(); scene.render.filepath=OUT+'/'+label+'-'+view+'.png'; bpy.ops.render.render(write_still=True)
print('REPAIR_CANDIDATE '+json.dumps({'out':OUT,'headTargets':len(keys)-1,'pivots':[p.name for p in pivots]}))
