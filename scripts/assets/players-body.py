"""Builds the footballer's body from MakeHuman (CC0) and fits it to the players' skeleton, in
Blender (the `bpy` Python module, with MPFB: run people-setup.py once first).

    node build-players.mjs extract <work-dir>        people.glb -> <work-dir>/body.json
    .venv/bin/python players-body.py <work-dir>      body.json  -> body.json (the MakeHuman body)

The skeleton stays the office's (Quaternius' Universal Base Characters): the bones, their names
and their rest pose are untouched, so every animation clip and hair piece fits as before. What
changes is the skin hung on it. MakeHuman's game_engine rig names its bones the same way
(pelvis, spine_01, upperarm_l, ...), so each MakeHuman bone is posed onto the matching joint of
the old body's T-pose (its head on the joint, pointing at the next joint, stretched along its
length to reach it), the posed body is frozen as the new rest shape, and each vertex keeps its
MakeHuman bone weights under the old skeleton's bone of the same name. The head is placed by
the skull rather than the joint, so the hair pieces, made for the old skull, still sit on it.

Writes body.json in the same form as `extract` (the old one is kept as body-ubc.json), plus
`extras`: the eyes (whites and irises) and the eyebrows, each with its own part number, which
players-kit.py adds to the kit unchanged. --preview renders <work-dir>/body-front.png.
"""
import json
import os
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402  (before bmesh and mathutils)
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
import people_lib as L  # noqa: E402

# The footballer: a young, lean, muscular man, the old body's height (1.81 m).
SPEC = {
    "gender": 1.0, "age": 0.42, "weight": 0.48, "muscle": 0.7, "height": 0.6, "proportions": 0.6,
    "race": {"african": 0.25, "asian": 0.15, "caucasian": 0.6}, "skin": "young_caucasian_male",
    "eyesMesh": "high-poly", "clothes": [],
}
# Part numbers the game's kit shader reads (players-kit.py PART, players.ts KIT_PAINT).
EYE_WHITE, IRIS, BROW = 8, 9, 10
IRIS_DEG = 34          # half the angle of the iris, seen from the eyeball's middle
BROW_PX = 14           # how far (texture pixels) round a brow face to look for drawn hair
BODY_VERTS = 8200      # the body is thinned to about this many vertices
# How hard each part is thinned, 0 (kept whole) to 1 (like the chest and back). The feet go
# furthest, under the boots; the arms and legs are kept round, or the socks and sleeves hem
# a jagged edge; the face keeps most of its detail. Env vars of the same names try others.
THIN_HEAD = float(os.environ.get("THIN_HEAD", 0.3))
THIN_HAND = float(os.environ.get("THIN_HAND", 0.5))
THIN_LIMB = float(os.environ.get("THIN_LIMB", 0.25))
# Each bone points at this joint (or, past the end of a chain, the old skeleton's leaf joint).
NEXT = {"pelvis": "spine_01", "spine_01": "spine_02", "spine_02": "spine_03", "spine_03": "neck_01", "neck_01": "head",
        "thigh": "calf", "calf": "foot", "foot": "ball", "ball": "ball_leaf",
        "clavicle": "upperarm", "upperarm": "lowerarm", "lowerarm": "hand", "hand": "middle_01"}
for f in ("index", "middle", "ring", "pinky", "thumb"):
    NEXT.update({f"{f}_01": f"{f}_02", f"{f}_02": f"{f}_03", f"{f}_03": f"{f}_04_leaf"})
UBC_NAME = {"Root": "root", "head": "Head"}
# The top of the old Quaternius skulls (Blender space, metres), measured once with ubc_skull
# before the office bodies were swapped too (1.12.0.0): the hair pieces were made for them,
# and people.glb no longer holds the old bodies to measure.
UBC_SKULL = {"m": (0.0, 0.0094, 1.8101), "f": (0.0, 0.0098, 1.7666)}


def gl(v):
    """glTF (y up, face +z) to Blender (z up, face -y)."""
    return Vector((v[0], -v[2], v[1]))


def back(v):
    return [round(v.x, 5), round(v.z, 5), round(-v.y, 5)]


