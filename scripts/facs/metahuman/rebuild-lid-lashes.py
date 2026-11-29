"""Replace floating lash cards with small rooted strands driven by eyelid poses.
Blender -- SOURCE.blend FRESH_OUTPUT_DIR. Preserve old cards in editable source.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source))
def co(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
head=bpy.data.objects['Head'];keys=head.data.shape_keys.key_blocks;V=co(keys[0].data)
before=[co(k.data) for k in keys]
old=bpy.data.objects['GEO-Eyelashes'];names=[k.name for k in old.data.shape_keys.key_blocks][1:];assert len(names)==31
mapping=json.loads((Path(__file__).resolve().parents[3]/'docs/m14/facs-reference-fit-20261105/visible-curve-map.json').read_text())['curves']
rng=np.random.default_rng(20261105);root_ids=[];root_weights=[];lengths=[];directions=[]
for side in ['l','r']:
 for part,n,length in [('upper',100,.0015),('lower',55,.00065)]:
  ids=np.array(mapping['crv_eyelid_'+part+'_'+side]['head_ids']);P=V[ids];arc=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))];arc/=arc[-1]
  s=np.linspace(.07,.93,n)+rng.uniform(-.002,.002,n);i=np.clip(np.searchsorted(arc,s)-1,0,len(ids)-2);t=(s-arc[i])/(arc[i+1]-arc[i])
  root_ids.extend(np.column_stack((ids[i],ids[i+1])));root_weights.extend(np.column_stack((1-t,t)))
  lengths.extend(length*rng.uniform(.7,1.2,n)*np.sin(np.pi*s)**.4)
  directions.extend(np.column_stack((np.full(n,.18 if side=='l' else -.18),np.full(n,-.78),np.full(n,.6 if part=='upper' else -.6))))
root_ids=np.array(root_ids);root_weights=np.array(root_weights);lengths=np.array(lengths);direction=np.array(directions);direction/=np.linalg.norm(direction,axis=1)[:,None]
root=np.einsum('ij,ijk->ik',root_weights,V[root_ids]);root[:,1]-=.00004
across=np.cross(direction,[0,0,1]);across/=np.linalg.norm(across,axis=1)[:,None];other=np.cross(direction,across)
verts=[];segments=4;sides=3
for j in range(segments+1):
 t=j/segments;center=root+direction*lengths[:,None]*t;center[:,2]+=.00035*t*t*(direction[:,2]>0)
 for k in range(sides):verts.append(center+(across*np.cos(2*np.pi*k/sides)+other*np.sin(2*np.pi*k/sides))*(.000035*max(.08,1-t)))
verts=np.stack(verts,axis=1).reshape(-1,3);stride=(segments+1)*sides;faces=[]
for i in range(len(root)):
 for j in range(segments):
  for k in range(sides):
   a=i*stride+j*sides+k;b=i*stride+j*sides+(k+1)%sides;faces.append((a,b,b+sides,a+sides))
old.name='GEO-Eyelashes-Archived-Cards';old.hide_render=True;old.hide_set(True)
me=bpy.data.meshes.new('GEO-Eyelashes-Rooted');me.from_pydata(verts.tolist(),[],faces);me.update();ob=bpy.data.objects.new('GEO-Eyelashes',me);head.users_collection[0].objects.link(ob)
for p in me.polygons:p.use_smooth=True
ob.shape_key_add(name='Basis')
for name in names:
 delta=np.einsum('ij,ijk->ik',root_weights,(co(keys[name].data)-V)[root_ids]);posed=verts+np.repeat(delta,stride,axis=0)
 ob.shape_key_add(name=name).data.foreach_set('co',posed.astype(np.float32).ravel())
mat=bpy.data.materials.new('MAT-Reference-Rooted-Lashes');mat.use_nodes=True;bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Base Color'].default_value=(.006,.004,.003,1);bs.inputs['Roughness'].default_value=.8;bs.inputs['Specular IOR Level'].default_value=.15;me.materials.append(mat)
assert all(np.array_equal(v,co(k.data)) for v,k in zip(before,keys))
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Rooted_Lashes.blend'))
for o in bpy.context.view_layer.objects:o.select_set((o.type=='MESH' and not o.hide_render) or o.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Rooted_Lashes_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'head_poses_unchanged':True,'lash_count':len(root),'lash_vertices':len(verts),'lash_targets':len(names),'attachment':'Linear interpolation of mapped eyelid vertices; each follower pose receives the matching head-pose root displacement','status':'candidate; verify neutral, closed lids and raised lids'}
assert report['source_unchanged'];(out/'rooted-lashes-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
