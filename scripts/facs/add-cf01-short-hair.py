"""Add portable mesh short hair to a v5 portrait; source remains read-only."""
import bpy,numpy as np,json,argparse,sys
from pathlib import Path
from mathutils import Vector
parser=argparse.ArgumentParser();parser.add_argument('--source',required=True);parser.add_argument('--out',required=True);args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
source=Path(args.source).resolve();out=Path(args.out).resolve()
assert bpy.app.background and not out.is_relative_to(source.parent) and not source.is_relative_to(out)
out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(source),load_ui=False,use_scripts=False)
head=bpy.data.objects['Head'];assert head.get('CF01_AUTHORING_REVISION')=='asian-neutral-v5-candidate';head.data.calc_loop_triangles();m=np.array(head.matrix_world);p=np.array([v.co[:]for v in head.data.vertices])@m[:3,:3].T+m[:3,3]
n=np.array([v.normal[:]for v in head.data.vertices])@np.linalg.inv(m[:3,:3]);n/=np.maximum(np.linalg.norm(n,axis=1)[:,None],1e-12)
phi=np.abs(np.arctan2(p[:,0],-(p[:,1]+.001)))
line=np.interp(phi,[0,.5,1,1.5,2.1,np.pi],[.0668,.0672,.065,.058,.052,.0505])
tri=np.array([t.vertices[:]for t in head.data.loop_triangles]);valid=np.all(p[tri,2]>line[tri],axis=1);tri=tri[valid]
area=np.linalg.norm(np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]]),axis=1)
ids=np.unique(tri);remap={int(v):i for i,v in enumerate(ids)}
def mat(name,color,rough):
 m=bpy.data.materials.new(name);m.use_nodes=True;b=m.node_tree.nodes.get('Principled BSDF');b.inputs['Base Color'].default_value=(*color,1);b.inputs['Roughness'].default_value=rough;b.inputs['Specular IOR Level'].default_value=.025;return m
