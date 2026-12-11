"""Turn picked pixels on face_shot.py's close-ups into the face kit table (src/render/faces-data.ts).

Usage: python3 tools/tripo/face_pick.py <shots dir> <out.ts>
PICKS below: per character, the two eyes (pixel centres), eye radius in pixels, and the mouth centre + width,
read off the 512 px close-ups by eye.
"""
import json, sys
import numpy as np

PICKS = {
    'ravi':    {'eyes': [(218, 247), (292, 247)], 'r': 24, 'mouth': (255, 318), 'mw': 74},
    'tilly':   {'eyes': [(211, 283), (310, 283)], 'r': 27, 'mouth': (256, 357), 'mw': 78},
    'nana':    {'eyes': [(204, 265), (306, 265)], 'r': 28, 'mouth': (261, 343), 'mw': 84},
    'fielder': {'eyes': [(210, 265), (298, 265)], 'r': 24, 'mouth': (250, 340), 'mw': 70},
    'keeper':  {'eyes': [(221, 231), (303, 231)], 'r': 24, 'mouth': (258, 324), 'mw': 80},
    'umpire':  {'eyes': [(216, 240), (292, 240)], 'r': 22, 'mouth': (253, 313), 'mw': 70},
}


def main():
    d, out = sys.argv[1], sys.argv[2]
    table = {}
    for k, pk in PICKS.items():
        z = np.load(f'{d}/{k}.npz')
        ids, head, tri, uv, tex = z['ids'], z['head'], z['tri'], z['uv'], z['tex']
        cx, cy, half, size = z['frame']
        m = 2 * half / size
        inv = np.linalg.inv(head)
        def surf(p):
            x, y = int(p[0]), int(p[1])
            for r in range(0, 12):
                t = ids[y - r:y + r + 1, x - r:x + r + 1].ravel(); t = t[t >= 0]
                if len(t): break
            t = int(np.bincount(t).argmax())
            wx = cx - half + p[0] * m; wy = cy + half - p[1] * m
            a, b, c = tri[t]
            n = np.cross(b - a, c - a); n /= np.linalg.norm(n)
            wz = a[2] - (n[0] * (wx - a[0]) + n[1] * (wy - a[1])) / n[2]   # point on the triangle's plane
            return np.array([wx, wy, wz]), t
        def loc(w): return (inv @ np.r_[w, 1])[:3]
        def col(t):
            u = uv[t].mean(0); th, tw = tex.shape[:2]
            return tex[min(th - 1, int(u[1] * th)), min(tw - 1, int(u[0] * tw))]
        eyes = [loc(surf(e)[0]) for e in pk['eyes']]
        mouth = loc(surf(pk['mouth'])[0])
        # skin: the bridge of the nose, between and just under the eyes
        (ax, ay), (bx, by) = pk['eyes']
        cs = [col(surf(((ax + bx) / 2 + dx, (ay + by) / 2 + pk['r'] * 1.0 + dy))[1]) for dx in (-6, 0, 6) for dy in (-4, 0, 4)]
        skin = np.mean(cs, 0).astype(int)
        fwd = inv[:3, :3] @ np.array([0, 0, 1.0]); fwd /= np.linalg.norm(fwd)
        up = inv[:3, :3] @ np.array([0, 1.0, 0]); up /= np.linalg.norm(up)
        table[k] = {'eyes': [[round(float(v), 4) for v in e] for e in eyes], 'eyeR': round(pk['r'] * m, 4),
                    'mouth': [round(float(v), 4) for v in mouth], 'mouthW': round(pk['mw'] * m, 4),
                    'skin': '#%02x%02x%02x' % tuple(skin), 'fwd': [round(float(v), 4) for v in fwd],
                    'up': [round(float(v), 4) for v in up]}
    src = ('// Made by tools/tripo/face_pick.py from the Tripo models in their rest pose: where each face kit sits,\n'
           '// in the head bone\'s own space (model units; the Puppet scales the whole model).\n'
           'export interface FaceData { eyes: [number, number, number][]; eyeR: number; mouth: [number, number, number]; '
           'mouthW: number; skin: string; fwd: [number, number, number]; up: [number, number, number] }\n'
           'export const FACES: Record<string, FaceData> = ' + json.dumps(table, indent=1) + ' as Record<string, FaceData>;\n')
    open(out, 'w').write(src)
    print(src)


main()
