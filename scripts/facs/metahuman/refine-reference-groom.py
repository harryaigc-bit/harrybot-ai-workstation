"""Deterministic short black strand overlay on the fitted MetaHuman scalp.

Blender -- SOURCE.blend FRESH_OUTPUT_DIR [strand_count=32000]
Preserves authored cards as an editable underlayer and all expression coordinates.
The front reference defines the hairline; rear flow remains inferred.
"""
import bpy,numpy as np,sys,json,hashlib,math
from pathlib import Path
from mathutils.kdtree import KDTree

args=sys.argv[sys.argv.index('--')+1:];source,out=map(lambda p:Path(p).resolve(),args[:2]);count=int(args[2]) if len(args)>2 else 32000
reference=Path(args[3]).resolve() if len(args)>3 else Path(__file__).resolve().parents[3]/'docs/m14/facs-photo-reference/asian-neutral-reference-v1.png'
assert not out.exists();out.mkdir(parents=True);sha=hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source));sc=bpy.context.scene;head=bpy.data.objects['Head']
def poses():
 h=hashlib.sha256()
 for o in sorted(bpy.data.objects,key=lambda o:o.name):
  if o.type=='MESH' and o.data.shape_keys:
   for k in o.data.shape_keys.key_blocks:
    a=np.empty(len(k.data)*3,np.float32);k.data.foreach_get('co',a);h.update(o.name.encode());h.update(k.name.encode());h.update(a.tobytes())
 return h.hexdigest()
before=poses();me=head.data;me.calc_loop_triangles();V=np.array([v.co[:] for v in me.vertices]);N=np.array([v.normal[:] for v in me.vertices]);T=np.array([t.vertices[:] for t in me.loop_triangles])
def hairline(p):
 phi=np.degrees(np.arctan2(np.abs(p[:,0]),.070-p[:,1]))
 return np.interp(phi,[0,30,45,60,80,95,115,140,180],[.064,.058,.035,-.005,-.018,.012,-.025,-.060,-.065])
def scalp(p):
 # Ear helix curves in the fitted head span y=.061..095, z=-.051..002.
 # A previous rectangular exclusion removed valid scalp above the ear.
 ear=(np.abs(p[:,0])>.063)&(((p[:,1]-.078)/.024)**2+((p[:,2]+.025)/.032)**2<1)
 return (p[:,2]>hairline(p))&(p[:,1]>-.050)&~ear
