"""SLOGGERS (working title): the cast as smooth, skinned 3D characters, built in Blender from the ChatGPT
turnaround sheets in art/sheets/*_turnaround_gpt.jpg (no AI 3D credits).

Run:  ../bvenv/bin/python tools/blender/make_cast.py [name ...] [--render]
Writes assets/models/slg_cast_<name>.glb: ONE skinned mesh (flat colours baked into vertex colours, one material)
on a Mixamo-style skeleton (Hips, Spine, Spine1, Spine2, Neck, Head, Left/Right UpLeg, Leg, Foot, Arm, ForeArm,
Hand), standing in an A-pose, facing -Y in Blender (+Z in glTF), feet on the ground, in metres.
The game's Puppet (src/render/people.ts) finds the bones by name and copies the old toy figures' poses onto them.

Each part is weighted to the bones it may follow, by distance to each bone, so elbows, knees and the waist bend
smoothly. Left is +X here (the character faces -Y).
"""
import math
import os
import sys

import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
from ldn_common import reset_scene, ROOT  # noqa: E402
import ldn_kit as k  # noqa: E402

FWD = -1.0          # the face is towards -Y

# ---------------------------------------------------------------- the cast, from the ChatGPT sheets

WHITES = 0xF2EBDA
CREAM = 0xEDE4CF
CAST = {
    'ravi': dict(scale=1.0, skin=0x9C6644, hair=0x1A1310, top=WHITES, legs=CREAM, trim=0xD92B2B, boot_stripe=0xD92B2B,
                 sleeves='short', hair_style='quiff', headband=0xD92B2B, wristbands=0xD92B2B, moustache=True,
                 badge='flame', number='7', build=1.0),
    'tilly': dict(scale=0.84, head=1.1, skin=0xF2C4A2, hair=0xC8561E, top=WHITES, legs=CREAM, trim=0x7A3FA8, boot_stripe=0x7A3FA8,
                  sleeves='short', hair_style='ponytail', visor=0x8A4CC0, ribbon=0x8A4CC0, freckles=True,
                  badge='swirl', number='3', build=0.9),
    'nana': dict(scale=0.86, head=1.08, skin=0xD9A784, hair=0xEDEDF2, top=0xB89AD6, legs=CREAM, trim=0xB89AD6, boot_stripe=0xB89AD6,
                 sleeves='long', hair_style='bun', glasses=0x7A2638, pearls=True, cardigan=True,
                 number='80', build=1.12),
    'fielder': dict(scale=1.0, skin=0xD9A07A, hair=0x5A3620, top=WHITES, legs=CREAM, trim=0x1E7A44, boot_stripe=0x1E7A44,
                    sleeves='short', hair_style='short', cap=0x1E6E3A, number='12', build=1.0),
    'fielder_b': dict(scale=1.02, skin=0x7A4E34, hair=0x15100D, top=WHITES, legs=CREAM, trim=0x1E7A44, boot_stripe=0x1E7A44,
                      sleeves='short', hair_style='short', cap=0x1E6E3A, number='4', build=1.05),
    'fielder_c': dict(scale=0.98, skin=0xB98263, hair=0x3A2418, top=WHITES, legs=CREAM, trim=0x1E7A44, boot_stripe=0x1E7A44,
                      sleeves='short', hair_style='short', cap=0x1E6E3A, number='9', build=1.0, beard=True),
    'keeper': dict(scale=0.98, skin=0xA8704A, hair=0x15100D, top=WHITES, legs=CREAM, trim=0x1E7A44, boot_stripe=0x1E7A44,
                   sleeves='long', hair_style='short', cap=0x1E6E3A, keeper=True, number='1', build=1.05),
    'umpire': dict(scale=1.0, skin=0xE3AE8E, hair=0x9EA0A8, top=0xF7F5EF, legs=0x2A2E3A, trim=0x2A2E3A, boot_stripe=0x17181C,
                   sleeves='long', hair_style='short', umpire=True, beard=True, build=1.1, boots=0x1B1C20),
}


def joints(P):
    """Joint positions for an adult 1.8 m figure, scaled per character (left side, +X)."""
    s = P['scale']
    b = P.get('build', 1.0)
    J = {
        'hips': (0, 0, 0.94), 'spine': (0, 0, 1.04), 'spine1': (0, 0, 1.16), 'spine2': (0, 0, 1.28), 'neck': (0, 0, 1.41),
        'head': (0, 0, 1.50), 'head_top': (0, 0, 1.86),
        'thigh': (0.095 * b, 0, 0.92), 'knee': (0.1 * b, -0.01, 0.51), 'ankle': (0.1 * b, 0.0, 0.095), 'toe': (0.1 * b, -0.15, 0.03),
        'shoulder': (0.175 * b, 0.0, 1.375), 'elbow': (0.3 * b, 0.02, 1.115), 'wrist': (0.385 * b, -0.01, 0.885), 'hand_end': (0.415 * b, -0.03, 0.77),
    }
    # toy proportions (the ChatGPT sheets are ~4 heads tall): shorter legs, the body drops with them
    out = {}
    for n, v in J.items():
        x, y, z = v
        if n == 'knee':
            z -= 0.04
        elif n not in ('ankle', 'toe'):
            z -= LEG_DROP
        out[n] = Vector((x, y, z)) * s
    return out


LEG_DROP = 0.09
TOY_HEAD = 1.3


def mirror(v):
    return Vector((-v.x, v.y, v.z))


# ---------------------------------------------------------------- building helpers

def ring(cx, cy, cz, rx, ry, n=12, squash_back=1.0):
    pts = []
    for j in range(n):
        a = 2 * math.pi * j / n
        y = math.sin(a) * ry
        if y > 0:
            y *= squash_back
        pts.append((cx + math.cos(a) * rx, cy + y, cz))
    return pts


def tube_rings(a, b, radii, n=10):
    """Rings along the segment a->b (Vectors) with radii [(t, rx, ry)], cross-section in the plane across the segment."""
    d = (b - a)
    L = d.length
    d.normalize()
    up = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
    u = d.cross(up).normalized()
    v = d.cross(u).normalized()
    out = []
    for t, rx, ry in radii:
        c = a + d * (L * t)
        out.append([tuple(c + u * math.cos(2 * math.pi * j / n) * rx + v * math.sin(2 * math.pi * j / n) * ry) for j in range(n)])
    return out


