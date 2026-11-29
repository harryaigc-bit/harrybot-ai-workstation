"""Repair upper-lid overshoot in EyeClose_L/R using the lower contact curve.
Blender -- SOURCE.blend FRESH_OUTPUT_DIR. Neutral and all other head poses fixed.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source))
root=Path(__file__).resolve().parents[3]
original=json.loads(Path('D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r7/identity-curve-map.json').read_text())['curves']
visible=json.loads((root/'docs/m14/facs-reference-fit-20261105/visible-curve-map.json').read_text())['curves']
head=bpy.data.objects['Head'];keys=head.data.shape_keys.key_blocks
def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
V=co(keys[0]);old={k.name:co(k) for k in keys};C=np.array(bpy.context.scene.camera.location);f=1312*85/36
def project(p):return np.column_stack((656+(p[:,0]-C[0])*f/(p[:,1]-C[1]),599.5-(p[:,2]-C[2])*f/(p[:,1]-C[1])))
reports={};fields={}
for side in ['l','r']:
 name='EyeClose_'+side.upper();P=old[name];lower=np.array(visible['crv_eyelid_lower_'+side]['head_ids']);lo=project(P[lower]);order=np.argsort(lo[:,0]);controls={}
 for label,mapping,offset,depth_offset in [('inner',original,1.,-.00005),('outer',visible,.3,-.0003)]:
  ids=np.array(mapping['crv_eyelid_upper_'+side]['head_ids']);p=P[ids];u=project(p)[:,0]
  # Limit depth correction to 1 mm; an unconstrained correspondence near
  # eye corners can drag deep inner tissue instead of the visible contact.
  y=p[:,1]+np.clip(np.interp(u,lo[order,0],P[lower[order],1])+depth_offset-p[:,1],-.001,.001)
  target_y=np.interp(u,lo[order,0],lo[order,1])+offset
  target=p.copy();target[:,1]=y;target[:,0]=C[0]+(u-656)*(y-C[1])/f;target[:,2]=C[2]+(599.5-target_y)*(y-C[1])/f
  for i,d in zip(ids,target-p):controls.setdefault(int(i),[]).append(d)
 for i in lower:controls.setdefault(int(i),[]).append(np.zeros(3))
 ids=np.array(list(controls));centres=V[ids];D=np.array([np.mean(controls[i],axis=0) for i in ids]);sigma=.008
 K=np.exp(-np.sum((centres[:,None]-centres[None,:])**2,axis=2)/(2*sigma*sigma));coeff=np.linalg.solve(K+np.eye(len(K))*.015,D)
 def evaluate(p):return np.exp(-np.sum((p[:,None]-centres[None,:])**2,axis=2)/(2*sigma*sigma))@coeff
 delta=np.vstack([evaluate(V[s:s+1000]) for s in range(0,len(V),1000)])
 delta[V[:,0]<0 if side=='l' else V[:,0]>0]=0
 delta[np.linalg.norm(delta,axis=1)<1e-8]=0
 print('MAX_CHANGE',name,float(np.linalg.norm(delta,axis=1).max()*1000))
 assert np.linalg.norm(delta,axis=1).max()<.005
 keys[name].data.foreach_set('co',(P+delta).astype(np.float32).ravel());fields[name]=(centres,coeff,sigma)
 upper=np.array(original['crv_eyelid_upper_'+side]['head_ids'])
 def gaps(points):
  a=project(points[upper]);b=project(points[lower]);o=np.argsort(b[:,0]);return a[:,1]-np.interp(a[:,0],b[o,0],b[o,1])
 reports[name]={'max_change_mm':float(np.linalg.norm(delta,axis=1).max()*1000),'before_gap_px':gaps(P).tolist(),'after_gap_px':gaps(P+delta).tolist()}
# Rooted lash geometry already follows these upper rim vertices; apply the
# same local neutral-space field to the affected follower poses.
lashes=bpy.data.objects['GEO-Eyelashes'];lk= lashes.data.shape_keys.key_blocks;B=co(lk[0])
for name,(centres,coeff,sigma) in fields.items():
 d=np.exp(-np.sum((B[:,None]-centres[None,:])**2,axis=2)/(2*sigma*sigma))@coeff
 d[B[:,0]<0 if name.endswith('_L') else B[:,0]>0]=0
 lk[name].data.foreach_set('co',(co(lk[name])+d).astype(np.float32).ravel())
for k in keys:
 k.value=0
 if k.name not in reports:assert np.array_equal(co(k),old[k.name])
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Lid_Closure.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Lid_Closure_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'neutral_and_other_head_poses_unchanged':True,'head_targets':len(keys)-1,'poses':reports,'status':'candidate; inspect progressive closure and combinations'}
assert report['source_unchanged'];(out/'lid-closure-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps({k:v for k,v in report.items() if k!='poses'}))
