"""Bake Tripo's ready-made motion clips into a small file the game retargets onto every Tripo character (0.9.0).

Tripo Studio > Animate applies its preset clips (free) to one rigged character; Export (GLB, skeleton on,
"Number of Animations" > Select All, "stay in place" on) gives one GLB with every clip. This keeps only the motion:
for each body bone and frame, its WORLD rotation relative to the bind pose (D = W(t) * inverse(W_bind)), and the
hips' movement relative to the bind pose, divided by the bind hip height. src/render/motions.ts puts D onto any rig
with Mixamo bone names, whatever its own bone axes are, after lining up each bone's rest direction.

  python3 tools/tripo/bake_motions.py <export.glb> assets/anim/slg_motions.bin [fps 15] [max seconds 8]

File: 'SLGM' u32 json_len, json {bones, dirs, fps, clips:[{name, frames, len, loop}]}, padding to 4, then per clip:
frames x bones x 4 int16 (quaternion x,y,z,w * 32767), then frames x 3 int16 (hips delta / hipY * 8192).
"""
import json
import struct
import sys

import numpy as np

BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
         'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
         'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']
# the child each bone points at (its rest direction is bone -> child)
CHILD = {'Hips': 'Spine', 'Spine': 'Spine1', 'Spine1': 'Spine2', 'Spine2': 'Neck', 'Neck': 'Head', 'Head': None,
         'LeftShoulder': 'LeftArm', 'LeftArm': 'LeftForeArm', 'LeftForeArm': 'LeftHand', 'LeftHand': 'LeftHandMiddle1',
         'RightShoulder': 'RightArm', 'RightArm': 'RightForeArm', 'RightForeArm': 'RightHand', 'RightHand': 'RightHandMiddle1',
         'LeftUpLeg': 'LeftLeg', 'LeftLeg': 'LeftFoot', 'LeftFoot': 'LeftToeBase', 'LeftToeBase': None,
         'RightUpLeg': 'RightLeg', 'RightLeg': 'RightFoot', 'RightFoot': 'RightToeBase', 'RightToeBase': None}
LOOPS = {'run', 'walk', 'idle', 'cheer', 'clap', 'dance_02', 'warm_up', 'laugh_01'}
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def qmul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def qinv(a):
    return a * np.array([-1, -1, -1, 1.0])


def qrot(q, v):
    p = np.concatenate([v, np.zeros(v.shape[:-1] + (1,))], -1)
    return qmul(qmul(q, p), qinv(q))[..., :3]


