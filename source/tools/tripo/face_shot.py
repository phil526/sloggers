"""Front close-up of a Tripo character's head in its rest pose, for placing the face kit (blinks, mouths).

Writes <out>.png (the head, textured, seen from the front) and <out>.npz (which triangle each pixel shows, and the
head bone's rest matrix), so face_pick.py can turn picked pixels into points in the head bone's own space.

Usage: python3 tools/tripo/face_shot.py <raw tripo glb> <out stem> [size=512]
"""
import io, json, struct, sys
import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, __file__.rsplit('/', 1)[0])
from add_joints import read, local  # noqa: E402

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def acc(js, blob, i):
    a = js['accessors'][i]; v = js['bufferViews'][a['bufferView']]
    off = v.get('byteOffset', 0) + a.get('byteOffset', 0); n = NC[a['type']]; dt = np.dtype(COMP[a['componentType']])
    stride = v.get('byteStride', n * dt.itemsize)
    raw = np.frombuffer(bytes(blob[off:off + stride * (a['count'] - 1) + n * dt.itemsize]), dtype=np.uint8)
    out = np.lib.stride_tricks.as_strided(raw, shape=(a['count'], n * dt.itemsize), strides=(stride, 1)).copy()
    return out.view(dt).reshape(a['count'], n)


def main():
    src, stem = sys.argv[1], sys.argv[2]
    size = int(sys.argv[3]) if len(sys.argv) > 3 else 512
    js, blob = read(src)
    nodes = js['nodes']; parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []): parent[c] = i
    def world(i):
        m = local(nodes[i])
        while i in parent: i = parent[i]; m = local(nodes[i]) @ m
        return m
    skin = js['skins'][0]
    ibm = acc(js, blob, skin['inverseBindMatrices']).astype(np.float64)
    bind = world(skin['joints'][0]) @ ibm[0].reshape(4, 4).T
    name = {nodes[i].get('name', '').replace('mixamorig:', ''): i for i in range(len(nodes))}
    head, neck = world(name['Head']), world(name['Neck'])
    prim = js['meshes'][0]['primitives'][0]
    P = acc(js, blob, prim['attributes']['POSITION']).astype(np.float64)
    UV = acc(js, blob, prim['attributes']['TEXCOORD_0']).astype(np.float64)
    I = acc(js, blob, prim['indices']).reshape(-1, 3).astype(np.int64)
    P = (bind @ np.c_[P, np.ones(len(P))].T).T[:, :3]
    img = js['images'][js['textures'][js['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']]
    v = js['bufferViews'][img['bufferView']]; o = v.get('byteOffset', 0)
    tex = np.asarray(Image.open(io.BytesIO(bytes(blob[o:o + v['byteLength']]))).convert('RGB'))
    th, tw = tex.shape[:2]
    ny = neck[1, 3]; hy = P[:, 1].max()
    cx = head[0, 3]
    half = (hy - ny) * 0.62
    cy = ny + (hy - ny) * 0.5
    tri = P[I]                                   # (n,3,3)
    keep = (tri[:, :, 1].min(1) > ny - 0.02) & (np.abs(tri[:, :, 0].mean(1) - cx) < half * 1.2)
    # front-facing only (normal toward +Z)
    nrm = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    keep &= nrm[:, 2] > 0
    ids = np.nonzero(keep)[0]
    order = ids[np.argsort(tri[ids, :, 2].mean(1))]
    im = Image.new('RGB', (size, size), (40, 40, 48)); idim = Image.new('I', (size, size), -1)
    d = ImageDraw.Draw(im); di = ImageDraw.Draw(idim)
    def px(p): return ((p[0] - cx + half) / (2 * half) * size, (cy + half - p[1]) / (2 * half) * size)
    for t in order:
        uv = UV[I[t]].mean(0)
        col = tuple(int(c) for c in tex[min(th - 1, int(uv[1] * th)), min(tw - 1, int(uv[0] * tw))])
        poly = [px(tri[t, k]) for k in range(3)]
        d.polygon(poly, fill=col); di.polygon(poly, fill=int(t))
    im.save(stem + '.png')
    np.savez(stem + '.npz', ids=np.asarray(idim, dtype=np.int64), head=head, tri=tri, uv=UV[I], tex=tex,
             frame=np.array([cx, cy, half, size]))
    print(stem, 'head at', head[:3, 3].round(3), 'neck y', round(ny, 3), 'top', round(hy, 3))


main()
