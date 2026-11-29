"""Shorten individual lash cards from their lid-side roots, in every pose.
Blender -- SOURCE.blend FRESH_OUTPUT_DIR
"""
import bpy, numpy as np, sys, json, hashlib
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source))
head=bpy.data.objects['Head'];head.data.calc_loop_triangles();tree=BVHTree.FromPolygons([v.co[:] for v in head.data.vertices],[t.vertices[:] for t in head.data.loop_triangles],all_triangles=True)
lash=bpy.data.objects['GEO-Eyelashes'];me=lash.data;keys=me.shape_keys.key_blocks
def co(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
def head_hash():
 h=hashlib.sha256()
 for k in head.data.shape_keys.key_blocks:h.update(co(k.data).astype(np.float32).tobytes())
 return h.hexdigest()
before_head=head_hash();V=co(keys[0].data);adj=[set() for _ in V]
for e in me.edges:
 a,b=e.vertices;adj[a].add(b);adj[b].add(a)
unseen=set(range(len(V)));components=[]
while unseen:
 todo=[unseen.pop()];ids=[]
 while todo:
  i=todo.pop();ids.append(i)
  for n in adj[i]:
   if n in unseen:unseen.remove(n);todo.append(n)
 ids=np.array(ids);distance=np.array([tree.find_nearest(Vector(V[i]))[3] for i in ids]);root=ids[np.argsort(distance)[:2]]
 center=V[root].mean(0);tip=ids[np.argmax(np.linalg.norm(V[ids]-center,axis=1))]
 components.append((ids,root,tip,.45 if center[2]>-.002 else .35))
maxmove=0;maxflips=0
me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles]);normal=lambda p:np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]])
for key in keys:
 old=co(key.data);new=old.copy()
 for ids,root,tip,factor in components:
  anchor=old[root].mean(0);axis=old[tip]-anchor;axis/=max(np.linalg.norm(axis),1e-12)
  along=(old[ids]-anchor)@axis;new[ids]-=(1-factor)*along[:,None]*axis
 n0,n1=normal(old),normal(new);flips=int((np.einsum('ij,ij->i',n0,n1)<-1e-20).sum());assert flips==0,(key.name,flips);maxflips=max(maxflips,flips)
 maxmove=max(maxmove,float(np.linalg.norm(new-old,axis=1).max()));key.data.foreach_set('co',new.astype(np.float32).ravel());key.value=0
me.vertices.foreach_set('co',co(keys[0].data).astype(np.float32).ravel());me.update()
mat=me.materials[0];bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Roughness'].default_value=.8;bs.inputs['Specular IOR Level'].default_value=.12
assert head_hash()==before_head
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Reference_Lashes.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Reference_Lashes_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'cards':len(components),'lash_targets':len(keys)-1,'head_pose_hash_unchanged':head_hash()==before_head,'upper_length_scale':.45,'lower_length_scale':.35,'max_vertex_move_mm':maxmove*1000,'max_reversed_faces_across_lash_poses':maxflips,'status':'candidate; review neutral and closed lids in Electron'}
assert report['source_unchanged'];(out/'lash-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
