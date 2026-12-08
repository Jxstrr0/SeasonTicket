"""Builds the office visitors from MakeHuman (CC0): a man in a suit and tie and a woman in a
blouse and skirt, each hung on its own Quaternius skeleton from people.glb, in Blender (the
`bpy` Python module, with MPFB: run people-setup.py once first).

    node build-visitors.mjs extract <work-dir>        people.glb -> <work-dir>/body_m.json, body_f.json
    .venv/bin/python visitors-body.py <work-dir>      the two    -> visitor_m.json, visitor_f.json
    node build-visitors.mjs pack <work-dir>           the two    -> people.glb

The fitting is players-body.py's (each MakeHuman bone posed onto the matching old joint, the
head placed by the old skull so the hair pieces still sit on it), and so is the thinning.
The clothes are MakeHuman's own (male_elegantsuit01, female_elegantsuit01, shoes), fitted by
MPFB; skin wholly under them is cut away so it can never poke through.

Each vertex carries its part in the red of its colour and a shade in the green (the
garment's texture, so folds and lapels show; the tie is flat), which visitors.ts turns into the
visitor's outfit: PART below.
"""

from __future__ import annotations

import importlib.util
import json
import math
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import bpy  # noqa: E402  (before bmesh and mathutils)
import bmesh  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402
from mathutils.kdtree import KDTree  # noqa: E402

import people_lib as L  # noqa: E402

_spec = importlib.util.spec_from_file_location("players_body", HERE / "players-body.py")
PB = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(PB)

# Part numbers visitors.ts reads (VISITOR_PAINT there).
PART = {"skin": 0, "jacket": 1, "shirt": 2, "trousers": 3, "shoes": 4, "tie": 5, "eye": 6, "iris": 7, "brow": 8}

SPECS = {
    "m": {
        "gender": 1.0, "age": 0.55, "weight": 0.58, "muscle": 0.45, "height": 0.6, "proportions": 0.55,
        "race": {"african": 0.2, "asian": 0.2, "caucasian": 0.6}, "skin": "middleage_caucasian_male",
        "eyesMesh": "high-poly", "clothes": [("male_elegantsuit01", "top"), ("shoes04", "shoes")],
    },
    "f": {
        "gender": 0.0, "age": 0.45, "weight": 0.5, "muscle": 0.4, "height": 0.55, "proportions": 0.6,
        "race": {"african": 0.2, "asian": 0.2, "caucasian": 0.6}, "skin": "young_caucasian_female",
        "eyesMesh": "high-poly", "clothes": [("female_elegantsuit01", "top"), ("shoes04", "shoes")],
    },
}
# Vertex budgets (one visitor is in the room at a time, seen from across the desk).
SKIN_VERTS = 5200
CLOTH_VERTS = 6500
SHOE_VERTS = 900
COVER = 0.03  # skin with a garment this close (metres) along its normal is cut away
SHIRT_LUM = 0.35  # a face of the jacket this bright in the texture is the shirt
TIE_X = 0.07  # the tie lies within this far of the middle of the chest (metres)
TIE_BLUE = 0.04  # and is this much bluer than red
TAIL = 0.03  # a skirt vertex this far below the hem's line is a stray (metres)
TUCK = 0.05  # how far in (metres) the trousers or skirt go where cloth lies over them
TUCK_REACH = 0.08  # cloth this close outside them counts as lying over them
HANG_KEEP = 0.95  # share of its own thigh's pull a skirt takes at its hem
HEM_BAND = 0.15  # over a jacket's (or blouse's) last this many metres up to the hem its weights change over
HANG_MID = 0.08  # across this far either side of the middle (metres) a skirt's two sides blend


def pixels(obj):
    """The object's diffuse texture as an (h, w, 4) float array, or None."""
    for n in obj.data.materials[0].node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image:
            im = n.image
            a = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)
            im.pixels.foreach_get(a)
            return a.reshape(im.size[1], im.size[0], 4)
    return None