centres=V[T].mean(1);eligible=scalp(centres)
area=np.linalg.norm(np.cross(V[T[:,1]]-V[T[:,0]],V[T[:,2]]-V[T[:,0]]),axis=1)/2
area*=eligible;assert area.sum()>.01
rng=np.random.default_rng(20261105);choice=rng.choice(len(T),count,p=area/area.sum());r=rng.random((count,2));rootw=np.column_stack((1-np.sqrt(r[:,0]),np.sqrt(r[:,0])*(1-r[:,1]),np.sqrt(r[:,0])*r[:,1]))
P=np.einsum('ij,ijk->ik',rootw,V[T[choice]]);norm=np.einsum('ij,ijk->ik',rootw,N[T[choice]]);norm/=np.linalg.norm(norm,axis=1)[:,None]
keep=scalp(P);P=P[keep];norm=norm[keep];count=len(P)
top=np.clip((P[:,2]-.025)/.065,0,1)
# Short upright crown, softly forward textured fringe, and downward side/back flow.
flow=np.column_stack((np.full(count,-.18),-.75*top+.20*(1-top),-(1-top)*1.1))
flow-=norm*np.einsum('ij,ij->i',flow,norm)[:,None];flow/=np.maximum(np.linalg.norm(flow,axis=1)[:,None],1e-8)
# Match the front reference's measured strand orientation. Structure-tensor
# tangents constrain scalp directions only where the photo actually shows hair.
photo=bpy.data.images.load(str(reference),check_existing=True);w,h=photo.size
px=np.empty(w*h*4,np.float32);photo.pixels.foreach_get(px);rgb=px.reshape(h,w,4)[::-1,:,:3];gray=rgb@np.array([.2126,.7152,.0722]);gy,gx=np.gradient(gray)
def blur(a):return sum(np.roll(np.roll(a,y,0),x,1) for x in range(-3,4) for y in range(-3,4))/49
jxx,jyy,jxy=blur(gx*gx),blur(gy*gy),blur(gx*gy)
angle=.5*np.arctan2(2*jxy,jxx-jyy)+np.pi/2
confidence=np.sqrt((jxx-jyy)**2+4*jxy*jxy)/(jxx+jyy+1e-8)
C=np.array(sc.camera.location);f=w*sc.camera.data.lens/sc.camera.data.sensor_width;d=P[:,1]-C[1]
qx=w/2+(P[:,0]-C[0])*f/d;qy=h/2-(P[:,2]-C[2])*f/d
ix=np.clip(np.rint(qx).astype(int),0,w-1);iy=np.clip(np.rint(qy).astype(int),0,h-1)
view=C-P;view/=np.linalg.norm(view,axis=1)[:,None];facing=np.einsum('ij,ij->i',view,norm)
visible=(facing>.3)&(gray[iy,ix]<.24)&(qy<470)&(qy>30)&(qx>300)&(qx<1030)
ids=np.nonzero(visible)[0];A=np.zeros((len(ids),3,3));A[:,0,0]=f/d[ids];A[:,0,1]=-f*(P[ids,0]-C[0])/d[ids]**2;A[:,1,1]=f*(P[ids,2]-C[2])/d[ids]**2;A[:,1,2]=-f/d[ids];A[:,2,:]=norm[ids]
theta=angle[iy[ids],ix[ids]];b=np.column_stack((np.cos(theta),np.sin(theta),np.zeros(len(ids))))
tangent=np.linalg.solve(A,b[...,None])[...,0];tangent/=np.linalg.norm(tangent,axis=1)[:,None]
tangent*=np.where(np.einsum('ij,ij->i',tangent,flow[ids])<0,-1,1)[:,None]
weight=np.clip(confidence[iy[ids],ix[ids]]*1.8,0,.95)
flow[ids]=flow[ids]*(1-weight[:,None])+tangent*weight[:,None];flow/=np.linalg.norm(flow,axis=1)[:,None]
noise=rng.normal(size=(count,3));noise-=norm*np.einsum('ij,ij->i',noise,norm)[:,None];noise/=np.maximum(np.linalg.norm(noise,axis=1)[:,None],1e-8)
length=(.005+.022*top)*rng.uniform(.8,1.15,count)
direction=norm*(.35+.40*top[:,None])+flow*(.75-.25*top[:,None])+noise*.28
direction/=np.linalg.norm(direction,axis=1)[:,None]
side=np.cross(direction,np.tile([0,1,0],(count,1)));side/=np.maximum(np.linalg.norm(side,axis=1)[:,None],1e-8);other=np.cross(direction,side)
radius=rng.uniform(.000050,.000080,count);segments=5;sides=3
# Nearby fibres share a curved tuft direction; independent jitter only breaks up
# the edge. This avoids the straight, evenly radiating bristles of the first pass.
clump=np.column_stack((np.sin(P[:,0]*650+P[:,1]*180),np.cos(P[:,1]*650-P[:,2]*160),np.sin(P[:,2]*550)))
clump-=norm*np.einsum('ij,ij->i',clump,norm)[:,None]
clump/=np.maximum(np.linalg.norm(clump,axis=1)[:,None],1e-8)
groomflow=flow*.95+clump*.12+noise*.04
groomflow/=np.maximum(np.linalg.norm(groomflow,axis=1)[:,None],1e-8)
guides=np.arange(0,count,25);tree=KDTree(len(guides))
for i,k in enumerate(guides):tree.insert(P[k],i)
tree.balance();guide=np.array([guides[tree.find(p)[1]] for p in P])
attraction=rng.uniform(.78,.94,count);attraction[rng.random(count)<.06]=.2
length=length*.2+length[guide]*.8
vertices=[]
for j in range(segments+1):
 t=j/segments
 lift=(.16+.47*top)*np.sin(t*np.pi*.55)
 center=P+norm*(.00012+length*lift)[:,None]+groomflow*length[:,None]*t*.85+noise*.00015*np.sin(t*np.pi)
 center+=(center[guide]-center)*(attraction*t*t)[:,None]
 for k in range(sides):
  theta=2*np.pi*k/sides;cross=side*np.cos(theta)+other*np.sin(theta)
  vertices.append(center+cross*(radius*max(.06,(1-t)**.6))[:,None])
