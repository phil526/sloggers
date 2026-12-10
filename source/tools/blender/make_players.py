"""SLOGGERS (working title): the cricketers, built the Rush Hour way (chunky toy people, Blender by script).

Run:  ../bvenv/bin/python tools/blender/make_players.py [name ...] [--render]
Each person is exported to assets/models/slg_<name>.glb with parts the game animates itself:
  body (torso, head and what they wear; origin at the hips), leg_l, leg_r (origin at the hip),
  arm_l, arm_r (origin at the shoulder) and, for the batter, bat (origin at the grip, blade hanging down).
About 1.9 units tall, feet on the ground, facing +Y (the glTF exporter turns that into -Z).
Same proportions as Rush Hour's pedestrians, so the two games' people sit together.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from ldn_common import reset_scene, save_and_export, ROOT  # noqa: E402
import ldn_kit as k  # noqa: E402

HZ = 1.47                       # centre of the head
HR = (0.25, 0.235, 0.26)        # head radii
HIP = (0.11, 0.0, 0.66)
SHOULDER = (0.3, 0.0, 1.13)
HAND = (0.335, 0.015, 0.66)

WHITES = 0xF3EEDF
CREAM = 0xE9E1CB

PEOPLE = {
    # the hero: helmet, pads, gloves, bat
    'batter': dict(skin=0xC98B62, hair=0x2A1A12, top=WHITES, legs=CREAM, shoes=0xF6F4EE, trim=0x1F4FA8, kit='batter'),
    # the three bowlers
    'ravi': dict(skin=0x9A6544, hair=0x16110F, top=WHITES, legs=CREAM, shoes=0xF6F4EE, trim=0xE4002B, kit='ravi'),
    'tilly': dict(skin=0xF0C29E, hair=0xC4622D, top=WHITES, legs=CREAM, shoes=0xF6F4EE, trim=0x8E4FD6, kit='tilly'),
    'nana': dict(skin=0xD8A27E, hair=0xE4E4EA, top=0xC7A6E0, legs=CREAM, shoes=0xF6F4EE, trim=0xC7A6E0, kit='nana'),
    # fielding side (one model, the game tints nothing: three faces for variety)
    'fielder_a': dict(skin=0xE8B48F, hair=0x7A4A28, top=WHITES, legs=CREAM, shoes=0xF6F4EE, trim=0x1E8E4A, kit='fielder'),
    'fielder_b': dict(skin=0x8A5A3C, hair=0x16110F, top=WHITES, legs=CREAM, shoes=0xF6F4EE, trim=0x1E8E4A, kit='fielder'),
    'fielder_c': dict(skin=0xB98263, hair=0x3A2418, top=WHITES, legs=CREAM, shoes=0xF6F4EE, trim=0x1E8E4A, kit='fielder', beard=True),
    'keeper': dict(skin=0xA9714B, hair=0x16110F, top=WHITES, legs=CREAM, shoes=0xF6F4EE, trim=0x1E8E4A, kit='keeper'),
    'umpire': dict(skin=0xE0A888, hair=0x9A9CA6, top=0xF7F5EF, legs=0x2A2E3A, shoes=0x17181C, trim=0x2A2E3A, kit='umpire', beard=True),
}


def face_y(x, z):
    t = 1 - (x / HR[0]) ** 2 - ((z - HZ) / HR[2]) ** 2
    return HR[1] * math.sqrt(max(t, 0.02))


def darker(colour, f):
    return (int((colour >> 16 & 255) * f) << 16) | (int((colour >> 8 & 255) * f) << 8) | int((colour & 255) * f)


def person(key):
    reset_scene()
    P = PEOPLE[key]
    kit = P['kit']
    M = {}

    def mat(name, colour, rough=0.65, **kw):
        if name not in M:
            M[name] = k.mat(name, colour, rough, **kw)
        return M[name]

    skin = mat('Skin', P['skin'])
    skin2 = mat('SkinShade', darker(P['skin'], 0.82))
    hair = mat('Hair', P['hair'], 0.8)
    top = mat('Top', P['top'])
    legs = mat('Legs', P['legs'])
    shoes = mat('Shoes', P['shoes'], 0.5)
    trim = mat('Trim', P['trim'], 0.5)
    white = mat('White', 0xF8F8F4)
    dark = mat('Dark', 0x17181C, 0.5)
    sole = mat('Sole', 0x3A3D44, 0.6)
    body, arm_l, arm_r, leg_l, leg_r, bat = [], [], [], [], [], []
    arms = {-1: arm_l, 1: arm_r}
    legs_ = {-1: leg_l, 1: leg_r}

    # ---- torso, hips, neck, head
    torso = k.box('torso', (0.47, 0.3, 0.6), (0, 0, 0.93), top, 0.11, 3)
    body.append(torso)
    body.append(k.box('hips', (0.42, 0.27, 0.2), (0, 0, 0.68), legs, 0.08, 2))
    body.append(k.cyl('neck', 0.07, 0.12, (0, 0, 1.25), skin2, verts=10))
    body.append(k.ball('head', HR, (0, 0, HZ), skin, 16, 10))

    def chest(x, z):
        return k.hit(torso, (x, 5, z), (0, -1, 0))[0].y

    def back(x, z):
        return k.hit(torso, (x, -5, z), (0, 1, 0))[0].y

    # ---- face: big friendly eyes, readable from the far end of the pitch
    for sx in (-1, 1):
        ex, ez = sx * 0.092, HZ + 0.02
        body.append(k.ball('eye', (0.055, 0.024, 0.066), (ex, face_y(ex, ez) - 0.004, ez), white, 12, 6))
        body.append(k.ball('pupil', (0.032, 0.016, 0.04), (ex + sx * 0.004, face_y(ex, ez) + 0.013, ez - 0.006), dark, 8, 5))
        body.append(k.ball('shine', (0.011, 0.006, 0.011), (ex - 0.012, face_y(ex, ez) + 0.026, ez + 0.012), white, 6, 3))
        body.append(k.box('brow', (0.09, 0.022, 0.024), (ex, face_y(ex, ez + 0.1) + 0.002, ez + 0.1), hair, rot=(0.2, sx * 0.14, 0)))
        body.append(k.ball('ear', (0.035, 0.035, 0.058), (sx * 0.243, -0.01, HZ - 0.02), skin, 8, 5))
        body.append(k.ball('cheek', (0.038, 0.012, 0.024), (sx * 0.15, face_y(0.15, HZ - 0.08) - 0.004, HZ - 0.08), mat('Blush', 0xE88A7A), 8, 4))
    body.append(k.ball('nose', (0.03, 0.03, 0.028), (0, face_y(0, HZ - 0.045) + 0.008, HZ - 0.045), skin2, 8, 5))
    mz = HZ - 0.12
    body.append(k.ball('mouth', (0.07, 0.016, 0.03), (0, face_y(0, mz) - 0.002, mz), mat('Mouth', 0x5A1A16), 8, 4))
    body.append(k.ball('teeth', (0.05, 0.014, 0.012), (0, face_y(0, mz) + 0.004, mz + 0.012), white, 8, 4))
    if P.get('beard'):
        body.append(k.ball('beard', (0.2, 0.17, 0.1), (0, 0.06, HZ - 0.16), hair, 14, 7))

    # ---- collar and a coloured trim on the shirt (each team's colour)
    cy = chest(0, 1.18)
    if kit not in ('umpire', 'nana'):
        for sx in (-1, 1):
            body.append(k.poly('collar', [(sx * 0.02, cy + 0.006, 1.22), (sx * 0.15, cy + 0.0, 1.235), (sx * 0.06, cy + 0.01, 1.1)], top, (0, 1, 0)))
        body.append(k.poly('vneck', [(-0.06, cy + 0.008, 1.2), (0.06, cy + 0.008, 1.2), (0, cy + 0.01, 1.1)], trim, (0, 1, 0)))

    # ---- legs (origin at the hip): whites, shoes with spikes
    for sx in (-1, 1):
        L = legs_[sx]
        x = sx * HIP[0]
        if kit == 'nana':
            L.append(k.capsule('leg', (x, 0, HIP[2]), (x, 0, 0.13), 0.098, legs, 0.08))
        else:
            L.append(k.capsule('leg', (x, 0, HIP[2]), (x, 0, 0.13), 0.1, legs, 0.082))
        L.append(k.pill('shoe', (0.16, 0.29, 0.12), (x, 0.05, 0.062), shoes, 1))
        L.append(k.box('sole', (0.14, 0.27, 0.03), (x, 0.05, 0.014), sole))
        L.append(k.box('flash', (0.012, 0.12, 0.05), (x + sx * 0.08, 0.04, 0.07), trim))
        if kit in ('batter', 'keeper'):
            # batting pads: a tall rounded slab down the front of the shin, ribbed, three straps
            pad = mat('Pad', 0xFBFBF8, 0.55)
            L.append(k.pill('pad', (0.2, 0.12, 0.5), (x, 0.075, 0.36), pad, 2))
            L.append(k.pill('knee_roll', (0.2, 0.13, 0.12), (x, 0.08, 0.6), pad, 1))
            for dx in (-0.045, 0.0, 0.045):
                L.append(k.box('rib', (0.014, 0.01, 0.36), (x + dx, 0.138, 0.36), mat('PadRib', 0xE6E4DC, 0.6)))
            for z in (0.22, 0.38, 0.52):
                L.append(k.box('strap', (0.205, 0.06, 0.028), (x, 0.11, z), mat('PadStrap', 0x1F4FA8 if kit == 'batter' else 0x1E8E4A, 0.5)))

    # ---- arms (origin at the shoulder)
    glove = kit in ('batter', 'keeper')
    for sx in (-1, 1):
        A = arms[sx]
        s, h = (sx * SHOULDER[0], 0, SHOULDER[2]), (sx * 0.332, 0.012, 0.74)
        if kit in ('batter', 'keeper', 'umpire', 'nana'):
            A.append(k.capsule('arm', s, h, 0.08, top, 0.066))
        else:
            mid = (sx * 0.312, 0.005, 0.97)
            A.append(k.capsule('sleeve', s, mid, 0.088, top, 0.082))
            A.append(k.cyl('cuff', 0.084, 0.03, (sx * 0.31, 0.005, 0.96), trim, verts=10))
            A.append(k.capsule('forearm', mid, h, 0.066, skin, 0.06))
        if glove:
            g = mat('Glove', 0xFBFBF8, 0.55) if kit == 'batter' else mat('KeeperGlove', 0xF0EADA, 0.6)
            size = 1.0 if kit == 'batter' else 1.35
            A.append(k.ball('glove', (0.09 * size, 0.095 * size, 0.1 * size), (sx * HAND[0], HAND[1], HAND[2]), g, 10, 6))
            A.append(k.cyl('gauntlet', 0.085 * size, 0.08, (sx * HAND[0], HAND[1], HAND[2] + 0.09), g, verts=10))
            pad = mat('GlovePad', 0x1F4FA8 if kit == 'batter' else 0xB0302A, 0.5)
            for dz in (-0.03, 0.02):
                A.append(k.torus('finger_roll', 0.09 * size, 0.014, (sx * HAND[0], HAND[1], HAND[2] + dz), pad, 'Z', 12, 4))
        else:
            A.append(k.ball('hand', (0.074, 0.08, 0.088), (sx * HAND[0], HAND[1], HAND[2]), skin, 10, 6))
            A.append(k.ball('thumb', (0.028, 0.035, 0.04), (sx * (HAND[0] - 0.05), HAND[1] + 0.05, HAND[2] + 0.02), skin, 6, 4))

    # ---- hair, hats and each person's own touches
    if kit == 'batter':
        helmet = mat('Helmet', 0x1F3A7A, 0.35)
        steel = mat('Grille', 0xC9CED6, 0.3, metallic=0.6)
        body.append(k.ball('helmet', (0.29, 0.285, 0.24), (0, -0.01, HZ + 0.07), helmet, 18, 10))
        body.append(k.cyl('helmet_rim', 0.29, 0.06, (0, -0.01, HZ - 0.02), helmet, verts=20))
        body[-1].scale = (1, 1.0, 1); k._apply(body[-1])
        body.append(k.box('peak', (0.36, 0.16, 0.025), (0, 0.27, HZ + 0.1), helmet, 0.01, rot=(-0.18, 0, 0)))
        body.append(k.box('badge', (0.07, 0.01, 0.07), (0, face_y(0, HZ + 0.22) + 0.07, HZ + 0.2), mat('Gold', 0xFFC526, 0.3, metallic=0.4), 0.01, rot=(-0.6, 0, 0)))
        # the grille: three bars across the lower face and two struts
        gy = face_y(0, HZ - 0.06) + 0.06
        for z in (HZ - 0.02, HZ - 0.1, HZ - 0.18):
            pts = [(0.25 * math.sin(math.radians(a)), gy * math.cos(math.radians(a)) * 0.95 + 0.01, z) for a in range(-80, 81, 20)]
            for a, b in zip(pts, pts[1:]):
                body.append(k.tube('bar', a, b, 0.012, steel, 6))
        for sx in (-1, 1):
            body.append(k.tube('strut', (sx * 0.07, gy + 0.005, HZ - 0.19), (sx * 0.07, gy - 0.01, HZ + 0.0), 0.011, steel, 6))
            body.append(k.ball('ear_guard', (0.05, 0.08, 0.1), (sx * 0.27, 0.0, HZ - 0.05), helmet, 10, 6))
        # number on the back
        by = back(0, 0.98)
        body.append(k.label('number', '10', 0.2, '-Y', (0, 0.98), -by + 0.004, mat('Number', 0x1F3A7A)))
        body.append(k.label('name', 'SLOGGS', 0.07, '-Y', (0, 1.13), -back(0, 1.13) + 0.004, mat('Number', 0x1F3A7A)))
        # the bat: grip at the origin, handle up, blade down, face towards +Y
        willow = mat('Willow', 0xE8C27E, 0.55)
        edge = mat('WillowEdge', 0xD2A660, 0.6)
        grip = mat('BatGrip', 0xE4002B, 0.7)
        bat.append(k.cyl('handle', 0.034, 0.36, (0, 0, 0.02), grip, verts=12))
        bat.append(k.cyl('handle_top', 0.038, 0.03, (0, 0, 0.2), dark, verts=12))
        for z in (-0.12, -0.06, 0.0, 0.06, 0.12):
            bat.append(k.torus('grip_ring', 0.035, 0.006, (0, 0, z), mat('BatGripDark', 0xA8001F, 0.7), 'Z', 12, 4))
        bat.append(k.pill('blade', (0.15, 0.06, 0.66), (0, 0.0, -0.52), willow, 2))
        bat.append(k.pill('spine', (0.07, 0.07, 0.5), (0, -0.03, -0.5), edge, 1))
        bat.append(k.pill('shoulder', (0.12, 0.05, 0.08), (0, 0.0, -0.18), willow, 1))
        bat.append(k.box('sticker', (0.12, 0.004, 0.26), (0, 0.031, -0.4), mat('Sticker', 0x1F3A7A, 0.5), 0.01))
        bat.append(k.box('sticker_band', (0.12, 0.006, 0.05), (0, 0.032, -0.4), mat('Gold', 0xFFC526, 0.3, metallic=0.4)))
        bat.append(k.box('toe_guard', (0.14, 0.055, 0.03), (0, 0.0, -0.84), mat('ToeGuard', 0x3A3D44, 0.6), 0.01))
    elif kit == 'ravi':
        # Rocket Ravi: a big quiff, a red headband and a flame on his chest
        body.append(k.ball('hair', (0.262, 0.25, 0.2), (0, -0.03, HZ + 0.12), hair, 14, 8))
        body.append(k.lumpy(k.ico('quiff', (0.2, 0.22, 0.1), (0, 0.14, HZ + 0.27), hair, 2), 0.015, 1))
        body.append(k.torus('headband', 0.25, 0.03, (0, -0.01, HZ + 0.13), trim, 'Z', 18, 5, (1, 0.97, 1.3)))
        body.append(k.ball('knot', (0.05, 0.04, 0.04), (0.06, -0.26, HZ + 0.13), trim, 8, 5))
        body.append(k.tube('tail1', (0.06, -0.27, HZ + 0.13), (0.14, -0.38, HZ + 0.05), 0.022, trim, 6))
        body.append(k.tube('tail2', (0.04, -0.27, HZ + 0.13), (-0.02, -0.4, HZ + 0.03), 0.022, trim, 6))
        body.append(k.box('moustache', (0.16, 0.03, 0.035), (0, face_y(0, HZ - 0.08) + 0.012, HZ - 0.08), hair, 0.012))
        cy2 = chest(0, 0.95)
        flame = mat('Flame', 0xFF7A1A, 0.4, emission=0.3)
        yel = mat('FlameCore', 0xFFC526, 0.4, emission=0.3)
        body.append(k.poly('flame', [(-0.09, cy2 + 0.006, 0.82), (0.09, cy2 + 0.006, 0.82), (0.11, cy2 + 0.006, 0.95), (0.05, cy2 + 0.006, 0.9), (0.04, cy2 + 0.006, 1.08), (0.0, cy2 + 0.006, 0.97), (-0.05, cy2 + 0.006, 1.05), (-0.06, cy2 + 0.006, 0.92), (-0.11, cy2 + 0.006, 0.98)], flame, (0, 1, 0)))
        body.append(k.poly('flame_core', [(-0.045, cy2 + 0.01, 0.84), (0.045, cy2 + 0.01, 0.84), (0.03, cy2 + 0.01, 0.92), (0.0, cy2 + 0.01, 0.88), (-0.03, cy2 + 0.01, 0.94)], yel, (0, 1, 0)))
        for sx in (-1, 1):
            arms[sx].append(k.cyl('wristband', 0.072, 0.07, (sx * 0.327, 0.01, 0.78), trim, verts=10))
        body.append(k.label('number', '99', 0.2, '-Y', (0, 0.98), -back(0, 0.98) + 0.004, trim))
    elif kit == 'tilly':
        # Twirly Tilly: ginger ponytail on a purple ribbon, freckles, a purple sun visor
        body.append(k.ball('hair', (0.265, 0.255, 0.23), (0, -0.035, HZ + 0.1), hair, 14, 8))
        body.append(k.lumpy(k.ico('fringe', (0.2, 0.08, 0.07), (0.04, 0.2, HZ + 0.16), hair, 2), 0.01, 2))
        body.append(k.torus('band', 0.07, 0.025, (0, -0.25, HZ + 0.17), trim, 'Y', 10, 4))
        body.append(k.capsule('pony', (0, -0.27, HZ + 0.17), (0.02, -0.36, HZ - 0.12), 0.085, hair, 0.04, 8))
        body.append(k.ball('bow_l', (0.07, 0.03, 0.05), (-0.07, -0.27, HZ + 0.2), trim, 8, 4))
        body.append(k.ball('bow_r', (0.07, 0.03, 0.05), (0.07, -0.27, HZ + 0.2), trim, 8, 4))
        visor = mat('Visor', 0x8E4FD6, 0.45)
        body.append(k.torus('visor_band', 0.262, 0.022, (0, -0.02, HZ + 0.15), visor, 'Z', 18, 4, (1, 0.98, 1)))
        body.append(k.box('visor_peak', (0.34, 0.17, 0.02), (0, 0.28, HZ + 0.14), visor, 0.01, rot=(-0.15, 0, 0)))
        frk = mat('Freckle', 0xC27A52)
        for sx in (-1, 1):
            for dx, dz in ((0.12, -0.04), (0.15, -0.06), (0.11, -0.07)):
                x = sx * dx
                body.append(k.ball('freckle', 0.009, (x, face_y(x, HZ + dz) + 0.001, HZ + dz), frk, 5, 3))
        # spinner's swirl on the chest
        cy2 = chest(0, 0.95)
        pts = [(0.012 * t * math.cos(t * 0.9), cy2 + 0.008, 0.95 + 0.012 * t * math.sin(t * 0.9)) for t in [i * 0.5 for i in range(1, 16)]]
        for a, b in zip(pts, pts[1:]):
            body.append(k.tube('swirl', a, b, 0.012, trim, 5))
        body.append(k.label('number', '7', 0.22, '-Y', (0, 0.98), -back(0, 0.98) + 0.004, trim))
    elif kit == 'nana':
        # Nana Googly: white bun, specs, a lilac cardigan with pearls; knitting needles in her bun
        body.append(k.ball('hair', (0.265, 0.258, 0.23), (0, -0.04, HZ + 0.09), hair, 14, 8))
        body.append(k.lumpy(k.ico('bun', 0.13, (0, -0.15, HZ + 0.3), hair, 2), 0.012, 4))
        needle = mat('Needle', 0xE4002B, 0.4)
        body.append(k.tube('needle1', (-0.16, -0.12, HZ + 0.22), (0.16, -0.2, HZ + 0.42), 0.012, needle, 5))
        body.append(k.tube('needle2', (0.16, -0.12, HZ + 0.24), (-0.14, -0.22, HZ + 0.44), 0.012, mat('Needle2', 0x1F8FE0, 0.4), 5))
        frame = mat('Glasses', 0x6B2A3A, 0.4)
        lens = mat('Lens', 0xDDEEFF, 0.1)
        gz = HZ + 0.02
        for sx in (-1, 1):
            body.append(k.torus('glasses', 0.066, 0.011, (sx * 0.092, face_y(0.092, gz) + 0.03, gz), frame, 'Y', 14, 4))
            body.append(k.tube('glasses_arm', (sx * 0.15, face_y(0.15, gz) + 0.02, gz), (sx * 0.245, -0.02, gz), 0.008, frame, 4))
        body.append(k.box('bridge', (0.06, 0.012, 0.012), (0, face_y(0, gz) + 0.03, gz + 0.01), frame))
        cy2 = chest(0, 1.0)
        blouse = mat('Blouse', 0xF7EFE6)
        body.append(k.poly('blouse', [(-0.08, cy2 + 0.004, 1.215), (0.08, cy2 + 0.004, 1.215), (0.06, cy2 + 0.006, 0.72), (-0.06, cy2 + 0.006, 0.72)], blouse, (0, 1, 0)))
        pearl = mat('Pearl', 0xFFF8F0, 0.2)
        for i in range(9):
            a = math.radians(200 + i * 17.5)
            body.append(k.ball('pearl', 0.022, (0.11 * math.cos(a), cy2 + 0.01 - 0.02 * abs(math.sin(a)), 1.2 + 0.13 * math.sin(a)), pearl, 6, 4))
        btn = mat('Button', 0xFFC526, 0.4)
        for i in range(4):
            body.append(k.ball('button', 0.018, (0.085, cy2 + 0.01, 1.12 - i * 0.11), btn, 6, 3))
        body.append(k.label('number', '80', 0.18, '-Y', (0, 0.98), -back(0, 0.98) + 0.004, mat('Number', 0x6B3A78)))
    elif kit in ('fielder', 'keeper'):
        cap = mat('Cap', 0x1E6E3A, 0.55)
        body.append(k.ball('hair', (0.256, 0.246, 0.2), (0, -0.04, HZ + 0.06), hair, 12, 6))
        body.append(k.ball('cap', (0.27, 0.265, 0.16), (0, -0.01, HZ + 0.12), cap, 16, 8))
        body.append(k.box('cap_peak', (0.3, 0.2, 0.025), (0, 0.27, HZ + 0.12), cap, 0.01, rot=(-0.12, 0, 0)))
        body.append(k.ball('cap_button', 0.025, (0, -0.01, HZ + 0.28), cap, 6, 4))
        body.append(k.label('crest', 'D', 0.09, '+Y', (0, HZ + 0.17), face_y(0, HZ + 0.17) + 0.06, mat('Gold', 0xFFC526, 0.3, metallic=0.4)))
    elif kit == 'umpire':
        hat = mat('UmpHat', 0xF7F5EF, 0.6)
        body.append(k.ball('hair', (0.256, 0.246, 0.2), (0, -0.04, HZ + 0.04), hair, 12, 6))
        body.append(k.cyl('brim', 0.36, 0.025, (0, 0, HZ + 0.15), hat, verts=20))
        body.append(k.ball('crown', (0.24, 0.235, 0.16), (0, 0, HZ + 0.18), hat, 14, 6))
        body.append(k.cyl('hatband', 0.242, 0.04, (0, 0, HZ + 0.2), dark, verts=16))
        # long white coat over dark trousers
        body.append(k.cyl('coat_skirt', 0.25, 0.3, (0, 0, 0.56), top, r2=0.29, verts=14))
        body[-1].scale = (1, 0.74, 1); k._apply(body[-1])
        cy2 = chest(0, 1.0)
        for i in range(3):
            body.append(k.ball('button', 0.018, (0.0, cy2 + 0.01, 1.08 - i * 0.12), dark, 6, 3))
        body.append(k.poly('tie', [(-0.03, cy2 + 0.006, 1.21), (0.03, cy2 + 0.006, 1.21), (0, cy2 + 0.008, 1.0)], dark, (0, 1, 0)))

    name = 'SLG_' + key.capitalize()
    out = [k.join(name + '_body', body, (0, 0, HIP[2]))]
    for sx, tag in ((-1, 'l'), (1, 'r')):
        out.append(k.join(f'{name}_leg_{tag}', legs_[sx], (sx * HIP[0], HIP[1], HIP[2])))
        out.append(k.join(f'{name}_arm_{tag}', arms[sx], (sx * SHOULDER[0], SHOULDER[1], SHOULDER[2])))
    if bat:
        out.append(k.join(f'{name}_bat', bat, (0, 0, 0)))
    return out


if __name__ == '__main__':
    todo = [a for a in sys.argv[1:] if a in PEOPLE] or list(PEOPLE)
    for key in todo:
        objs = person(key)
        total, dims = k.report(objs)
        print(key, 'triangles', total, 'size', dims)
        save_and_export('slg_' + key, objs)
        if '--render' in sys.argv:
            out = os.path.join(ROOT, 'art', 'renders')
            k.render(os.path.join(out, f'{key}_front.png'), objs, view=(-22, 8), size=(360, 600), margin=1.02, samples=12)
            k.render(os.path.join(out, f'{key}_back.png'), objs, view=(160, 12), size=(360, 600), margin=1.02, samples=12)
