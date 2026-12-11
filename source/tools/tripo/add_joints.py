"""Add bones the game needs to a Tripo-rigged GLB's skin when Tripo left them out (no weights on them).

Tripo's auto-rig drops bones from the skin that carry no weights (Nana's left mitten is weighted to her forearm,
so mixamorig:LeftHand is missing). The game's Puppet needs every limb bone, so this adds each missing one as a
joint with the inverse bind matrix of its rest pose. Nothing it adds moves a vertex.

Usage: python3 tools/tripo/add_joints.py <in.glb> <out.glb>
"""
import json, struct, sys
import numpy as np

NEED = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg',
        'RightFoot', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand']


def read(path):
    b = open(path, 'rb').read()
    jl = struct.unpack('<I', b[12:16])[0]
    js = json.loads(b[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack('<I', b[o:o + 4])[0]
    return js, bytearray(b[o + 8:o + 8 + bl])


def write(path, js, blob):
    while len(blob) % 4: blob += b'\0'
    j = json.dumps(js, separators=(',', ':')).encode()
    while len(j) % 4: j += b' '
    js['buffers'][0]['byteLength'] = len(blob)
    j = json.dumps(js, separators=(',', ':')).encode()
    while len(j) % 4: j += b' '
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(blob))
    out += struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob)
    open(path, 'wb').write(out)


def local(n):
    if 'matrix' in n: return np.array(n['matrix'], dtype=np.float64).reshape(4, 4).T
    t = np.array(n.get('translation', [0, 0, 0]), dtype=np.float64)
    x, y, z, w = n.get('rotation', [0, 0, 0, 1])
    s = np.array(n.get('scale', [1, 1, 1]), dtype=np.float64)
    r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    m = np.eye(4); m[:3, :3] = r * s; m[:3, 3] = t
    return m


def main():
    js, blob = read(sys.argv[1])
    nodes = js['nodes']
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []): parent[c] = i
    def world(i):
        m = local(nodes[i])
        while i in parent:
            i = parent[i]; m = local(nodes[i]) @ m
        return m
    skin = js['skins'][0]
    joints = list(skin['joints'])
    names = {i: nodes[i].get('name', '').replace('mixamorig:', '') for i in range(len(nodes))}
    acc = js['accessors'][skin['inverseBindMatrices']]
    bv = js['bufferViews'][acc['bufferView']]
    off = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    ibm = np.frombuffer(bytes(blob[off:off + 64 * acc['count']]), dtype=np.float32).reshape(-1, 16).copy()
    # the bind shape (skinned vertices = joint world x inverse bind x vertex): same for every joint, taken from the first
    bind = world(joints[0]) @ ibm[0].reshape(4, 4).T.astype(np.float64)
    added = []
    for want in NEED:
        idx = [i for i, nm in names.items() if nm == want]
        if not idx or idx[0] in joints: continue
        joints.append(idx[0]); added.append(want)
        ibm = np.vstack([ibm, (np.linalg.inv(world(idx[0])) @ bind).T.reshape(16).astype(np.float32)])
    if not added:
        print(sys.argv[1], 'nothing to add'); write(sys.argv[2], js, blob); return
    while len(blob) % 4: blob += b'\0'
    start = len(blob); blob += ibm.astype('<f4').tobytes()
    js['bufferViews'].append({'buffer': 0, 'byteOffset': start, 'byteLength': ibm.size * 4})
    js['accessors'].append({'bufferView': len(js['bufferViews']) - 1, 'componentType': 5126, 'count': len(joints), 'type': 'MAT4'})
    skin['inverseBindMatrices'] = len(js['accessors']) - 1
    skin['joints'] = joints
    write(sys.argv[2], js, blob)
    print(sys.argv[1], 'added', added)


main()
