"""Modelling kit for Rush Hour's Blender scripts (used with ldn_common.py).

Every model in tools/blender/ is built by script from a ChatGPT art sheet in
art/sheets/. This file holds the shapes those scripts share. Conventions are
the ones in BLENDER_PIPELINE.md: metres, Z up, the FRONT faces +Y, origin on
the ground at the centre of the footprint, materials named LDN_MAT_<Name>.

Materials are flat colours on purpose: the game bakes each material's colour
into vertex colours when it loads the GLB, so a whole model draws in one call
with the game's own lighting.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
from ldn_common import material as _material  # noqa: E402


def hex_rgb(h):
    return ((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255)


def mat(name, colour, roughness=0.5, metallic=0.0, emission=0.0):
    """A flat material from a 0xRRGGBB colour (sampled from the art sheet)."""
    return _material(name, hex_rgb(colour), roughness=roughness, metallic=metallic, emission=emission)


def _finish(obj, material, smooth=False):
    if material is not None:
        obj.data.materials.append(material)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj


def _apply(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return obj


def from_bmesh(name, bm, material=None, smooth=False):
    me = bpy.data.meshes.new(name + '_mesh')
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return _finish(obj, material, smooth)


def bevel(obj, width, segments=2, angle=30):
    """Round the hard edges (those sharper than `angle` degrees)."""
    bpy.context.view_layer.objects.active = obj
    m = obj.modifiers.new('Bevel', 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(angle)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=m.name)
    return obj


def box(name, size, at, material, bev=0.0, seg=1, rot=(0, 0, 0)):
    """A box of size (x, y, z) centred at `at`, with rounded edges if bev > 0."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    _apply(obj)
    if bev > 0:
        bevel(obj, bev, seg)
        for p in obj.data.polygons:
            p.use_smooth = True
    return _finish(obj, material)


def cyl(name, r, depth, at, material, axis='Z', r2=None, verts=20, smooth=True, bev=0.0):
    """A cylinder (or cone frustum if r2 is given) along X, Y or Z, centred at `at`."""
    rot = {'Z': (0, 0, 0), 'X': (0, math.pi / 2, 0), 'Y': (-math.pi / 2, 0, 0)}[axis]
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r if r2 is None else r2, depth=depth, location=at, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    _apply(obj)
    if bev > 0:
        bevel(obj, bev, 2, 40)
    return _finish(obj, material, smooth)


def ball(name, radii, at, material, seg=16, rings=10, rot=(0, 0, 0)):
    """An ellipsoid with radii (x, y, z)."""
    if isinstance(radii, (int, float)):
        radii = (radii, radii, radii)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=1, location=at, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = radii
    _apply(obj)
    return _finish(obj, material, True)


def ico(name, radii, at, material, detail=2, rot=(0, 0, 0), smooth=True):
    if isinstance(radii, (int, float)):
        radii = (radii, radii, radii)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=1, location=at, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = radii
    _apply(obj)
    return _finish(obj, material, smooth)


def torus(name, R, r, at, material, axis='Z', seg=16, minor=6, scale=(1, 1, 1)):
    """A ring (headbands, glasses, earrings, hoops) around X, Y or Z."""
    rot = {'Z': (0, 0, 0), 'X': (0, math.pi / 2, 0), 'Y': (math.pi / 2, 0, 0)}[axis]
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=seg, minor_segments=minor, location=at, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    _apply(obj)
    return _finish(obj, material, True)


def tube(name, a, b, r, material, verts=10, r2=None):
    """A round bar from point a to point b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r if r2 is None else r2, depth=d.length, location=(a + b) / 2)
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    _apply(obj)
    return _finish(obj, material, True)


def capsule(name, a, b, r, material, r2=None, seg=10):
    """A limb: a tapered tube with rounded ends."""
    r2 = r if r2 is None else r2
    parts = [tube(name + '_t', a, b, r, material, seg, r2), ball(name + '_a', r, a, material, seg, 4), ball(name + '_b', r2, b, material, seg, 4)]
    return join(name, parts)


def pill(name, size, at, material, levels=2, rot=(0, 0, 0)):
    """A soft rounded block (a cube smoothed by subdivision): torsos, heads, bags."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    _apply(obj)
    m = obj.modifiers.new('Subd', 'SUBSURF')
    m.levels = levels
    bpy.ops.object.modifier_apply(modifier=m.name)
    # subdivision shrinks a cube: scale it back out to the size asked for
    d = obj.dimensions
    obj.scale = (size[0] / d.x, size[1] / d.y, size[2] / d.z)
    _apply(obj)
    return _finish(obj, material, True)


