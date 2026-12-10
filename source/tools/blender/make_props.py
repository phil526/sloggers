"""SLOGGERS (working title): background props that used to be built in code.

Run:  ../bvenv/bin/python tools/blender/make_props.py [--render]
Writes assets/models/slg_props.glb (origin on the ground, front +Y; like slg_village these export facing -Z):
  SLG_Board_0..3     advertising boards on A-frame legs, made-up sponsors (5.6 x 0.9 m)
  SLG_Rope           the boundary rope, a full ring of radius 56 m round the origin, with pegs
  SLG_Hill_A..C      rolling hills with a patchwork of fields, hedgerows, copses and a farm
  SLG_Cloud_A..C     puffy low-poly clouds
  SLG_FanFlag_0..4   a fan's flag on a stick (origin at the bottom of the stick, cloth along +X)
  SLG_Bunting        8 m of bunting sagging between its ends (along X, origin in the middle)
  SLG_City_A..B      a block of city towers for behind the stadium; SLG_CityLights_A..B = their windows (drawn unlit)
  SLG_Bowl           the stadium's outer wall: a full ring (radius 96 m) of upper-tier seating under a roof lip
  SLG_Cliff          a chalk headland with a grassy top, for the seaside
  SLG_Rocks          a cluster of sea rocks
  SLG_Sailboat       a small sailing boat
"""
import math
import os
import random
import sys

import bpy
import bmesh

sys.path.insert(0, os.path.dirname(__file__))
from ldn_common import reset_scene, save_and_export, ROOT  # noqa: E402
import ldn_kit as k  # noqa: E402

BOUNDARY_R = 56.0


def mesh_from(name, verts, faces, mats, face_mats):
    """A mesh with one material slot per entry in mats and a slot index per face."""
    me = bpy.data.meshes.new(name + '_mesh')
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    for m in mats:
        o.data.materials.append(m)
    for p, i in zip(o.data.polygons, face_mats):
        p.material_index = i
    return o


def boards(out):
    looks = [
        ('SLOGGERS!', 0xE4002B, 0xFFFFFF),
        ('DUNMORE ALES', 0x1F3A7A, 0xFFC526),
        ('TEAS & CAKES', 0xFFC526, 0x1F3A7A),
        ('HIT IT HERE', 0x1E8E4A, 0xFFFFFF),
    ]
    white = k.mat('BoardTrim', 0xF7F3E8, 0.6)
    dark = k.mat('BoardBack', 0x2B2F36, 0.8)
    for i, (word, bg, fg) in enumerate(looks):
        face = k.mat(f'Board{i}', bg, 0.55)
        ink = k.mat(f'BoardInk{i}', fg, 0.5)
        b = [k.box('face', (5.6, 0.08, 0.86), (0, 0, 0.5), face, 0.02)]
        b.append(k.box('top', (5.66, 0.12, 0.06), (0, 0, 0.94), white, 0.01))
        b.append(k.box('bottom', (5.66, 0.12, 0.06), (0, 0, 0.07), white, 0.01))
        for sx in (-1, 1):
            b.append(k.box('end', (0.06, 0.12, 0.9), (sx * 2.82, 0, 0.5), white, 0.01))
            # A-frame legs behind the board
            b.append(k.box('leg', (0.07, 0.07, 1.0), (sx * 2.3, -0.32, 0.46), dark, 0.0, rot=(math.radians(-28), 0, 0)))
        b.append(k.box('rail', (4.8, 0.05, 0.05), (0, -0.52, 0.12), dark))
        # little stripes either side of the word
        for sx in (-1, 1):
            b.append(k.box('stripe', (0.5, 0.02, 0.12), (sx * 2.35, 0.05, 0.5), ink))
        b.append(k.label('word', word, 0.42, '+Y', (0, 0.36), 0.05, ink, 0.012))
        out.append(k.join(f'SLG_Board_{i}', b))


