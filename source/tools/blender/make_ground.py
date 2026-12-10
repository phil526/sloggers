"""SLOGGERS (working title): the village green kit.

Run:  ../bvenv/bin/python tools/blender/make_ground.py [--render]
Writes assets/models/slg_ground.glb with these objects (each origin on the ground at its centre, front +Y):
  SLG_Pavilion        white weatherboard pavilion, red roof, clock gable, balcony
  SLG_Pavilion_Glass  its window panes (the game cracks them when a six lands)
  SLG_Scoreboard      the board on legs; the numbers are drawn by the game on its black panel
  SLG_Sightscreen     white screen on wheels
  SLG_Stump, SLG_Bail one stump and one bail (the game sets three stumps and two bails)
  SLG_Blimp           a cartoon airship with a banner (the game flies it round the ground)
  SLG_Marquee         a striped tea tent
  SLG_Roller          the old pitch roller parked by the pavilion
  SLG_Flag            a flagpole with a pennant
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from ldn_common import reset_scene, save_and_export, ROOT  # noqa: E402
import ldn_kit as k  # noqa: E402
from ldn_common import cone as _cone  # noqa: E402
k.cone = lambda name, r1, r2, h, z, m, verts=24: _cone(name, r1, r2, h, z, m, verts)


def build():
    reset_scene()
    white = k.mat('PavWhite', 0xF7F3E8, 0.7)
    board = k.mat('PavBoard', 0xE9E3D2, 0.75)
    roof = k.mat('Roof', 0xC0452E, 0.6)
    roof2 = k.mat('RoofRidge', 0x8E2E20, 0.6)
    green = k.mat('PavGreen', 0x1E6E3A, 0.55)
    glass = k.mat('Glass', 0x7FB8E0, 0.12, metallic=0.2)
    dark = k.mat('Dark', 0x17181C, 0.5)
    gold = k.mat('Gold', 0xFFC526, 0.3, metallic=0.4)
    wood = k.mat('Wood', 0x8A5A32, 0.7)
    red = k.mat('Red', 0xE4002B, 0.5)
    out = []

    # ---------------- pavilion: 18 x 7 m, two storeys, front (+Y) faces the pitch
    W, D, H = 18.0, 7.0, 6.4
    pav = [k.box('base', (W, D, 0.5), (0, 0, 0.25), k.mat('Brick', 0x9C4A36, 0.8), 0.05)]
    pav.append(k.box('walls', (W - 0.2, D - 0.2, H - 0.5), (0, 0, 0.5 + (H - 0.5) / 2), white, 0.04))
    # weatherboard lines on the front
    for z in [0.9 + i * 0.35 for i in range(16)]:
        pav.append(k.box('board', (W - 0.16, 0.04, 0.05), (0, D / 2 - 0.08, z), board))
    # roof: a long ridge with a gable over the middle
    rh = 2.6
    pav.append(k.profile('roof', [(-D / 2 - 0.5, H), (0, H + rh), (D / 2 + 0.5, H)], W + 0.8, roof) if hasattr(k, 'profile') and False else None)
    import bmesh
    bm = bmesh.new()
    pts = [(-W / 2 - 0.4, -D / 2 - 0.5, H), (W / 2 + 0.4, -D / 2 - 0.5, H), (W / 2 + 0.4, D / 2 + 0.5, H), (-W / 2 - 0.4, D / 2 + 0.5, H),
           (-W / 2 + 1.6, 0, H + rh), (W / 2 - 1.6, 0, H + rh)]
    v = [bm.verts.new(p) for p in pts]
    for f in ((v[0], v[1], v[5], v[4]), (v[2], v[3], v[4], v[5]), (v[1], v[2], v[5]), (v[3], v[0], v[4]), (v[3], v[2], v[1], v[0])):
        bm.faces.new(f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    pav.append(k.from_bmesh('roof', bm, roof))
    pav.append(k.tube('ridge', (-W / 2 + 1.6, 0, H + rh + 0.05), (W / 2 - 1.6, 0, H + rh + 0.05), 0.14, roof2, 8))
    # central gable with a clock and a little white cupola
    bm = bmesh.new()
    gw, gh = 5.0, 3.2
    gp = [(-gw / 2, D / 2 + 0.6, H - 0.2), (gw / 2, D / 2 + 0.6, H - 0.2), (0, D / 2 + 0.6, H + gh), (-gw / 2, -0.5, H - 0.2), (gw / 2, -0.5, H - 0.2), (0, -0.5, H + gh)]
    v = [bm.verts.new(p) for p in gp]
    for f in ((v[0], v[1], v[2]), (v[3], v[5], v[4]), (v[0], v[3], v[4], v[1]), (v[1], v[4], v[5], v[2]), (v[0], v[2], v[5], v[3])):
        bm.faces.new(f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    pav.append(k.from_bmesh('gable', bm, white))
    for sx in (-1, 1):
        a = (sx * (gw / 2 + 0.3), D / 2 + 0.75, H - 0.35); b = (0, D / 2 + 0.75, H + gh + 0.3)
        pav.append(k.tube('gable_roof', a, b, 0.22, roof, 6))
    pav.append(k.cyl('clock', 0.75, 0.12, (0, D / 2 + 0.66, H + 1.1), white, 'Y', verts=28))
    pav.append(k.torus('clock_rim', 0.75, 0.08, (0, D / 2 + 0.72, H + 1.1), green, 'Y', 28, 6))
    pav.append(k.box('hand_h', (0.07, 0.04, 0.45), (0.0, D / 2 + 0.76, H + 1.28), dark))
    pav.append(k.box('hand_m', (0.55, 0.04, 0.05), (0.25, D / 2 + 0.78, H + 1.1), dark))
    pav.append(k.box('cupola', (1.2, 1.2, 1.2), (0, 0, H + rh + 0.6), white, 0.05))
    pav.append(k.cone('cupola_roof', 1.0, 0.02, 1.0, H + rh + 1.2, green, 4) if False else k.cyl('cupola_roof', 0.95, 1.0, (0, 0, H + rh + 1.7), green, r2=0.02, verts=4))
    pav[-1].rotation_euler = (0, 0, math.pi / 4); k._apply(pav[-1])
    pav.append(k.tube('vane', (0, 0, H + rh + 2.2), (0, 0, H + rh + 3.0), 0.03, dark, 5))
    pav.append(k.box('vane_arrow', (0.8, 0.04, 0.12), (0, 0, H + rh + 2.8), gold))
    # balcony along the first floor with green railings, and steps down the middle
    by = D / 2 + 1.0
    pav.append(k.box('balcony', (W - 1.0, 2.0, 0.2), (0, by, 3.2), board, 0.04))
    for x in [-W / 2 + 0.8 + i * ((W - 1.6) / 6) for i in range(7)]:
        pav.append(k.box('post', (0.2, 0.2, 3.1), (x, by + 0.8, 1.6), green, 0.03))
        pav.append(k.box('upper_post', (0.14, 0.14, 2.4), (x, by + 0.8, 4.5), green, 0.02))
    pav.append(k.box('rail', (W - 1.0, 0.08, 0.08), (0, by + 0.9, 4.1), green))
    for x in [-W / 2 + 0.7 + i * 0.32 for i in range(int((W - 1.4) / 0.32) + 1)]:
        pav.append(k.box('baluster', (0.05, 0.05, 0.8), (x, by + 0.9, 3.7), green))
    pav.append(k.box('veranda_roof', (W - 0.6, 2.4, 0.15), (0, by, 5.75), green, 0.03))
    for i in range(5):
        pav.append(k.box('step', (4.0, 0.45, 0.5 - i * 0.1), (0, D / 2 + 0.2 + i * 0.45, (0.5 - i * 0.1) / 2), white))
    # doors under the balcony
    for x in (-1.0, 1.0):
        pav.append(k.box('door', (1.4, 0.1, 2.4), (x * 0.78, D / 2 - 0.02, 1.7), green, 0.03))
    # benches along the front
    for x in (-6.0, 6.0):
        pav.append(k.box('bench_seat', (4.0, 0.5, 0.1), (x, D / 2 + 1.4, 0.95), wood, 0.02))
        pav.append(k.box('bench_back', (4.0, 0.08, 0.5), (x, D / 2 + 1.18, 1.3), wood, 0.02))
        for dx in (-1.8, 1.8):
            pav.append(k.box('bench_leg', (0.1, 0.4, 0.5), (x + dx, D / 2 + 1.4, 0.7), dark))
    # name board over the doors
    pav.append(k.box('nameboard', (6.0, 0.12, 0.7), (0, by + 1.0, 5.25), green, 0.03))
    pav.append(k.label('name', 'DUNMORE C.C.', 0.46, '+Y', (0, 5.25), by + 1.08, gold, 0.02))
    out.append(k.join('SLG_Pavilion', pav))
    # window panes: ground floor either side, upper floor all along
    panes = []
    for x in (-7.2, -5.2, -3.2, 3.2, 5.2, 7.2):
        panes.append(k.box('pane', (1.5, 0.08, 1.4), (x, D / 2 - 0.02, 1.8), glass))
    for x in [-7.2 + i * 1.8 for i in range(9)]:
        panes.append(k.box('pane', (1.3, 0.08, 1.5), (x, D / 2 - 0.02, 4.6), glass))
    frames = []
    for p in panes:
        loc = p.location if False else None
    out.append(k.join('SLG_Pavilion_Glass', panes))

    # ---------------- scoreboard: 9 m wide panel on four legs, green frame, black face for the game's numbers
    sb = [k.box('frame', (9.0, 0.6, 4.6), (0, 0, 5.3), green, 0.08)]
    sb.append(k.box('face', (8.4, 0.1, 3.4), (0, 0.3, 5.0), k.mat('Slate', 0x1B2026, 0.8)))
    sb.append(k.box('head', (9.6, 0.8, 0.8), (0, 0, 7.9), white, 0.06))
    sb.append(k.label('title', 'SCOREBOARD', 0.5, '+Y', (0, 7.9), 0.42, green, 0.02))
    for x in (-3.8, -1.3, 1.3, 3.8):
        sb.append(k.box('leg', (0.3, 0.3, 3.2), (x, 0, 1.6), white, 0.03))
    sb.append(k.cyl('clock', 0.5, 0.1, (0, 0.42, 9.0), white, 'Y', verts=24) if False else k.box('roof', (10.0, 1.4, 0.25), (0, 0, 8.45), roof, 0.05))
    out.append(k.join('SLG_Scoreboard', sb))

    # ---------------- sight screen: 9 x 4.5 m white boards on a wheeled frame
    ss = [k.box('screen', (9.0, 0.25, 4.4), (0, 0, 3.0), white, 0.05)]
    for x in [-4.5 + i * 1.5 for i in range(1, 6)]:
        ss.append(k.box('seam', (0.04, 0.3, 4.4), (x, 0, 3.0), board))
    for x in (-4.2, 4.2):
        ss.append(k.box('strut', (0.18, 2.0, 0.18), (x, -0.9, 0.9), white, 0.02, rot=(0.85, 0, 0)))
        for y in (-1.7, 0.0):
            ss.append(k.cyl('wheel', 0.35, 0.18, (x, y, 0.35), dark, 'X', verts=14))
    ss.append(k.box('base', (9.0, 0.3, 0.3), (0, 0, 0.8), white, 0.03))
    out.append(k.join('SLG_Sightscreen', ss))

    # ---------------- stump and bail (the real sizes: 71 cm tall; the game spaces three)
    st = [k.cyl('stump', 0.019, 0.64, (0, 0, 0.36), k.mat('Ash', 0xF2E6C8, 0.55), verts=10)]
    st.append(k.cone('spike', 0.0, 0.019, 0.08, 0.0, k.mat('Ash', 0xF2E6C8, 0.55), 8))
    st.append(k.cyl('groove', 0.02, 0.02, (0, 0, 0.69), k.mat('AshDark', 0xC9B58E, 0.6), verts=10))
    st.append(k.cyl('band', 0.0195, 0.06, (0, 0, 0.5), red, verts=10))
    out.append(k.join('SLG_Stump', st))
    bl = [k.cyl('bail', 0.008, 0.07, (0, 0, 0), k.mat('Ash', 0xF2E6C8, 0.55), 'X', verts=8)]
    for sx in (-1, 1):
        bl.append(k.cyl('bail_end', 0.012, 0.025, (sx * 0.045, 0, 0), k.mat('Ash', 0xF2E6C8, 0.55), 'X', verts=8))
    out.append(k.join('SLG_Bail', bl))

    # ---------------- blimp: 14 m, cream with a red band, fins and a gondola, banner on each side
    bp = [k.ball('envelope', (2.6, 7.0, 2.6), (0, 0, 0), k.mat('Envelope', 0xFFF3D6, 0.45), 24, 14)]
    bp.append(k.torus('band', 2.62, 0.25, (0, 1.2, 0), red, 'Y', 24, 6))
    for ang in (0, 90, 180, 270):
        a = math.radians(ang)
        f = k.box('fin', (0.18, 2.4, 1.8), (math.cos(a) * 1.7, -5.6, math.sin(a) * 1.7), red, 0.05)
        f.rotation_euler = (0, -a, 0); k._apply(f)
        bp.append(f)
    bp.append(k.pill('gondola', (1.2, 3.0, 0.9), (0, 0.6, -2.85), white, 1))
    for y in (-0.4, 0.4, 1.2):
        for sx in (-1, 1):
            bp.append(k.box('gwin', (0.05, 0.5, 0.35), (sx * 0.6, y, -2.8), k.mat('Glass', 0x7FB8E0, 0.12, metallic=0.2)))
    bp.append(k.cyl('prop', 0.3, 0.3, (0, -1.1, -2.85), dark, 'Y', verts=10))
    for sx in (-1, 1):
        bp.append(k.box('banner', (0.06, 6.0, 1.3), (sx * 2.56, -0.8, 0.2), k.mat('Banner', 0x1F3A7A, 0.6)))
        bp.append(k.label('word', 'SIXES!', 1.0, '+X' if sx > 0 else '-X', (-0.8 if sx > 0 else 0.8, 0.2), 2.62, gold, 0.03))
    out.append(k.join('SLG_Blimp', bp))

    # ---------------- marquee: 8 x 5 m tea tent, red and white stripes, three peaks
    mq = []
    stripes = [k.mat('Stripe' + str(i), 0xE4002B if i % 2 == 0 else 0xFFFFFF, 0.65) for i in range(2)]
    for i in range(16):
        x = -4 + 0.25 + i * 0.5
        mq.append(k.box('wall', (0.5, 5.0, 2.2), (x, 0, 1.1), stripes[i % 2]))
    for px in (-2.7, 0.0, 2.7):
        mq.append(k.cyl('peak', 1.9, 1.8, (px, 0, 3.1), stripes[0], r2=0.05, verts=8))
        mq[-1].scale = (1, 1.4, 1); k._apply(mq[-1])
        mq.append(k.cone('peak_w', 1.4, 0.05, 1.4, 2.2, stripes[1], 8))
        mq[-1].location.x = px; mq[-1].scale = (1, 1.4, 1); k._apply(mq[-1])
        mq.append(k.tube('pole', (px, 0, 3.9), (px, 0, 4.5), 0.04, dark, 5))
        mq.append(k.box('pennant', (0.5, 0.02, 0.3), (px + 0.27, 0, 4.35), gold))
    mq.append(k.box('door', (1.6, 0.1, 1.8), (0, 2.52, 0.9), k.mat('Shade', 0x2A1E1A, 0.9)))
    mq.append(k.box('sign', (2.4, 0.08, 0.5), (0, 2.6, 2.5), white, 0.02))
    mq.append(k.label('tea', 'TEAS', 0.36, '+Y', (0, 2.5), 2.66, red, 0.02))
    out.append(k.join('SLG_Marquee', mq))

    # ---------------- heavy roller
    rl = [k.cyl('drum', 0.55, 1.6, (0, 0, 0.55), green, 'X', verts=20)]
    for sx in (-1, 1):
        rl.append(k.cyl('cap', 0.58, 0.06, (sx * 0.82, 0, 0.55), dark, 'X', verts=20))
    rl.append(k.tube('handle', (0, 0.3, 0.6), (0, 1.8, 1.2), 0.05, dark, 6))
    rl.append(k.tube('grip', (-0.4, 1.8, 1.2), (0.4, 1.8, 1.2), 0.05, dark, 6))
    out.append(k.join('SLG_Roller', rl))

    # ---------------- flag
    fl = [k.tube('pole', (0, 0, 0), (0, 0, 9.0), 0.08, white, 8), k.ball('knob', 0.14, (0, 0, 9.05), gold, 8, 5)]
    bm = bmesh.new()
    v = [bm.verts.new(p) for p in ((0.05, 0, 8.8), (3.2, 0, 8.1), (0.05, 0, 7.3))]
    bm.faces.new(v)
    fl.append(k.from_bmesh('pennant', bm, red))
    fl[-1].modifiers.new('Solid', 'SOLIDIFY').thickness = 0.04
    k._apply(fl[-1])
    import bpy
    bpy.context.view_layer.objects.active = fl[-1]
    bpy.ops.object.modifier_apply(modifier='Solid')
    out.append(k.join('SLG_Flag', fl))
    return out


if __name__ == '__main__':
    objs = build()
    for o in objs:
        print(o.name, k.tris(o))
    save_and_export('slg_ground', objs)
    if '--render' in sys.argv:
        r = os.path.join(ROOT, 'art', 'renders')
        byname = {o.name: o for o in objs}
        k.render(os.path.join(r, 'pavilion.png'), [byname['SLG_Pavilion'], byname['SLG_Pavilion_Glass']], view=(-25, 12), size=(900, 520), samples=12)
        k.render(os.path.join(r, 'blimp.png'), [byname['SLG_Blimp']], view=(-70, 10), size=(700, 400), samples=12)
        k.render(os.path.join(r, 'scoreboard.png'), [byname['SLG_Scoreboard']], view=(-15, 8), size=(600, 500), samples=12)
        k.render(os.path.join(r, 'marquee.png'), [byname['SLG_Marquee']], view=(-25, 12), size=(600, 500), samples=12)