def mat_to_q(m):
    m = m[:3, :3] / np.linalg.norm(m[:3, :3], axis=0)
    t = np.trace(m)
    if t > 0:
        s = np.sqrt(t + 1) * 2
        q = [(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4]
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = np.sqrt(1 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
        q = [s / 4, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s, (m[2, 1] - m[1, 2]) / s]
    elif m[1, 1] > m[2, 2]:
        s = np.sqrt(1 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
        q = [(m[0, 1] + m[1, 0]) / s, s / 4, (m[1, 2] + m[2, 1]) / s, (m[0, 2] - m[2, 0]) / s]
    else:
        s = np.sqrt(1 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
        q = [(m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, s / 4, (m[1, 0] - m[0, 1]) / s]
    q = np.array(q); return q / np.linalg.norm(q)


def main():
    src, out = sys.argv[1], sys.argv[2]
    fps = float(sys.argv[3]) if len(sys.argv) > 3 else 15
    max_s = float(sys.argv[4]) if len(sys.argv) > 4 else 8
    b = open(src, 'rb').read()
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    bin0 = 20 + jl + 8

    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
        n = NC[a['type']]; dt = CT[a['componentType']]
        off = bin0 + v.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = v.get('byteStride', 0)
        item = np.dtype(dt).itemsize * n
        if stride and stride != item:
            raw = np.frombuffer(b, np.uint8, a['count'] * stride, off).reshape(a['count'], stride)[:, :item]
            x = np.frombuffer(raw.tobytes(), dt).reshape(a['count'], n)
        else:
            x = np.frombuffer(b, dt, a['count'] * n, off).reshape(a['count'], n)
        x = x.astype(np.float64)
        if a.get('normalized'):
            x = x / {np.int8: 127, np.uint8: 255, np.int16: 32767, np.uint16: 65535}[dt]
        return x

    nodes = j['nodes']
    name = lambda i: nodes[i].get('name', '').replace('mixamorig:', '')
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []): parent[c] = i
    skin = j['skins'][0]
    joints = skin['joints']
    ibm = acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)   # column-major
    by = {name(i): k for k, i in enumerate(joints)}
    jnode = {name(i): i for i in joints}
    bindW = {nm: np.linalg.inv(ibm[k]) for nm, k in by.items()}
    bindQ = {nm: mat_to_q(m) for nm, m in bindW.items()}
    bindP = {nm: m[:3, 3] for nm, m in bindW.items()}
    hipY = bindP['Hips'][1]
    dirs = []
    for nm in BONES:
        c = CHILD[nm]
        if c and c in bindP:
            d = bindP[c] - bindP[nm]
        else:   # ends: keep pointing the way the parent points
            d = qrot(bindQ[nm], np.array([0, 1.0, 0]))
        dirs.append((d / np.linalg.norm(d)).round(5).tolist())
    rest = {}
    for i in range(len(nodes)):
        n = nodes[i]
        if 'matrix' in n:
            m = np.array(n['matrix']).reshape(4, 4).T
            rest[i] = (m[:3, 3].copy(), mat_to_q(m))
        else:
            rest[i] = (np.array(n.get('translation', [0, 0, 0.0])), np.array(n.get('rotation', [0, 0, 0, 1.0])))

    def chain(i):
        c = []
        while i is not None:
            c.append(i); i = parent.get(i)
        return c[::-1]

    header = {'bones': BONES, 'dirs': dirs, 'fps': fps, 'clips': []}
    blobs = []
    for a in j['animations']:
        nm = a['name']
        tracks = {}
        tmax = 0
        for ch in a['channels']:
            s = a['samplers'][ch['sampler']]
            ti = acc(s['input'])[:, 0]; vo = acc(s['output'])
            tmax = max(tmax, ti[-1])
            tracks[(ch['target']['node'], ch['target']['path'])] = (ti, vo)
        length = min(tmax, max_s)
        frames = max(2, int(round(length * fps)) + 1)
        ts = np.linspace(0, length, frames)

        def sample(node, path, default):
            tr = tracks.get((node, path))
            if tr is None: return np.tile(default, (frames, 1))
            ti, vo = tr
            if path == 'rotation':
                out = np.zeros((frames, 4))
                for f, t in enumerate(ts):
                    k = np.searchsorted(ti, t) - 1
                    k = min(max(k, 0), len(ti) - 2) if len(ti) > 1 else 0
                    if len(ti) == 1: out[f] = vo[0]; continue
                    u = np.clip((t - ti[k]) / max(1e-9, ti[k + 1] - ti[k]), 0, 1)
                    q0, q1 = vo[k], vo[k + 1]
                    if np.dot(q0, q1) < 0: q1 = -q1
                    q = q0 * (1 - u) + q1 * u
                    out[f] = q / np.linalg.norm(q)
                return out
            return np.stack([np.interp(ts, ti, vo[:, c]) for c in range(vo.shape[1])], -1)

        world = {}
        def W(i):
            if i in world: return world[i]
            p = parent.get(i)
            tq = sample(i, 'rotation', rest[i][1]); tp = sample(i, 'translation', rest[i][0])
            if p is None:
                world[i] = (tp, tq)
            else:
                pp, pq = W(p)
                world[i] = (pp + qrot(pq, tp), qmul(pq, tq))
            return world[i]

        q_out = np.zeros((frames, len(BONES), 4))
        for bi, bn in enumerate(BONES):
            _, wq = W(jnode[bn])
            d = qmul(wq, qinv(bindQ[bn])[None])
            d = d / np.linalg.norm(d, axis=-1, keepdims=True)
            d[d[:, 3] < 0] *= -1
            q_out[:, bi] = d
        hp, _ = W(jnode['Hips'])
        dh = (hp - bindP['Hips'][None]) / hipY
        blobs.append((np.round(q_out * 32767).astype('<i2').tobytes(), np.round(np.clip(dh * 8192, -32767, 32767)).astype('<i2').tobytes()))
        header['clips'].append({'name': nm.replace('defeat_02', 'defeat'), 'frames': frames, 'len': round(float(length), 4), 'loop': nm in LOOPS})
        print(f'{nm:16s} {tmax:6.2f}s -> {length:5.2f}s {frames} frames, hips dy {dh[:, 1].min():+.2f}..{dh[:, 1].max():+.2f}')
    hj = json.dumps(header, separators=(',', ':')).encode()
    hj += b' ' * ((4 - len(hj) % 4) % 4)
    with open(out, 'wb') as f:
        f.write(b'SLGM' + struct.pack('<I', len(hj)) + hj)
        for q, h in blobs: f.write(q + h)
    print('wrote', out, sum(len(q) + len(h) for q, h in blobs) + len(hj) + 8, 'bytes')


if __name__ == '__main__':
    main()
