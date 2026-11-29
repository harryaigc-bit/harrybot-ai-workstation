"""Refine the v4 portrait, preserving canonical expressions and original maps."""
import bpy,numpy as np,argparse,sys,json,hashlib
from pathlib import Path
from mathutils import Vector
p=argparse.ArgumentParser();p.add_argument('--source',required=True);p.add_argument('--out',required=True);a=p.parse_args(sys.argv[sys.argv.index('--')+1:]);out=Path(a.out).resolve();out.mkdir(parents=True,exist_ok=True)
source=Path(a.source).resolve()
assert bpy.app.background and not out.is_relative_to(source.parent) and not source.is_relative_to(out)
assert hashlib.sha256(source.read_bytes()).hexdigest()=='4114217e4cbcba624cbd2420b28ace549281d4b1f289fcd0017d62615446226a'
bpy.ops.wm.open_mainfile(filepath=str(source),load_ui=False,use_scripts=False)
head=bpy.data.objects['Head'];keys=head.data.shape_keys.key_blocks
def co(k):
 ar=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',ar);return ar.reshape(-1,3).astype(np.float64)
def put(k,ar):
 assert np.isfinite(ar).all();k.data.foreach_set('co',np.asarray(ar,np.float32).ravel())
def smooth(v):
 v=np.clip(v,0,1);return v*v*(3-2*v)
mat=np.array(head.matrix_world);lin=mat[:3,:3];trans=mat[:3,3];inv=np.linalg.inv(lin)
base=co(keys[0]);ds={k.name:co(k)-base for k in keys};original={k:v.copy() for k,v in ds.items()}
rest_change=(.35-.24)/(1-.24);base+=rest_change*(ds['EyeClose_L']+ds['EyeClose_R'])
for name in ds:
 if name.startswith(('EyeClose_','CORR_EyeClose_')):ds[name]*=1-rest_change
 elif name.startswith('AU'):
  for side in ('L','R'):
   corr='CORR_EyeClose_'+side+'_'+name
   if corr in ds:ds[name]+=rest_change*original[corr]
def warp(world):
 x,y,z=world.T;r=world.copy();face=smooth((-y-.009)/.011)
 cheeks=np.exp(-((z-.0518)/.006)**4)*smooth((np.abs(x)-.004)/.008)
 jaw=np.exp(-((z-.0380)/.0055)**4)*smooth((np.abs(x)-.005)/.009)
 r[:,0]+=x*(.055*cheeks-.025*jaw)
 bridge=np.exp(-(x/.0028)**4-((z-.0546)/.0038)**4)*face
 tip=np.exp(-(x/.0037)**4-((z-.0485)/.0017)**4)*face
 r[:,1]+=.00065*bridge+.00022*tip
 orbital=np.exp(-((np.abs(x)-.006)/.004)**4-((z-.0598)/.0021)**4)*face
 r[:,1]-=.00022*orbital
 brow=np.exp(-((np.abs(x)-.0068)/.0037)**4-((z-.0612)/.0013)**4)*face
 r[:,2]-=.0004*brow
 cheekfront=np.exp(-((np.abs(x)-.009)/.004)**4-((z-.0518)/.0035)**4)*face
 r[:,1]-=.00023*cheekfront
 mouth=np.exp(-(x/.007)**4-((z-.0421)/.0029)**4)*face
 r[:,2]-=.10*(z-.0421)*mouth
 chin=np.exp(-(x/.006)**4-((z-.033)/.0028)**4)*face
 r[:,1]+=.00025*chin;r[:,2]+=.00025*chin
 return r
def mapped(local):return (warp(local@lin.T+trans)-trans)@inv.T
mapped_base=mapped(base)
for k in keys:
 if k.name.startswith('CORR_EyeClose_'):
  side=k.name.split('_')[2];au='AU'+k.name.split('_AU')[1];eye=ds['EyeClose_'+side];action=ds[au]
  delta=mapped(base+eye+action+ds[k.name])-mapped(base+eye)-mapped(base+action)+mapped_base;put(k,mapped_base+delta)
 else:put(k,mapped(base+ds[k.name]))
part=co(keys['AU25_B'])-mapped_base;side=smooth(.5+(base@lin.T+trans)[:,0]/.0016)
put(keys['AU25_L'],mapped_base+part*side[:,None]);put(keys['AU25_R'],mapped_base+part*(1-side)[:,None]);head.data.vertices.foreach_set('co',mapped_base.astype(np.float32).ravel());head.data.update()
skin=bpy.data.materials['CF01_Source_Skin']
for n in skin.node_tree.nodes:
 if n.type=='NORMAL_MAP':n.inputs['Strength'].default_value=.14
 if n.type=='BSDF_PRINCIPLED':n.inputs['Specular IOR Level'].default_value=.32
head['CF01_AUTHORING_REVISION']='asian-neutral-v5-candidate';head['CF01_NEUTRAL_LID_CLOSURE']=.35
bpy.ops.wm.save_as_mainfile(filepath=str(out/'CF01_Portrait_v5.blend'))
meshes=[o for o in bpy.context.scene.objects if o.type=='MESH']
for ob in meshes:
 if ob.data.shape_keys and ob.data.shape_keys.animation_data:
  for d in ob.data.shape_keys.animation_data.drivers:d.mute=True
s=bpy.context.scene;s.render.engine='BLENDER_EEVEE';s.render.resolution_x=900;s.render.resolution_y=1000;s.render.resolution_percentage=100;s.render.image_settings.file_format='PNG'
c=s.camera;c.data.type='ORTHO';c.data.ortho_scale=.065;target=Vector((0,-.005,.055))
poses={'neutral':{},'smile':{'AU12_B':.5},'blink':{'EyeClose_L':1,'EyeClose_R':1},'jaw':{'AU26_B':1}}
for pose,values in poses.items():
 for ob in meshes:
  if ob.data.shape_keys:
   for k in ob.data.shape_keys.key_blocks:
    if k.name.startswith('CORR_EyeClose_'):
     side=k.name.split('_')[2];au='AU'+k.name.split('_AU')[1];k.value=values.get('EyeClose_'+side,0)*values.get(au,0)
    else:k.value=values.get(k.name,0)
 for label,loc in [('front',(0,-.25,.055)),('quarter',(.15,-.23,.055))]:
  c.location=loc;c.rotation_euler=(target-c.location).to_track_quat('-Z','Y').to_euler();bpy.context.view_layer.update();s.render.filepath=str(out/f'{pose}-{label}.png');bpy.ops.render.render(write_still=True)
