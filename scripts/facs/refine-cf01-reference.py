"""Refine CF01 v3 proportions and oral materials without changing source maps.

Run in Blender 5.2 with --background --factory-startup --disable-autoexec
--python-exit-code 1 --python this.py -- --source V3.blend --out NEW_DIR --export.
The source SHA is deliberate: this recipe is an authored v3 -> v4 migration,
not an automatic image-fitting API. See M14_FACS_REFERENCE_V4_REPORT.md.
"""
import argparse, sys, json, hashlib
from pathlib import Path
import bpy, numpy as np
from mathutils import Vector

p=argparse.ArgumentParser();p.add_argument('--source',required=True);p.add_argument('--out',required=True);p.add_argument('--strength',type=float,default=1);p.add_argument('--export',action='store_true')
a=p.parse_args(sys.argv[sys.argv.index('--')+1:]);out=Path(a.out).resolve();out.mkdir(parents=True,exist_ok=True)
src=Path(a.source).resolve()
assert bpy.app.background and 0 <= a.strength <= 1
assert hashlib.sha256(src.read_bytes()).hexdigest()=='42ebd4167d6cc8290e05f05532868eee6292fb164dfd0da17589c09860a2fe26'
assert not out.is_relative_to(src.parent)
assert not src.is_relative_to(out)
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
head=bpy.data.objects['Head'];keys=head.data.shape_keys.key_blocks

def co(k):
    ar=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',ar);return ar.reshape(-1,3).astype(np.float64)
def put(k,ar):
    assert np.isfinite(ar).all();k.data.foreach_set('co',np.asarray(ar,np.float32).ravel())
def smooth(v):
    v=np.clip(v,0,1);return v*v*(3-2*v)
def vertical(z):
    anchors=np.array([.010,.022,.03765,.04499,.04902,.05680,.065,.080])
    offsets=np.array([0,0,-.00403,-.00254,-.00188,0,0,0])*a.strength
    i=np.clip(np.searchsorted(anchors,z)-1,0,len(anchors)-2)
    t=smooth((z-anchors[i])/(anchors[i+1]-anchors[i]))
    return offsets[i]*(1-t)+offsets[i+1]*t
def warp(world):
    x,y,z=world.T
    face=smooth((-y-.010)/.009)
    # Visible lip corners measured in the fixed frontal renders: a modest
    # reduction matches the reference better than the rejected 14% trial.
    mouth=np.exp(-((z-.0449)/.0043)**4)*np.exp(-(x/.011)**6)*face
    result=world.copy()
    result[:,0]-=a.strength*.016*x*mouth
    lip=(z-.0449)*np.exp(-(x/.006)**4-((z-.0449)/.0022)**4)*face
    result[:,2]-=a.strength*np.where(z>.0449,0,-.5)*lip
    result[:,2]+=vertical(z)
    # Recess globe and lid surround together, preserving the globe/lid seal.
    eyes=np.exp(-((np.abs(x)-.00565)/.0038)**6-((z-.0568)/.0038)**6)*face
    result[:,1]+=a.strength*.00022*eyes
    return result

mat=np.array(head.matrix_world);lin=mat[:3,:3];trans=mat[:3,3];inv=np.linalg.inv(lin)
base=co(keys[0]);ds={k.name:co(k)-base for k in keys}
# Rebase the over-closed v3 resting lids from .42 to .24 without losing full blink.
rest_change=(.24-.42)/(1-.42)
rest=rest_change*(ds['EyeClose_L']+ds['EyeClose_R']);base+=rest
original_ds={name:delta.copy() for name,delta in ds.items()}
for name in ds:
    if name.startswith(('EyeClose_','CORR_EyeClose_')):ds[name]*=(1-rest_change)
    elif name.startswith('AU'):
        for side in ('L','R'):
            corr='CORR_EyeClose_'+side+'_'+name
            if corr in ds:ds[name]+=rest_change*original_ds[corr]

def mapped(local):return (warp(local@lin.T+trans)-trans)@inv.T
mapped_base=mapped(base)
for k in keys:
    if k.name.startswith('CORR_EyeClose_'):
        side=k.name.split('_')[2];au='AU'+k.name.split('_AU')[1]
        eye=ds['EyeClose_'+side];action=ds[au]
        delta=mapped(base+eye+action+ds[k.name])-mapped(base+eye)-mapped(base+action)+mapped_base
        put(k,mapped_base+delta)
    else:put(k,mapped(base+ds[k.name]))
# Retain additive unilateral lip parting even after nonlinear identity changes.
part=co(keys['AU25_B'])-mapped_base
side=smooth(.5+(base@lin.T+trans)[:,0]/.0016)
put(keys['AU25_L'],mapped_base+part*side[:,None]);put(keys['AU25_R'],mapped_base+part*(1-side)[:,None])
head.data.vertices.foreach_set('co',mapped_base.astype(np.float32).ravel());head.data.update()

