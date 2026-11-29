"""Blend photo skin into authored side skin and taper short hair at the temples.

Blender -- SOURCE.blend FRESH_OUTPUT_DIR. Geometry, UV and facial poses stay
fixed; scalp-root positions stay fixed. Side colour/depth is inferred, not a
measured side photograph. Saves the material recipe and a portable texture.
"""
import bpy,numpy as np,json,sys,hashlib,importlib.util,argparse
from pathlib import Path
from mathutils.kdtree import KDTree
from mathutils import Vector
from mathutils.bvhtree import BVHTree
parser=argparse.ArgumentParser();parser.add_argument('source');parser.add_argument('output');parser.add_argument('--surface-fallback',action='store_true')
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
source,out=map(lambda p:Path(p).resolve(),[args.source,args.output]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source))
head=bpy.data.objects['Head'];me=head.data
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def coords(data):
 a=np.empty(len(data)*3,np.float32);data.foreach_get('co',a);return a.reshape(-1,3).astype(float)
def pose_hash():
 h=hashlib.sha256()
 for ob in sorted(bpy.data.objects,key=lambda o:o.name):
  if ob.type=='MESH' and ob.data.shape_keys:
   for k in ob.data.shape_keys.key_blocks:h.update(coords(k.data).tobytes())
 return h.hexdigest()
before=pose_hash();V=coords(me.vertices);N=np.array([v.normal[:] for v in me.vertices]);lv=np.array([l.vertex_index for l in me.loops]);uv=np.array([d.uv[:] for d in me.uv_layers[0].data]);uv_hash=hashlib.sha256(uv.tobytes()).hexdigest();count=np.maximum(np.bincount(lv,minlength=len(V)),1)
spec=importlib.util.spec_from_file_location('uv_raster',Path(__file__).with_name('analytic-skin-bake.py'));module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
def pixels(im):
 w,h=im.size;a=np.empty(w*h*4,np.float32);im.pixels.foreach_get(a);rgb=a.reshape(h,w,4)[:,:,:3]
 return np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4) if im.colorspace_settings.name=='sRGB' else rgb
def per_vertex(image):
 a=np.zeros_like(V);np.add.at(a,lv,module.sample(image,uv));return a/count[:,None]
mat=me.materials[0];base=next(n for n in mat.node_tree.nodes if n.type=='TEX_IMAGE' and n.image and 'basecolor' in n.image.name)
original=pixels(base.image);authored=pixels(bpy.data.images['face_basecolor.jpg']);ao=pixels(bpy.data.images['scalp_hair_occlusion'])
oldV=per_vertex(original);authV=per_vertex(authored);aoV=per_vertex(ao)[:,0];x,y,z=V.T
# Existing bake changed its fallback at the grazing boundary, creating an
# artificial >2x colour drop. Match authored side skin to adjacent trusted
# frontal skin, with one smoothly varying gain field per side and height.
gain=np.ones_like(V);anchors={}
for sign,side in [(1,'left'),(-1,'right')]:
 mask=(x*sign>.036)&(x*sign<.066)&(y>-.018)&(y<-.002)&(z>-.080)&(z<.060)&(aoV>.85)
 # Exclude near-black eyebrow/eye samples; this is skin-tone matching only.
 mask&=(oldV[:,0]>.13)&(authV[:,0]>.20)
 ids=np.flatnonzero(mask);assert len(ids)>30
 logratio=np.log(np.maximum(oldV[ids],.002)/np.maximum(authV[ids],.002))
 ratios=[]
 for height in np.linspace(-.09,.07,33):
  w=np.exp(-.5*((z[ids]-height)/.018)**2)
  ratios.append(np.exp(np.sum(logratio*w[:,None],axis=0)/max(w.sum(),1e-8)))
 ratios=np.clip(ratios,.3,1.6);sel=x*sign>=0
 for j in range(3):gain[sel,j]=np.interp(z[sel],np.linspace(-.09,.07,33),ratios[:,j])
 anchors[side]={'count':len(ids),'gain_min':ratios.min(0).tolist(),'gain_max':ratios.max(0).tolist()}
