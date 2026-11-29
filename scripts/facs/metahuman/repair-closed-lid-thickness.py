"""Seat both inner wet margins behind the already fitted outer closed seam.

Blender -- SOURCE.blend FRESH_OUTPUT_DIR. Changes EyeClose_L/R only.
Unlike the previous upper-to-inner-lower fit, the contact is the OUTER seam.
The inner lower rim was 2–3 mm ABOVE that seam and intersected the upper lid.
Diffuse corrections over mesh edges, not Euclidean RBFs across nearby layers.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
from mathutils.kdtree import KDTree
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:])
assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source))
curves=json.loads(Path('D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r7/identity-curve-map.json').read_text())['curves']
head=bpy.data.objects['Head'];me=head.data;keys=me.shape_keys.key_blocks
def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
V=co(keys[0]);old={k.name:co(k) for k in keys};E=np.array([e.vertices[:] for e in me.edges]);C=np.array(bpy.context.scene.camera.location);f=1312*85/36
def project(p):return np.column_stack((656+(p[:,0]-C[0])*f/(p[:,1]-C[1]),599.5-(p[:,2]-C[2])*f/(p[:,1]-C[1])))
reports={};fields={}
for side,word in [('l','left'),('r','right')]:
 name='EyeClose_'+side.upper();P=old[name]
 ids={part:np.array(curves[key]['head_ids']) for part,key in {
  'iu':'crv_eyelid_upper_'+side,'il':'crv_eyelid_lower_'+side,
  'ou':'crv_outer_eyelid_edge_'+word+'_upper','ol':'crv_outer_eyelid_edge_'+word+'_lower'}.items()}
 # The lower external lash line is the contact. Its depth follows the eye.
 line=P[ids['ol']];order=np.argsort(line[:,0]);line=line[order]
 controls={}
 for part,vertices in ids.items():
  p=P[vertices];target=p.copy();x=p[:,0]
  target[:,1]=np.interp(x,line[:,0],line[:,1])+(0.0006 if part[0]=='i' else 0)
  target[:,2]=np.interp(x,line[:,0],line[:,2])
  # Upper and lower outer edges overlap by 0.08 mm without a visible lip.
  target[:,2]+=(-.00004 if part[1]=='u' else .00004)
  if part=='ou':target[:,1]-=.00005
  # Shared canthus endpoints remain their existing positions.
  t=(x-line[0,0])/(line[-1,0]-line[0,0]);fade=np.clip(np.minimum(t,1-t)/.10,0,1);fade=fade*fade*(3-2*fade)
  target=p+(target-p)*fade[:,None]
  for i,d in zip(vertices,target-p):controls.setdefault(int(i),[]).append(d)
 control_ids=np.array(list(controls));D=np.array([np.mean(controls[i],axis=0) for i in control_ids])
 # Local support with fixed boundary. Convex harmonic averaging cannot create
 # the 5+ mm RBF overshoot seen in the previous attempt.
 nearest=np.full(len(V),np.inf)
 for p in V[control_ids]:nearest=np.minimum(nearest,np.linalg.norm(V-p,axis=1))
 active=nearest<.010
 active &= V[:,0]>0 if side=='l' else V[:,0]<0
 edge_mask=active[E].any(1);e=E[edge_mask]
 src=np.concatenate((e[:,0],e[:,1]));dst=np.concatenate((e[:,1],e[:,0]))
 w=1/np.maximum(np.linalg.norm(V[src]-V[dst],axis=1),.00005)
 denom=np.bincount(src,weights=w,minlength=len(V));denom=np.maximum(denom,1e-12)
 fixed=~active;fixed[control_ids]=True
 delta=np.zeros_like(V);delta[control_ids]=D
 residual=0
 for iteration in range(1800):
  avg=np.column_stack([np.bincount(src,weights=w*delta[dst,j],minlength=len(V))/denom for j in range(3)])
  avg[fixed]=delta[fixed];residual=float(np.max(np.abs(avg-delta)));delta=avg
  if residual<1e-10:break
 assert np.linalg.norm(delta,axis=1).max()<.004
 Q=P+delta;keys[name].data.foreach_set('co',Q.astype(np.float32).ravel());fields[name]=delta
 reports[name]={'max_change_mm':float(np.linalg.norm(delta,axis=1).max()*1000),'changed_vertices':int(np.count_nonzero(np.linalg.norm(delta,axis=1)>1e-8)),'iterations':iteration+1,'residual_m':residual,
 'curves':{part:{'before_xyz':P[ii].tolist(),'after_xyz':Q[ii].tolist(),'before_px':project(P[ii]).tolist(),'after_px':project(Q[ii]).tolist()} for part,ii in ids.items()}}
 # Transfer the local skin field to upper and lower lash roots together.
lashes=bpy.data.objects['GEO-Eyelashes'];lk=lashes.data.shape_keys.key_blocks;B=co(lk[0]);tree=KDTree(len(V))
for i,p in enumerate(V):tree.insert(p,i)
tree.balance()
indices=[];weights=[]
for p in B:
 near=tree.find_n(p,4);indices.append([n[1] for n in near]);w=np.array([1/max(n[2],.00001)**2 for n in near]);weights.append(w/w.sum())
indices=np.array(indices);weights=np.array(weights)
for name,d in fields.items():
 change=np.sum(d[indices]*weights[:,:,None],axis=1);lk[name].data.foreach_set('co',(co(lk[name])+change).astype(np.float32).ravel())
for k in keys:
 k.value=0
 if k.name not in reports:assert np.array_equal(co(k),old[k.name])
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Closed_Lid_Thickness.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Closed_Lid_Thickness_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'neutral_and_other_head_poses_unchanged':True,'head_targets':len(keys)-1,'poses':reports,'status':'candidate: requires progressive and combination rendering'}
assert report['source_unchanged'];(out/'closed-lid-thickness-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps({k:v for k,v in report.items() if k!='poses'}))