def side_name(name):
    """('upperarm', '_l') for 'upperarm_l'; ('pelvis', '') for 'pelvis'."""
    if name[-2:] in ("_l", "_r"):
        return name[:-2], name[-2:]
    return name, ""


def fit(rig, ubc, head_target):
    """Pose every MakeHuman bone onto the old skeleton's joints (see the top of the file)."""
    bones = {k: gl(v) for k, v in ubc["bones"].items()}
    mw = rig.matrix_world
    for b in rig.data.bones:
        b.inherit_scale = "NONE"
    order, todo = [], [b for b in rig.data.bones if not b.parent]
    while todo:
        b = todo.pop(0)
        order.append(b)
        todo += list(b.children)
    for b in order:
        pb = rig.pose.bones[b.name]
        h0 = mw @ b.head_local
        R0 = (mw.to_3x3() @ b.matrix_local.to_3x3()).normalized()
        if b.name == "Root":
            continue
        if b.name == "head":
            M = Matrix.Translation(head_target) @ R0.to_4x4()
        else:
            base, sd = side_name(b.name)
            ub = UBC_NAME.get(b.name, b.name)
            nxt = NEXT.get(base)
            h1 = bones[ub]
            if nxt and (nxt + sd) in rig.data.bones:
                c0 = mw @ rig.data.bones[nxt + sd].head_local
            else:
                c0 = mw @ b.tail_local
            if nxt == "head":
                c1 = head_target
            elif nxt and (UBC_NAME.get(nxt + sd, nxt + sd)) in bones:
                c1 = bones[UBC_NAME.get(nxt + sd, nxt + sd)]
            else:
                c1 = h1 + (c0 - h0)
            d0, d1 = c0 - h0, c1 - h1
            q = d0.rotation_difference(d1)
            s = d1.length / max(d0.length, 1e-6)
            # The bone's own y axis, stretched by how much longer its span became.
            y = R0.col[1].normalized()
            sy = 1 + (s - 1) * abs(y.dot(d0.normalized()))
            M = Matrix.Translation(h1) @ (q.to_matrix() @ R0).to_4x4() @ Matrix.Diagonal((1, sy, 1, 1))
        pb.matrix = mw.inverted() @ M
        bpy.context.view_layer.update()


def skull(obj, group, lo):
    """The middle of the skull above height lo and its top, from vertices mostly on `group`."""
    gi = obj.vertex_groups[group].index
    pts = []
    for v in obj.data.vertices:
        if any(g.group == gi and g.weight > 0.9 for g in v.groups):
            p = obj.matrix_world @ v.co
            if p.z > lo:
                pts.append(p)
    xs, ys, zs = [p.x for p in pts], [p.y for p in pts], [p.z for p in pts]
    return Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, max(zs)))


def ubc_skull(ubc, lo):
    h = ubc["joints"].index("Head")
    pts = [gl(p) for p, w in zip(ubc["positions"], ubc["weights"]) if any(j == h and x > 0.9 for j, x in w)]
    pts = [p for p in pts if p.z > lo]
    xs, ys, zs = [p.x for p in pts], [p.y for p in pts], [p.z for p in pts]
    return Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, max(zs)))


