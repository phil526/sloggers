"""Give a Tripo-rigged GLB fresh skin weights from Blender's bone heat ("automatic weights").

Tripo's auto-rig weighted Nana's cardigan, head and even her far leg partly to her arms, so raising an arm pulled a
dark sheet of skin from her hand down to her knee. This keeps the GLB exactly as it is (nodes, bones, bind
matrices, UVs, texture) and only swaps JOINTS_0 / WEIGHTS_0: Blender works out bone-heat weights on the same
mesh, each original vertex takes the weights of the Blender vertex at its position, top 4 bones, normalised.
Finger and end bones do not deform (the hands are mittens).

Usage: bvenv/bin/python tools/tripo/reweight.py <in.glb> <out.glb> [--arm-x X --arm-top Z]

--arm-x/--arm-top (model units, Blender Z-up): below arm-top, a vertex nearer the middle than arm-x is body and
loses any arm weight; one further out is arm and keeps only arm weight. Bone heat alone bleeds the arms into the
cardigan wherever the arms were modelled touching it. Nana: --arm-x 0.118 --arm-top 0.56 (from a cross-section
count of her vertices: a clear gap between body and arm at x 0.12-0.15 below the elbow).
"""
import json, struct, sys
import numpy as np
import bpy
from mathutils import kdtree

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
opt = {}
while argv and argv[-2].startswith('--'):
    opt[argv[-2][2:]] = float(argv[-1]); argv = argv[:-2]
src, dst = argv[-2], argv[-1]

DEFORM = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
          'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
          'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']


def read(path):
    b = open(path, 'rb').read()
    jl = struct.unpack('<I', b[12:16])[0]
    js = json.loads(b[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack('<I', b[o:o + 4])[0]
    return js, bytearray(b[o + 8:o + 8 + bl])


def write(path, js, blob):
    while len(blob) % 4: blob += b'\0'
    js['buffers'][0]['byteLength'] = len(blob)
    j = json.dumps(js, separators=(',', ':')).encode()
    while len(j) % 4: j += b' '
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(blob))
    out += struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob)
    open(path, 'wb').write(out)