# Strand-major order keeps each strand's tapered tube connected.
vertices=np.stack(vertices,axis=1).reshape(-1,3);faces=[];stride=(segments+1)*sides
for i in range(count):
 base=i*stride
 for j in range(segments):
  for k in range(sides):
   a=base+j*sides+k;b=base+j*sides+(k+1)%sides;c=b+sides;d=a+sides;faces.append((a,b,c,d))
mesh=bpy.data.meshes.new('GEO-Reference-Short-Strands');mesh.from_pydata(vertices.tolist(),[],faces);mesh.update()
ob=bpy.data.objects.new(mesh.name,mesh);head.users_collection[0].objects.link(ob)
for p in mesh.polygons:p.use_smooth=True
mat=bpy.data.materials.new('MAT-Reference-Black-Hair');mat.use_nodes=True;bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Base Color'].default_value=(.004,.003,.002,1);bs.inputs['Roughness'].default_value=.38;bs.inputs['Specular IOR Level'].default_value=.45;mesh.materials.append(mat)
hidden=[]
for o in bpy.data.objects:
 if o.name=='GEO-Hair' or o.name.startswith('GEO-Hair-Density-'):
  o.hide_render=True;o.hide_set(True);hidden.append(o.name)
# Bake the dense hair's ambient occlusion on the scalp UV, never across the ear
# islands or exposed forehead. glTF AO affects indirect light; it is independent
# of the face albedo and can be replaced by engine hair shadows in the future.
margin=np.clip((V[:,2]-hairline(V))/.005,0,1);margin=margin*margin*(3-2*margin);margin*=scalp(V)
coverage=np.repeat((1-.94*margin)[:,None],3,axis=1)
attr=me.color_attributes.new(name='HAIR_SCALP_AO',type='FLOAT_COLOR',domain='POINT');attr.data.foreach_set('color',np.column_stack((coverage,np.ones(len(V)))).astype(np.float32).ravel())
skin=me.materials[0];temp=bpy.data.materials.new('MAT-Hair-Scalp-AO-Bake');temp.use_nodes=True;nt=temp.node_tree;nt.nodes.clear();a=nt.nodes.new('ShaderNodeAttribute');a.attribute_name=attr.name;e=nt.nodes.new('ShaderNodeEmission');output=nt.nodes.new('ShaderNodeOutputMaterial');nt.links.new(a.outputs['Color'],e.inputs['Color']);nt.links.new(e.outputs[0],output.inputs['Surface'])
ao=bpy.data.images.new('scalp_hair_occlusion',2048,2048,alpha=False);ao.colorspace_settings.name='Non-Color';target=nt.nodes.new('ShaderNodeTexImage');target.image=ao;nt.nodes.active=target
for o in bpy.context.view_layer.objects:o.select_set(False)
head.select_set(True);bpy.context.view_layer.objects.active=head;me.materials[0]=temp
engine=sc.render.engine;samples=sc.cycles.samples;device=sc.cycles.device;sc.render.engine='CYCLES';sc.cycles.samples=1;sc.cycles.device='CPU';bpy.ops.object.bake(type='EMIT',margin=16,use_clear=True)
ao.filepath_raw=str(out/'scalp_hair_occlusion.png');ao.file_format='PNG';ao.save();ao.pack()
# Root-bed colour is a separate editable baked hair underlayer, not a facial
# skin alteration: it lives strictly inside the same scalp mask and supplies
# dense black micro-fibres below the explicit strands. It has no silhouette.
base=next(n for n in skin.node_tree.nodes if n.type=='TEX_IMAGE' and n.image and 'basecolor' in n.image.name)
old=nt.nodes.new('ShaderNodeTexImage');old.image=base.image
uv=nt.nodes.new('ShaderNodeUVMap');uv.uv_map=me.uv_layers[0].name;nt.links.new(uv.outputs['UV'],old.inputs['Vector'])
inv=nt.nodes.new('ShaderNodeMath');inv.operation='SUBTRACT';inv.inputs[0].default_value=1;nt.links.new(a.outputs['Color'],inv.inputs[1])
scale=nt.nodes.new('ShaderNodeMath');scale.operation='MULTIPLY';scale.inputs[1].default_value=1/.94;nt.links.new(inv.outputs[0],scale.inputs[0])
mix=nt.nodes.new('ShaderNodeMixRGB');mix.blend_type='MIX';mix.inputs[2].default_value=(.005,.004,.003,1);nt.links.new(scale.outputs[0],mix.inputs[0]);nt.links.new(old.outputs['Color'],mix.inputs[1]);nt.links.new(mix.outputs[0],e.inputs['Color'])
root_image=bpy.data.images.new('face_basecolor_rootbed',2048,2048,alpha=False);root_image.colorspace_settings.name='sRGB';target.image=root_image;nt.nodes.active=target;bpy.ops.object.bake(type='EMIT',margin=16,use_clear=True)
root_image.filepath_raw=str(out/'face_basecolor_rootbed.png');root_image.file_format='PNG';root_image.save();root_image.pack();base.image=root_image
me.materials[0]=skin;me.color_attributes.remove(attr);sc.render.engine=engine;sc.cycles.samples=samples;sc.cycles.device=device
nt=skin.node_tree;ao_node=nt.nodes.new('ShaderNodeTexImage');ao_node.image=ao;uvnode=nt.nodes.new('ShaderNodeUVMap');uvnode.uv_map=me.uv_layers[0].name;nt.links.new(uvnode.outputs['UV'],ao_node.inputs['Vector'])
group=bpy.data.node_groups.get('glTF Material Output')
if group is None:
 group=bpy.data.node_groups.new('glTF Material Output','ShaderNodeTree');group.interface.new_socket(name='Occlusion',in_out='INPUT',socket_type='NodeSocketFloat')
