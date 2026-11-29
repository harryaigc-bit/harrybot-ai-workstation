"""Narrow the exposed upper-lid inner margin, preserving the fitted outer edge.
Blender -- SOURCE.blend FRESH_OUTPUT_DIR
The original inner rim sat roughly 8 px below the outer rim at the iris. Fit it
to a 1.3 px visible wet margin in the registered camera. Keep closed-lid endpoints
unchanged on the closing side, so thinning neutral lids cannot create a blink gap.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source))
root=Path(__file__).resolve().parents[3]
original=json.loads(Path('D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r7/identity-curve-map.json').read_text())['curves']
visible=json.loads((root/'docs/m14/facs-reference-fit-20261105/visible-curve-map.json').read_text())['curves']
head=bpy.data.objects['Head'];me=head.data;keys=me.shape_keys.key_blocks
def co(k):
 a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
V=co(keys[0]);C=np.array(bpy.context.scene.camera.location);f=1312*85/36
def project(p):return np.column_stack((656+(p[:,0]-C[0])*f/(p[:,1]-C[1]),599.5-(p[:,2]-C[2])*f/(p[:,1]-C[1])))
controls={};details={}
for side in ['l','r']:
 name='crv_eyelid_upper_'+side;inner=np.array(original[name]['head_ids']);outer=np.array(visible[name]['head_ids'])
 pi=project(V[inner]);po=project(V[outer]);order=np.argsort(po[:,0]);target=pi.copy()
 target[:,1]=np.interp(pi[:,0],po[order,0],po[order,1])+1.3
 # Fade to unchanged corners where inner/outer curves converge.
 span=(pi[:,0]-po[:,0].min())/(po[:,0].max()-po[:,0].min())
 weight=smooth(span/.15)*smooth((1-span)/.15)
 d=np.zeros((len(inner),3));d[:,2]=(pi[:,1]-target[:,1])*(V[inner,1]-C[1])/f*weight
 for i,delta in zip(inner,d):controls.setdefault(int(i),[]).append(delta)
 for i in outer:controls.setdefault(int(i),[]).append(np.zeros(3))
 details[side]={'inner':inner.tolist(),'outer':outer.tolist(),'before_vertical_band_px':(pi[:,1]-np.interp(pi[:,0],po[order,0],po[order,1])).tolist()}
ids=np.array(list(controls));centres=V[ids];D=np.array([np.mean(controls[i],axis=0) for i in ids]);sigma=.002
K=np.exp(-np.sum((centres[:,None]-centres[None,:])**2,axis=2)/(2*sigma*sigma));coeff=np.linalg.solve(K+np.eye(len(K))*.01,D)
delta=np.zeros_like(V)
for start in range(0,len(V),1000):
 p=V[start:start+1000];delta[start:start+1000]=np.exp(-np.sum((p[:,None]-centres[None,:])**2,axis=2)/(2*sigma*sigma))@coeff
delta[np.linalg.norm(delta,axis=1)<1e-8]=0
new=V+delta;moved=np.linalg.norm(delta,axis=1)>0
assert np.linalg.norm(delta,axis=1).max()<.003
me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles])
def norm(p):return np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]])
n0,n1=norm(V),norm(new);assert not (np.einsum('ij,ij->i',n0,n1)<0).any()
closure={}
for k in keys:
 old=co(k);shift=delta.copy()
 if k.name in ['EyeClose_L','EyeClose_R']:
  closing=V[:,0]>0 if k.name.endswith('_L') else V[:,0]<0
  shift[closing]=0
  closure[k.name]={'closing_side_coordinates_unchanged':True,'changed_opposite_vertices':int(np.count_nonzero(np.linalg.norm(shift,axis=1)))}
 k.data.foreach_set('co',(old+shift).astype(np.float32).ravel());k.value=0
 if k.name in closure:assert np.array_equal(co(k)[closing],old[closing])
me.vertices.foreach_set('co',new.astype(np.float32).ravel());me.update()
N=np.zeros_like(V)
for j in range(3):np.add.at(N,tri[:,j],n1)
N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-15);lv=np.array([l.vertex_index for l in me.loops]);cn=np.array([n.vector[:] for n in me.corner_normals]);cn[moved[lv]]=N[lv[moved[lv]]];me.normals_split_custom_set(cn.tolist())
for side,entry in details.items():
 pi=project(new[entry['inner']]);po=project(new[entry['outer']]);order=np.argsort(po[:,0]);entry['after_vertical_band_px']=(pi[:,1]-np.interp(pi[:,0],po[order,0],po[order,1])).tolist()
 entry['outer_edge_max_displacement_mm']=float(np.linalg.norm(delta[entry['outer']],axis=1).max()*1000)
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Upper_Lid_Margin.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Upper_Lid_Margin_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'moved_vertices':int(moved.sum()),'max_change_mm':float(np.linalg.norm(delta,axis=1).max()*1000),'head_targets':len(keys)-1,'reversed_neutral_faces':0,'closure':closure,'boundaries':details,'status':'candidate; inspect neutral, full blink and raised upper lids before acceptance'}
assert report['source_unchanged'];(out/'upper-lid-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps({k:v for k,v in report.items() if k!='boundaries'}))
