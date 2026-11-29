"""85 mm perspective comparison derived from the original image-generation brief.

Usage: Blender -- SOURCE.blend FRESH_OUT_DIR [lens_mm=85]
The generated reference has no calibrated EXIF; this is a documented hypothesis.
No geometry/material changes. Eye pivots anchor framing, not facial likeness.
"""
import bpy,numpy as np,json,sys,hashlib
from pathlib import Path
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

args=sys.argv[sys.argv.index('--')+1:]
source,out=map(lambda p:Path(p).resolve(),args[:2])
lens=float(args[2]) if len(args)>2 else 85
assert not out.exists();out.mkdir(parents=True)
sha=hashlib.sha256(source.read_bytes()).hexdigest()
bpy.ops.wm.open_mainfile(filepath=str(source));bpy.context.view_layer.update()
sc=bpy.context.scene
p=np.array([bpy.data.objects['FACS_EyePivot_'+s].matrix_world.translation[:] for s in 'LR'])
p=p[np.argsort(p[:,0])];anchors=np.array([[545,535],[782,535]],float)
w,h=1312,1199;f=w*lens/36
u=(anchors[:,0]-w/2)/f
cy=(p[1,0]-u[1]*p[1,1]-p[0,0]+u[0]*p[0,1])/(u[0]-u[1])
cx=p[0,0]-u[0]*(p[0,1]-cy)
cz=np.mean(p[:,2]-(h/2-anchors[:,1])/f*(p[:,1]-cy))
cam=bpy.data.objects.new('CAM-Reference-Portrait-'+str(int(lens)),bpy.data.cameras.new('CAM-Reference-Portrait-'+str(int(lens))))
bpy.data.collections['COL-Multiview-Review'].objects.link(cam)
cam.location=(cx,cy,cz);cam.rotation_euler=Vector((0,1,0)).to_track_quat('-Z','Y').to_euler()
cam.data.type='PERSP';cam.data.lens=lens;cam.data.sensor_width=36;cam.data.sensor_fit='HORIZONTAL';cam.data.clip_start=.001;cam.data.clip_end=10
sc.camera=cam;sc.render.resolution_x=w;sc.render.resolution_y=h;sc.render.resolution_percentage=100
bpy.context.view_layer.update()
projected=[]
for point in p:
 q=world_to_camera_view(sc,cam,Vector(point));projected.append([q.x*w,(1-q.y)*h])
err=float(np.max(np.linalg.norm(np.array(projected)-anchors,axis=1)));assert err<1
bpy.ops.wm.save_as_mainfile(filepath=str(out/'MH_Portrait_Camera.blend'))
sc.render.filepath=str(out/'portrait-front.png');bpy.ops.render.render(write_still=True)
report={'source':str(source),'source_sha256':sha,'lens_mm':lens,'sensor_width_mm':36,'camera':list(cam.location),'eye_projection_px':projected,'max_anchor_error_px':err,'geometry_changed':False,'materials_changed':False,'source_unchanged':hashlib.sha256(source.read_bytes()).hexdigest()==sha,'calibration_status':'hypothesis from original 85mm image-generation prompt, not measured EXIF'}
assert report['source_unchanged'];(out/'camera-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps(report))
