"""Rush Hour: the arcade buttons of the interface, modelled and rendered in Blender (0.14.0).

Run:  .venv/bin/python tools/blender/make_ui.py

Art sheet 21, set B: glossy yellow plastic in a dark navy surround, red when pressed. Until 0.14.0 the buttons were
drawn with CSS gradients as a stand-in. Here each one is a small model (a domed cap in a round bezel, a slab on a
base plate) photographed from just off straight above under a soft box, on a transparent background with its own
soft shadow. The words and icons are still set by the page on top, so they stay sharp and can change.

Writes  assets/ui/ldn_ui_btn_round_yellow.webp / _red / _orange     the round touch buttons (256 px)
        assets/ui/ldn_ui_btn_plate_yellow.webp / _red                the menu button plate, made to be stretched
                                                                     from its middle (512 x 200)
        assets/ui/ldn_ui_sign_hop.webp                                   the warning sign over a hole in the road (256 x 320)
        assets/ui/ldn_ui_icon_rush.webp / _magnet / _shield / _double    the four power-up tokens, for the HUD (128 px)
        art/renders/ui_buttons.png, ui_icons.png                     all of them on a sheet each, to look at
"""
import math
import os
import sys

import bpy
import bmesh  # noqa: E402  (only importable once bpy is)
from mathutils import Vector
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from ldn_common import reset_scene, ROOT  # noqa: E402
import make_pickups  # noqa: E402

TILT = math.radians(15)      # the camera looks down from just in front of straight above, so the front wall shows
NAVY = '#12203f'
COLOURS = {'yellow': '#ffc400', 'red': '#ee1c33', 'orange': '#ff7a14'}


def lin(hex_colour):
    """sRGB hex to the linear colour Blender wants."""
    h = hex_colour.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1)