def rope(out):
    white = k.mat('Rope', 0xFFFFFF, 0.7)
    peg = k.mat('Peg', 0xE4002B, 0.5)
    n, sides, r = 240, 6, 0.09
    verts, faces = [], []
    for i in range(n):
        a = 2 * math.pi * i / n
        cx, cy = math.cos(a) * BOUNDARY_R, math.sin(a) * BOUNDARY_R
        for j in range(sides):
            b = 2 * math.pi * j / sides
            rr = BOUNDARY_R + math.cos(b) * r
            verts.append((math.cos(a) * rr, math.sin(a) * rr, 0.09 + math.sin(b) * r))
    for i in range(n):
        for j in range(sides):
            a0, a1 = i * sides + j, i * sides + (j + 1) % sides
            b0, b1 = ((i + 1) % n) * sides + j, ((i + 1) % n) * sides + (j + 1) % sides
            faces.append((a0, b0, b1, a1))
    ring = mesh_from('rope_ring', verts, faces, [white], [0] * len(faces))
    for p in ring.data.polygons:
        p.use_smooth = True
    parts = [ring]
    for i in range(0, 360, 6):
        a = math.radians(i)
        parts.append(k.cyl('peg', 0.035, 0.28, (math.cos(a) * (BOUNDARY_R + 0.12), math.sin(a) * (BOUNDARY_R + 0.12), 0.1), peg, verts=6))
    out.append(k.join('SLG_Rope', parts))


