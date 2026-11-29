"""Remove nasal surface corrugation without shifting frontal registration.

Blender -- SOURCE.blend FRESH_OUTPUT_DIR. The depth fairing is inferred, not a
measurement from the frontal image. Preserve topology, UVs, nostril boundaries,
eyelid/lip contacts, and relative FACS displacements. Inspect both profiles.
"""
import bpy, numpy as np, json, sys, hashlib, argparse
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree

parser=argparse.ArgumentParser(); parser.add_argument('source'); parser.add_argument('output'); parser.add_argument('--full-surface',action='store_true')
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
source, out = map(lambda p: Path(p).resolve(), [args.source,args.output])
assert not out.exists(); out.mkdir(parents=True)
source_sha = hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source))
head=bpy.data.objects['Head']; me=head.data; keys=me.shape_keys.key_blocks
def coords(data):
    a=np.empty(len(data)*3,np.float32); data.foreach_get('co',a)
    return a.reshape(-1,3).astype(float)
def smooth(t):
    t=np.clip(t,0,1); return t*t*(3-2*t)
V=coords(keys[0].data); x,y,z=V.T
me.calc_loop_triangles(); tri=np.array([t.vertices[:] for t in me.loop_triangles])
E=np.array([e.vertices[:] for e in me.edges]); a=np.r_[E[:,0],E[:,1]]; b=np.r_[E[:,1],E[:,0]]
degree=np.maximum(np.bincount(a,minlength=len(V)),1)
def mean(P):
    return np.column_stack([np.bincount(a,weights=P[b,j],minlength=len(V))/degree for j in range(P.shape[1])])
weight=np.exp(-.5*(x/.021)**2-.5*((y+.027)/.023)**2-.5*((z+.023)/.017)**2)
weight*=1-smooth((np.abs(x)-.026)/.012)
weight*=smooth((z+.050)/.010)*(1-smooth((z-.002)/.016))
curves=json.loads(Path('D:/hairuibo-3d-assets/facs-head/metahuman-multiview/20261105-r7/identity-curve-map.json').read_text())['curves']
locked=sorted({i for name,c in curves.items() if name.startswith('crv_') and any(s in name for s in ['eyelid','lip','nostril']) for i in c['head_ids']})
dist=np.full(len(V),np.inf)
for p in V[locked]: dist=np.minimum(dist,np.linalg.norm(V-p,axis=1))
weight*=smooth((dist-.0015)/.0045)
tree=BVHTree.FromPolygons(V.tolist(),tri.tolist(),all_triangles=True)
visible=np.zeros(len(V),float)
for camera in [[0,-.75,0],[.45,-.6,0],[-.45,-.6,0]]:
    camera=np.array(camera)
    for i in np.flatnonzero(weight>1e-7):
        ray=V[i]-camera; length=np.linalg.norm(ray)
        hit,_,_,_=tree.ray_cast(Vector(camera),Vector(ray/length),float(length+.001))
        if hit is not None and np.linalg.norm(np.array(hit)-V[i])<.0003: visible[i]=1
for _ in range(5): visible=np.minimum(visible,mean(visible[:,None])[:,0])
weight*=smooth(visible)
# Positive/negative diffusion suppresses local corrugation while reducing the
# systematic shrinkage of plain Laplacian smoothing. Not a likeness metric.
fair=V.copy()
if args.full_surface:
    for _ in range(32): fair+=.3*weight[:,None]*(mean(fair)-fair)
else:
    for _ in range(36):
        fair+=.48*weight[:,None]*(mean(fair)-fair)
        fair-=.49*weight[:,None]*(mean(fair)-fair)
C=np.array(bpy.context.scene.camera.location); dy=fair[:,1]-y
delta=fair-V if args.full_surface else (V-C)*((dy/(y-C[1]))[:,None]); new=V+delta
movement=np.linalg.norm(delta,axis=1)
assert movement.max()<.003, float(movement.max())
normal=lambda P:np.cross(P[tri[:,1]]-P[tri[:,0]],P[tri[:,2]]-P[tri[:,0]])
n0,n1=normal(V),normal(new)
flips=np.flatnonzero(np.einsum('ij,ij->i',n0,n1)<0)
assert not len(flips), flips.tolist()
max_error=0
for k in keys:
    old=coords(k.data); updated=(old+delta).astype(np.float32)
    if k!=keys[0]: max_error=max(max_error,float(np.abs((updated-new.astype(np.float32))-(old-V)).max()))
    k.data.foreach_set('co',updated.ravel()); k.value=0
me.vertices.foreach_set('co',new.astype(np.float32).ravel()); me.update()
norm=np.zeros_like(V)
for j in range(3): np.add.at(norm,tri[:,j],n1)
norm/=np.maximum(np.linalg.norm(norm,axis=1,keepdims=True),1e-15)
lv=np.array([l.vertex_index for l in me.loops]); cn=np.array([n.vector[:] for n in me.corner_normals])
moved=movement>1e-9; cn[moved[lv]]=norm[lv[moved[lv]]]
me.normals_split_custom_set(cn.tolist())
def project(P):
    return np.column_stack((656+(P[:,0]-C[0])*1312*85/36/(P[:,1]-C[1]),599.5-(P[:,2]-C[2])*1312*85/36/(P[:,1]-C[1])))
report={'source':str(source),'source_sha256':source_sha,'method':'full-surface-laplacian' if args.full_surface else 'ray-aligned-taubin','moved_vertices':int(moved.sum()),'max_displacement_mm':float(movement.max()*1000),'reversed_neutral_triangles':len(flips),'max_relative_morph_error_m':max_error,'head_morphs':len(keys)-1,'locked_curve_max_displacement_mm':float(movement[locked].max()*1000),'frontal_vertex_max_shift_px':float(np.linalg.norm(project(new)-project(V),axis=1).max()),'depth_policy':'Inferred local surface repair; visual review required. Nostril rims and eye/lip curves locked.'}
assert max_error<6e-8
assert hashlib.sha256(source.read_bytes()).hexdigest()==source_sha
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Nasal_Surface.blend'))
for ob in bpy.context.view_layer.objects: ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Nasal_Surface.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
(out/'nasal-surface-report.json').write_text(json.dumps(report,indent=2)); print('RESULT '+json.dumps(report))
