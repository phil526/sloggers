"""SLOGGERS (working title): everything round the ground beyond the rope (0.3.0, the ground-visuals update).

Run:  ../bvenv/bin/python tools/blender/make_village.py [--render]
then pack:  bash scripts/pack-models.sh assets/models assets/models
Writes assets/models/slg_village.glb. Every object stands on the ground at its centre, front +Y (like slg_ground):
  village skyline   SLG_Church, SLG_Pub, SLG_Cottage, SLG_Sheep, SLG_Boat
  life by the rope  SLG_Deckchair, SLG_Picnic, SLG_IceVan, SLG_Dog
  seaside ground    SLG_Pier, SLG_BeachHuts, SLG_Lighthouse
  garden party      SLG_Gazebo, SLG_RoseBush, SLG_Hedge
  stadium           SLG_Stand, SLG_Floodlight
  sky               SLG_Gull
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from ldn_common import reset_scene, save_and_export, ROOT  # noqa: E402
import ldn_kit as k  # noqa: E402
from ldn_common import cone as _cone  # noqa: E402


def cone(name, r1, r2, h, at, m, verts=16):
    o = _cone(name, r1, r2, h, at[2], m, verts)
    o.location.x, o.location.y = at[0], at[1]
    k._apply(o)
    bpy_apply_loc(o)
    return o


def bpy_apply_loc(o):
    import bpy
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def prism_roof(name, w, d, h, z, m, over=0.4):
    """A pitched roof along X: width w (x), depth d (y), ridge h above z."""
    import bmesh
    bm = bmesh.new()
    x0, x1, y0, y1 = -w / 2 - over, w / 2 + over, -d / 2 - over, d / 2 + over
    v = [bm.verts.new(p) for p in ((x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z), (x0, 0, z + h), (x1, 0, z + h))]
    for f in ((v[0], v[1], v[5], v[4]), (v[2], v[3], v[4], v[5]), (v[1], v[2], v[5]), (v[3], v[0], v[4]), (v[3], v[2], v[1], v[0])):
        bm.faces.new(f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return k.from_bmesh(name, bm, m)


def build():
    reset_scene()
    out = []
    stone = k.mat('Stone', 0xB9B2A2, 0.85)
    stone2 = k.mat('Stone2', 0x9C9483, 0.85)
    slate = k.mat('Slate', 0x4E5664, 0.7)
    dark = k.mat('Dark', 0x22252B, 0.6)
    gold = k.mat('Gold', 0xFFC526, 0.3, metallic=0.4)
    white = k.mat('White', 0xF7F3E8, 0.6)
    cream = k.mat('Cream', 0xF2E6C8, 0.7)
    red = k.mat('Red', 0xE4002B, 0.55)
    navy = k.mat('Navy', 0x1F3A7A, 0.55)
    wood = k.mat('Wood', 0x8A5A32, 0.7)
    wood2 = k.mat('Wood2', 0x5E3B20, 0.7)
    thatch = k.mat('Thatch', 0xC9A15A, 0.9)
    tile = k.mat('Tile', 0xB5482F, 0.7)
    glass = k.mat('Glass', 0x7FB8E0, 0.15, metallic=0.2)
    leaf = k.mat('Leaf', 0x3E8E35, 0.8)
    leaf2 = k.mat('Leaf2', 0x2F7A2C, 0.8)
    pink = k.mat('Pink', 0xFF7DB8, 0.55)
    mint = k.mat('Mint', 0x7FE0C0, 0.55)
    yellow = k.mat('Yellow', 0xFFD84A, 0.55)
    sky = k.mat('SkyBlue', 0x5AB4F0, 0.55)
    black = k.mat('Black', 0x18181C, 0.6)
    wool = k.mat('Wool', 0xF4F1E8, 0.95)
    brown = k.mat('Brown', 0x9A6438, 0.8)
    lamp = k.mat('Lamp', 0xFFF6D8, 0.2, emission=2.0)
    grey = k.mat('Grey', 0x8A8F98, 0.6, metallic=0.3)

    # ---------------- church: nave 12 x 6 m, a square tower and a spire (about 26 m to the cross)
    ch = [k.box('nave', (12, 6, 6), (1.5, 0, 3), stone, 0.05)]
    ch.append(prism_roof('roof', 12, 6, 3.2, 6, slate, 0.3))
    ch[-1].location.x = 1.5; bpy_apply_loc(ch[-1])
    ch.append(k.box('tower', (4, 4, 13), (-6.5, 0, 6.5), stone2, 0.05))
    ch.append(cone('spire', 2.6, 0.05, 11, (-6.5, 0, 13), slate, 8))
    ch.append(k.tube('cross_v', (-6.5, 0, 24), (-6.5, 0, 25.6), 0.08, gold, 6))
    ch.append(k.tube('cross_h', (-6.5, -0.5, 25.1), (-6.5, 0.5, 25.1), 0.08, gold, 6))
    ch.append(k.cyl('clock', 1.0, 0.12, (-6.5, 2.04, 10.2), white, 'Y', verts=24))
    ch.append(k.cyl('clockrim', 1.1, 0.08, (-6.5, 2.0, 10.2), gold, 'Y', verts=24))
    ch.append(k.box('hand1', (0.08, 0.05, 0.75), (-6.5, 2.12, 10.45), black))
    ch.append(k.box('hand2', (0.55, 0.05, 0.08), (-6.28, 2.12, 10.2), black))
    for x in (-1.5, 1.5, 4.5):
        ch.append(k.box('win', (1.0, 0.1, 2.4), (x, 3.03, 3.4), glass))
        ch.append(k.cyl('winarch', 0.5, 0.1, (x, 3.03, 4.6), glass, 'Y', verts=12))
    ch.append(k.box('door', (1.4, 0.12, 2.6), (-6.5, 2.05, 1.3), wood2))
    out.append(k.join('SLG_Church', ch))

    # ---------------- pub: two storeys, thatched roof, hanging sign "THE CRICKETERS", benches outside
    pb = [k.box('walls', (10, 6, 5.2), (0, 0, 2.6), white, 0.04)]
    pb.append(prism_roof('thatch', 10, 6, 3.4, 5.2, thatch, 0.55))
    for x in (-3.5, 0, 3.5):
        pb.append(k.box('beam', (0.25, 0.08, 5.0), (x, 3.03, 2.5), wood2))
        pb.append(k.box('win', (1.3, 0.1, 1.1), (x + 1.6 if x < 3 else x - 1.6, 3.03, 3.7), glass))
    pb.append(k.box('door', (1.2, 0.12, 2.2), (-1.6, 3.04, 1.1), wood2))
    pb.append(k.box('chimney', (0.9, 0.9, 2.4), (3.6, 0, 8.0), tile))
    pb.append(k.tube('signpost', (5.6, 3.6, 0), (5.6, 3.6, 4.2), 0.1, wood2, 6))
    pb.append(k.tube('signarm', (5.6, 3.6, 4.0), (4.6, 3.6, 4.0), 0.06, wood2, 6))
    pb.append(k.box('sign', (1.6, 0.1, 1.1), (5.0, 3.6, 3.2), navy, 0.03))
    pb.append(k.label('signtxt', 'CRICKETERS', 0.18, '+Y', (5.0, 3.2), 3.66, gold, 0.01))
    for x in (-3, 2):
        pb.append(k.box('table', (2.0, 0.8, 0.08), (x, 5.2, 0.75), wood))
        for sy in (-0.8, 0.8):
            pb.append(k.box('bench', (2.0, 0.3, 0.06), (x, 5.2 + sy, 0.45), wood))
        for sx in (-0.8, 0.8):
            pb.append(k.box('leg', (0.08, 2.2, 0.08), (x + sx, 5.2, 0.38), wood2))
    out.append(k.join('SLG_Pub', pb))

    # ---------------- cottage
    co = [k.box('walls', (6, 5, 4), (0, 0, 2), cream, 0.04), prism_roof('roof', 6, 5, 2.6, 4, tile, 0.35),
          k.box('chimney', (0.7, 0.7, 1.8), (-2, 0, 6.0), stone2), k.box('door', (1.0, 0.12, 2.0), (0, 2.53, 1.0), navy)]
    for x in (-1.8, 1.8):
        co.append(k.box('win', (1.0, 0.1, 0.9), (x, 2.53, 2.5), glass))
        co.append(k.box('box', (1.1, 0.3, 0.25), (x, 2.65, 1.95), red))
    out.append(k.join('SLG_Cottage', co))

    # ---------------- sheep (1.3 m long)
    sh = [k.ico('body', (0.42, 0.62, 0.38), (0, 0, 0.72), wool, 2)]
    k.lumpy(sh[0], 0.06, 3)
    sh.append(k.ball('head', (0.17, 0.22, 0.19), (0, 0.66, 0.86), black, 10, 8))
    for sx in (-1, 1):
        sh.append(k.ball('ear', (0.12, 0.05, 0.04), (sx * 0.17, 0.62, 0.94), black, 8, 6))
        for sy in (-0.3, 0.3):
            sh.append(k.tube('leg', (sx * 0.2, sy, 0.5), (sx * 0.2, sy, 0.0), 0.05, black, 6))
    out.append(k.join('SLG_Sheep', sh))

    # ---------------- rowing boat (3 m) with a rower's oars
    bt = [k.ball('hull', (0.7, 1.55, 0.42), (0, 0, 0.2), wood, 16, 8)]
    bt.append(k.box('inside', (1.1, 2.6, 0.05), (0, 0, 0.5), wood2))
    bt.append(k.box('seat', (1.2, 0.3, 0.06), (0, 0, 0.55), wood2))
    for sx in (-1, 1):
        bt.append(k.tube('oar', (sx * 0.4, 0.0, 0.7), (sx * 1.9, -0.4, 0.05), 0.04, wood, 6))
        bt.append(k.box('blade', (0.35, 0.1, 0.2), (sx * 1.95, -0.42, 0.04), red))
    out.append(k.join('SLG_Boat', bt))

    # ---------------- deckchair (striped canvas)
    dc = []
    for sx in (-0.3, 0.3):
        dc.append(k.tube('back', (sx, -0.35, 0), (sx, 0.25, 0.95), 0.025, wood, 6))
        dc.append(k.tube('front', (sx, 0.35, 0), (sx, -0.25, 0.5), 0.025, wood, 6))
    for i, m in enumerate((red, white, red, white, red)):
        dc.append(k.box('canvas', (0.12, 0.05, 1.0), (-0.24 + i * 0.12, 0.0, 0.5), m, rot=(math.radians(-28), 0, 0)))
    out.append(k.join('SLG_Deckchair', dc))

    # ---------------- picnic: a checked blanket, a hamper, plates and a flask
    pc = []
    for i in range(5):
        for j in range(5):
            pc.append(k.box('sq', (0.4, 0.4, 0.02), (-0.8 + i * 0.4, -0.8 + j * 0.4, 0.01), red if (i + j) % 2 else white))
    pc.append(k.box('hamper', (0.5, 0.35, 0.3), (0.45, 0.4, 0.17), thatch, 0.03))
    pc.append(k.box('lid', (0.52, 0.37, 0.05), (0.45, 0.4, 0.34), wood))
    for x, y in ((-0.4, 0.3), (-0.2, -0.4)):
        pc.append(k.cyl('plate', 0.13, 0.02, (x, y, 0.03), white, verts=14))
    pc.append(k.cyl('flask', 0.06, 0.3, (0.0, 0.5, 0.17), navy, verts=10))
    pc.append(k.ball('sandwich', (0.09, 0.09, 0.04), (-0.4, 0.3, 0.06), yellow, 8, 5))
    out.append(k.join('SLG_Picnic', pc))

    # ---------------- ice-cream van (4.6 m), a giant cone on the roof
    iv = [k.box('body', (2.0, 4.6, 2.2), (0, 0, 1.45), white, 0.12)]
    iv.append(k.box('stripe', (2.04, 4.5, 0.35), (0, 0, 1.0), pink))
    iv.append(k.box('cab', (1.9, 1.2, 1.0), (0, 2.0, 2.2), mint, 0.1))
    iv.append(k.box('windscreen', (1.7, 0.1, 0.7), (0, 2.62, 2.25), glass))
    iv.append(k.box('hatch', (0.1, 1.8, 0.9), (1.02, -0.4, 1.9), glass))
    iv.append(k.box('counter', (0.35, 1.9, 0.08), (1.15, -0.4, 1.42), pink))
    iv.append(k.label('ices', 'ICES', 0.42, '+X', (-0.4, 2.85), 1.03, pink, 0.01))
    iv.append(cone('conebody', 0.05, 0.42, 1.0, (0, -0.6, 2.55), k.mat('Wafer', 0xE0A85A, 0.8), 12))
    iv.append(k.ball('scoop', 0.46, (0, -0.6, 3.75), pink, 14, 10))
    iv.append(k.ball('scoop2', 0.34, (0, -0.6, 4.2), mint, 12, 8))
    iv.append(k.ball('cherry', 0.12, (0, -0.6, 4.55), red, 8, 6))
    for sy in (-1.5, 1.6):
        for sx in (-1, 1):
            iv.append(k.wheel('wheel', 0.42, 0.3, (sx * 1.0, sy, 0.42), black, grey))
    out.append(k.join('SLG_IceVan', iv))

    # ---------------- dog (a little terrier, 0.8 m long)
    dg = [k.capsule('body', (0, -0.25, 0.42), (0, 0.22, 0.44), 0.17, brown)]
    dg.append(k.ball('head', (0.15, 0.17, 0.15), (0, 0.42, 0.62), brown, 10, 8))
    dg.append(k.ball('snout', (0.08, 0.1, 0.07), (0, 0.58, 0.58), cream, 8, 6))
    dg.append(k.ball('nose', 0.035, (0, 0.67, 0.6), black, 6, 4))
    for sx in (-1, 1):
        dg.append(k.ball('ear', (0.05, 0.03, 0.09), (sx * 0.1, 0.4, 0.76), wood2, 6, 4))
        for sy in (-0.22, 0.2):
            dg.append(k.tube('leg', (sx * 0.09, sy, 0.35), (sx * 0.09, sy, 0.0), 0.04, brown, 6))
    dg.append(k.tube('tail', (0, -0.38, 0.5), (0, -0.5, 0.72), 0.03, brown, 6))
    dg.append(k.torus('collar', 0.11, 0.025, (0, 0.33, 0.55), red, 'Y', 12, 4))
    out.append(k.join('SLG_Dog', dg))

    # ---------------- seaside: a pier (60 m) with a domed pavilion at the end, beach huts, a lighthouse
    pr = [k.box('deck', (6, 60, 0.4), (0, 0, 4.0), wood)]
    for y in range(-28, 30, 6):
        for sx in (-2.6, 2.6):
            pr.append(k.tube('leg', (sx, y, 4.0), (sx, y, -3.0), 0.22, wood2, 6))
    for sx in (-2.9, 2.9):
        pr.append(k.box('rail', (0.12, 60, 0.12), (sx, 0, 5.1), white))
        for y in range(-28, 30, 4):
            pr.append(k.box('post', (0.1, 0.1, 1.0), (sx, y, 4.6), white))
    pr.append(k.box('pav', (10, 8, 4), (0, 30, 6.2), white, 0.05))
    pr.append(k.ball('dome', (4.0, 3.4, 3.0), (0, 30, 8.2), k.mat('DomeGreen', 0x4FB39A, 0.5), 16, 8))
    pr.append(k.tube('spike', (0, 30, 11.0), (0, 30, 12.6), 0.1, gold, 6))
    for x in (-3, 0, 3):
        pr.append(k.box('win', (1.6, 0.1, 1.6), (x, 25.97, 6.4), glass))
    out.append(k.join('SLG_Pier', pr))

    bh = []
    cols = [red, sky, yellow, mint, pink, navy]
    for i in range(6):
        x = -9 + i * 3.6
        bh.append(k.box('hut', (2.8, 2.6, 2.6), (x, 0, 1.3), cols[i]))
        for j in range(3):
            bh.append(k.box('plank', (0.4, 0.06, 2.5), (x - 0.9 + j * 0.9, 1.32, 1.3), white))
        bh.append(prism_roof('roof', 2.8, 2.6, 1.0, 2.6, white, 0.15))
        bh[-1].location.x = x; bpy_apply_loc(bh[-1])
        bh.append(k.box('step', (1.2, 0.5, 0.2), (x, 1.6, 0.1), wood))
    out.append(k.join('SLG_BeachHuts', bh))

    lh = [k.cyl('base', 3.2, 1.2, (0, 0, 0.6), stone, verts=20)]
    for i in range(5):
        lh.append(k.cyl('band', 1.9 - i * 0.18, 3.0, (0, 0, 2.7 + i * 3.0), red if i % 2 == 0 else white, r2=1.9 - (i + 1) * 0.18, verts=20))
    lh.append(k.cyl('gallery', 1.6, 0.3, (0, 0, 17.4), dark, verts=20))
    lh.append(k.cyl('lamp', 0.9, 1.8, (0, 0, 18.5), lamp, verts=16))
    lh.append(cone('cap', 1.1, 0.1, 1.4, (0, 0, 19.4), red, 16))
    out.append(k.join('SLG_Lighthouse', lh))

    # ---------------- garden party: a white gazebo, rose bushes and a clipped hedge
    gz = [k.cyl('floor', 2.6, 0.25, (0, 0, 0.12), white, verts=8)]
    for i in range(8):
        a = i * math.pi / 4
        gz.append(k.tube('post', (math.cos(a) * 2.3, math.sin(a) * 2.3, 0.2), (math.cos(a) * 2.3, math.sin(a) * 2.3, 2.8), 0.08, white, 6))
    gz.append(cone('roof', 3.0, 0.15, 1.6, (0, 0, 2.8), white, 8))
    gz.append(k.ball('finial', 0.18, (0, 0, 4.5), gold, 8, 6))
    gz.append(k.cyl('table', 0.8, 0.06, (0, 0, 0.95), white, verts=16))
    gz.append(k.cyl('stand', 0.06, 0.8, (0, 0, 0.55), white, verts=8))
    gz.append(k.cyl('cake', 0.35, 0.35, (0, 0, 1.15), pink, verts=16))
    gz.append(k.cyl('cake2', 0.22, 0.25, (0, 0, 1.45), cream, verts=16))
    out.append(k.join('SLG_Gazebo', gz))

    rb = [k.ico('bush', (0.8, 0.7, 0.7), (0, 0, 0.6), leaf, 2)]
    k.lumpy(rb[0], 0.1, 5)
    for i in range(9):
        a = i * 2.4
        rb.append(k.ball('rose', 0.13, (math.cos(a) * 0.62, math.sin(a) * 0.55, 0.7 + (i % 3) * 0.18), red if i % 3 else pink, 8, 6))
    out.append(k.join('SLG_RoseBush', rb))

    hg = [k.box('hedge', (8, 1.2, 1.6), (0, 0, 0.8), leaf2, 0.25, 2)]
    out.append(k.join('SLG_Hedge', hg))

    # ---------------- stadium: a stand section (24 m) full of painted fans, and a floodlight tower
    st = [k.box('back', (24, 1.0, 11), (0, -6.5, 5.5), grey)]
    fan = [red, navy, yellow, white, pink, sky, k.mat('Orange', 0xFF8A1A, 0.6)]
    for row in range(6):
        z, y = 0.8 + row * 1.6, 5.5 - row * 2.0
        st.append(k.box('tier', (24, 2.0, 0.5), (0, y, z - 0.25), k.mat('Concrete', 0xC9CCD2, 0.8)))
        st.append(k.box('riser', (24, 0.3, z), (0, y - 1.0, z / 2), k.mat('Concrete', 0xC9CCD2, 0.8)))
        st.append(k.box('seats', (24, 0.7, 0.45), (0, y - 0.4, z + 0.2), navy if row % 2 else red))
        for i in range(22):
            if (i * 7 + row * 3) % 5 == 0:
                continue
            x = -11 + i * 1.05 + (row % 2) * 0.4
            m = fan[(i * 3 + row * 5) % len(fan)]
            st.append(k.box('fan', (0.5, 0.35, 0.55), (x, y - 0.35, z + 0.7), m))
            st.append(k.ball('fanhead', 0.17, (x, y - 0.35, z + 1.13), k.mat('Skin', 0xE0A87A, 0.7) if i % 3 else k.mat('Skin2', 0x8D5A3B, 0.7), 8, 6))
    st.append(k.box('roof', (25, 9, 0.35), (0, 0.5, 11.6), white))
    for x in (-11, 0, 11):
        st.append(k.tube('pillar', (x, -6, 0), (x, -6, 11.5), 0.3, grey, 8))
    out.append(k.join('SLG_Stand', st))

    fl = [k.tube('mast', (0, 0, 0), (0, 0, 30), 0.5, grey, 10, r2=0.3)]
    fl.append(k.box('frame', (6, 0.5, 4), (0, 0.3, 31.5), dark))
    for i in range(4):
        for j in range(3):
            fl.append(k.box('light', (1.2, 0.3, 1.0), (-2.1 + i * 1.4, 0.6, 30.3 + j * 1.25), lamp))
    out.append(k.join('SLG_Floodlight', fl))

    # ---------------- a seagull / village bird for the flocks (the game flaps it by tilting)
    gl = [k.ball('body', (0.09, 0.26, 0.09), (0, 0, 0), white, 10, 6), k.ball('head', 0.07, (0, 0.24, 0.05), white, 8, 6),
          k.cone if False else k.ball('beak', (0.02, 0.06, 0.02), (0, 0.33, 0.04), yellow, 6, 4)]
    for sx in (-1, 1):
        gl.append(k.box('wing', (0.42, 0.14, 0.02), (sx * 0.24, 0, 0.04), k.mat('Gull', 0xC9CED6, 0.6), rot=(0, sx * math.radians(14), 0)))
        gl.append(k.box('tip', (0.12, 0.12, 0.021), (sx * 0.46, 0, 0.1), black, rot=(0, sx * math.radians(14), 0)))
    out.append(k.join('SLG_Gull', gl))
    return out


if __name__ == '__main__':
    objs = build()
    for o in objs:
        print(o.name, k.tris(o))
    save_and_export('slg_village', objs)
    if '--render' in sys.argv:
        r = os.path.join(ROOT, 'art', 'renders')
        byname = {o.name: o for o in objs}
        for n in ('SLG_Church', 'SLG_Pub', 'SLG_IceVan', 'SLG_Pier', 'SLG_Stand', 'SLG_Gazebo', 'SLG_Dog', 'SLG_Lighthouse'):
            k.render(os.path.join(r, n.lower() + '.png'), [byname[n]], view=(-30, 14), size=(600, 420), samples=10)