class Builder:
    def __init__(self, key):
        self.key = key
        self.P = CAST[key]
        self.J = joints(self.P)
        self.parts = []          # (object, allowed bones)
        self.M = {}

    def mat(self, name, colour, rough=0.65, **kw):
        if name not in self.M:
            self.M[name] = k.mat(f'{self.key}_{name}', colour, rough, **kw)
        return self.M[name]

    def add(self, obj, bones):
        if obj is not None:
            self.parts.append((obj, bones))
        return obj

    # bones: name -> (head, tail, parent)
    def bones(self):
        J = self.J
        B = {
            'Hips': (J['hips'], J['spine'], None),
            'Spine': (J['spine'], J['spine1'], 'Hips'),
            'Spine1': (J['spine1'], J['spine2'], 'Spine'),
            'Spine2': (J['spine2'], J['neck'], 'Spine1'),
            'Neck': (J['neck'], J['head'], 'Spine2'),
            'Head': (J['head'], J['head_top'], 'Neck'),
        }
        for side, f in (('Left', lambda v: v), ('Right', mirror)):
            B[side + 'UpLeg'] = (f(J['thigh']), f(J['knee']), 'Hips')
            B[side + 'Leg'] = (f(J['knee']), f(J['ankle']), side + 'UpLeg')
            B[side + 'Foot'] = (f(J['ankle']), f(J['toe']), side + 'Leg')
            B[side + 'Arm'] = (f(J['shoulder']), f(J['elbow']), 'Spine2')
            B[side + 'ForeArm'] = (f(J['elbow']), f(J['wrist']), side + 'Arm')
            B[side + 'Hand'] = (f(J['wrist']), f(J['hand_end']), side + 'ForeArm')
        return B


def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length


def skin_part(obj, allowed, B, power=6.0):
    """Weights by distance to each allowed bone (closest wins, smooth blend near joints)."""
    groups = {}
    for name in allowed:
        groups[name] = obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
    mw = obj.matrix_world
    for v in obj.data.vertices:
        p = mw @ v.co
        ws = []
        for name in allowed:
            h, t, _ = B[name]
            d = max(seg_dist(p, h, t), 0.012)
            ws.append((name, 1.0 / d ** power))
        tot = sum(w for _, w in ws)
        ws = [(n, w / tot) for n, w in ws]
        ws = sorted(ws, key=lambda x: -x[1])[:3]
        ws = [(n, w) for n, w in ws if w > 0.04]
        tot = sum(w for _, w in ws)
        for n, w in ws:
            groups[n].add([v.index], w / tot, 'REPLACE')


# ---------------------------------------------------------------- the figure