# Neck lighting/colour cannot inherit the bottom-cheek extrapolation: the
# frontal neck has its own valid photo samples and a distinctly lower gain.
neck_anchors=(np.abs(x)<.025)&(z<-.09)&(z>-.21)&(N[:,1]<-.65)&(y<.08)
ni=np.flatnonzero(neck_anchors);assert len(ni)>30
neck_log=np.log(np.maximum(oldV[ni],.002)/np.maximum(authV[ni],.002))
heights=np.linspace(-.21,-.09,25);neck_ratios=[]
for height in heights:
 w=np.exp(-.5*((z[ni]-height)/.012)**2);neck_ratios.append(np.exp(np.sum(neck_log*w[:,None],axis=0)/max(w.sum(),1e-8)))
neck_ratios=np.clip(neck_ratios,.3,1.6);ng=np.column_stack([np.interp(z,heights,neck_ratios[:,j]) for j in range(3)])
nt=smooth((-.085-z)/.030);gain=gain*(1-nt[:,None])+ng*nt[:,None]
anchors['neck']={'count':len(ni),'gain_min':neck_ratios.min(0).tolist(),'gain_max':neck_ratios.max(0).tolist()}
weight=smooth((np.abs(x)-.036)/.023)*smooth((y+.010)/.030)
weight*=smooth((z+.110)/.025)*(1-smooth((z-.050)/.025))*(1-smooth((y-.100)/.035))
# Continue the same fallback through the underside/side of the jaw. Stopping
# at z=-0.11 leaves the previous projection's polygonal dark patches on the
# neck. Front-facing central neck keeps its registered photo colour.
neck=smooth((y+.005)/.020)*smooth((-.075-z)/.025)*smooth((z+.210)/.040)*(1-smooth((y-.100)/.035))
neck*=smooth((np.abs(x)-.018)/.022)
weight=np.maximum(weight,neck)
if args.surface_fallback:
 # Spatial x/y cutoffs left polygonal patches on the rounded jaw/neck. Blend
 # by broad surface orientation instead, using a filtered normal field so
 # pore-scale/tessellation detail cannot draw a new material boundary.
 edges=np.array([e.vertices[:] for e in me.edges]);a=np.r_[edges[:,0],edges[:,1]];b=np.r_[edges[:,1],edges[:,0]]
 degree=np.maximum(np.bincount(a,minlength=len(V)),1);soft=N.copy()
 for _ in range(8):
  avg=np.column_stack([np.bincount(a,weights=soft[b,j],minlength=len(V))/degree for j in range(3)])
  soft=.5*soft+.5*avg
 soft/=np.maximum(np.linalg.norm(soft,axis=1,keepdims=True),1e-12)
 region=np.maximum(smooth((np.abs(x)-.032)/.019),smooth((-.070-z)/.025))
 region*=smooth((z+.210)/.040)*(1-smooth((z-.050)/.025))*(1-smooth((y-.110)/.035))
 weight=region*smooth((soft[:,1]+.82)/.48)
size=base.image.size[0];assert size==base.image.size[1]==4096
result=original.copy();me.calc_loop_triangles();written=0
for triangle in me.loop_triangles:
 ids=np.array(triangle.vertices);amount=weight[ids]
 if amount.max()<1e-6:continue
 tuv=uv[np.array(triangle.loops)];q=tuv*size-.5;lo=np.maximum(np.floor(q.min(0)).astype(int),0);hi=np.minimum(np.ceil(q.max(0)).astype(int),size-1)
 if np.any(hi<lo):continue
 matrix=np.column_stack((q[1]-q[0],q[2]-q[0]))
 if abs(np.linalg.det(matrix))<1e-10:continue
 yy,xx=np.mgrid[lo[1]:hi[1]+1,lo[0]:hi[0]+1];points=np.column_stack((xx.ravel(),yy.ravel()));bc=(points-q[0])@np.linalg.inv(matrix).T;bc=np.column_stack((1-bc.sum(1),bc));inside=(bc>=-1e-6).all(1);bc=bc[inside];points=points[inside]
 if not len(points):continue
 uvs=(points+.5)/size;scalp=module.sample(ao,uvs)[:,0]
 # Keep the black root bed; transition to the corrected side skin within
 # the existing gradual scalp coverage, never paint skin over hair roots.
 blend=(bc@amount)*smooth((scalp-.18)/.65)
 target=module.sample(authored,uvs)*(bc@gain[ids]);old=original[points[:,1],points[:,0]]
 result[points[:,1],points[:,0]]=old*(1-blend[:,None])+target*blend[:,None];written+=int((blend>.001).sum())
