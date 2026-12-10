"""Shared helpers for Rush Hour Blender scripts.

Run any script in this folder either inside Blender:
    blender --background --python tools/blender/<script>.py
or with the standalone Blender Python module (pip install bpy):
    python tools/blender/<script>.py

Conventions (see BLENDER_PIPELINE.md):
  * 1 Blender unit = 1 metre = 1 game unit. Apply all transforms.
  * Z is up in Blender. The asset's FRONT faces +Y in Blender, which the glTF
    exporter turns into -Z, the game's direction of travel.
  * Origin on the road surface at the centre of the footprint.
  * Objects are named LDN_<Category>_<Name>, materials LDN_MAT_<Name>.
  * Each asset is saved as assets/blender/<file>.blend and exported to
    assets/models/<file>.glb.
"""
import os
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BLEND_DIR = os.path.join(ROOT, 'assets', 'blender')
MODEL_DIR = os.path.join(ROOT, 'assets', 'models')


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0
    return scene


def material(name, rgb, roughness=0.5, metallic=0.0, emission=0.0):
    """A reusable flat-colour material. rgb is 0..1 sRGB."""
    full = 'LDN_MAT_' + name
    mat = bpy.data.materials.get(full)
    if mat:
        return mat
    mat = bpy.data.materials.new(full)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    lin = [c ** 2.2 for c in rgb]
    bsdf.inputs['Base Color'].default_value = (*lin, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if emission > 0:
        bsdf.inputs['Emission Color'].default_value = (*lin, 1.0)
        bsdf.inputs['Emission Strength'].default_value = emission
    return mat


def box(name, size, location, mat, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new('Bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.materials.append(mat)
    return obj


def cone(name, r_bottom, r_top, height, base_z, mat, vertices=24):
    """A truncated cone standing on base_z."""
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=r_bottom, radius2=r_top, depth=height,
                                    location=(0, 0, base_z + height / 2))
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.shade_smooth()
    obj.data.materials.append(mat)
    return obj


def join(name, objects):
    """Join parts into one mesh with its origin on the ground at the centre."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name + '_mesh'
    bpy.context.scene.cursor.location = (0, 0, 0)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    return obj


def triangle_count(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def save_and_export(file_name, objects):
    os.makedirs(BLEND_DIR, exist_ok=True)
    os.makedirs(MODEL_DIR, exist_ok=True)
    blend = os.path.join(BLEND_DIR, file_name + '.blend')
    glb = os.path.join(MODEL_DIR, file_name + '.glb')
    bpy.ops.wm.save_as_mainfile(filepath=blend)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
    tris = sum(triangle_count(o) for o in objects)
    dims = objects[0].dimensions
    print(f'Rush Hour asset "{file_name}": {tris} triangles, {dims.x:.2f} x {dims.y:.2f} x {dims.z:.2f} m '
          f'-> {os.path.relpath(blend, ROOT)}, {os.path.relpath(glb, ROOT)}')
    return blend, glb