def build(key):
    reset_scene()
    b = Builder(key)
    P, J = b.P, b.J
    s = P['scale']
    hs = P.get('head', 1.0) * TOY_HEAD   # big toy heads; children and grannies bigger still
    build_ = P.get('build', 1.0)
    skin = b.mat('Skin', P['skin'], 0.6)
    skin2 = b.mat('SkinShade', k_darker(P['skin'], 0.85), 0.6)
    hair = b.mat('Hair', P['hair'], 0.8)
    top = b.mat('Top', P['top'], 0.75)
    legs = b.mat('Legs', P['legs'], 0.8)
    trim = b.mat('Trim', P['trim'], 0.5)
    white = b.mat('White', 0xFBFBF7, 0.4)
    dark = b.mat('Dark', 0x1A1416, 0.4)
    boot = b.mat('Boot', P.get('boots', 0xF7F6F2), 0.45)
    sole = b.mat('Sole', 0xD8D8D2 if not P.get('boots') else 0x101012, 0.6)
    stud = b.mat('Stud', 0x8C9099, 0.4, metallic=0.5)
    stripe = b.mat('BootStripe', P['boot_stripe'], 0.5)
    B = b.bones()
    arm_bones = lambda side: [side + 'Arm', side + 'ForeArm', 'Spine2']
    fore_bones = lambda side: [side + 'ForeArm', side + 'Arm', side + 'Hand']
    hand_bones = lambda side: [side + 'Hand', side + 'ForeArm']
    leg_bones = lambda side: [side + 'UpLeg', side + 'Leg', 'Hips']
    foot_bones = lambda side: [side + 'Foot', side + 'Leg']
    torso_bones = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'LeftArm', 'RightArm']

    # ---- torso (shirt or cardigan): lofted rings from the waist to the neck
    wz, cz, sz, nz = J['hips'].z + 0.02 * s, J['spine1'].z + 0.04 * s, J['shoulder'].z, J['neck'].z + 0.02 * s
    w = build_
    belly = 1.25 if key == 'nana' else 1.0
    rings = [
        ring(0, 0, wz - 0.03 * s, 0.155 * s * w, 0.105 * s * w * belly),
        ring(0, 0, wz + 0.06 * s, 0.158 * s * w, 0.112 * s * w * belly),
        ring(0, 0, cz, 0.17 * s * w, 0.118 * s * w * (1.1 if key == 'nana' else 1.0)),
        ring(0, 0, sz - 0.07 * s, 0.185 * s * w, 0.115 * s * w),
        ring(0, 0, sz + 0.015 * s, 0.17 * s * w, 0.1 * s * w),
        ring(0, 0, nz, 0.075 * s, 0.07 * s),
    ]
    shirt = b.add(k.cage('shirt', rings, [top], lambda i, j: 0, levels=2), torso_bones)
    # shirt tail / waistband
    b.add(k.torus('waistband', 0.152 * s * w, 0.018 * s, (0, 0, wz - 0.02 * s), legs if not P.get('cardigan') else top, 'Z', 24, 6,
                  (1, 0.1 * belly / 0.152 * 1.05 if False else 0.72 * belly, 1)), ['Hips', 'Spine'])
    # collar: a polo collar with the trim colour round its edge, or the cardigan's blouse and pearls
    neck_y = -0.07 * s
    if P.get('umpire'):
        b.add(k.poly('tie', [(-0.022 * s, -0.112 * s, sz), (0.022 * s, -0.112 * s, sz), (0, -0.118 * s, sz - 0.2 * s)], dark, (0, -1, 0)), torso_bones)
        for i in range(3):
            b.add(k.ball('button', 0.012 * s, (0.0, -0.118 * s * w, cz + 0.06 * s - i * 0.09 * s), dark, 6, 4), torso_bones)
    elif P.get('cardigan'):
        blouse = b.mat('Blouse', 0xF6EEE2, 0.7)
        b.add(k.poly('blouse', [(-0.05 * s, -0.106 * s, sz), (0.05 * s, -0.106 * s, sz), (0.03 * s, -0.128 * s * belly, wz + 0.04 * s), (-0.03 * s, -0.128 * s * belly, wz + 0.04 * s)], blouse, (0, -1, 0)), torso_bones)
        pearl = b.mat('Pearl', 0xFFF8F0, 0.25)
        for i in range(11):
            a = math.radians(200 + i * 14)
            b.add(k.ball('pearl', 0.012 * s, (0.075 * s * math.cos(a), -0.085 * s - 0.03 * s * abs(math.sin(a)) * 0.3, sz + 0.03 * s + 0.085 * s * math.sin(a)), pearl, 6, 4), torso_bones)
        gold = b.mat('Gold', 0xE8B931, 0.3, metallic=0.5)
        for i in range(4):
            b.add(k.ball('button', 0.013 * s, (0.055 * s, -0.125 * s * belly, cz + 0.05 * s - i * 0.075 * s), gold, 6, 4), torso_bones)
        # knitted ribbing at the hem
        b.add(k.torus('rib', 0.163 * s * w, 0.016 * s, (0, 0, wz - 0.02 * s), top, 'Z', 24, 6, (1, 0.74 * belly, 1)), ['Hips', 'Spine'])
    else:
        for sx in (-1, 1):
            pts = [(sx * 0.012 * s, -0.08 * s, nz - 0.005 * s), (sx * 0.1 * s, -0.06 * s, sz + 0.01 * s), (sx * 0.05 * s, -0.112 * s, sz - 0.08 * s)]
            b.add(k.poly('collar', pts, top, (0, -1, 0), thickness=0.006 * s), torso_bones)
            pts2 = [(sx * 0.1 * s, -0.062 * s, sz + 0.005 * s), (sx * 0.112 * s, -0.058 * s, sz - 0.008 * s), (sx * 0.058 * s, -0.114 * s, sz - 0.085 * s), (sx * 0.05 * s, -0.114 * s, sz - 0.08 * s)]
            b.add(k.poly('collar_trim', pts2, trim, (0, -1, 0), thickness=0.007 * s), torso_bones)
        b.add(k.poly('vneck', [(-0.042 * s, -0.104 * s, sz - 0.02 * s), (0.042 * s, -0.104 * s, sz - 0.02 * s), (0, -0.116 * s, sz - 0.1 * s)], trim, (0, -1, 0)), torso_bones)
        b.add(k.poly('vneck_in', [(-0.03 * s, -0.106 * s, sz - 0.02 * s), (0.03 * s, -0.106 * s, sz - 0.02 * s), (0, -0.118 * s, sz - 0.08 * s)], skin, (0, -1, 0)), torso_bones)
    # badge on the left chest
    bx, bz, by = 0.08 * s, cz + 0.07 * s, -0.122 * s * w
    if P.get('badge') == 'flame':
        fl = b.mat('Flame', 0xFF7A1A, 0.4)
        fy = b.mat('FlameCore', 0xFFC526, 0.4)
        pts = [(bx - 0.03 * s, by, bz - 0.03 * s), (bx + 0.03 * s, by, bz - 0.03 * s), (bx + 0.035 * s, by, bz + 0.01 * s), (bx + 0.015 * s, by, bz), (bx + 0.012 * s, by, bz + 0.045 * s), (bx, by, bz + 0.015 * s), (bx - 0.015 * s, by, bz + 0.035 * s), (bx - 0.02 * s, by, bz + 0.005 * s), (bx - 0.035 * s, by, bz + 0.015 * s)]
        b.add(k.poly('flame', pts, fl, (0, -1, 0), thickness=0.004 * s), torso_bones)
        b.add(k.poly('flame_core', [(bx - 0.014 * s, by - 0.003 * s, bz - 0.024 * s), (bx + 0.014 * s, by - 0.003 * s, bz - 0.024 * s), (bx + 0.008 * s, by - 0.003 * s, bz + 0.002 * s), (bx, by - 0.003 * s, bz - 0.006 * s), (bx - 0.01 * s, by - 0.003 * s, bz + 0.008 * s)], fy, (0, -1, 0), thickness=0.003 * s), torso_bones)
    elif P.get('badge') == 'swirl':
        pts = [(bx + 0.0035 * s * t * math.cos(t * 0.9), by - 0.002 * s, bz + 0.0035 * s * t * math.sin(t * 0.9)) for t in [i * 0.5 for i in range(1, 17)]]
        for a, c in zip(pts, pts[1:]):
            b.add(k.tube('swirl', a, c, 0.004 * s, trim, 5), torso_bones)
    elif P.get('cap'):
        gold = b.mat('Gold', 0xE8B931, 0.3, metallic=0.5)
        b.add(k.ball('crest', (0.026 * s, 0.006 * s, 0.03 * s), (bx, by, bz), b.mat('CrestGreen', 0x1E6E3A, 0.5), 10, 6), torso_bones)
        b.add(k.label('crest_d', 'D', 0.032 * s, '-Y', (bx, bz - 0.012 * s), -by + 0.006 * s, gold, 0.004 * s), torso_bones)
    # number on the back
    if P.get('number'):
        num = b.mat('Number', P['trim'] if not P.get('cardigan') else 0x7A4FA0, 0.5)
        hit = k.hit(shirt, (0, 2, cz), (0, -1, 0))[0]
        b.add(k.label('number', P['number'], 0.16 * s, '+Y', (0, cz + 0.02 * s), hit.y + 0.002, num, 0.006 * s), torso_bones)

    # ---- umpire's long coat skirt
    if P.get('umpire'):
        rings2 = [ring(0, 0, wz + 0.02 * s, 0.16 * s * w, 0.112 * s * w), ring(0, 0, wz - 0.12 * s, 0.185 * s * w, 0.13 * s * w),
                  ring(0, 0, wz - 0.3 * s, 0.2 * s * w, 0.14 * s * w)]
        b.add(k.cage('coat', rings2, [top], lambda i, j: 0, levels=2, caps=False), ['Hips', 'Spine', 'LeftUpLeg', 'RightUpLeg'])

    # ---- neck and head
    b.add(k.capsule('neck', (0, 0.005 * s, J['neck'].z - 0.04 * s), (0, 0.0, J['head'].z + 0.04 * s), 0.055 * s, skin2, 0.052 * s, 12), ['Neck', 'Head', 'Spine2'])
    head_bones = ['Head']
    HZ = J['head'].z + 0.15 * s * hs
    R = (0.158 * s * hs, 0.152 * s * hs, 0.185 * s * hs)
    head = b.add(k.ball('head', R, (0, 0.005 * s, HZ), skin, 28, 18), head_bones)
    # jaw / cheeks: a softer lower face
    b.add(k.ball('jaw', (R[0] * 0.86, R[1] * 0.8, R[2] * 0.55), (0, -0.02 * s * hs, HZ - 0.07 * s * hs), skin, 20, 12), head_bones)

    def face(x, z, out=0.0):
        p, n = k.hit(head, (x, -1, z), (0, 1, 0))
        return Vector((p.x, p.y - out, p.z))

    ez = HZ + 0.025 * s * hs
    ex = 0.058 * s * hs
    iris_c = b.mat('Iris', 0x5A341C, 0.3)
    for sx in (-1, 1):
        p = face(sx * ex, ez)
        er = 0.034 * s * hs
        b.add(k.ball('eye', (er, er * 0.7, er * 1.18), (p.x, p.y + er * 0.35, p.z), white, 16, 10), head_bones)
        b.add(k.ball('iris', (er * 0.62, er * 0.3, er * 0.72), (p.x + sx * 0.002 * s, p.y - er * 0.28, p.z - er * 0.08), iris_c, 12, 8), head_bones)
        b.add(k.ball('pupil', (er * 0.32, er * 0.2, er * 0.38), (p.x + sx * 0.002 * s, p.y - er * 0.42, p.z - er * 0.08), dark, 10, 6), head_bones)
        b.add(k.ball('shine', er * 0.14, (p.x - er * 0.2, p.y - er * 0.5, p.z + er * 0.25), white, 6, 4), head_bones)
        # upper lid
        lid = k.ball('lid', (er * 1.08, er * 0.78, er * 0.6), (p.x, p.y + er * 0.32, p.z + er * 0.72), skin, 14, 8)
        b.add(lid, head_bones)
        # brow
        bp = face(sx * (ex + 0.004 * s), ez + 0.058 * s * hs, -0.004 * s)
        b.add(k.capsule('brow', (bp.x - sx * 0.028 * s * hs, bp.y + 0.006 * s, bp.z - 0.004 * s), (bp.x + sx * 0.026 * s * hs, bp.y + 0.008 * s, bp.z + 0.006 * s), 0.0085 * s * hs, hair, 0.006 * s * hs, 6), head_bones)
        # ear
        b.add(k.ball('ear', (0.022 * s * hs, 0.034 * s * hs, 0.05 * s * hs), (sx * R[0] * 0.98, 0.012 * s, HZ - 0.01 * s * hs), skin, 10, 8), head_bones)
        b.add(k.ball('ear_in', (0.01 * s * hs, 0.02 * s * hs, 0.032 * s * hs), (sx * R[0] * 1.06, 0.006 * s, HZ - 0.01 * s * hs), skin2, 8, 6), head_bones)
        # cheeks
        cp = face(sx * 0.085 * s * hs, HZ - 0.045 * s * hs, -0.002 * s)
        b.add(k.ball('cheek', (0.03 * s * hs, 0.01 * s, 0.02 * s * hs), (cp.x, cp.y + 0.006 * s, cp.z), b.mat('Blush', k_mix(P['skin'], 0xE0675A, 0.45), 0.6), 10, 6), head_bones)
        if P.get('freckles'):
            frk = b.mat('Freckle', 0xB86A44, 0.6)
            for dx, dz in ((0.07, -0.02), (0.095, -0.03), (0.08, -0.045), (0.06, -0.035), (0.105, -0.05)):
                fp = face(sx * dx * s * hs, HZ + dz * s * hs, -0.001 * s)
                b.add(k.ball('freckle', 0.0045 * s, (fp.x, fp.y + 0.002 * s, fp.z), frk, 5, 3), head_bones)
    np_ = face(0, HZ - 0.02 * s * hs)
    b.add(k.ball('nose', (0.024 * s * hs, 0.03 * s * hs, 0.026 * s * hs), (np_.x, np_.y - 0.01 * s * hs, np_.z), skin, 12, 8), head_bones)
    b.add(k.ball('nose_tip', (0.02 * s * hs, 0.018 * s * hs, 0.018 * s * hs), (np_.x, np_.y - 0.028 * s * hs, np_.z - 0.012 * s * hs), skin2, 10, 6), head_bones)
    # big grin: a dark mouth with a row of teeth and a lip
    mp = face(0, HZ - 0.085 * s * hs, 0.0)
    mouth = b.mat('Mouth', 0x4A1418, 0.5)
    mw = 0.05 * s * hs
    b.add(k.ball('mouth', (mw, 0.012 * s, 0.022 * s * hs), (mp.x, mp.y + 0.004 * s, mp.z), mouth, 14, 8), head_bones)
    b.add(k.ball('teeth', (mw * 0.86, 0.01 * s, 0.009 * s * hs), (mp.x, mp.y - 0.002 * s, mp.z + 0.01 * s * hs), white, 12, 6), head_bones)
    b.add(k.ball('tongue', (mw * 0.5, 0.008 * s, 0.008 * s * hs), (mp.x, mp.y - 0.0, mp.z - 0.011 * s * hs), b.mat('Tongue', 0xD0565A, 0.5), 10, 6), head_bones)
    b.add(k.torus('lip', mw, 0.006 * s * hs, (mp.x, mp.y - 0.001 * s, mp.z), skin2, 'Y', 20, 5, (1, 1, 0.45)), head_bones)
    if P.get('moustache'):
        for sx in (-1, 1):
            a = (mp.x + sx * 0.006 * s, mp.y - 0.008 * s, mp.z + 0.032 * s * hs)
            c = (mp.x + sx * 0.05 * s * hs, mp.y + 0.004 * s, mp.z + 0.018 * s * hs)
            b.add(k.capsule('moustache', a, c, 0.012 * s * hs, hair, 0.006 * s * hs, 8), head_bones)
    if P.get('beard'):
        bb = k.ball('beard', (R[0] * 0.92, R[1] * 0.75, R[2] * 0.48), (0, -0.04 * s * hs, HZ - 0.1 * s * hs), hair, 18, 10)
        k.lumpy(bb, 0.004 * s, 3)
        b.add(bb, head_bones)
        # keep the mouth showing: a darker gap
    if P.get('glasses'):
        frame = b.mat('Glasses', P['glasses'], 0.4)
        lens = b.mat('Lens', 0xDDEBF5, 0.1)
        for sx in (-1, 1):
            p = face(sx * ex, ez, 0.022 * s * hs)
            b.add(k.torus('rim', 0.036 * s * hs, 0.005 * s * hs, (p.x, p.y, p.z), frame, 'Y', 18, 5), head_bones)
            b.add(k.cyl('lens', 0.033 * s * hs, 0.002 * s, (p.x, p.y + 0.003 * s, p.z), lens, 'Y', verts=16), head_bones)
            b.add(k.tube('arm', (sx * (ex + 0.036 * s * hs), p.y + 0.004 * s, p.z), (sx * R[0] * 0.98, 0.0, p.z + 0.004 * s), 0.004 * s * hs, frame, 5), head_bones)
        pb = face(0, ez, 0.024 * s * hs)
        b.add(k.tube('bridge', (-0.022 * s * hs, pb.y, pb.z + 0.004 * s), (0.022 * s * hs, pb.y, pb.z + 0.004 * s), 0.004 * s * hs, frame, 5), head_bones)

    # ---- hair and hats
    def blob(name, radii, at, mat_, lump=0.006, seed=0, detail=2):
        o = k.ico(name, radii, at, mat_, detail)
        k.lumpy(o, lump * s * hs, seed)
        return b.add(o, head_bones)

    style = P['hair_style']
    if style == 'quiff':
        blob('hair_cap', (R[0] * 1.04, R[1] * 1.05, R[2] * 0.72), (0, 0.012 * s, HZ + 0.07 * s * hs), hair, 0.008, 1)
        for i, (x, y, z, r) in enumerate([(0, -0.06, 0.2, 0.075), (0.05, -0.03, 0.2, 0.065), (-0.05, -0.03, 0.195, 0.065), (0.02, 0.03, 0.2, 0.07),
                                          (-0.03, 0.06, 0.17, 0.065), (0.07, 0.05, 0.14, 0.06), (-0.08, 0.04, 0.14, 0.06), (0.0, -0.1, 0.16, 0.06)]):
            blob('quiff', (r * s * hs, r * s * hs, r * 0.8 * s * hs), (x * s * hs, y * s * hs, HZ + z * s * hs), hair, 0.01, i + 3, 1)
        for sx in (-1, 1):
            blob('side', (0.03 * s * hs, 0.06 * s * hs, 0.06 * s * hs), (sx * R[0] * 0.92, 0.02 * s, HZ + 0.02 * s * hs), hair, 0.004, 9)
    elif style == 'ponytail':
        blob('hair_cap', (R[0] * 1.06, R[1] * 1.06, R[2] * 0.78), (0, 0.016 * s, HZ + 0.06 * s * hs), hair, 0.01, 1)
        for i, (x, z) in enumerate([(-0.11, -0.02), (0.11, -0.02), (-0.12, -0.08), (0.12, -0.08), (-0.07, 0.06), (0.07, 0.06)]):
            blob('curl', (0.04 * s * hs, 0.04 * s * hs, 0.05 * s * hs), (x * s * hs, -0.03 * s * hs, HZ + z * s * hs), hair, 0.008, i + 4, 1)
        # the high ponytail: a chain of curly blobs swinging back and down
        pts = [(0, 0.12, 0.17), (0, 0.19, 0.12), (0.02, 0.22, 0.03), (0.0, 0.22, -0.07), (-0.02, 0.2, -0.15)]
        for i, (x, y, z) in enumerate(pts):
            r = 0.085 - i * 0.008
            blob('pony', (r * s * hs, r * 0.9 * s * hs, r * 1.1 * s * hs), (x * s * hs, y * s * hs, HZ + z * s * hs), hair, 0.012, i + 11, 1)
        rib = b.mat('Ribbon', P['ribbon'], 0.5)
        for sx in (-1, 1):
            b.add(k.ball('bow', (0.045 * s * hs, 0.02 * s * hs, 0.03 * s * hs), (sx * 0.04 * s * hs, 0.12 * s * hs, HZ + 0.2 * s * hs), rib, 10, 6, rot=(0, sx * 0.4, 0)), head_bones)
        b.add(k.ball('knot', 0.018 * s * hs, (0, 0.12 * s * hs, HZ + 0.2 * s * hs), rib, 8, 6), head_bones)
        vis = b.mat('Visor', P['visor'], 0.45)
        b.add(k.torus('visor_band', R[0] * 1.05, 0.016 * s * hs, (0, 0.012 * s, HZ + 0.08 * s * hs), vis, 'Z', 28, 6, (1, 1.04, 1)), head_bones)
        bm = bmesh.new()
        res = 14
        vs = []
        for i in range(res + 1):
            a = math.pi * (0.1 + 0.8 * i / res)
            vs.append((bm.verts.new((math.cos(a) * R[0] * 1.05, -math.sin(a) * R[1] * 1.05, HZ + 0.075 * s * hs)),
                       bm.verts.new((math.cos(a) * R[0] * 1.15, -math.sin(a) * R[1] * 1.05 - math.sin(a) * 0.11 * s * hs, HZ + 0.065 * s * hs))))
        for i in range(res):
            bm.faces.new((vs[i][0], vs[i + 1][0], vs[i + 1][1], vs[i][1]))
        o = k.from_bmesh('visor_peak', bm, vis)
        sol = o.modifiers.new('S', 'SOLIDIFY'); sol.thickness = 0.008 * s
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='S')
        b.add(o, head_bones)
    elif style == 'bun':
        blob('hair_cap', (R[0] * 1.05, R[1] * 1.06, R[2] * 0.74), (0, 0.01 * s, HZ + 0.065 * s * hs), hair, 0.008, 1)
        for sx in (-1, 1):
            blob('wave', (0.05 * s * hs, 0.07 * s * hs, 0.05 * s * hs), (sx * R[0] * 0.86, 0.0, HZ + 0.03 * s * hs), hair, 0.006, 5)
        blob('bun', (0.075 * s * hs, 0.075 * s * hs, 0.07 * s * hs), (0, 0.06 * s * hs, HZ + 0.2 * s * hs), hair, 0.01, 7)
        b.add(k.tube('needle1', (-0.11 * s * hs, 0.02 * s * hs, HZ + 0.16 * s * hs), (0.12 * s * hs, 0.11 * s * hs, HZ + 0.28 * s * hs), 0.006 * s, b.mat('Needle1', 0xE4002B, 0.4), 6), head_bones)
        b.add(k.tube('needle2', (0.11 * s * hs, 0.02 * s * hs, HZ + 0.17 * s * hs), (-0.1 * s * hs, 0.12 * s * hs, HZ + 0.3 * s * hs), 0.006 * s, b.mat('Needle2', 0x1F8FE0, 0.4), 6), head_bones)
    elif style == 'short':
        blob('hair_cap', (R[0] * 1.04, R[1] * 1.05, R[2] * 0.7), (0, 0.015 * s, HZ + 0.06 * s * hs), hair, 0.005, 1)
        for sx in (-1, 1):
            blob('side', (0.028 * s * hs, 0.06 * s * hs, 0.05 * s * hs), (sx * R[0] * 0.93, 0.025 * s, HZ + 0.01 * s * hs), hair, 0.003, 9)
    if P.get('headband'):
        hb = b.mat('Headband', P['headband'], 0.7)
        b.add(k.torus('headband', R[0] * 1.06, 0.02 * s * hs, (0, 0.012 * s, HZ + 0.085 * s * hs), hb, 'Z', 28, 8, (1, 1.04, 1.25)), head_bones)
    if P.get('cap'):
        cap = b.mat('Cap', P['cap'], 0.6)
        blob('cap', (R[0] * 1.08, R[1] * 1.1, R[2] * 0.6), (0, 0.012 * s, HZ + 0.085 * s * hs), cap, 0.0, 1)
        bm = bmesh.new()
        res = 12
        vs = []
        for i in range(res + 1):
            a = math.pi * (0.18 + 0.64 * i / res)
            vs.append((bm.verts.new((math.cos(a) * R[0] * 1.0, -math.sin(a) * R[1] * 1.05, HZ + 0.09 * s * hs)),
                       bm.verts.new((math.cos(a) * R[0] * 0.95, -math.sin(a) * R[1] * 1.05 - math.sin(a) * 0.1 * s * hs, HZ + 0.07 * s * hs))))
        for i in range(res):
            bm.faces.new((vs[i][0], vs[i + 1][0], vs[i + 1][1], vs[i][1]))
        o = k.from_bmesh('cap_peak', bm, cap)
        sol = o.modifiers.new('S', 'SOLIDIFY'); sol.thickness = 0.01 * s
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='S')
        b.add(o, head_bones)
        b.add(k.ball('cap_button', 0.014 * s * hs, (0, 0.012 * s, HZ + 0.19 * s * hs), cap, 8, 5), head_bones)
        gold = b.mat('Gold', 0xE8B931, 0.3, metallic=0.5)
        cp = k.hit(b.parts[-3][0], (0, -1, HZ + 0.14 * s * hs), (0, 1, 0))[0]
        b.add(k.label('cap_d', 'D', 0.05 * s * hs, '-Y', (0, HZ + 0.135 * s * hs), -cp.y + 0.004 * s, gold, 0.005 * s), head_bones)
    if P.get('umpire'):
        hat = b.mat('Hat', 0xF7F5EF, 0.6)
        b.add(k.cyl('brim', R[0] * 2.0, 0.012 * s, (0, 0.01 * s, HZ + 0.1 * s * hs), hat, verts=32), head_bones)
        b.add(k.ball('crown', (R[0] * 1.02, R[1] * 1.04, 0.09 * s * hs), (0, 0.01 * s, HZ + 0.12 * s * hs), hat, 20, 8), head_bones)
        b.add(k.cyl('band', R[0] * 1.03, 0.025 * s * hs, (0, 0.01 * s, HZ + 0.13 * s * hs), dark, verts=28), head_bones)

    # ---- arms: sleeve, skin, wristband, hand with fingers
    for side, sx in (('Left', 1), ('Right', -1)):
        f = (lambda v: v) if sx > 0 else mirror
        sh, el, wr, he = f(J['shoulder']), f(J['elbow']), f(J['wrist']), f(J['hand_end'])
        sh_in = sh + Vector((-sx * 0.05 * s, 0, 0.0))
        # a rounded shoulder in the top's colour bridges the sleeve and the body
        b.add(k.ball('deltoid', (0.078 * s * build_, 0.07 * s * build_, 0.07 * s * build_), tuple(sh + Vector((-sx * 0.03 * s, 0, 0.0))), top, 14, 10),
              [side + 'Arm', 'Spine2'])
        if P['sleeves'] == 'short':
            sl_end = sh.lerp(el, 0.62)
            rs = tube_rings(sh_in, sl_end, [(0.0, 0.07 * s * build_, 0.068 * s * build_), (0.4, 0.068 * s * build_, 0.062 * s * build_), (1.0, 0.064 * s * build_, 0.058 * s * build_)], 10)
            b.add(k.cage('sleeve', rs, [top], lambda i, j: 0, levels=1, caps=True), arm_bones(side) + ['Spine2'])
            b.add(k.torus('cuff', 0.062 * s * build_, 0.012 * s, tuple(sl_end), trim, 'Z', 18, 5), arm_bones(side))
            cuff = b.parts[-1][0]
            d = (el - sh).normalized()
            cuff.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); cuff.location = sl_end
            k._apply(cuff); bpy.context.view_layer.objects.active = cuff
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            b.add(k.capsule('upper', sh.lerp(el, 0.5), el, 0.046 * s * build_, skin, 0.042 * s * build_, 12), arm_bones(side))
            b.add(k.capsule('fore', el, wr, 0.043 * s * build_, skin, 0.036 * s * build_, 12), fore_bones(side))
        else:
            da, dfw = (el - sh).normalized(), (wr - el).normalized()
            rs = tube_rings(sh_in, el + da * 0.05 * s, [(0.0, 0.07 * s * build_, 0.068 * s * build_), (0.5, 0.064 * s * build_, 0.062 * s * build_), (1.0, 0.058 * s * build_, 0.055 * s * build_)], 10)
            b.add(k.cage('sleeve', rs, [top], lambda i, j: 0, levels=1, caps=True), arm_bones(side) + ['Spine2'])
            b.add(k.ball('elbow', 0.058 * s * build_, tuple(el), top, 12, 8), [side + 'Arm', side + 'ForeArm'])
            rs = tube_rings(el - dfw * 0.05 * s, wr, [(0.0, 0.055 * s * build_, 0.052 * s * build_), (0.92, 0.046 * s * build_, 0.044 * s * build_), (1.0, 0.048 * s * build_, 0.046 * s * build_)], 10)
            b.add(k.cage('sleeve_fore', rs, [top], lambda i, j: 0, levels=1, caps=True), fore_bones(side))
        if P.get('wristbands'):
            wb = b.mat('Wristband', P['wristbands'], 0.8)
            o = k.cyl('wristband', 0.046 * s, 0.06 * s, (0, 0, 0), wb, verts=14)
            d = (wr - el).normalized()
            o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); o.location = wr - d * 0.04 * s
            k._apply(o); bpy.context.view_layer.objects.active = o
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            b.add(o, fore_bones(side))
        # hand: palm, four fingers, a thumb towards the front; keeper wears big gloves
        d = (he - wr).normalized()
        across = Vector((0, -1, 0)).cross(d).normalized()
        if P.get('keeper'):
            gl = b.mat('KeeperGlove', 0xF2ECDC, 0.55)
            pad = b.mat('GloveWeb', 0xC23A2E, 0.5)
            c = wr + d * 0.07 * s
            b.add(k.ball('glove', (0.075 * s, 0.06 * s, 0.1 * s), tuple(c), gl, 14, 8), hand_bones(side))
            b.add(k.ball('glove_web', (0.05 * s, 0.03 * s, 0.05 * s), tuple(c + Vector((0, -0.035 * s, 0.01 * s))), pad, 10, 6), hand_bones(side))
            b.add(k.cyl('gauntlet', 0.055 * s, 0.07 * s, tuple(wr), gl, verts=14), fore_bones(side))
            for t in (0.25, 0.55):
                b.add(k.torus('roll', 0.058 * s, 0.008 * s, tuple(c + d * (t - 0.4) * 0.1 * s), pad, 'Z', 14, 4), hand_bones(side))
        else:
            pc = wr + d * 0.045 * s
            b.add(k.ball('palm', (0.034 * s, 0.022 * s, 0.045 * s), tuple(pc), skin, 12, 8), hand_bones(side))
            for i, off in enumerate((-0.021, -0.007, 0.007, 0.021)):
                base = pc + d * 0.035 * s + Vector((off * s * sx, -0.004 * s, 0))
                L = (0.05 if i in (1, 2) else 0.043) * s
                tip = base + d * L + Vector((0, -0.006 * s, 0))
                b.add(k.capsule('finger', tuple(base), tuple(tip), 0.0085 * s, skin, 0.0075 * s, 8), hand_bones(side))
            tb = pc + Vector((-sx * 0.0 * s, -0.024 * s, 0.01 * s)) + Vector((sx * -0.02 * s, 0, 0))
            b.add(k.capsule('thumb', tuple(tb), tuple(tb + Vector((sx * -0.01 * s, -0.025 * s, -0.035 * s))), 0.01 * s, skin, 0.0085 * s, 8), hand_bones(side))

    # ---- legs: trousers lofted hip to ankle, then boots
    b.add(k.ball('seat', (0.17 * s * build_, 0.12 * s * build_ * (1.15 if key == 'nana' else 1.0), 0.11 * s), (0, 0.012 * s, J['hips'].z - 0.01 * s), legs, 20, 12), ['Hips', 'Spine', 'LeftUpLeg', 'RightUpLeg'])
    for side, sx in (('Left', 1), ('Right', -1)):
        f = (lambda v: v) if sx > 0 else mirror
        th, kn, an, toe = f(J['thigh']), f(J['knee']), f(J['ankle']), f(J['toe'])
        top_ = th + Vector((-sx * 0.01 * s, 0, 0.06 * s))
        r = s * build_
        L1 = (kn - top_).length
        rs = tube_rings(top_, an + Vector((0, 0, 0.035 * s)), [(0.0, 0.092 * r, 0.096 * r), (0.2, 0.088 * r, 0.09 * r), (0.47, 0.07 * r, 0.074 * r),
                                                              (0.55, 0.068 * r, 0.072 * r), (0.75, 0.066 * r, 0.068 * r), (0.95, 0.07 * r, 0.072 * r), (1.0, 0.071 * r, 0.073 * r)], 12)
        b.add(k.cage('trouser', rs, [legs], lambda i, j: 0, levels=1, caps=True), leg_bones(side))
        # boot
        bc = an + Vector((0, -0.04 * s, -0.04 * s))
        b.add(k.pill('boot', (0.115 * s, 0.27 * s, 0.12 * s), tuple(bc), boot, 2), foot_bones(side))
        b.add(k.pill('toe', (0.112 * s, 0.12 * s, 0.09 * s), tuple(bc + Vector((0, -0.1 * s, -0.012 * s))), boot, 2), foot_bones(side))
        b.add(k.box('sole', (0.12 * s, 0.28 * s, 0.022 * s), tuple(bc + Vector((0, -0.005 * s, -0.052 * s))), sole, 0.008 * s), foot_bones(side))
        for i in range(3):
            o = k.box('stripe', (0.006 * s, 0.022 * s, 0.07 * s), (bc.x + sx * 0.051 * s, bc.y - 0.02 * s + i * 0.035 * s, bc.z + 0.005 * s), stripe, 0, rot=(0.45, 0, 0))
            b.add(o, foot_bones(side))
        for dy in (-0.09, -0.04, 0.02, 0.07):
            for dx in (-0.03, 0.03):
                b.add(k.ball('stud', 0.008 * s, (bc.x + dx * s, bc.y + dy * s, bc.z - 0.066 * s), stud, 6, 4), foot_bones(side))
        b.add(k.torus('laces', 0.03 * s, 0.006 * s, tuple(bc + Vector((0, -0.04 * s, 0.05 * s))), white, 'Z', 10, 4, (1, 1.6, 0.4)), foot_bones(side))
        # keeper's pads
        if P.get('keeper'):
            padm = b.mat('Pad', 0xFBFAF6, 0.55)
            strap = b.mat('PadStrap', 0x1E6E3A, 0.5)
            c = kn.lerp(an, 0.45) + Vector((0, -0.06 * s, 0))
            b.add(k.pill('pad', (0.15 * s, 0.07 * s, 0.46 * s), tuple(c), padm, 2), leg_bones(side) + [side + 'Foot'])
            b.add(k.pill('knee_roll', (0.15 * s, 0.08 * s, 0.1 * s), tuple(kn + Vector((0, -0.07 * s, 0.03 * s))), padm, 2), leg_bones(side))
            for z in (0.15, 0.3, 0.42):
                b.add(k.box('strap', (0.155 * s, 0.075 * s, 0.022 * s), tuple(Vector((c.x, c.y + 0.004 * s, an.z + z * s))), strap), leg_bones(side) + [side + 'Foot'])
    return b, B