# Dental arches retain rigid neutral geometry. Move their rest with the mouth;
# carry existing jaw morphs through the same vertical deformation field.
for name in ('GEO-Teeth-Upper','GEO-Teeth-Lower','GEO-Tongue'):
    obj=bpy.data.objects[name];m=np.array(obj.matrix_world);l=m[:3,:3];t=m[:3,3];iv=np.linalg.inv(l)
    ks=obj.data.shape_keys.key_blocks if obj.data.shape_keys else None
    b=co(ks[0]) if ks else np.array([v.co for v in obj.data.vertices])
    world=b@l.T+t
    shift=np.array([0,0,float(vertical(np.array([.04499]))[0])])
    shift[2]-=.00035
    if name=='GEO-Tongue':
        # Lower the raised tongue tip while retaining the complete jaw travel.
        world[:,2]-=.35*(world[:,2]-.0432)+.0009
    new=(world+shift-t)@iv.T
    if ks:
        for key in ks:
            d=(co(key)-b)@l.T
            # Keep X/Y travel; a smooth common Z remap follows the jaw.
            d[:,2]+=vertical(world[:,2]+d[:,2])-vertical(world[:,2])
            put(key,new+d@iv.T)
    obj.data.vertices.foreach_set('co',new.astype(np.float32).ravel());obj.data.update()
for s in ('L','R'):
    pivot=bpy.data.objects['FACS_EyePivot_'+s]
    pivot.location.y+=a.strength*.00022

# The previous oral AO darkened diffuse color but left strong white highlights.
# Keep the source images and tame the highlights in an exportable Principled shader.
for name,specular,roughness in [('CF01_Source_Tongue',.035,.55),('CF01_Source_Teeth',.08,.44)]:
    mat=bpy.data.materials[name]
    bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    bs.inputs['Specular IOR Level'].default_value=specular
    bs.inputs['Roughness'].default_value=roughness

head['CF01_AUTHORING_REVISION']='reference-landmarks-v4'
head['CF01_RELEASE_STATUS']='REFERENCE_REPAIR_CANDIDATE'
head['CF01_NEUTRAL_LID_CLOSURE']=.24
head['CF01_REPAIR_NOTES']='Reference lip proportions, lower-face spacing, recessed eyes; original scan images and UVs retained.'
meshes=[ob for ob in bpy.context.scene.objects if ob.type=='MESH']
driver_states=[]
for ob in meshes:
    if ob.data.shape_keys:
        if ob.data.shape_keys.animation_data:
            for d in ob.data.shape_keys.animation_data.drivers:
                driver_states.append((d,d.mute));d.mute=True
        for key in ob.data.shape_keys.key_blocks:key.value=0
bpy.context.view_layer.update()
if a.export:
    for ob in bpy.context.selected_objects:ob.select_set(False)
    for ob in meshes+[bpy.data.objects['FACS_EyePivot_'+s]for s in ('L','R')]:ob.select_set(True)
    for driver,muted in driver_states:driver.mute=muted
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'CF01_Reference_v4.blend'))
    bpy.ops.export_scene.gltf(filepath=str(out/'CF01_Reference_v4_raw.glb'),export_format='GLB',use_selection=True,export_yup=True,export_morph=True,export_morph_normal=True,export_animations=False,export_extras=True,export_apply=False,export_vertex_color='ACTIVE',export_all_vertex_colors=False)
    for driver,_ in driver_states:driver.mute=True
scene=bpy.context.scene;scene.render.engine='BLENDER_EEVEE'
scene.render.resolution_x=900;scene.render.resolution_y=1000;scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
cam=scene.camera;cam.data.type='ORTHO';cam.data.ortho_scale=.065
target=Vector((0,-.005,.055))
poses={'neutral':{},'smile':{'AU12_B':.5},'blink':{'EyeClose_L':1,'EyeClose_R':1},'parted':{'AU25_B':1},'jaw':{'AU26_B':1},'pressed':{'AU24_B':1}}
for pose,values in poses.items():
    for ob in meshes:
        if ob.data.shape_keys:
            for key in ob.data.shape_keys.key_blocks:
                if key.name.startswith('CORR_EyeClose_'):
                    s=key.name.split('_')[2];au='AU'+key.name.split('_AU')[1]
                    key.value=values.get('EyeClose_'+s,0)*values.get(au,0)
                else:key.value=values.get(key.name,0)
    views=[('front',(0,-.25,.055)),('quarter',(.15,-.23,.055))]
    if pose=='neutral':views.append(('profile',(.25,0,.055)))
    for label,loc in views:
        cam.location=loc;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
        bpy.context.view_layer.update();scene.render.filepath=str(out/f'{pose}-{label}.png');bpy.ops.render.render(write_still=True)
(out/'recipe.json').write_text(json.dumps({'source':str(src),'strength':a.strength,'lidRestBefore':.42,'lidRestAfter':.24,'mouthWidthFactor':1-.016*a.strength,'lowerLipLocalGain':.5,'eyeRecess':.00022*a.strength,'tongueHeightFactor':.65,'tongueLowering':.0009,'dentalLowering':.00035,'sourceTexturesPreserved':True},indent=2))
print('REFINE_RESULT '+json.dumps({'out':str(out),'targets':len(keys)-1}))
