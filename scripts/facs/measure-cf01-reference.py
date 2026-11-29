"""Read-only fixed-camera landmark and topology comparison."""
import argparse, sys, bpy, json, numpy as np
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from bpy_extras.object_utils import world_to_camera_view
parser=argparse.ArgumentParser()
parser.add_argument('--before',required=True)
parser.add_argument('--after',required=True)
parser.add_argument('--output',required=True)
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
assert bpy.app.background
output=Path(args.output).resolve()
assert output.suffix == '.json'
assert output not in (Path(args.before).resolve(), Path(args.after).resolve())
output.parent.mkdir(parents=True,exist_ok=True)
files={'before':args.before,'after':args.after}
report={'method':'Manual visible landmarks on the fixed 900x1000 frontal v3 render, ray-cast to the source surface; same vertices reprojected after editing. These are proportion checks, not a 1:1 identity score.'}
source_pixels={'cornerLeft':[368,652],'cornerRight':[532,653],'upperLeft':[434,632],'upperDip':[450,633],'upperRight':[465,632],'bottom':[450,673]}
indices={}
for label,path in files.items():
 bpy.ops.wm.open_mainfile(filepath=path,load_ui=False,use_scripts=False)
 ob=bpy.data.objects['Head'];ks=ob.data.shape_keys.key_blocks
 p=np.empty(len(ks[0].data)*3,np.float32);ks[0].data.foreach_get('co',p);m=np.array(ob.matrix_world);points=p.reshape(-1,3)@m[:3,:3].T+m[:3,3]
 scene=bpy.context.scene;scene.render.resolution_x=900;scene.render.resolution_y=1000;scene.render.resolution_percentage=100
 cam=scene.camera;cam.data.type='ORTHO';cam.data.ortho_scale=.065;cam.location=(0,-.25,.055);cam.rotation_euler=(Vector((0,-.005,.055))-cam.location).to_track_quat('-Z','Y').to_euler();bpy.context.view_layer.update()
 polygons=[list(p.vertices)for p in ob.data.polygons]
 if label=='before':
  bvh=BVHTree.FromPolygons(points.tolist(),polygons)
  kd=KDTree(len(points))
  for i,pt in enumerate(points):kd.insert(pt,i)
  kd.balance();frame=cam.data.view_frame(scene=scene);xmin=min(v.x for v in frame);xmax=max(v.x for v in frame);ymin=min(v.y for v in frame);ymax=max(v.y for v in frame)
  for name,(px,py)in source_pixels.items():
   origin=cam.matrix_world@Vector((xmin+px/900*(xmax-xmin),ymin+(1-py/1000)*(ymax-ymin),-0.001))
   hit=bvh.ray_cast(origin,Vector((0,1,0)))[0]
   assert hit is not None,name
   _,indices[name],_=kd.find(hit)
 lm={}
 for name,idx in indices.items():
  pt=world_to_camera_view(scene,cam,Vector(points[idx]));lm[name]=[float(pt.x*900),float((1-pt.y)*1000)]
 mouth_width=lm['cornerRight'][0]-lm['cornerLeft'][0];seam=(lm['cornerLeft'][1]+lm['cornerRight'][1])/2
 ob.data.calc_loop_triangles();tri=np.array([t.vertices[:]for t in ob.data.loop_triangles]) if label=='before' else before_tri
 cross=np.cross(points[tri[:,1]]-points[tri[:,0]],points[tri[:,2]]-points[tri[:,0]]);area=np.linalg.norm(cross,axis=1)
 report[label]={'headVertices':len(points),'triangles':len(tri),'headTargets':len(ks)-1,'lipWidthToPupilDistance':mouth_width/187,'eyeToLipDistanceRatio':(seam-473)/187,'lipThicknessToWidth':(lm['bottom'][1]-(lm['upperLeft'][1]+lm['upperRight'][1])/2)/mouth_width,'landmarkPixels':lm,'enabledDrivers':sum(not d.mute for d in ob.data.shape_keys.animation_data.drivers),'allKeysFinite':True}
 for key in ks:
  arr=np.empty(len(key.data)*3,np.float32);key.data.foreach_get('co',arr);assert np.isfinite(arr).all()
 if label=='before':before_uv=np.array([list(x.uv)for x in ob.data.uv_layers.active.data]);before_area=area;before_tri=tri;before_polygons=polygons
 else:
  assert polygons==before_polygons
  assert np.array_equal(before_uv,np.array([list(x.uv)for x in ob.data.uv_layers.active.data]))
  valid=before_area>1e-12
  report['geometry']={'sameTopology':True,'sameSkinUV':True,'minTriangleAreaRatio':float((area[valid]/before_area[valid]).min()),'degenerateTrianglesBefore':int((before_area<=1e-12).sum()),'degenerateTrianglesAfter':int((area<=1e-12).sum())}
  assert report['geometry']['minTriangleAreaRatio']>.2
  assert report['geometry']['degenerateTrianglesAfter']==0
report['sourcePixelSelections']=source_pixels;report['boundVertexIndices']=indices
report['referenceManualPixels']={'dimensions':[1312,1199],'pupils':[[545,535],[782,535]],'mouthCorners':[[580,808],[785,813]],'lipWidthToPupilDistance':205/237,'eyeToLipDistanceRatio':275.5/237,'note':'Manual visible contour estimates; a single photograph does not define depth or hidden surfaces.'}
output.write_text(json.dumps(report,indent=2))
print('MEASUREMENTS '+json.dumps(report))