def k_darker(c, f):
    return (int((c >> 16 & 255) * f) << 16) | (int((c >> 8 & 255) * f) << 8) | int((c & 255) * f)


def k_mix(a, c, t):
    ch = lambda x, sh: (x >> sh) & 255
    return (int(ch(a, 16) * (1 - t) + ch(c, 16) * t) << 16) | (int(ch(a, 8) * (1 - t) + ch(c, 8) * t) << 8) | int(ch(a, 0) * (1 - t) + ch(c, 0) * t)


def finish(b, B, key):
    """Weight every part, join into one mesh, bake colours to vertex colours, build the armature, export."""
    for o, allowed in b.parts:
        skin_part(o, allowed, B)
    objs = [o for o, _ in b.parts]
    body = k.join(f'SLG_Cast_{key}', objs)
    # flat material colours -> a vertex colour layer
    me = body.data
    col = me.color_attributes.new('Color', 'BYTE_COLOR', 'CORNER')
    cols = []
    for m in me.materials:
        bsdf = m.node_tree.nodes.get('Principled BSDF') if m and m.node_tree else None
        c = bsdf.inputs['Base Color'].default_value if bsdf else (1, 1, 1, 1)
        cols.append((c[0], c[1], c[2], 1.0))
    for poly in me.polygons:
        c = cols[poly.material_index] if cols else (1, 1, 1, 1)
        for li in poly.loop_indices:
            col.data[li].color = c
    me.color_attributes.active_color = col
    # armature
    arm_data = bpy.data.armatures.new(f'SLG_Cast_{key}_rig')
    arm = bpy.data.objects.new(f'SLG_Cast_{key}_rig', arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for name, (h, t, parent) in B.items():
        e = arm_data.edit_bones.new(name)
        e.head, e.tail = h, t
        e.roll = 0
        eb[name] = e
    for name, (h, t, parent) in B.items():
        if parent:
            eb[name].parent = eb[parent]
            eb[name].use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    body.parent = arm
    mod = body.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    return body, arm


def strip_materials(body):
    """One plain material: the colours live in the vertex colours now."""
    me = body.data
    plain = bpy.data.materials.new('SLG_Cast_Vertex')
    plain.use_nodes = True
    nt = plain.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Color'
    nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.65
    me.materials.clear()
    me.materials.append(plain)
    for p in me.polygons:
        p.material_index = 0


def export(body, arm, key):
    out = os.path.join(ROOT, 'assets', 'models', f'slg_cast_{key}.glb')
    blend = os.path.join(ROOT, 'assets', 'blender', f'slg_cast_{key}.blend')
    os.makedirs(os.path.dirname(blend), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=blend)
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    arm.select_set(True)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
                              export_skins=True, export_vertex_color='ACTIVE', export_animations=False, export_def_bones=False)
    print(key, 'triangles', k.tris(body), 'height', round(body.dimensions.z, 3), '->', os.path.relpath(out, ROOT))
    return out


if __name__ == '__main__':
    todo = [a for a in sys.argv[1:] if a in CAST] or list(CAST)
    for key in todo:
        b, B = build(key)
        body, arm = finish(b, B, key)
        if '--render' in sys.argv:
            r = os.path.join(ROOT, 'art', 'renders')
            k.render(os.path.join(r, f'cast_{key}_front.png'), [body], view=(180, 6), size=(420, 640), margin=1.02, samples=12)
            k.render(os.path.join(r, f'cast_{key}_side.png'), [body], view=(90, 6), size=(420, 640), margin=1.02, samples=12)
        strip_materials(body)
        export(body, arm, key)