def hill(out, name, seed, w, d, h):
    """A rolling hill w x d metres, highest towards the back (-Y), fields stitched over it."""
    rnd = random.Random(seed)
    fields = [k.mat('FieldA', 0x6FA34E, 0.9), k.mat('FieldB', 0x86B35A, 0.9), k.mat('FieldC', 0x5C8F41, 0.9),
              k.mat('Wheat', 0xD9C26A, 0.9), k.mat('Ploughed', 0xA98A5C, 0.95), k.mat('Meadow', 0x9CC46A, 0.9)]
    weights = [3, 3, 2, 1.2, 0.6, 1.5]
    hedge = k.mat('Hedge', 0x355E2A, 0.9)
    leaf = k.mat('Copse', 0x3F7A34, 0.85)
    leaf2 = k.mat('Copse2', 0x5A8F3A, 0.85)
    trunk = k.mat('Trunk', 0x6B4A2E, 0.8)
    wall = k.mat('FarmWall', 0xEFE6D2, 0.8)
    roofm = k.mat('FarmRoof', 0x9A3B2A, 0.7)
    barn = k.mat('Barn', 0xB3442E, 0.8)
    nx, ny = 36, 16
    bumps = [(rnd.uniform(-0.35, 0.35) * w, rnd.uniform(-0.45, -0.1) * d, rnd.uniform(0.25, 0.45) * w, rnd.uniform(0.5, 1.0)) for _ in range(3)]

    def height(x, y):
        z = 0.0
        for bx, by, br, bk in bumps:
            q = ((x - bx) / br) ** 2 + ((y - by) / (br * 0.7)) ** 2
            z += bk * math.exp(-q * 1.6)
        edge = min(1.0, (d / 2 - abs(y)) / (d * 0.25)) * min(1.0, (w / 2 - abs(x)) / (w * 0.2))
        return max(0.0, h * z * max(0.0, edge)) - 0.4

    patch_w, patch_d = w / rnd.choice([4, 5, 6]), d / 3.2
    tilt = rnd.uniform(-0.25, 0.25)

    def patch(x, y):
        u = (x + y * tilt) / patch_w
        v = y / patch_d
        return int(math.floor(u)), int(math.floor(v))

    pick = {}

    def field_of(pid):
        if pid not in pick:
            pick[pid] = rnd.choices(range(len(fields)), weights)[0]
        return pick[pid]

    verts, faces, fm = [], [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x = -w / 2 + w * i / nx
            y = -d / 2 + d * j / ny
            verts.append((x, y, height(x, y)))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            q = (a, a + 1, a + nx + 2, a + nx + 1)
            cx = sum(verts[v][0] for v in q) / 4
            cy = sum(verts[v][1] for v in q) / 4
            faces.append(q)
            fm.append(field_of(patch(cx, cy)))
    ground = mesh_from('ground', verts, faces, fields, fm)
    parts = [ground]

    # hedgerows along the field edges: bushes where the patch changes between neighbouring samples
    step = w / 70
    count = 0
    y = -d / 2 + 2
    while y < d / 2 - 2 and count < 260:
        x = -w / 2 + 3
        while x < w / 2 - 3 and count < 260:
            p0 = patch(x, y)
            if patch(x + step, y) != p0 or patch(x, y + step) != p0:
                z = height(x, y)
                if z > 0.2:
                    s = rnd.uniform(0.9, 1.4)
                    parts.append(k.ico('hedge', (s, s, s * 0.8), (x, y, z + s * 0.4), hedge, 1, smooth=False))
                    count += 1
            x += step
        y += step
    # copses: clumps of chunky trees
    for _ in range(rnd.randint(3, 5)):
        cx, cy = rnd.uniform(-0.4, 0.4) * w, rnd.uniform(-0.35, 0.2) * d
        for _ in range(rnd.randint(4, 8)):
            x, y = cx + rnd.uniform(-7, 7), cy + rnd.uniform(-5, 5)
            z = height(x, y)
            if z < 0.2:
                continue
            s = rnd.uniform(2.4, 3.6)
            parts.append(k.cyl('trunk', 0.35, s * 0.9, (x, y, z + s * 0.45), trunk, verts=5))
            parts.append(k.ico('crown', (s, s, s * 0.95), (x, y, z + s * 1.4), leaf if rnd.random() < 0.6 else leaf2, 1, smooth=False))
    # a farm: house, barn, and a lone tree beside them
    fx, fy = rnd.uniform(-0.25, 0.25) * w, rnd.uniform(-0.1, 0.15) * d
    fz = height(fx, fy)
    parts.append(k.box('farmhouse', (7, 5, 4.2), (fx, fy, fz + 2.1), wall, 0.05))
    roof = k.profile('farmroof', [(-3.0, fz + 4.2), (0, fz + 6.6), (3.0, fz + 4.2)], 7.6, roofm) if False else None
    bm = bmesh.new()
    rw, rd, z0, z1 = 3.9, 3.0, fz + 4.1, fz + 6.4
    pts = [(-rw, -rd, z0), (rw, -rd, z0), (rw, rd, z0), (-rw, rd, z0), (-rw, 0, z1), (rw, 0, z1)]
    v = [bm.verts.new((fx + p[0], fy + p[1], p[2])) for p in pts]
    for f in ((v[0], v[1], v[5], v[4]), (v[2], v[3], v[4], v[5]), (v[1], v[2], v[5]), (v[3], v[0], v[4]), (v[3], v[2], v[1], v[0])):
        bm.faces.new(f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    parts.append(k.from_bmesh('farmroof', bm, roofm))
    parts.append(k.box('chimney', (0.8, 0.8, 1.6), (fx + 2.2, fy, fz + 6.4), wall))
    parts.append(k.box('barn', (9, 6, 5), (fx + 10, fy - 1, height(fx + 10, fy - 1) + 2.5), barn, 0.05))
    bx, by = fx + 10, fy - 1
    bz = height(bx, by)
    bm = bmesh.new()
    rw, rd, z0, z1 = 4.8, 3.3, bz + 4.9, bz + 7.2
    pts = [(-rw, -rd, z0), (rw, -rd, z0), (rw, rd, z0), (-rw, rd, z0), (-rw, 0, z1), (rw, 0, z1)]
    v = [bm.verts.new((bx + p[0], by + p[1], p[2])) for p in pts]
    for f in ((v[0], v[1], v[5], v[4]), (v[2], v[3], v[4], v[5]), (v[1], v[2], v[5]), (v[3], v[0], v[4]), (v[3], v[2], v[1], v[0])):
        bm.faces.new(f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    parts.append(k.from_bmesh('barnroof', bm, k.mat('BarnRoof', 0x4A4F57, 0.7)))
    out.append(k.join(name, parts))


def clouds(out):
    white = k.mat('Cloud', 0xFFFFFF, 0.95)
    under = k.mat('CloudUnder', 0xDCE4EE, 0.95)
    for n, seed in (('A', 3), ('B', 7), ('C', 11)):
        rnd = random.Random(seed)
        parts = []
        L = rnd.uniform(26, 38)
        for i in range(rnd.randint(6, 9)):
            x = rnd.uniform(-0.5, 0.5) * L
            r = rnd.uniform(5, 9) * (1 - abs(x) / L * 0.8)
            y = rnd.uniform(-4, 4)
            parts.append(k.ico('puff', (r * 1.2, r, r * 0.8), (x, y, r * 0.35), white, 2))
        parts.append(k.ico('base', (L * 0.55, 7, 2.2), (0, 0, 0.4), under, 2))
        o = k.join(f'SLG_Cloud_{n}', parts)
        # flatten the underside a little
        for v in o.data.vertices:
            if v.co.z < 0:
                v.co.z *= 0.25
        out.append(o)


def fan_flags(out):
    cols = [0xE4002B, 0x1F3A7A, 0xFFC526, 0x1E8E4A, 0xFF7DB8]
    stick = k.mat('FlagStick', 0x8A5A32, 0.7)
    for i, c in enumerate(cols):
        cloth = k.mat(f'FanCloth{i}', c, 0.7)
        stripe = k.mat(f'FanStripe{i}', 0xFFFFFF, 0.7)
        p = [k.cyl('stick', 0.012, 0.7, (0, 0, 0.35), stick, verts=6)]
        # the cloth ripples: a thin strip of quads along +X
        bm = bmesh.new()
        n = 6
        top, bot = [], []
        for j in range(n + 1):
            x = 0.42 * j / n
            wv = math.sin(j / n * math.pi * 1.5) * 0.03
            top.append(bm.verts.new((x, wv, 0.69)))
            bot.append(bm.verts.new((x, wv, 0.41)))
        for j in range(n):
            bm.faces.new((bot[j], bot[j + 1], top[j + 1], top[j]))
        o = k.from_bmesh('cloth', bm, cloth)
        sol = o.modifiers.new('Solid', 'SOLIDIFY'); sol.thickness = 0.012
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier='Solid')
        p.append(o)
        p.append(k.box('band', (0.42, 0.03, 0.06), (0.21, 0.0, 0.55), stripe))
        out.append(k.join(f'SLG_FanFlag_{i}', p))


def bunting(out):
    cols = [0xE4002B, 0xFFFFFF, 0x1F3A7A, 0xFFC526, 0x1E8E4A]
    mats = [k.mat(f'Bunt{i}', c, 0.7) for i, c in enumerate(cols)]
    cord = k.mat('Cord', 0xEDE6D6, 0.8)
    L, sag, n = 8.0, 0.9, 10
    pts = [(-L / 2 + L * i / 24, 0, -math.sin(math.pi * i / 24) * sag) for i in range(25)]
    parts = []
    for a, b in zip(pts, pts[1:]):
        parts.append(k.tube('cord', a, b, 0.015, cord, 4))
    for i in range(n):
        t = (i + 0.5) / n
        x = -L / 2 + L * t
        z = -math.sin(math.pi * t) * sag
        bm = bmesh.new()
        v = [bm.verts.new(p) for p in ((x - 0.3, 0, z), (x + 0.3, 0, z), (x, 0, z - 0.55))]
        bm.faces.new(v)
        o = k.from_bmesh('flag', bm, mats[i % len(mats)])
        sol = o.modifiers.new('Solid', 'SOLIDIFY'); sol.thickness = 0.01
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier='Solid')
        parts.append(o)
    out.append(k.join('SLG_Bunting', parts))


def city(out):
    rnd = random.Random(21)
    shells = [k.mat('TowerA', 0x3A4458, 0.6), k.mat('TowerB', 0x4B5670, 0.6), k.mat('TowerC', 0x2E3646, 0.6), k.mat('TowerD', 0x5E6A82, 0.6)]
    trim = k.mat('TowerTrim', 0x8C97AD, 0.5)
    lit = [k.mat('WinWarm', 0xFFD27A, 0.4), k.mat('WinCool', 0xBFE3FF, 0.4), k.mat('WinGold', 0xFFB347, 0.4)]
    red = k.mat('Beacon', 0xFF3B30, 0.4)
    for n in ('A', 'B'):
        body, lights = [], []
        x = -45.0
        while x < 45:
            w = rnd.uniform(9, 16)
            d = rnd.uniform(9, 14)
            h = rnd.uniform(22, 70)
            cx, cy = x + w / 2, rnd.uniform(-8, 8)
            body.append(k.box('tower', (w, d, h), (cx, cy, h / 2), rnd.choice(shells)))
            body.append(k.box('cap', (w * 0.7, d * 0.7, 2.2), (cx, cy, h + 1.1), trim))
            if rnd.random() < 0.4:
                body.append(k.tube('mast', (cx, cy, h + 2.2), (cx, cy, h + 9), 0.25, trim, 6))
                body.append(k.ball('beacon', 0.5, (cx, cy, h + 9.2), red, 8, 5))
            # rows of windows on the face towards the ground (+Y)
            rows = int((h - 4) / 3.2)
            cols = max(2, int(w / 2.4))
            for r in range(rows):
                for c in range(cols):
                    if rnd.random() < 0.45:
                        continue
                    wx = cx - w / 2 + (c + 0.5) * w / cols
                    lights.append(k.box('win', (w / cols * 0.55, 0.12, 1.4), (wx, cy + d / 2 + 0.06, 3 + r * 3.2), rnd.choice(lit)))
            x += w + rnd.uniform(1, 5)
        out.append(k.join(f'SLG_City_{n}', body))
        out.append(k.join(f'SLG_CityLights_{n}', lights))


def bowl(out):
    R, H = 96.0, 20.0
    wall = k.mat('BowlWall', 0x3A3F4A, 0.7)
    seat_cols = [k.mat('BowlSeatR', 0xC8102E, 0.6), k.mat('BowlSeatN', 0x1F3A7A, 0.6)]
    fans = [k.mat(f'BowlFan{i}', c, 0.7) for i, c in enumerate([0xE4002B, 0xFFC526, 0xFFFFFF, 0x1E8E4A, 0xFF7DB8, 0x2F86C8, 0xFF8A1A])]
    roofm = k.mat('BowlRoof', 0xE8ECF2, 0.5)
    parts = []
    n = 72
    rnd = random.Random(4)
    for i in range(n):
        a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
        am = (a0 + a1) / 2
        seg = 2 * R * math.sin(math.pi / n) + 0.05
        # stepped upper tier facing inwards: rows rise as they go outwards
        for r in range(5):
            rr = R - 8 + r * 1.7
            z = 8 + r * 1.6
            o = k.box('tier', (seg * rr / R, 1.7, 0.4), (0, 0, 0), seat_cols[(r + i) % 2])
            o.location = (math.cos(am) * rr, math.sin(am) * rr, z)
            o.rotation_euler = (0, 0, am + math.pi / 2)
            k._apply(o)
            parts.append(o)
            if rnd.random() < 0.8:
                f = k.box('fans', (seg * rr / R * 0.92, 0.5, 0.6), (0, 0, 0), rnd.choice(fans))
                f.location = (math.cos(am) * (rr - 0.3), math.sin(am) * (rr - 0.3), z + 0.5)
                f.rotation_euler = (0, 0, am + math.pi / 2)
                k._apply(f)
                parts.append(f)
        o = k.box('wall', (seg * (R + 1) / R, 1.0, H), (0, 0, 0), wall)
        o.location = (math.cos(am) * (R + 1), math.sin(am) * (R + 1), H / 2)
        o.rotation_euler = (0, 0, am + math.pi / 2)
        k._apply(o); parts.append(o)
        o = k.box('under', (seg * (R - 8) / R, 1.0, 8), (0, 0, 0), wall)
        o.location = (math.cos(am) * (R - 8.5), math.sin(am) * (R - 8.5), 4)
        o.rotation_euler = (0, 0, am + math.pi / 2)
        k._apply(o); parts.append(o)
        o = k.box('roof', (seg * (R - 4) / R, 11, 0.5), (0, 0, 0), roofm)
        o.location = (math.cos(am) * (R - 4), math.sin(am) * (R - 4), H + 0.2)
        o.rotation_euler = (math.radians(-6), 0, am + math.pi / 2)
        k._apply(o); parts.append(o)
    out.append(k.join('SLG_Bowl', parts))


def seaside(out):
    chalk = k.mat('Chalk', 0xEDE8DC, 0.9)
    chalk2 = k.mat('ChalkShade', 0xD3CDBE, 0.9)
    turf = k.mat('CliffTurf', 0x7DAA52, 0.85)
    rock = k.mat('Rock', 0x6E6A66, 0.9)
    rock2 = k.mat('RockDark', 0x55524F, 0.9)
    weed = k.mat('Weed', 0x3F5A2A, 0.9)
    rnd = random.Random(9)
    # headland: a heightfield ridge with a steep chalk face towards +Y and a turf top, coloured by slope
    W, D, H = 110.0, 46.0, 26.0
    nx, ny = 44, 18
    bumps = [(rnd.uniform(-0.4, 0.4) * W, rnd.uniform(0.6, 1.0)) for _ in range(4)]

    def ht(x, y):
        top = H * (0.75 + 0.25 * sum(bk * math.exp(-((x - bx) / 22) ** 2) for bx, bk in bumps) / 2)
        side = min(1.0, (W / 2 - abs(x)) / 18)
        front = (D / 2 - 4 - y) / 5.0                       # sheer face near the front edge
        back = (y + D / 2) / 14.0                             # gentle slope at the back
        k_ = max(0.0, min(1.0, front, back, side))
        k_ = k_ * k_ * (3 - 2 * k_)
        return top * k_ + (math.sin(x * 0.7) * 0.6 + math.cos(y * 1.3 + x * 0.2) * 0.5) * k_ * (1 - k_) * 6 - 1.0

    verts, faces = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x = -W / 2 + W * i / nx
            y = -D / 2 + D * j / ny
            verts.append((x, y, ht(x, y)))
    for j in range(ny):
        for i in range(nx):
            q = j * (nx + 1) + i
            faces.append((q, q + 1, q + nx + 2, q + nx + 1))
    o = mesh_from('cliff', verts, faces, [], [0] * len(faces))
    k.set_material_by_normal(o, [chalk2, chalk, turf], cuts=(0.25, 0.72))
    parts = [o]
    # a few fallen chalk boulders at the foot
    for i in range(6):
        r = rnd.uniform(1.5, 3.5)
        x = rnd.uniform(-0.4, 0.4) * W
        b_ = k.ico('boulder', (r * 1.3, r, r * 0.8), (x, D / 2 - 3 + rnd.uniform(-1, 2), r * 0.3), chalk2, 1, smooth=False)
        k.lumpy(b_, r * 0.2, seed=i + 60)
        parts.append(b_)
    out.append(k.join('SLG_Cliff', parts))
    parts = []
    for i in range(6):
        r = rnd.uniform(1.5, 4.0)
        o = k.ico('rock', (r * 1.3, r, r * 0.8), (rnd.uniform(-9, 9), rnd.uniform(-5, 5), r * 0.3), rock if i % 2 else rock2, 1, smooth=False)
        k.lumpy(o, r * 0.2, seed=i + 40)
        parts.append(o)
        parts.append(k.ico('weed', (r * 1.0, r * 0.8, 0.3), (o.location.x, o.location.y, 0.1), weed, 1, smooth=False))
    out.append(k.join('SLG_Rocks', parts))
    hull = k.mat('BoatHull', 0xF7F3E8, 0.5)
    stripe = k.mat('BoatStripe', 0x1F3A7A, 0.5)
    sail = k.mat('Sail', 0xFFFFFF, 0.6)
    sail2 = k.mat('Sail2', 0xE4002B, 0.6)
    b = [k.ball('hull', (1.1, 3.2, 0.7), (0, 0, 0.3), hull, 14, 8)]
    for v in b[0].data.vertices:
        v.co.z = min(v.co.z, 0.55)
    b.append(k.torus('rub', 1.08, 0.06, (0, 0, 0.5), stripe, 'Z', 20, 4, scale=(1, 2.9, 1)))
    b.append(k.tube('mast', (0, 0.4, 0.5), (0, 0.4, 6.0), 0.06, stripe, 6))
    bm = bmesh.new()
    v = [bm.verts.new(p) for p in ((0, 0.5, 0.9), (0, 0.5, 5.8), (0, -2.4, 0.9))]
    bm.faces.new(v)
    o = k.from_bmesh('main', bm, sail); sol = o.modifiers.new('S', 'SOLIDIFY'); sol.thickness = 0.03
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='S'); b.append(o)
    bm = bmesh.new()
    v = [bm.verts.new(p) for p in ((0, 0.6, 5.4), (0, 0.6, 1.0), (0, 2.8, 0.9))]
    bm.faces.new(v)
    o = k.from_bmesh('jib', bm, sail2); sol = o.modifiers.new('S', 'SOLIDIFY'); sol.thickness = 0.03
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='S'); b.append(o)
    out.append(k.join('SLG_Sailboat', b))


def build():
    reset_scene()
    out = []
    boards(out)
    rope(out)
    hill(out, 'SLG_Hill_A', 1, 170, 70, 26)
    hill(out, 'SLG_Hill_B', 2, 140, 60, 20)
    hill(out, 'SLG_Hill_C', 5, 200, 80, 32)
    clouds(out)
    fan_flags(out)
    bunting(out)
    city(out)
    bowl(out)
    seaside(out)
    return out


if __name__ == '__main__':
    objs = build()
    for o in objs:
        print(o.name, k.tris(o))
    save_and_export('slg_props', objs)
    if '--render' in sys.argv:
        r = os.path.join(ROOT, 'art', 'renders')
        byname = {o.name: o for o in objs}
        for n in ('SLG_Board_1', 'SLG_Hill_A', 'SLG_Cloud_A', 'SLG_Bunting', 'SLG_City_A', 'SLG_Cliff', 'SLG_Sailboat', 'SLG_Rocks'):
            for o in objs:
                o.hide_render = o.name != n
            k.render(os.path.join(r, n.lower() + '.png'), [byname[n]], view=(-30, 14), size=(600, 420), samples=10)