srgb=np.where(result<=.0031308,result*12.92,1.055*np.maximum(result,0)**(1/2.4)-.055)
image=bpy.data.images.new('face_basecolor_temple_transition_'+out.name,size,size,alpha=False);image.colorspace_settings.name='sRGB';image.pixels.foreach_set(np.dstack((srgb,np.ones((size,size),np.float32))).astype(np.float32).ravel());image.filepath_raw=str(out/'face_basecolor_temple_transition.png');image.file_format='PNG';image.save();image.pack();base.image=image
# Taper existing strand length/lift continuously over the first 8 mm from
# the hairline, particularly at temple and sideburn clumps. No roots move.
hair=bpy.data.objects['GEO-Reference-Short-Strands'];H=coords(hair.data.vertices);S=H.reshape(-1,6,3,3);centres=S.mean(2);roots=centres[:,0];tree=KDTree(len(V))
for i,p in enumerate(V):tree.insert(p,i)
tree.balance();near=np.array([tree.find(p)[1] for p in roots]);norm=N[near]
phi=np.degrees(np.arctan2(np.abs(roots[:,0]),.070-roots[:,1]));line=np.interp(phi,[0,30,45,60,80,95,115,140,180],[.064,.058,.035,-.005,-.018,.012,-.025,-.060,-.065])
margin=roots[:,2]-line;temple=smooth((np.abs(roots[:,0])-.040)/.020)*(1-smooth((roots[:,2]-.040)/.030))*(1-smooth((roots[:,1]-.085)/.030))
if args.surface_fallback:temple[:]=0 # Material-only pass; do not taper the groom twice.
taper=1-temple*(1-smooth(margin/.008))*.75
relative=centres-roots[:,None,:];normal_component=np.einsum('nki,ni->nk',relative,norm)[:,:,None]*norm[:,None,:]
new_centres=roots[:,None,:]+relative*taper[:,None,None]-normal_component*(temple*.4)[:,None,None]
# Tangential shortening over a convex scalp can put a few intermediate rings
# below the surface. Seat them outside the actual head, with tube clearance.
surface=BVHTree.FromPolygons(V.tolist(),[t.vertices[:] for t in me.loop_triangles],all_triangles=True)
contact_corrections=0;max_contact_correction=0
for i in np.flatnonzero(temple>.001):
 for j in range(1,6):
  start=new_centres[i,j].copy()
  for _ in range(3):
   p=new_centres[i,j];q,n,_,distance=surface.find_nearest(Vector(p));n=np.array(n);signed=float(np.dot(p-np.array(q),n))
   if signed>=.00013:break
   new_centres[i,j]+=n*(.00013-signed)
  change=np.linalg.norm(new_centres[i,j]-start)
  if change>1e-9:contact_corrections+=1;max_contact_correction=max(max_contact_correction,float(change))
new=S+(new_centres-centres)[:,:,None,:];new[:,0]=S[:,0]
hair.data.vertices.foreach_set('co',new.astype(np.float32).ravel());hair.data.update();assert np.array_equal(new[:,0],S[:,0])
assert before==pose_hash();assert uv_hash==hashlib.sha256(np.array([d.uv[:] for d in me.uv_layers[0].data]).tobytes()).hexdigest()
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Temple_Transition.blend'))
for ob in bpy.context.view_layer.objects:ob.select_set((ob.type=='MESH' and not ob.hide_render) or ob.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=head
# Export to the final path and sparsify it in place after this process exits;
# retain the editable blend instead of a second 140 MB intermediate GLB.
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Temple_Transition.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False,export_tangents=True)
report={'source':str(source),'source_sha256':sha,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'poses_unchanged':True,'head_geometry_and_uv_unchanged':True,'skin_texel_writes':written,'colour_anchors':anchors,'hair_strands':len(roots),'tapered_strands':int(np.count_nonzero(temple>.01)),'max_hair_shift_mm':float(np.linalg.norm(new-S,axis=3).max()*1000),'roots_unchanged':True,'contact_corrected_rings':contact_corrections,'max_contact_correction_mm':max_contact_correction*1000,'status':'candidate; compare bilateral temples in actual Electron rendering','limitation':'Side skin tone is inferred from adjacent frontal skin and authored detail.'}
report['fallback_mode']='filtered-surface-normal' if args.surface_fallback else 'spatial-temple-neck'
assert report['source_unchanged'];(out/'temple-transition-report.json').write_text(json.dumps(report,indent=2));print('RESULT '+json.dumps(report))