g=nt.nodes.new('ShaderNodeGroup');g.node_tree=group;nt.links.new(ao_node.outputs['Color'],g.inputs['Occlusion'])
# The hidden original cards and their original material/image remain editable.
# The visible root bed above is a fresh UV-baked image; copying and repacking an
# already packed Image can silently retain stale bytes in Blender exports.
assert poses()==before
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Reference_Groom.blend'))
for o in bpy.context.view_layer.objects:o.select_set((o.type=='MESH' and not o.hide_render) or o.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Reference_Groom_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False)
camera=sc.camera
for view,cam in [('portrait-front',camera),('left-profile',bpy.data.objects['CAM-Multiview-left-profile']),('back',bpy.data.objects['CAM-Multiview-back']),('top',bpy.data.objects['CAM-Multiview-top'])]:
 sc.camera=cam;sc.render.filepath=str(out/(view+'.png'));bpy.ops.render.render(write_still=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'reference':str(reference),'reference_sha256':hashlib.sha256(reference.read_bytes()).hexdigest(),'photo_oriented_strands':len(ids),'strands':count,'strand_vertices':len(vertices),'strand_quads':len(faces),'head_targets':len(me.shape_keys.key_blocks)-1,'poses_unchanged':poses()==before,'hidden_editable_underlayers':hidden,'limitations':['Rear flow inferred, not scanned.','Candidate requires visual and runtime validation.']}
assert report['source_unchanged'];(out/'groom-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps(report))