def accessor(js, blob, i):
    a = js['accessors'][i]; bv = js['bufferViews'][a['bufferView']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    dt = {5126: '<f4', 5121: 'u1', 5123: '<u2', 5125: '<u4'}[a['componentType']]
    size = np.dtype(dt).itemsize * n
    stride = bv.get('byteStride', size)
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    raw = np.frombuffer(bytes(blob[off:off + stride * a['count']]), dtype='u1').reshape(a['count'], stride)[:, :size]
    return np.ascontiguousarray(raw).view(dt).reshape(a['count'], n)


# ---- Blender: bone heat on the same mesh
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
me = max([o for o in bpy.data.objects if o.type == 'MESH'], key=lambda o: len(o.data.vertices))
for b in arm.data.bones: b.use_deform = b.name.replace('mixamorig:', '') in DEFORM
me.vertex_groups.clear()
for m in list(me.modifiers): me.modifiers.remove(m)
mw = me.matrix_world.copy()
me.parent = None; me.matrix_world = mw
bpy.ops.object.select_all(action='DESELECT')
me.select_set(True); arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
names = {g.index: g.name.replace('mixamorig:', '') for g in me.vertex_groups}
empty = [n for n in DEFORM if not any(n == v for v in names.values())]
tree = kdtree.KDTree(len(me.data.vertices))
for v in me.data.vertices: tree.insert(v.co, v.index)  # mesh local space = glTF mesh space (Y-up turned to Z-up)
tree.balance()
vw = [{names[g.group]: g.weight for g in v.groups if g.weight > 0} for v in me.data.vertices]
ARM = ('Arm', 'ForeArm', 'Hand')
def is_arm(n, side=None):
    return n.endswith(ARM) and (side is None or n.startswith(side))
if 'arm-x' in opt:
    ax, top = opt['arm-x'], opt.get('arm-top', 9)
    moved = 0
    lx = (arm.matrix_world @ arm.data.bones['mixamorig:LeftArm'].head_local).x
    print('left arm x', round(lx, 3))
    # skin-coloured vertices low down are the hands (the clothes cover everything else there): they go with the
    # arm even where the hand was modelled pressed into the trousers
    skin = np.zeros(len(me.data.vertices), dtype=bool)
    img = None
    for slot in me.material_slots:
        for nd in (slot.material.node_tree.nodes if slot.material and slot.material.node_tree else []):
            if nd.type == 'TEX_IMAGE' and nd.image: img = nd.image
    if img is not None and me.data.uv_layers:
        W, H = img.size
        px = np.empty(W * H * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(H, W, 4)
        uv = me.data.uv_layers.active.data
        col = np.zeros((len(me.data.vertices), 3)); cnt = np.zeros(len(me.data.vertices))
        for lp in me.data.loops:
            u, vv = uv[lp.index].uv
            c = px[min(H - 1, max(0, int(vv * H))), min(W - 1, max(0, int(u * W)))]
            col[lp.vertex_index] += c[:3]; cnt[lp.vertex_index] += 1
        col /= np.maximum(1, cnt)[:, None]
        r, g, b = col[:, 0], col[:, 1], col[:, 2]
        skin = (r > 0.3) & (g < r * 0.62) & (b < r * 0.8)   # Nana: hands r .57 g .27 b .35, trousers r .94 g .73 b .52
        print('skin vertices', int(skin.sum()))
        if 'probe' in opt:
            for nm, pt in (('hand', (-0.151, -0.019, 0.402)), ('thigh', (0.06, -0.06, 0.22)), ('thigh2', (-0.07, -0.05, 0.27))):
                cs = [col[v.index] for v in me.data.vertices if ((me.matrix_world @ v.co) - __import__('mathutils').Vector(pt)).length < 0.035]
                print(nm, len(cs), np.round(np.mean(cs, axis=0), 3) if cs else None, np.round(np.percentile(np.array(cs), [10, 90], axis=0), 2).tolist() if cs else None)
    for v, w in zip(me.data.vertices, vw):
        wp = me.matrix_world @ v.co; x, z = wp.x, wp.z  # world, where the bones were measured
        side, other = ('Left', 'Right') if x > 0 else ('Right', 'Left')
        for n in [n for n in w if is_arm(n, other)]: del w[n]
        if skin[v.index] and z < opt.get('hand-top', 0.46):
            keep = {n: x2 for n, x2 in w.items() if is_arm(n, side)}
            w.clear(); w.update(keep or {side + 'Hand': 1.0}); moved += 1
            continue
        if z < top:
            if abs(x) < ax: drop = [n for n in w if is_arm(n)]
            else: drop = [n for n in w if not is_arm(n)]
            if drop and len(drop) < len(w):
                for n in drop: del w[n]
                moved += 1
            elif drop and abs(x) < ax:  # all arm: give it to the body bone it sits beside
                for n in drop: del w[n]
                w['Spine' if z > 0.42 else side + 'UpLeg'] = 1.0; moved += 1
        if not w:  # it only had the far arm: give it to the body bone at its height
            w['Head' if z > 0.64 else 'Spine2' if z > 0.5 else 'Spine' if z > 0.42 else side + ('UpLeg' if z > 0.2 else 'Leg')] = 1.0
            moved += 1
    print('lateral split moved', moved, 'vertices')
unweighted = sum(1 for w in vw if not w)
print('heat: groups', len(names), 'vertices with no weight', unweighted, 'bones with none', empty)

# ---- glTF: write the new weights in
js, blob = read(src)
nodes = js['nodes']
skin = js['skins'][0]
jidx = {nodes[j].get('name', '').replace('mixamorig:', ''): k for k, j in enumerate(skin['joints'])}
total = 0
far = 0.0
for mesh in js['meshes']:
    for prim in mesh['primitives']:
        at = prim['attributes']
        if 'JOINTS_0' not in at: continue
        pos = accessor(js, blob, at['POSITION']).astype(np.float64)
        old_j = accessor(js, blob, at['JOINTS_0']); old_w = accessor(js, blob, at['WEIGHTS_0'])
        jo = np.zeros((len(pos), 4), dtype='<u2'); wo = np.zeros((len(pos), 4), dtype='<f4')
        for i, p in enumerate(pos):
            co, k, d = tree.find((p[0], -p[2], p[1]))  # glTF Y-up -> Blender Z-up
            w = vw[k]; far = max(far, d)
            if not w:  # nothing from the heat: keep Tripo's
                jo[i] = old_j[i]; ow = old_w[i].astype(np.float64)
                if old_w.dtype != np.float32: ow /= 255.0 if old_w.dtype == np.uint8 else 65535.0
                wo[i] = ow / max(1e-9, ow.sum()); continue
            top = sorted(w.items(), key=lambda t: -t[1])[:4]
            s = sum(t[1] for t in top)
            for c, (n, x) in enumerate(top):
                jo[i, c] = jidx[n]; wo[i, c] = x / s
        total += len(pos)
        for key, arr, ct in (('JOINTS_0', jo, 5123), ('WEIGHTS_0', wo, 5126)):
            while len(blob) % 4: blob += b'\0'
            start = len(blob); blob += arr.tobytes()
            js['bufferViews'].append({'buffer': 0, 'byteOffset': start, 'byteLength': arr.nbytes})
            js['accessors'].append({'bufferView': len(js['bufferViews']) - 1, 'componentType': ct, 'count': len(arr), 'type': 'VEC4'})
            at[key] = len(js['accessors']) - 1
write(dst, js, blob)
print('reweighted', total, 'max match distance', round(far, 5), 'vertices ->', dst)
