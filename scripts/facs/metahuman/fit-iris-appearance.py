"""Register iris UV centers to reference pupils while preserving rigid gaze pivots.
Blender -- SOURCE.blend FRESH_OUTPUT_DIR
"""
import bpy,numpy as np,sys,json,hashlib
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
source,out=map(lambda p:Path(p).resolve(),sys.argv[sys.argv.index('--')+1:]);assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest();bpy.ops.wm.open_mainfile(filepath=str(source));sc=bpy.context.scene;cam=sc.camera;C=np.array(cam.location);f=1312*cam.data.lens/cam.data.sensor_width
mat=bpy.data.materials['MH_Eye'];node=next(n for n in mat.node_tree.nodes if n.type=='TEX_IMAGE');im=node.image;w,h=im.size
a=np.empty(w*h*4,np.float32);im.pixels.foreach_get(a);a=a.reshape(h,w,4);yy,xx=np.mgrid[:h,:w];rough=np.array([.474,.505]);distance=np.sqrt(((xx+.5)/w-rough[0])**2+((yy+.5)/h-rough[1])**2);mask=(a[:,:,:3].max(2)<.025)&(distance<.07)
center=np.array([(xx[mask].mean()+.5)/w,(yy[mask].mean()+.5)/h]);r=np.sqrt(((xx+.5)/w-center[0])**2+((yy+.5)/h-center[1])**2)
report={'source':str(source),'source_sha256':sha,'old_iris_uv':center.tolist(),'eyes':[]}
for side,pixel in [('L',[782,535]),('R',[545,535])]:
 ob=bpy.data.objects['GEO-Eye-'+side];me=ob.data;before=np.array([v.co[:] for v in me.vertices]);me.calc_loop_triangles();tri=np.array([t.vertices[:] for t in me.loop_triangles]);loops=np.array([t.loops[:] for t in me.loop_triangles]);V=np.array([ob.matrix_world@v.co for v in me.vertices]);uv=np.array([u.uv[:] for u in me.uv_layers[0].data])
 tree=BVHTree.FromPolygons(V.tolist(),tri.tolist(),all_triangles=True);direction=Vector(((pixel[0]-656)/f,1,-(pixel[1]-599.5)/f)).normalized();hit,_,index,_=tree.ray_cast(Vector(C),direction)
 assert hit is not None
 verts=V[tri[index]];bary=np.linalg.lstsq(np.vstack((verts.T,np.ones(3))),np.r_[np.array(hit),1],rcond=None)[0];new_center=bary@uv[loops[index]];delta=center-new_center
 me.uv_layers[0].data.foreach_set('uv',(uv+delta).astype(np.float32).ravel())
 assert np.array_equal(before,np.array([v.co[:] for v in me.vertices]))
 report['eyes'].append({'side':side,'target_pixel':pixel,'surface_uv':new_center.tolist(),'uv_shift':delta.tolist(),'gaze_pivot_unchanged':True,'vertices_unchanged':True})
iris=r<.167; pupil=r<.049
col=a[:,:,:3].copy();col[iris]*=np.array([1.5,1.65,1.65]);col[~iris]*=np.array([.75,.7275,.6975]);col[pupil]=a[:,:,:3][pupil]
# A copied packed Image retains the old packed bytes even after pixels/save.
# Use a fresh image so .blend and GLB contain the verified new colour pixels.
copy=bpy.data.images.new('eye_basecolor_reference_fit',w,h,alpha=True);copy.colorspace_settings.name=im.colorspace_settings.name;a[:,:,:3]=np.clip(col,0,1);copy.pixels.foreach_set(a.ravel());copy.filepath_raw=str(out/'eye_basecolor_reference.png');copy.file_format='PNG';copy.save();copy.pack();node.image=copy
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Iris_Fit.blend'))
for o in bpy.context.view_layer.objects:o.select_set((o.type=='MESH' and not o.hide_render) or o.name.startswith('FACS_EyePivot_'))
bpy.context.view_layer.objects.active=bpy.data.objects['Head']
bpy.ops.export_scene.gltf(filepath=str(out/'MH_Iris_Fit_raw.glb'),export_format='GLB',use_selection=True,export_apply=False,export_morph=True,export_morph_normal=True,export_try_sparse_sk=True,export_skins=False,export_animations=False,export_yup=True,export_vertex_color='MATERIAL',export_image_format='AUTO',export_extras=False)
sc.render.filepath=str(out/'portrait-front.png');bpy.ops.render.render(write_still=True)
report['source_unchanged']=hashlib.sha256(source.read_bytes()).hexdigest()==sha;report['status']='candidate; UV landmarks and iris/sclera colour require Electron review';assert report['source_unchanged'];(out/'iris-fit-report.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