def evaluated(obj):
    """The posed mesh (helpers hidden) with each vertex's weights by bone name."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    names = {g.index: g.name for g in obj.vertex_groups}
    me.transform(obj.matrix_world)
    return me, names



def thin(me, names, target=None, k_head=None, k_hand=None, k_limb=None, keep_hems=False):
    """Fewer vertices on the body (collapse), spread by THIN_*, weights carried along.
    keep_hems leaves a cloth's open edges and the ring of vertices next to them alone, so a
    hem stays a smooth line."""
    target = BODY_VERTS if target is None else target
    k_head = THIN_HEAD if k_head is None else k_head
    k_hand = THIN_HAND if k_hand is None else k_hand
    k_limb = THIN_LIMB if k_limb is None else k_limb
    ob = bpy.data.objects.new("thin", me)
    bpy.context.scene.collection.objects.link(ob)
    for i in range(max(names) + 1):
        ob.vertex_groups.new(name=names.get(i, f"_{i}"))
    head = {n for n in names.values() if n in ("head", "neck_01")}
    hand = {n for n in names.values() if n.split("_")[0] in ("hand", "thumb", "index", "middle", "ring", "pinky")}
    thin_g = ob.vertex_groups.new(name="_thin")
    for v in me.vertices:
        kh = min(1.0, 2.0 * sum(g.weight for g in v.groups if names.get(g.group) in head))
        kf = min(1.0, 2.0 * sum(g.weight for g in v.groups if names.get(g.group) in hand))
        kl = min(1.0, sum(g.weight for g in v.groups if names.get(g.group, "").split("_")[0] in ("thigh", "calf", "upperarm", "lowerarm")))
        w = 1.0 - (1 - k_head) * kh - (1 - k_hand) * kf - (1 - k_limb) * kl * (1 - kh) * (1 - kf)
        thin_g.add([v.index], max(0.0, w), "REPLACE")
    if keep_hems:
        count = {}
        for e_ in me.edges:
            count[e_.key] = 0
        for p_ in me.polygons:
            for k in p_.edge_keys:
                count[k] = count.get(k, 0) + 1
        edge0 = {k for k, c in count.items() if c == 1}
        hem = {i for k in edge0 for i in k}
        ring = {i for k in count if (k[0] in hem) != (k[1] in hem) for i in k}
        thin_g.add(sorted(hem | ring), 0.0, "REPLACE")
    n0 = len(me.vertices)
    mod = ob.modifiers.new("thin", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.use_symmetry = True
    mod.symmetry_axis = "X"
    mod.vertex_group = "_thin"
    mod.vertex_group_factor = 1.0
    mod.ratio = 1.0
    dg = bpy.context.evaluated_depsgraph_get()
    lo, hi = 0.2, 1.0
    for _ in range(9):
        mod.ratio = (lo + hi) / 2
        dg.update()
        n = len(ob.evaluated_get(dg).data.vertices)
        if n > target:
            hi = mod.ratio
        else:
            lo = mod.ratio
    mod.ratio = lo
    dg.update()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    L.log(f"body thinned from {n0} to {len(out.vertices)} vertices")
    bpy.data.objects.remove(ob)
    return out


def arrays(me, names, joints, keep_face=None):
    """positions, normals, weights (old skeleton's joint indices), triangle index."""
    bm = bmesh.new()
    bm.from_mesh(me)
    dl = bm.verts.layers.deform.verify()
    if keep_face is not None:
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep_face(f)], context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.normal_update()
    bm.verts.index_update()
    jidx = {n: i for i, n in enumerate(joints)}
    head = jidx["Head"]
    P, N, W = [], [], []
    for v in bm.verts:
        P.append(back(v.co))
        N.append([round(c, 4) for c in (v.normal.x, v.normal.z, -v.normal.y)])
        acc = {}
        for gi, w in v[dl].items():
            n = names.get(gi, "")
            j = jidx.get(UBC_NAME.get(n, n))
            if j is not None and w > 0.001:
                acc[j] = acc.get(j, 0) + w
        if not acc:
            acc = {head: 1.0}
        s = sum(acc.values())
        W.append([[j, round(w / s, 4)] for j, w in acc.items()])
    I = [v.index for f in bm.faces for v in f.verts]
    bm.free()
    return P, N, W, I


def texture_pixels(obj):
    """The object's diffuse texture as (w, h, flat RGBA list)."""
    for n in obj.data.materials[0].node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image:
            im = n.image
            return im.size[0], im.size[1], list(im.pixels)
    raise RuntimeError(f"{obj.name} has no texture")


def sample(tex, u, v):
    w, h, px = tex
    x = min(w - 1, max(0, int((u % 1) * w)))
    y = min(h - 1, max(0, int((v % 1) * h)))
    i = (y * w + x) * 4
    return px[i:i + 4]