def profile(name, pts, width, material, taper=None, bev=0.0, seg=2):
    """A side silhouette (points as (y, z), anticlockwise seen from +X) pushed out to `width` across X.

    taper(z) -> half-width multiplier, for sides that lean in towards the roof.
    """
    bm = bmesh.new()
    half = width / 2

    def hx(z):
        return half * (taper(z) if taper else 1)

    left = [bm.verts.new((-hx(z), y, z)) for y, z in pts]
    right = [bm.verts.new((hx(z), y, z)) for y, z in pts]
    bm.faces.new(right)
    bm.faces.new(list(reversed(left)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((left[i], left[j], right[j], right[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = from_bmesh(name, bm, material)
    if bev > 0:
        bevel(obj, bev, seg, 20)
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj


def panel(name, pts, material, thickness=0.0):
    """A flat polygon from 3D points given anticlockwise as seen from outside (windows, lights, stripes)."""
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in pts]
    f = bm.faces.new(vs)
    bm.normal_update()
    if thickness > 0:
        r = bmesh.ops.extrude_face_region(bm, geom=[f])
        nrm = f.normal.copy()
        bmesh.ops.translate(bm, verts=[e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)], vec=nrm * thickness)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bmesh(name, bm, material)


def side_panel(name, yz, x, material, side=1, taper=None, half=None, out=0.012):
    """A panel on a vehicle's flank: points as (y, z); follows the lean of the body. side = +1 (right, +X) or -1."""
    def px(z):
        return side * ((half * taper(z) if taper and half else abs(x)) + out)
    pts = [(px(z), y, z) for y, z in yz]
    if side > 0:
        pts.reverse()
    # anticlockwise from outside: for +X the outline (y, z) must run clockwise in the y-z plane seen from +X ... settle it by the normal
    obj = panel(name, pts, material)
    me = obj.data
    if me.polygons and me.polygons[0].normal.x * side < 0:
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
    return obj


def rect_yz(y0, y1, z0, z1, r=0.0, n=3):
    """A rectangle in (y, z) with rounded corners, as a point list."""
    if r <= 0:
        return [(y0, z0), (y1, z0), (y1, z1), (y0, z1)]
    out = []
    for cx, cy, a0 in ((y1 - r, z0 + r, -90), (y1 - r, z1 - r, 0), (y0 + r, z1 - r, 90), (y0 + r, z0 + r, 180)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return out


def text(name, string, size, at, material, rot=(math.pi / 2, 0, 0), depth=0.01, align='CENTER'):
    """Raised lettering (a text object turned into a mesh). Default: standing up, read from -Y... rotate as needed."""
    bpy.ops.object.text_add(location=at, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.body = string
    obj.data.size = size
    obj.data.align_x = align
    obj.data.align_y = 'CENTER'
    obj.data.extrude = depth
    obj.data.resolution_u = 2
    bpy.ops.object.convert(target='MESH')
    obj = bpy.context.active_object
    return _finish(obj, material)


def wheel(name, r, w, at, tyre, hub, hub2=None, verts=16):
    """A road wheel on the X axis: tyre, hub and hub cap."""
    x, y, z = at
    tyre_obj = cyl(name + '_tyre', r, w, at, tyre, 'X', verts=verts)
    bevel(tyre_obj, min(0.05, r * 0.14), 1, 40)
    parts = [tyre_obj,
             cyl(name + '_hub', r * 0.58, w + 0.02, at, hub, 'X', verts=12),
             cyl(name + '_cap', r * 0.24, w + 0.05, at, hub2 or hub, 'X', verts=8)]
    return join(name, parts)


def set_material_by_normal(obj, mats, key=lambda n: n.z, cuts=(-0.25, 0.35)):
    """Give faces one of three materials (dark, mid, light) by which way they face: cheap painted shading for foliage."""
    for m in mats:
        obj.data.materials.append(m)
    for p in obj.data.polygons:
        k = key(p.normal)
        p.material_index = 0 if k < cuts[0] else 1 if k < cuts[1] else 2
    return obj


def lumpy(obj, amount, seed=0):
    """Push vertices in and out a little so a ball stops looking like a ball."""
    import random
    rnd = random.Random(seed)
    for v in obj.data.vertices:
        v.co += v.normal * rnd.uniform(-amount, amount)
    return obj


def mirror_x(objs):
    """Copies of objects mirrored across X (the other side of a vehicle or a body)."""
    out = []
    for o in objs:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        c.scale.x *= -1
        _apply(c)
        bm = bmesh.new(); bm.from_mesh(c.data)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(c.data); bm.free()
        c.name = o.name + '_r'
        out.append(c)
    return out


def join(name, objects, origin=(0, 0, 0)):
    """Join parts into one mesh with its origin at `origin`."""
    objects = [o for o in objects if o is not None]
    if os.environ.get('LDN_TRIS') and len(objects) > 6:
        tally = {}
        for o in objects:
            key = o.name.split('.')[0]
            tally[key] = tally.get(key, 0) + tris(o)
        print(name, 'triangles by part:', sorted(tally.items(), key=lambda kv: -kv[1])[:14])
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name + '_mesh'
    bpy.context.scene.cursor.location = origin
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    return obj


def tris(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def report(objs):
    total = sum(tris(o) for o in objs)
    lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    d = hi - lo
    return total, (round(d.x, 2), round(d.y, 2), round(d.z, 2))



# ---------------------------------------------------------------- flat details

AXES = {'+X': Vector((1, 0, 0)), '-X': Vector((-1, 0, 0)), '+Y': Vector((0, 1, 0)), '-Y': Vector((0, -1, 0)), '+Z': Vector((0, 0, 1))}


def poly(name, pts, material, out, thickness=0.0):
    """A flat polygon from 3D points in any winding; `out` is the way it must face."""
    obj = panel(name, pts, material)
    me = obj.data
    if me.polygons and me.polygons[0].normal.dot(Vector(out)) < 0:
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
    if thickness > 0:
        bm = bmesh.new(); bm.from_mesh(me)
        f = list(bm.faces)
        nrm = f[0].normal.copy()
        r = bmesh.ops.extrude_face_region(bm, geom=f)
        bmesh.ops.translate(bm, verts=[e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)], vec=nrm * thickness)
        bmesh.ops.delete(bm, geom=f, context='FACES')
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
    return obj


def face(name, facing, a, b, d, material, r=0.0, n=3, thickness=0.0, lean=0.0):
    """A rounded rectangle lying on one side of a model.

    facing: '+X' '-X' '+Y' '-Y' or '+Z'. a = (from, to) across, b = (from, to) up
    (for '+Z': a along X, b along Y). d = how far out it sits. lean = how much the
    surface comes in per metre of height (a vehicle's sloping flank).
    """
    out = []
    z0 = min(b)
    for u, v in rect_yz(min(a), max(a), min(b), max(b), r, n):
        dd = d - lean * (v - z0)
        if facing in ('+X', '-X'):
            out.append((dd if facing == '+X' else -dd, u, v))
        elif facing in ('+Y', '-Y'):
            out.append((u, dd if facing == '+Y' else -dd, v))
        else:
            out.append((u, v, d))
    return poly(name, out, material, AXES[facing], thickness)


def disc(name, facing, centre, r, d, material, n=14, thickness=0.0, squash=1.0):
    """A flat round patch (lamps, badges): centre = (across, up)."""
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        u, v = centre[0] + r * math.cos(a), centre[1] + r * squash * math.sin(a)
        pts.append((d if facing == '+X' else -d, u, v) if facing in ('+X', '-X') else (u, d if facing == '+Y' else -d, v) if facing in ('+Y', '-Y') else (u, v, d))
    return poly(name, pts, material, AXES[facing], thickness)


def label(name, string, size, facing, centre, d, material, depth=0.006):
    """Lettering standing on a side of a model, readable from outside. centre = (across, up)."""
    rot = {'+Y': (math.pi / 2, 0, math.pi), '-Y': (math.pi / 2, 0, 0), '+X': (math.pi / 2, 0, math.pi / 2), '-X': (math.pi / 2, 0, -math.pi / 2), '+Z': (0, 0, 0)}[facing]
    u, v = centre
    at = {'+Y': (u, d, v), '-Y': (u, -d, v), '+X': (d, u, v), '-X': (-d, u, v), '+Z': (u, v, d)}[facing]
    obj = text(name, string, size, at, material, rot=rot, depth=depth)
    _apply(obj)
    return obj


# ---------------------------------------------------------------- soft bodies

def cage(name, rings, mats, pick, levels=2, caps=True, smooth=True, ring_crease=None, line_crease=None, firm=0.0):
    """A body lofted through closed rings of points and rounded off by subdivision.

    rings: list of rings, each the same number of 3D points going the same way round.
    mats: list of materials. pick(i, j) -> index into mats for the quad between
    ring i and i+1 at point j (how windows are painted straight onto the body).
    ring_crease {ring: 0..1} and line_crease {point: 0..1} keep chosen edges crisp.
    """
    bm = bmesh.new()
    vr = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(rings[0])
    for i in range(len(rings) - 1):
        for j in range(n):
            k = (j + 1) % n
            f = bm.faces.new((vr[i][j], vr[i][k], vr[i + 1][k], vr[i + 1][j]))
            f.material_index = pick(i, j)
    if caps:
        f = bm.faces.new(list(reversed(vr[0]))); f.material_index = pick(-1, 0)
        f = bm.faces.new(vr[-1]); f.material_index = pick(len(rings) - 1, 0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if ring_crease or line_crease or firm:
        layer = bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')
        bm.edges.ensure_lookup_table()
        for e in bm.edges:
            e[layer] = firm
        for i, val in (ring_crease or {}).items():
            for j in range(n):
                e = bm.edges.get((vr[i][j], vr[i][(j + 1) % n]))
                if e: e[layer] = val
        for j, val in (line_crease or {}).items():
            for i in range(len(rings) - 1):
                e = bm.edges.get((vr[i][j], vr[i + 1][j]))
                if e: e[layer] = val
    obj = from_bmesh(name, bm)
    for m in mats:
        obj.data.materials.append(m)
    if levels > 0:
        bpy.context.view_layer.objects.active = obj
        m = obj.modifiers.new('Subd', 'SUBSURF')
        m.levels = levels
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.ops.object.modifier_apply(modifier=m.name)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj


def fit(obj, lo, hi):
    """Stretch an object so its bounding box runs exactly from lo to hi (None = leave that axis)."""
    bb = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    for ax in range(3):
        if lo[ax] is None:
            continue
        a = min(v[ax] for v in bb); b = max(v[ax] for v in bb)
        s = (hi[ax] - lo[ax]) / (b - a)
        for v in obj.data.vertices:
            v.co[ax] = lo[ax] + (v.co[ax] - a) * s
    return obj


def hit(body, origin, direction):
    """Where a ray meets a body: (point, normal), for sitting lamps and handles on a curved surface."""
    bpy.context.view_layer.update()
    inv = body.matrix_world.inverted()
    ok, loc, nrm, _i = body.ray_cast(inv @ Vector(origin), (inv.to_3x3() @ Vector(direction)).normalized())
    if not ok:
        raise RuntimeError(f'ray from {origin} missed {body.name}')
    return body.matrix_world @ loc, (body.matrix_world.to_3x3() @ nrm).normalized()


def stud(name, body, origin, direction, radii, material, sink=0.3, seg=10, rings=5):
    """An ellipsoid sunk into a body where a ray meets it (headlamps, tail lamps). radii = (across, out, up) for a lamp on the front."""
    loc, nrm = hit(body, origin, direction)
    r = radii if not isinstance(radii, (int, float)) else (radii,) * 3
    d = Vector(direction).normalized()
    depth = r[1] if abs(d.y) > 0.5 else r[0] if abs(d.x) > 0.5 else r[2]
    return ball(name, r, loc + d * depth * sink, material, seg, rings)


# ---------------------------------------------------------------- preview renders

def render(path, objects=None, size=(900, 600), view=(-35, 22), samples=24, ground=True, bg=(0.82, 0.84, 0.88), margin=0.8, ortho=False):
    """A studio picture of the scene made with Cycles (works without a graphics card).

    view = (turn in degrees: 0 looks at the front, negative swings to the model's left; height in degrees).
    """
    scene = bpy.context.scene
    objects = objects or [o for o in scene.objects if o.type == 'MESH']
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for o in objects:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    mid = (lo + hi) / 2
    rad = (hi - lo).length / 2
    made = []
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=rad * 40, location=(mid.x, mid.y, lo.z - 0.002))
        g = bpy.context.active_object
        g.data.materials.append(mat('RenderFloor', 0xb9bdc6, 0.9))
        g.is_shadow_catcher = False
        made.append(g)
    cam_data = bpy.data.cameras.new('RenderCam')
    cam = bpy.data.objects.new('RenderCam', cam_data)
    scene.collection.objects.link(cam); made.append(cam)
    turn, up = math.radians(view[0]), math.radians(view[1])
    direction = Vector((math.sin(turn) * math.cos(up), math.cos(turn) * math.cos(up), math.sin(up)))
    cam_data.lens = 70
    fov = 2 * math.atan(36 / 2 / cam_data.lens * min(1, size[1] / size[0] * 1.0))
    dist = rad * margin / math.sin(fov / 2)
    cam.location = mid + direction * dist
    cam.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()
    cam_data.clip_end = dist * 4
    scene.camera = cam
    for nm, rot, power in (('Key', (math.radians(50), 0, turn + math.radians(140)), 2.4), ('Fill', (math.radians(65), 0, turn + math.radians(-120)), 0.7)):
        ld = bpy.data.lights.new(nm, 'SUN'); ld.energy = power; ld.angle = math.radians(8)
        lo_ = bpy.data.objects.new(nm, ld); lo_.rotation_euler = rot
        scene.collection.objects.link(lo_); made.append(lo_)
    world = bpy.data.worlds.new('RenderWorld'); world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (*[c ** 2.2 for c in bg], 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.55
    scene.world = world
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'Standard'
    scene.render.filepath = path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.render.render(write_still=True)
    for o in made:
        bpy.data.objects.remove(o, do_unlink=True)
    return path
