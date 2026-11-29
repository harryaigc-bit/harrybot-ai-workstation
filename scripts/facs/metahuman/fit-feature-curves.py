"""Fit mapped feature curves to a fixed photo camera with a regularized local field.

Blender: -- SOURCE.blend CURVE_AUDIT.json FRESH_OUTPUT_DIR [lip|eyelid]
Depth is preserved by the fit. Eye globes are recessed 2 mm after eyelid fitting.
Most poses receive the same neutral offset. EyeClose poses evaluate the field on
posed vertices to preserve the original upper/lower contact. No retopology.
The audit must belong to SOURCE and its camera. Anatomical curves still need visual review.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def coords(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
args=sys.argv[sys.argv.index('--')+1:];source,auditfile,out=map(lambda p:Path(p).resolve(),args[:3]);group=args[3] if len(args)>3 else 'lip'
assert group in ['lip','eyelid'];assert not out.exists();out.mkdir(parents=True)
audit=json.loads(auditfile.read_text(encoding='utf-8'));assert Path(audit['source']).resolve()==source
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source));sc=bpy.context.scene;camera=sc.camera
assert camera.name==audit['camera'];assert camera.data.type=='PERSP'
head=bpy.data.objects['Head'];V=coords(head.data.shape_keys.key_blocks[0].data)
assert np.allclose(np.array(head.matrix_world),np.eye(4))
cx,cy,cz=camera.location;f=1312*camera.data.lens/camera.data.sensor_width
targets={};used={}
for name,c in audit['curves'].items():
 if not name.startswith('crv_'+group+'_'):continue
 assert c['mapping_max_distance_mm']<.01
 used[name]=c
 for i,(u,v) in zip(c['head_ids'],c['targets']):
  p=V[i].copy();p[0]=cx+(u-656)*(V[i,1]-cy)/f;p[2]=cz+(599.5-v)*(V[i,1]-cy)/f
  targets.setdefault(i,[]).append(p-V[i])
ids=np.array(list(targets));centres=V[ids];D=np.array([np.mean(targets[i],axis=0) for i in ids]);sigma=.008;reg=.1
K=np.exp(-np.sum((centres[:,None]-centres[None,:])**2,axis=2)/(2*sigma*sigma));weights=np.linalg.solve(K+np.eye(len(K))*reg,D)
def field(P):
 result=np.zeros_like(P)
 for s in range(0,len(P),1000):
  result[s:s+1000]=np.exp(-np.sum((P[s:s+1000,None]-centres[None,:])**2,axis=2)/(2*sigma*sigma))@weights
 x,y,z=P.T
 if group=='lip':
  mask=smooth((-z-.047)/.009)*(1-smooth((-z-.082)/.022))*(1-smooth((np.abs(x)-.028)/.020))*(1-smooth((y-.015)/.020))
 else:
  mask=smooth((z+.027)/.013)*(1-smooth((z-.015)/.020))*(1-smooth((y-.010)/.025))
 return result*mask[:,None]
reports=[]
for ob in bpy.data.objects:
 if ob.type!='MESH' or ob.name.startswith('GEO-Eye-') or ob.name.startswith('GEO-Hair'):continue
 me=ob.data;keys=me.shape_keys.key_blocks if me.shape_keys else None;old=coords(keys[0].data if keys else me.vertices)
 mw=np.array(ob.matrix_world);world=old@mw[:3,:3].T+mw[:3,3];dw=field(world);d=dw@np.linalg.inv(mw[:3,:3]).T;moved=np.linalg.norm(d,axis=1)>1e-9
 if not moved.any():continue
 assert np.linalg.norm(dw,axis=1).max()<.006
 new=old+d;me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles])
 norm=lambda v:np.cross(v[tri[:,1]]-v[tri[:,0]],v[tri[:,2]]-v[tri[:,0]])
 n0=norm(old);n1=norm(new);flips=int((np.einsum('ij,ij->i',n0,n1)<0).sum());deg0=int((np.linalg.norm(n0,axis=1)<1e-12).sum());deg1=int((np.linalg.norm(n1,axis=1)<1e-12).sum())
 assert flips==0,(ob.name,flips);assert deg1<=deg0
 err=0;closure_changes={}
 if keys:
  for key in keys:
   before=coords(key.data)
   if group=='eyelid' and key.name in ['EyeClose_L','EyeClose_R']:
    pose_world=before@mw[:3,:3].T+mw[:3,3]
    pose_delta=field(pose_world)@np.linalg.inv(mw[:3,:3]).T
    after=(before+pose_delta).astype(np.float32)
    closure_changes[key.name]=float(np.linalg.norm(pose_delta-d,axis=1).max()*1000)
   else:
    after=(before+d).astype(np.float32)
    if key!=keys[0]:err=max(err,float(np.abs((after-new.astype(np.float32))-(before-old)).max()))
   key.data.foreach_set('co',after.ravel());key.value=0
 me.vertices.foreach_set('co',new.astype(np.float32).ravel());me.update()
 if ob.name in ['Head','GEO-Teeth']:
  N=np.zeros_like(old)
  for j in range(3):np.add.at(N,tri[:,j],n1)
  N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-15);lv=np.array([l.vertex_index for l in me.loops]);cn=np.array([n.vector[:] for n in me.corner_normals]);cn[moved[lv]]=N[lv[moved[lv]]];me.normals_split_custom_set(cn.tolist())
 assert err<6e-8
 reports.append({'mesh':ob.name,'vertices_moved':int(moved.sum()),'max_move_mm':float(np.linalg.norm(dw,axis=1).max()*1000),'unchanged_pose_delta_error_m':err,'closure_pose_delta_changes_mm':closure_changes,'flips':flips,'degenerate_before':deg0,'degenerate_after':deg1})
if group=='eyelid':
 for side in 'LR':bpy.data.objects['FACS_EyePivot_'+side].location.y+=.002
assert len(head.data.shape_keys.key_blocks)==133;bpy.context.view_layer.update()
P=coords(head.data.shape_keys.key_blocks[0].data);fit={}
for name,c in used.items():
 projected=[]
 for i in c['head_ids']:
  p=world_to_camera_view(sc,camera,Vector(P[i]));projected.append([p.x*1312,(1-p.y)*1199])
 errors=np.linalg.norm(np.array(projected)-np.array(c['targets']),axis=1)
 fit[name]={'before_mean_px':c['mean_error_px'],'after_mean_px':float(errors.mean()),'after_max_px':float(errors.max()),'projected':projected,'targets':c['targets']}
name='MH_'+group.title()+'_Curves'
bpy.ops.wm.save_as_mainfile(filepath=str(out/(name+'.blend')))
for ob in bpy.context.view_layer.objects:ob.select_set(ob.type=='MESH' or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/(name+'_raw.glb')),export_format='GLB',use_selection=True,export_apply=False,
 export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,
 export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False)
poses=[('portrait-front',camera,{}),('left-profile',bpy.data.objects['CAM-Multiview-left-profile'],{})]
poses+= [('smile-front',camera,{'AU12_B':1}),('press-front',camera,{'AU24_B':1})] if group=='lip' else [('blink-front',camera,{'EyeClose_L':1,'EyeClose_R':1}),('upper-lid-front',camera,{'AU5_B':1})]
for label,cam,pose in poses:
 for ob in bpy.data.objects:
  if ob.type=='MESH' and ob.data.shape_keys:
   for k in ob.data.shape_keys.key_blocks[1:]:k.value=pose.get(k.name,0)
 sc.camera=cam;sc.render.filepath=str(out/(label+'.png'));bpy.ops.render.render(write_still=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'group':group,'controls':len(ids),'sigma_m':sigma,'regularization':reg,'head_targets':132,'eye_recess_mm':2 if group=='eyelid' else 0,'meshes':reports,'curves':fit,'limitation':'Contour fit, not an independent likeness certification; original tracked curves require visual verification'}
assert report['source_unchanged'];(out/'feature-fit-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k!='curves'}));print(json.dumps({k:{x:y for x,y in v.items() if x.endswith('_px')} for k,v in fit.items()}))