hairmat=mat('CF01_ShortBlackHair',(.006,.004,.003),.8)
mesh=bpy.data.meshes.new('CF01_HairScalp');mesh.from_pydata((p[ids]+n[ids]*.00001).tolist(),[],[[remap[int(i)]for i in t]for t in tri]);mesh.update();cap=bpy.data.objects.new('GEO-Hair-Scalp',mesh);bpy.context.collection.objects.link(cap);mesh.materials.append(hairmat)
alpha=mesh.color_attributes.new(name='HairRootFade',type='FLOAT_COLOR',domain='POINT')
for i,idx in enumerate(ids):alpha.data[i].color=(.006,.004,.003,float(np.clip((p[idx,2]-line[idx])/.001,0,1)))
mesh.color_attributes.active_color=alpha
mesh.color_attributes.active_color_index=0;mesh.color_attributes.render_color_index=0
vc=hairmat.node_tree.nodes.new('ShaderNodeVertexColor');vc.layer_name='HairRootFade';hairmat.node_tree.links.new(vc.outputs['Alpha'],hairmat.node_tree.nodes.get('Principled BSDF').inputs['Alpha']);hairmat.surface_render_method='DITHERED'
# Blender's exporter skips alpha-only vertex color graphs, including an
# unrecognized constant-color multiply. Direct RGBA exports COLOR_0 intact.
hairmat.node_tree.links.new(vc.outputs['Color'],hairmat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
for poly in mesh.polygons:poly.use_smooth=True
rng=np.random.default_rng(1045);count=16000;sample=rng.choice(len(tri),size=count,p=area/area.sum());u=rng.random(count);v=rng.random(count);flip=u+v>1;u[flip]=1-u[flip];v[flip]=1-v[flip];w=np.stack([1-u-v,u,v],axis=1)
roots=np.sum(p[tri[sample]]*w[:,:,None],axis=1);norms=np.sum(n[tri[sample]]*w[:,:,None],axis=1);norms/=np.linalg.norm(norms,axis=1)[:,None]
root_phi=np.abs(np.arctan2(roots[:,0],-(roots[:,1]+.001)))
root_line=np.interp(root_phi,[0,.5,1,1.5,2.1,np.pi],[.0668,.0672,.065,.058,.052,.0505])
edge=np.clip((roots[:,2]-root_line)/.0012,0,1)
keep=rng.random(count)<edge;roots=roots[keep];norms=norms[keep];count=len(roots)
top=np.clip((roots[:,2]-.062)/.012,0,1);length=(.0008+.0048*top)*rng.uniform(.7,1.25,count)
flow=np.tile([.38,-.85,-.1],(count,1));flow-=np.sum(flow*norms,axis=1)[:,None]*norms;flow/=np.maximum(np.linalg.norm(flow,axis=1)[:,None],1e-12)
direction=norms*.45+flow*.85;direction+=rng.normal(0,.1,direction.shape);direction/=np.linalg.norm(direction,axis=1)[:,None]
tangent=np.cross(direction,np.array([1.,0,0]));tangent/=np.linalg.norm(tangent,axis=1)[:,None];bitangent=np.cross(direction,tangent)
segments=3;sides=3;vertices=[];faces=[]
for j in range(segments+1):
 t=j/segments;center=roots+direction*length[:,None]*t+flow*length[:,None]*(.18*t*t)-norms*.000015
 radius=(.000022*(1-t)+.0000015)*rng.uniform(.8,1.15,count)
 for k in range(sides):
  angle=2*np.pi*k/sides;vertices.append(center+radius[:,None]*(tangent*np.cos(angle)+bitangent*np.sin(angle)))
verts=np.stack(vertices,axis=1).reshape(-1,3)
for i in range(count):
 base=i*(segments+1)*sides
 for j in range(segments):
  for k in range(sides):
   aa=base+j*sides+k;bb=base+j*sides+(k+1)%sides;cc=base+(j+1)*sides+(k+1)%sides;dd=base+(j+1)*sides+k;faces.append((aa,bb,cc,dd))
mesh=bpy.data.meshes.new('CF01_ShortHairStrands');mesh.from_pydata(verts.tolist(),[],faces);mesh.update();hair=bpy.data.objects.new('GEO-Hair-Strands',mesh);bpy.context.collection.objects.link(hair)
for scale in [.7,1,1.4,1.8]:mesh.materials.append(mat('CF01_HairTone_'+str(scale),tuple(scale*x for x in (.006,.004,.003)),.8))
tones=rng.choice(4,count,p=[.15,.55,.25,.05])
for poly in mesh.polygons:poly.use_smooth=True;poly.material_index=int(tones[poly.index//(segments*sides)])
hair['CF01_HAIR_STYLE']='Reference short black hair; mesh strands, no renderer-only particles';hair['CF01_HAIR_SEED']=1045
head['CF01_AUTHORING_REVISION']='asian-neutral-short-hair-v5'
bpy.ops.wm.save_as_mainfile(filepath=str(out/'CF01_ShortHair_v5.blend'))
for obj in bpy.context.selected_objects:obj.select_set(False)
for obj in bpy.context.scene.objects:
 if obj.type=='MESH' or obj.name.startswith('FACS_EyePivot_'):obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out/'CF01_ShortHair_v5_raw.glb'),export_format='GLB',use_selection=True,export_yup=True,export_morph=True,export_morph_normal=True,export_animations=False,export_extras=True,export_apply=False,export_vertex_color='ACTIVE',export_all_vertex_colors=False)
meshes=[o for o in bpy.context.scene.objects if o.type=='MESH']
for ob in meshes:
 if ob.data.shape_keys and ob.data.shape_keys.animation_data:
  for d in ob.data.shape_keys.animation_data.drivers:d.mute=True
s=bpy.context.scene;s.render.engine='BLENDER_EEVEE';s.render.resolution_x=900;s.render.resolution_y=1000;s.render.resolution_percentage=100;s.render.image_settings.file_format='PNG'
c=s.camera;c.data.type='ORTHO';c.data.ortho_scale=.069;target=Vector((0,-.005,.055))
for pose,values in {'neutral':{},'smile':{'AU12_B':.5},'blink':{'EyeClose_L':1,'EyeClose_R':1}}.items():
 for ob in meshes:
  if ob.data.shape_keys:
   for k in ob.data.shape_keys.key_blocks:
    if k.name.startswith('CORR_EyeClose_'):
     side=k.name.split('_')[2];au='AU'+k.name.split('_AU')[1];k.value=values.get('EyeClose_'+side,0)*values.get(au,0)
    else:k.value=values.get(k.name,0)
 for label,loc in [('front',(0,-.25,.055)),('quarter',(.15,-.23,.055))]:
  c.location=loc;c.rotation_euler=(target-c.location).to_track_quat('-Z','Y').to_euler();bpy.context.view_layer.update();s.render.filepath=str(out/f'{pose}-{label}.png');bpy.ops.render.render(write_still=True)
print('HAIR_RESULT '+json.dumps({'scalpTriangles':len(tri),'strands':count,'hairVertices':len(verts),'hairQuads':len(faces)}))
