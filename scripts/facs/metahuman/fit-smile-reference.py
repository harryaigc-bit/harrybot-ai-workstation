"""Repair AU12 mouth/alar deformation against the inferred closed-lip reference.
Blender -- SOURCE.blend FRESH_OUTPUT_DIR
Neutral and non-AU12 poses stay byte-identical. Reference points are approximate
manual observations, not measured anatomy. Preserve separate AU6 eye controls.
"""
import bpy, numpy as np, json, sys, hashlib
from pathlib import Path
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:])
assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source))
root=Path(__file__).resolve().parents[3]
curves=json.loads((root/'docs/m14/facs-reference-fit-20261105/visible-curve-map.json').read_text())['curves']
head=bpy.data.objects['Head'];me=head.data;keys=me.shape_keys.key_blocks
def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
V=co(keys[0]);old={k.name:co(k) for k in keys}
P=old['AU12_B'];C=np.array(bpy.context.scene.camera.location);f=1312*85/36
assert abs(bpy.context.scene.camera.data.lens-85)<.01
targets={'pt_mouth_corner_l':[782,774],'pt_mouth_corner_r':[560,777],
 'pt_lip_upper_outer_m':[670,766],'pt_lip_lower_outer_m':[670,825],
 'pt_lip_upper_inner_m':[670,791.5],'pt_lip_lower_inner_m':[670,792]}
ids=np.array([curves[n]['head_ids'][0] for n in targets]);uv=np.array(list(targets.values()))
centres=P[ids];D=np.zeros_like(centres)
D[:,0]=C[0]+(uv[:,0]-656)*(centres[:,1]-C[1])/f-centres[:,0]
D[:,2]=C[2]+(599.5-uv[:,1])*(centres[:,1]-C[1])/f-centres[:,2]
sigma=.012;K=np.exp(-np.sum((centres[:,None]-centres[None,:])**2,axis=2)/(2*sigma*sigma))
coeff=np.linalg.solve(K+np.eye(len(K))*.015,D)
field=np.exp(-np.sum((P[:,None]-centres[None,:])**2,axis=2)/(2*sigma*sigma))@coeff
x,y,z=V.T
field*=((1-smooth((y-.002)/.020))*smooth((-z-.042)/.010)*(1-smooth((-z-.082)/.025)))[:,None]
# The original template pulls the nasal wings strongly with AU12. On this
# fitted identity that buckles the alar junction. Retain a small, smoothly
# fading response while leaving the dedicated nose AUs unchanged.
nasal=(1-smooth((np.abs(x)-.012)/.012))*smooth((z+.050)/.009)*(1-smooth((z+.018)/.012))*(1-smooth((y+.005)/.018))
correction=field-.75*nasal[:,None]*(P-V)
lengths=np.column_stack([np.linalg.norm(old['AU12_'+s]-V,axis=1) for s in 'LR'])
fractions=lengths/np.maximum(lengths.sum(1,keepdims=True),1e-15)
me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles])
def normal(p):return np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]])
reports={}
for name,amount in [('AU12_B',np.ones(len(V))),('AU12_L',fractions[:,0]),('AU12_R',fractions[:,1])]:
 updated=old[name]+correction*amount[:,None]
 flips=int((np.einsum('ij,ij->i',normal(old[name]),normal(updated))<0).sum())
 assert flips==0,(name,flips)
 assert np.linalg.norm(updated-old[name],axis=1).max()<.006
 keys[name].data.foreach_set('co',updated.astype(np.float32).ravel())
 reports[name]={'max_change_mm':float(np.linalg.norm(updated-old[name],axis=1).max()*1000),'reversed_faces_vs_original_pose':flips}
for k in keys:
 k.value=0
 if k.name not in reports:assert np.array_equal(co(k),old[k.name]),k.name
def project(p):return np.column_stack((656+(p[:,0]-C[0])*f/(p[:,1]-C[1]),599.5-(p[:,2]-C[2])*f/(p[:,1]-C[1])))
before=project(P[ids]);after=project(co(keys['AU12_B'])[ids])
fit={n:{'target':targets[n],'before':before[i].tolist(),'after':after[i].tolist(),'before_error_px':float(np.linalg.norm(before[i]-uv[i])),'after_error_px':float(np.linalg.norm(after[i]-uv[i]))} for i,n in enumerate(targets)}
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Smile_Reference.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Smile_Reference_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'reference':'docs/m14/facs-photo-reference/expressions-v1/natural-closed-lip-smile.png','reference_is_inferred':True,'head_targets':len(keys)-1,'neutral_unchanged':True,'non_AU12_poses_unchanged':True,'poses':reports,'landmarks':fit,'status':'candidate; requires visual review including combined AU6/AU12/AU26 and bilateral controls'}
assert report['source_unchanged'];(out/'smile-reference-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
