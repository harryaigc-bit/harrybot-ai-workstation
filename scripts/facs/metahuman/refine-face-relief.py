"""Local nose relief and eyelid contact-shell repair; topology/pose deltas preserved.

Blender -- SOURCE.blend FRESH_OUTPUT_DIR
The frontal camera projection of the nose stays fixed. Depth is inferred.
"""
import bpy, numpy as np, sys, json, hashlib
from pathlib import Path

source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:])
assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source));sc=bpy.context.scene
def co(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def apply(ob,delta):
 me=ob.data;keys=me.shape_keys.key_blocks;V=co(keys[0].data);new=V+delta
 me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles])
 normal=lambda p:np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]])
 n0,n1=normal(V),normal(new);flips=int((np.einsum('ij,ij->i',n0,n1)<0).sum());assert flips==0,(ob.name,flips)
 err=0
 for k in keys:
  old=co(k.data);updated=(old+delta).astype(np.float32)
  if k!=keys[0]:err=max(err,float(np.abs((updated-new.astype(np.float32))-(old-V)).max()))
  k.data.foreach_set('co',updated.ravel());k.value=0
 me.vertices.foreach_set('co',new.astype(np.float32).ravel());me.update()
 moved=np.linalg.norm(delta,axis=1)>1e-9
 N=np.zeros_like(V)
 for j in range(3):np.add.at(N,tri[:,j],n1)
 N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-15)
 lv=np.array([l.vertex_index for l in me.loops]);cn=np.array([n.vector[:] for n in me.corner_normals]);cn[moved[lv]]=N[lv[moved[lv]]];me.normals_split_custom_set(cn.tolist())
 assert err<6e-8
 return {'mesh':ob.name,'moved_vertices':int(moved.sum()),'max_move_mm':float(np.linalg.norm(delta,axis=1).max()*1000),'pose_delta_error_m':err,'flipped_faces':flips}

head=bpy.data.objects['Head'];me=head.data;V=co(me.shape_keys.key_blocks[0].data);x,y,z=V.T
edges=np.array([e.vertices[:] for e in me.edges]);a=np.r_[edges[:,0],edges[:,1]];b=np.r_[edges[:,1],edges[:,0]];degree=np.bincount(a,minlength=len(V))
weight=np.exp(-.5*((np.abs(x)-.0155)/.0045)**2-.5*((z+.031)/.0065)**2)
weight*=smooth((-y-.009)/.008)*smooth((z+.045)/.005)*(1-smooth((z+.018)/.008))
depth=y.copy()
for _ in range(16):
 mean=np.bincount(a,weights=depth[b],minlength=len(V))/np.maximum(degree,1)
 depth+=.5*weight*(mean-depth)
dy=np.clip(depth-y,-.0018,.0018)
C=np.array(sc.camera.location);delta=np.zeros_like(V);delta[:,1]=dy
delta[:,0]=(x-C[0])*dy/(y-C[1]);delta[:,2]=(z-C[2])*dy/(y-C[1])
reports=[apply(head,delta)]

occ=bpy.data.objects['GEO-EyeOcclusion'];OV=co(occ.data.shape_keys.key_blocks[0].data);od=np.zeros_like(OV)
od[:,0]=np.sign(OV[:,0])*.0025*smooth((np.abs(OV[:,0])-.026)/.012)
# Preserve the authored depth of the shell. Snapping it to a spherical globe
# introduced three flipped faces in the rejected first attempt.
reports.append(apply(occ,od))
edge_faces={}
for p in occ.data.polygons:
 for e in p.edge_keys:edge_faces[e]=edge_faces.get(e,0)+1
border=np.array(sorted({i for e,n in edge_faces.items() if n==1 for i in e}));P=OV+od
dist=np.sqrt(((P[:,None]-P[None,border])**2).sum(2)).min(1);alpha=.85*np.exp(-dist/.0024)
attr=occ.data.color_attributes['Occlusion'];attr.data.foreach_set('color',np.column_stack((np.ones((len(P),3)),alpha)).astype(np.float32).ravel())
occ.data.color_attributes.active_color=attr;occ.data.color_attributes.render_color_index=occ.data.color_attributes.active_color_index
hair=bpy.data.materials['MAT-Reference-Black-Hair'];bs=next(n for n in hair.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Roughness'].default_value=.65;bs.inputs['Specular IOR Level'].default_value=.18
assert len(me.shape_keys.key_blocks)==133
bpy.context.view_layer.update();bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Face_Relief.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Face_Relief_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'meshes':reports,'eye_shell_alpha_range':[float(alpha.min()),float(alpha.max())],'head_targets':132,'status':'candidate; verify all eyes and nose expressions before acceptance','reference_policy':'nose frontal vertex projection preserved; relief inferred from frontal shading'}
assert report['source_unchanged'];(out/'face-relief-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
