"""Front orthographic picture of a character's head, to place the face kit (src/render/faces.ts).
Run: ../../../bvenv/bin/python head_shot.py <model.glb> <out.png>
Prints the mapping: model x = cx + (px - 256) * k, model y = cy - (py - 256) * k   (glTF space, metres, as made)."""
import sys, json
import bpy
from mathutils import Vector
glb, out = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
zmin, zmax = min(p.z for p in pts), max(p.z for p in pts)
H = zmax - zmin
# the head: top 32% of the height
zc = zmax - H * 0.16
size = H * 0.34
cam_data = bpy.data.cameras.new('c'); cam_data.type = 'ORTHO'; cam_data.ortho_scale = size
cam = bpy.data.objects.new('c', cam_data); bpy.context.scene.collection.objects.link(cam)
cam.location = (0, -5, zc); cam.rotation_euler = (1.5708, 0, 0)       # looks along +Y at the face (front is -Y)
sc = bpy.context.scene; sc.camera = cam
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 8
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
sc.render.resolution_x = sc.render.resolution_y = 512
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
k = size / 512
# Blender (x, z) -> glTF (x, y): x same, y = z
print(json.dumps({'k': k, 'cx': 0.0, 'cy': zc, 'height': H, 'zmin': zmin}))