def plastic(name, hex_colour, roughness, coat=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = lin(hex_colour)
    b.inputs['Roughness'].default_value = roughness
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.06
    return m


def smooth(o, bevel=0.0, segments=4):
    for p in o.data.polygons:
        p.use_smooth = True
    if bevel:
        mod = o.modifiers.new('Bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = 'ANGLE'
        mod.angle_limit = math.radians(40)
    return o


LEAN = math.tan(math.radians(9))     # the menu plates lean to the right, as on the sheet


def slab(name, w, h, r, z0, z1, mat, bevel):
    """A rounded rectangle w x h (corner radius r) standing from z0 to z1, leaning to the right."""
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for k in range(13):
            a = math.radians(a0 + k * 90 / 12)
            y = cy + r * math.sin(a)
            pts.append((cx + r * math.cos(a) + y * LEAN, y))
    bm = bmesh.new()
    lower = [bm.verts.new((x, y, z0)) for x, y in pts]
    upper = [bm.verts.new((x, y, z1)) for x, y in pts]
    bm.faces.new(upper)
    bm.faces.new(list(reversed(lower)))
    n = len(pts)
    for i in range(n):
        bm.faces.new((lower[i], lower[(i + 1) % n], upper[(i + 1) % n], upper[i]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(mat)
    return smooth(o, bevel)


def prism(name, pts, z0, z1, mat, bevel):
    """Any flat outline (a list of x, y going anticlockwise) standing from z0 to z1."""
    bm = bmesh.new()
    lower = [bm.verts.new((x, y, z0)) for x, y in pts]
    upper = [bm.verts.new((x, y, z1)) for x, y in pts]
    bm.faces.new(upper)
    bm.faces.new(list(reversed(lower)))
    n = len(pts)
    for i in range(n):
        bm.faces.new((lower[i], lower[(i + 1) % n], upper[(i + 1) % n], upper[i]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(mat)
    return smooth(o, bevel)


def rounded(corners, r, steps=10):
    """The outline of a polygon (corners anticlockwise) with every corner rounded to radius r."""
    out = []
    n = len(corners)
    for i in range(n):
        p = Vector(corners[i])
        u = (Vector(corners[i - 1]) - p).normalized()
        v = (Vector(corners[(i + 1) % n]) - p).normalized()
        half = u.angle(v) / 2
        centre = p + (u + v).normalized() * (r / math.sin(half))
        a = (p + u * (r / math.tan(half))) - centre
        b = (p + v * (r / math.tan(half))) - centre
        a0, a1 = math.atan2(a.y, a.x), math.atan2(b.y, b.x)
        while a1 < a0:
            a1 += 2 * math.pi
        for k in range(steps + 1):
            t = a0 + (a1 - a0) * k / steps
            out.append((centre.x + r * math.cos(t), centre.y + r * math.sin(t)))
    return out


def studio():
    """A soft box above and behind (its reflection is the shine across the top of each button) and an even sky."""
    def panel(name, size, at, power, colour=(1, 1, 1)):
        bpy.ops.mesh.primitive_plane_add(size=1, location=at)
        o = bpy.context.active_object
        o.name = name
        o.scale = (size[0], size[1], 1)
        o.rotation_euler = (-Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        o.visible_camera = False
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        em = nt.nodes.new('ShaderNodeEmission')
        em.inputs[0].default_value = (*colour, 1)
        em.inputs[1].default_value = power
        nt.links.new(em.outputs[0], nt.nodes.new('ShaderNodeOutputMaterial').inputs[0])
        o.data.materials.append(m)
    panel('SoftBox', (7.0, 3.2), (0.0, 4.2, 6.0), 7.0)
    panel('Fill', (8.0, 3.0), (0.0, -6.0, 3.0), 1.2, (1.0, 0.95, 0.85))
    world = bpy.data.worlds.new('UiWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.75, 0.8, 0.9, 1)
    bg.inputs[1].default_value = 0.55
    bpy.context.scene.world = world
    # the floor only catches the shadow
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    floor = bpy.context.active_object
    floor.is_shadow_catcher = True


def camera(width, tilt=TILT):
    cd = bpy.data.cameras.new('Cam')
    cd.type = 'ORTHO'
    cd.ortho_scale = width
    cam = bpy.data.objects.new('Cam', cd)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = (0, -10 * math.sin(tilt), 10 * math.cos(tilt))
    cam.rotation_euler = (tilt, 0, 0)
    bpy.context.scene.camera = cam


def render(path, size, samples=160):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 4
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    sc.render.filepath = path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.render.render(write_still=True)


def round_button(colour, pressed):
    reset_scene()
    studio()
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1.0, depth=0.3, location=(0, 0, 0.15))
    bezel = smooth(bpy.context.active_object, 0.07)
    bezel.data.materials.append(plastic('Bezel', NAVY, 0.7, 0.0))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=1.0, location=(0, 0, 0.2))
    cap = smooth(bpy.context.active_object)
    cap.scale = (0.85, 0.85, 0.2 if pressed else 0.36)      # pressed: the cap sits flatter in its bezel
    cap.data.materials.append(plastic('Cap', COLOURS[colour], 0.2))
    camera(2.5)


def plate(colour, pressed):
    reset_scene()
    studio()
    slab('Base', 3.2, 1.0, 0.27, 0.0, 0.4, plastic('Base', NAVY, 0.7, 0.0), 0.05)
    top = 0.46 if pressed else 0.6
    slab('Top', 3.2 - 0.2, 1.0 - 0.2, 0.19, 0.3, top, plastic('Top', COLOURS[colour], 0.2), 0.1)
    camera(3.8)


def hop_sign():
    """The sign that floats over a hole in the road: a red warning triangle and, under it, what to do. 256 x 320."""
    reset_scene()
    studio()
    navy = plastic('SignNavy', NAVY, 0.7, 0.0)
    red = plastic('SignRed', '#e4002b', 0.25)
    white = plastic('SignWhite', '#ffffff', 0.3, 0.6)
    yellow = plastic('SignYellow', COLOURS['yellow'], 0.2)

    def triangle(top, base, half, r):
        return rounded([(0, top), (-half, base), (half, base)], r)
    prism('TriBack', triangle(1.5, -0.5, 1.18, 0.16), 0.0, 0.1, navy, 0.03)
    prism('TriRed', triangle(1.38, -0.42, 1.04, 0.12), 0.06, 0.2, red, 0.05)
    prism('TriWhite', triangle(1.0, -0.26, 0.66, 0.07), 0.16, 0.24, white, 0.03)
    prism('Mark', [(-0.15, 0.82), (-0.08, 0.1), (0.08, 0.1), (0.15, 0.82)], 0.22, 0.32, navy, 0.03)
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.13, depth=0.1, location=(0, -0.12, 0.27))
    smooth(bpy.context.active_object, 0.03).data.materials.append(navy)

    def box(w, h, r, cy):
        return rounded([(w / 2, cy + h / 2), (-w / 2, cy + h / 2), (-w / 2, cy - h / 2), (w / 2, cy - h / 2)], r)
    prism('PlateBack', box(1.76, 0.86, 0.26, -1.08), 0.0, 0.1, navy, 0.03)
    prism('Plate', box(1.6, 0.7, 0.2, -1.08), 0.06, 0.2, yellow, 0.06)
    font = bpy.data.fonts.load(os.path.join(ROOT, 'tools', 'art', 'fonts', 'Bungee-Regular.ttf'))
    cu = bpy.data.curves.new('Hop', 'FONT')
    cu.body = 'HOP'
    cu.font = font
    cu.size = 1.75
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    cu.shear = 0.18
    cu.extrude = 0.03
    text = bpy.data.objects.new('Hop', cu)
    text.location = (0, -1.08, 0.22)
    bpy.context.scene.collection.objects.link(text)
    text.data.materials.append(navy)
    cam_tilt = math.radians(7)
    camera(3.2, cam_tilt)
    bpy.context.scene.camera.location.y += 0.05


def token_icon(maker):
    """One of the power-up tokens the rider picks up (make_pickups.py), laid face up for its portrait."""
    reset_scene()
    make_pickups.M.clear()
    studio()
    o = maker()
    o.rotation_euler = (-math.pi / 2, 0, 0)
    o.location = (0, 0, 0.12)
    camera(1.22)


def main():
    out = os.path.join(ROOT, 'assets', 'ui')
    tmp = os.path.join(ROOT, 'art', 'renders', 'ui')
    icons = []
    for name in ('rush', 'magnet', 'shield', 'double'):
        token_icon(getattr(make_pickups, name))
        png = os.path.join(tmp, f'icon_{name}.png')
        render(png, (128, 128), 200)
        webp = os.path.join(out, f'ldn_ui_icon_{name}.webp')
        Image.open(png).convert('RGBA').save(webp, 'WEBP', quality=92, method=6)
        icons.append(webp)
    hop_sign()
    png = os.path.join(tmp, 'sign_hop.png')
    render(png, (256, 320), 200)
    sign = os.path.join(out, 'ldn_ui_sign_hop.webp')
    Image.open(png).convert('RGBA').save(sign, 'WEBP', quality=92, method=6)
    print(os.path.basename(sign), os.path.getsize(sign), 'bytes')
    made = []
    for colour, pressed in (('yellow', False), ('red', True), ('orange', False)):
        round_button(colour, pressed)
        png = os.path.join(tmp, f'btn_round_{colour}.png')
        render(png, (256, 256))
        made.append((png, os.path.join(out, f'ldn_ui_btn_round_{colour}.webp')))
    for colour, pressed in (('yellow', False), ('red', True)):
        plate(colour, pressed)
        png = os.path.join(tmp, f'btn_plate_{colour}.png')
        render(png, (512, 200))
        made.append((png, os.path.join(out, f'ldn_ui_btn_plate_{colour}.webp')))
    sheet = Image.new('RGBA', (512 * 2 + 30, 256 + 200 + 30), (150, 160, 180, 255))
    x = 10
    for png, webp in made[:3]:
        im = Image.open(png).convert('RGBA')
        im.save(webp, 'WEBP', quality=92, method=6)
        sheet.alpha_composite(im, (x, 10))
        x += 266
    x = 10
    for png, webp in made[3:]:
        im = Image.open(png).convert('RGBA')
        im.save(webp, 'WEBP', quality=92, method=6)
        sheet.alpha_composite(im, (x, 276))
        x += 522
    sheet.save(os.path.join(ROOT, 'art', 'renders', 'ui_buttons.png'))
    strip = Image.new('RGBA', (128 * 4, 128), (150, 160, 180, 255))
    for i, webp in enumerate(icons):
        strip.alpha_composite(Image.open(webp).convert('RGBA'), (i * 128, 0))
        print(os.path.basename(webp), os.path.getsize(webp), 'bytes')
    strip.save(os.path.join(ROOT, 'art', 'renders', 'ui_icons.png'))
    for _, webp in made:
        print(os.path.basename(webp), os.path.getsize(webp), 'bytes')


if __name__ == '__main__':
    main()