def vertex_rgb(bm, tex):
    """Each vertex's texture colour (r, g, b, 0 to 1), from the UVs of the faces round it."""
    uv = bm.loops.layers.uv.active
    if tex is None or uv is None:
        return {v.index: (0.5, 0.5, 0.5) for v in bm.verts}
    h, w = tex.shape[:2]
    acc = {}
    for f in bm.faces:
        for lp in f.loops:
            u, v = lp[uv].uv
            px = tex[min(h - 1, max(0, int((v % 1) * h))), min(w - 1, max(0, int((u % 1) * w)))]
            s = acc.setdefault(lp.vert.index, [0.0, 0.0, 0.0, 0])
            for k in range(3):
                s[k] += float(px[k])
            s[3] += 1
    return {v.index: tuple(x / acc[v.index][3] for x in acc[v.index][:3]) if v.index in acc else (0.5, 0.5, 0.5)
            for v in bm.verts}


def brightness(c):
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def pack(me, names, joints, part_of, tex, soften=None):
    """positions, normals, weights, index and colours [part, shade, 0, 255] for one mesh.
    part_of(bm, rgb, tex) -> {vertex index: part}; soften(part, weights, joints, co, span, near) may move a hem's weights; span[part] is
    (hem, top), the heights of its lowest 5% and its top, and near(co) the weights of the
    nearest trouser (or skirt) vertex, already softened."""
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.normal_update()
    bm.verts.index_update()
    rgb = vertex_rgb(bm, tex)
    lum = {i: brightness(c) for i, c in rgb.items()}
    parts = part_of(bm, rgb, tex)
    tuck_under(bm, parts)
    n0 = len(bm.verts)
    parts = drop_tail(bm, parts)
    if len(bm.verts) != n0:
        lum = {i: brightness(c) for i, c in vertex_rgb(bm, tex).items()}
    # The shade: brightness against the middle of its own part, so a dark suit and a white
    # shirt both show their folds round the same mid-grey.
    mids = {}
    for p in set(parts.values()):
        vals = sorted(lum[i] for i, q in parts.items() if q == p)
        mids[p] = max(vals[len(vals) // 2], 1e-3)
    span = {}
    for p in set(parts.values()):
        zs = sorted(v.co.z for v in bm.verts if parts[v.index] == p)
        span[p] = (zs[len(zs) // 20], zs[-1])
    dl = bm.verts.layers.deform.verify()
    jidx = {n: i for i, n in enumerate(joints)}
    head = jidx["Head"]
    raw = {}
    for v in bm.verts:
        acc = {}
        for gi, wt in v[dl].items():
            n = names.get(gi, "")
            j = jidx.get(PB.UBC_NAME.get(n, n))
            if j is not None and wt > 0.001:
                acc[j] = acc.get(j, 0) + wt
        raw[v.index] = acc or {head: 1.0}
    # The trousers (or skirt) first, so the cloth over them can borrow their weights.
    low = [v for v in bm.verts if parts[v.index] == PART["trousers"]]
    if soften:
        for v in low:
            raw[v.index] = soften(PART["trousers"], raw[v.index], jidx, v.co, span, None)
    tree = None
    if low:
        tree = KDTree(len(low))
        for k, v in enumerate(low):
            tree.insert(v.co, k)
        tree.balance()

    def near(co):
        return raw[low[tree.find(co)[1]].index] if tree else None
    P, N, W, C = [], [], [], []
    for v in bm.verts:
        P.append(PB.back(v.co))
        N.append([round(c, 4) for c in (v.normal.x, v.normal.z, -v.normal.y)])
        p = parts[v.index]
        acc = raw[v.index]
        if soften and p != PART["trousers"]:
            acc = soften(p, acc, jidx, v.co, span, near)
        s = sum(acc.values())
        W.append([[j, round(x / s, 4)] for j, x in acc.items()])
        # The tie's stripes would show through any colour it is given, so it is flat (an open
        # collar paints it the shirt's colour).
        g = 0.5 if p == PART["tie"] else min(1.0, max(0.0, 0.5 * lum[v.index] / mids[p]))
        C.append([p, int(round(g * 255)), 0, 255])
    I = [v.index for f in bm.faces for v in f.verts]
    bm.free()
    return P, N, W, I, C


def islands(bm):
    """Lists of vertex indices, one per piece of cloth that hangs together."""
    seen, out = set(), []
    for v0 in bm.verts:
        if v0.index in seen:
            continue
        stack, group = [v0], []
        seen.add(v0.index)
        while stack:
            v = stack.pop()
            group.append(v)
            for e in v.link_edges:
                o = e.other_vert(v)
                if o.index not in seen:
                    seen.add(o.index)
                    stack.append(o)
        out.append(group)
    return out


def suit_parts(bm, rgb, tex):
    """Each piece of the suit: below the hips trousers (or the skirt), the rest the jacket (or
    the blouse); on the jacket, white faces in the texture are the shirt and navy ones down the
    middle of the chest the tie."""
    lum = {i: brightness(c) for i, c in rgb.items()}
    parts = {}
    for group in islands(bm):
        zs = [v.co.z for v in group]
        mz = sum(zs) / len(zs)
        p = "trousers" if mz < 0.95 else "jacket"
        L.log(f"  cloth piece: {len(group)} vertices, z {min(zs):.2f}-{max(zs):.2f} (mean {mz:.2f}) -> {p}")
        for v in group:
            parts[v.index] = PART[p]
    # The shirt and the tie are painted on the jacket's cloth, so each of its faces is tested by
    # its colour in the texture: the shirt is white, the tie navy with cream stripes (bluer than
    # the white shirt or the charcoal cloth). A vertex takes the part most of its faces have.
    uv = bm.loops.layers.uv.active
    if tex is None or uv is None:
        return parts
    face_part = {}
    for f in bm.faces:
        if any(parts[v.index] != PART["jacket"] for v in f.verts):
            continue
        r, g, b = face_rgb(f, uv, tex)
        if b - r > TIE_BLUE and abs(f.calc_center_median().x) < TIE_X:
            face_part[f] = PART["tie"]
        elif brightness((r, g, b)) > SHIRT_LUM:
            face_part[f] = PART["shirt"]
    for v in {v for f in face_part for v in f.verts}:
        votes = {}
        for f in v.link_faces:
            q = face_part.get(f, parts[v.index])
            votes[q] = votes.get(q, 0) + 1
        parts[v.index] = max(votes, key=lambda q: (votes[q], q != PART["jacket"]))
    tie = [f for f, q in face_part.items() if q == PART["tie"]]
    L.log(f"  tie: {len(tie)} faces, {sum(1 for p in parts.values() if p == PART['tie'])} vertices")
    return parts


def face_rgb(f, uv, tex):
    """A face's mean texture colour, from its middle and a point towards each corner."""
    h, w = tex.shape[:2]
    pts = [lp[uv].uv for lp in f.loops]
    mid = sum(pts, pts[0] * 0) / len(pts)
    acc = [0.0, 0.0, 0.0]
    samples = [mid] + [mid.lerp(p, 0.6) for p in pts]
    for q in samples:
        px = tex[min(h - 1, max(0, int((q.y % 1) * h))), min(w - 1, max(0, int((q.x % 1) * w)))]
        for k in range(3):
            acc[k] += float(px[k])
    return tuple(a / len(samples) for a in acc)


def drop_tail(bm, parts):
    """The skirt's fitted back seam leaves a strip hanging well below the hem; it goes. Any
    trouser or skirt vertex more than TAIL below the hem's line (its lowest 5%) is removed."""
    zs = sorted(v.co.z for v in bm.verts if parts.get(v.index) == PART["trousers"])
    if not zs:
        return parts
    line = zs[len(zs) // 20] - TAIL
    gone = [v for v in bm.verts if parts.get(v.index) == PART["trousers"] and v.co.z < line]
    if not gone:
        return parts
    keep = {v: parts[v.index] for v in bm.verts if v not in set(gone)}
    bmesh.ops.delete(bm, geom=gone, context="VERTS")
    bm.verts.index_update()
    L.log(f"  dropped {len(gone)} vertices hanging below the hem")
    return {v.index: p for v, p in keep.items()}


def tuck_under(bm, parts):
    """The trousers' (or skirt's) top, where the jacket (or blouse) lies over it, is drawn in a
    little, so a leg's swing never brings it out through the cloth on top."""
    top = [f for f in bm.faces if all(parts.get(v.index) in (PART["jacket"], PART["shirt"], PART["tie"]) for v in f.verts)]
    if not top:
        return
    tree = BVHTree.FromPolygons([v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in top])
    n = 0
    for v in bm.verts:
        if parts.get(v.index) != PART["trousers"]:
            continue
        hit = tree.ray_cast(v.co + v.normal * 0.001, v.normal, TUCK_REACH)
        if hit[0] is not None:
            v.co -= v.normal * TUCK
            n += 1
    L.log(f"  tucked {n} vertices under the cloth on top")


def hang(p, acc, jidx, co, span, near, borrow=False):
    """A skirt's own weights are uneven, which shows as a ragged hem once the legs move, so
    they are replaced: from all pelvis at the waist (and under the blouse) to HANG_KEEP of its
    own thigh at the hem, the two sides blending across the middle. Towards the hem a blouse
    hangs from the pelvis alone, and a jacket's skirts take the weights of the trousers just
    under them, so a swinging thigh moves both together rather than coming out through it."""
    pelvis = jidx["pelvis"]
    if p == PART["trousers"]:
        keep = HANG_KEEP
        left = min(1.0, max(0.0, 0.5 + co.x / (2 * HANG_MID)))  # Blender's +x is the person's left
        hem, top = span[p]
        t = min(1.0, max(0.0, (top - co.z) / max(top - hem, 1e-3))) ** 3  # slow at first
        out = {jidx["thigh_l"]: keep * t * left, jidx["thigh_r"]: keep * t * (1 - left), pelvis: 1.0 - keep * t}
        return {j: w for j, w in out.items() if w > 1e-4}
    if p != PART["jacket"] or near is None:
        return acc
    hem, _top = span[p]
    s_ = min(1.0, max(0.0, 1 - (co.z - hem) / HEM_BAND))
    if s_ <= 0:
        return acc
    # The man's jacket borrows the trousers' weights; the woman's blouse, over a skirt whose
    # weights are already smooth, hangs from the pelvis alone (borrowing ragged it).
    under = near(co) if borrow else {pelvis: 1.0}
    out = {}
    for j, w in acc.items():
        out[j] = out.get(j, 0) + w * (1 - s_)
    for j, w in under.items():
        out[j] = out.get(j, 0) + w * s_ / sum(under.values())
    return {j: w for j, w in out.items() if w > 1e-4}


def hang_jacket(p, acc, jidx, co, span, near):
    """The man's trousers keep their own weights; only his jacket's skirts borrow them."""
    return acc if p == PART["trousers"] else hang(p, acc, jidx, co, span, near, borrow=True)


def build(kind, work):
    ubc = json.loads((work / f"body_{kind}.json").read_text())
    joints = ubc["joints"]
    rig, regions = L.make_person(SPECS[kind])
    human = next(o for o in regions if o.name == "Human")
    asset = lambda o: str(o.get("mh_asset", ""))
    eyes = next(o for o in regions if "eyes/" in asset(o))
    brows = next(o for o in regions if "eyebrows/" in asset(o))
    suit = next(o for o in regions if "suit" in asset(o))
    shoes = next(o for o in regions if "shoes" in asset(o))
    for o in [o for o in regions if "eyelashes/" in asset(o)]:
        bpy.data.objects.remove(o)
    bpy.context.view_layer.update()

    mh_head = rig.matrix_world @ rig.data.bones["head"].head_local
    mh_sk = PB.skull(human, "head", mh_head.z + 0.1)
    old_sk = Vector(PB.UBC_SKULL[kind])
    head_target = mh_head + (old_sk - mh_sk)
    L.log(f"{kind}: skull MakeHuman {mh_sk.z:.3f}, old {old_sk.z:.3f}; head moved {(old_sk - mh_sk).length * 100:.1f} cm")
    PB.fit(rig, ubc, head_target)

    tex = {o: pixels(o) for o in (human, suit, shoes)}
    me_h, names_h = PB.evaluated(human)
    me_s, names_s = PB.evaluated(suit)
    me_f, names_f = PB.evaluated(shoes)

    # Skin under the clothes goes: a garment close along the skin's normal covers it.
    cover = bmesh.new()
    for me in (me_s, me_f):
        cover.from_mesh(me)
    tree = BVHTree.FromBMesh(cover)
    bm = bmesh.new()
    bm.from_mesh(me_h)
    bm.normal_update()
    hidden = set()
    for v in bm.verts:
        n = v.normal
        out = tree.ray_cast(v.co - n * 0.002, n, COVER)[0]
        if out is not None:
            hidden.add(v.index)
    gone = [f for f in bm.faces if all(v.index in hidden for v in f.verts)]
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(me_h)
    bm.free()
    cover.free()
    L.log(f"{kind}: {len(gone)} skin faces under the clothes cut away")

    me_h = PB.thin(me_h, names_h, SKIN_VERTS)
    me_s = PB.thin(me_s, names_s, CLOTH_VERTS, k_head=1.0, k_hand=1.0, k_limb=0.5, keep_hems=True)
    me_f = PB.thin(me_f, names_f, SHOE_VERTS, k_head=1.0, k_hand=1.0, k_limb=1.0)

    meshes = [
        pack(me_h, names_h, joints, lambda b, _l, _t: {v.index: PART["skin"] for v in b.verts}, tex[human]),
        pack(me_s, names_s, joints, suit_parts, tex[suit], hang if kind == "f" else hang_jacket),
        pack(me_f, names_f, joints, lambda b, _l, _t: {v.index: PART["shoes"] for v in b.verts}, tex[shoes]),
    ]
    # Eyes (the iris a cone round where each eyeball looks) and brows, as for the players.
    me_e, names_e = PB.evaluated(eyes)
    bm = bmesh.new()
    bm.from_mesh(me_e)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(me_e)
    bm.verts.index_update()
    iris = set()
    for sd in (-1, 1):
        vs = [v for v in bm.verts if v.co.x * sd > 0]
        c = sum((v.co for v in vs), Vector()) / max(len(vs), 1)
        for v in vs:
            if (v.co - c).normalized().dot(Vector((0, -1, 0))) > math.cos(math.radians(PB.IRIS_DEG)):
                iris.add(v.index)
    bm.free()
    meshes.append(pack(me_e, names_e, joints, lambda b, _l, _t: {v.index: PART["iris" if v.index in iris else "eye"] for v in b.verts}, None))
    btex = PB.texture_pixels(brows)
    me_b, names_b = PB.evaluated(brows)
    bm = bmesh.new()
    bm.from_mesh(me_b)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=2, use_grid_fill=True)
    w_, h_, _ = btex

    def drawn(f):
        u, v = PB.face_uv(bm, f)
        return max(PB.sample(btex, u, v + k / h_)[3] for k in range(-PB.BROW_PX, PB.BROW_PX + 1, 2)) > 0.35
    gone = [f for f in bm.faces if not drawn(f)]
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(me_b)
    bm.free()
    meshes.append(pack(me_b, names_b, joints, lambda b, _l, _t: {v.index: PART["brow"] for v in b.verts}, None))

    out = {"positions": [], "normals": [], "weights": [], "index": [], "colors": []}
    for P, N, W, I, C in meshes:
        base = len(out["positions"])
        out["positions"] += P
        out["normals"] += N
        out["weights"] += W
        out["colors"] += C
        out["index"] += [i + base for i in I]
    (work / f"visitor_{kind}.json").write_text(json.dumps(out))
    ys = [p[1] for p in out["positions"]]
    L.log(f"visitor_{kind}.json: {len(ys)} vertices, {len(out['index']) // 3} triangles, {min(ys):.3f} to {max(ys):.3f} m")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        raise SystemExit("usage: visitors-body.py <work-dir> [m|f]")
    work = Path(args[0])
    for kind in (args[1:] or ["m", "f"]):
        build(kind, work)


if __name__ == "__main__":
    main()