def face_uv(bm, f):
    uv = bm.loops.layers.uv.active
    us = [l[uv].uv for l in f.loops]
    return sum((u.x for u in us)) / len(us), sum((u.y for u in us)) / len(us)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        raise SystemExit("usage: players-body.py <work-dir> [--preview]")
    work = Path(args[0])
    src = work / "body-ubc.json"
    if not src.exists():
        src.write_text((work / "body.json").read_text())
    ubc = json.loads(src.read_text())

    rig, regions = L.make_person(SPEC)
    human = next(o for o in regions if o.name == "Human")
    eyes = next(o for o in regions if "high-poly" in o.name or "low-poly" in o.name)
    brows = next(o for o in regions if "eyebrow" in o.name)
    lashes = [o for o in regions if "eyelash" in o.name]
    for o in lashes:
        bpy.data.objects.remove(o)
    bpy.context.view_layer.update()

    # Where the head goes: MakeHuman's skull over the old skull (the hair pieces were made for it).
    mh_head = rig.matrix_world @ rig.data.bones["head"].head_local
    mh_sk = skull(human, "head", mh_head.z + 0.1)
    old_sk = Vector(UBC_SKULL["m"])
    head_target = mh_head + (old_sk - mh_sk)
    L.log(f"skull: MakeHuman top {mh_sk.z:.3f}, old {old_sk.z:.3f}; head moved {(old_sk - mh_sk).length * 100:.1f} cm")

    fit(rig, ubc, head_target)

    joints = ubc["joints"]
    me, names = evaluated(human)
    me = thin(me, names)
    P, N, W, I = arrays(me, names, joints)

    extras = []
    # Eyes: the front of each eyeball (a cone round where it looks) is the iris, the rest white.
    me_e, names_e = evaluated(eyes)
    bm = bmesh.new()
    bm.from_mesh(me_e)
    dark = set()
    for sd in (-1, 1):
        fs = [f for f in bm.faces if f.calc_center_median().x * sd > 0]
        c = sum((f.calc_center_median() for f in fs), Vector()) / max(len(fs), 1)
        for f in fs:
            d = (f.calc_center_median() - c).normalized()
            if d.dot(Vector((0, -1, 0))) > math.cos(math.radians(IRIS_DEG)):
                dark.add(f.index)
    bm.free()
    for part, want in ((IRIS, True), (EYE_WHITE, False)):
        p, n, w, i = arrays(me_e, names_e, joints, keep_face=lambda f, want=want: (f.index in dark) == want)
        extras.append({"part": part, "positions": p, "normals": n, "weights": w, "index": i})
    # Eyebrows: the strip cut finer, keeping only what the texture draws.
    tex = texture_pixels(brows)
    me_b, names_b = evaluated(brows)
    bm = bmesh.new()
    bm.from_mesh(me_b)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=2, use_grid_fill=True)
    bm.to_mesh(me_b)
    bm.free()
    bm = bmesh.new()
    bm.from_mesh(me_b)
    # The drawn hairs are thin lines on the strip: look a few pixels up and down so the brow keeps some body.
    w_, h_, _ = tex
    keep = set()
    for f in bm.faces:
        u, v = face_uv(bm, f)
        if max(sample(tex, u, v + k / h_)[3] for k in range(-BROW_PX, BROW_PX + 1, 2)) > 0.35:
            keep.add(f.index)
    bm.free()
    p, n, w, i = arrays(me_b, names_b, joints, keep_face=lambda f: f.index in keep)
    extras.append({"part": BROW, "positions": p, "normals": n, "weights": w, "index": i})

    out = dict(ubc)
    out.update({"positions": P, "normals": N, "weights": W, "index": I, "extras": extras, "source": "makehuman"})
    (work / "body.json").write_text(json.dumps(out))
    ys = [p[1] for p in P]
    L.log(f"body.json: {len(P)} vertices, {len(I) // 3} triangles, {min(ys):.3f} to {max(ys):.3f} m; "
          + ", ".join(f"part {e['part']}: {len(e['positions'])}" for e in extras))

    if "--preview" in sys.argv:
        human.modifiers.clear()
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
        cam.data.lens = 85
        bpy.context.scene.collection.objects.link(cam)
        bpy.context.scene.camera = cam
        cam.location = (0.6, -2.6, 1.55)
        cam.rotation_euler = (Vector((0, 0, 1.5)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        sc = bpy.context.scene
        sc.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "CYCLES"
        sc.render.resolution_x = sc.render.resolution_y = 700
        sc.render.filepath = str(work / "body-front.png")
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
