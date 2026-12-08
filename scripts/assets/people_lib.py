"""Helpers for players-body.py: a MakeHuman person built in Blender with MPFB
(body sliders, skin, eyes, brows, lashes, hair, CC0 clothes from mh-assets.json), fitted to the
game_engine skeleton, then posed by aiming bones along world directions (the person faces -Y,
their left is +X). Run people-setup.py once first.

// Adapted from Prairie Engine Works tools/blender/people_lib.py (8 Dec 2026), itself adapted
// from On the Record art/people/makehuman.py: the build, tuck and tuck_under_coat. New here:
// spec['eyesMesh'] picks MakeHuman's low-poly or high-poly eyes."""
from __future__ import annotations
import json, math, os, sys, urllib.parse, urllib.request
from pathlib import Path
import bpy
import addon_utils
from mathutils import Matrix, Vector, Quaternion

addon_utils.enable("bl_ext.user_default.mpfb", default_set=True)
from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.user_default.mpfb.services.targetservice import TargetService  # noqa: E402
from bl_ext.user_default.mpfb.services.locationservice import LocationService  # noqa: E402

HERE = Path(__file__).resolve().parent
CACHE = Path(os.environ.get("PEOPLE_CACHE", "/tmp/pew-people-cache"))
COMMUNITY = json.loads((HERE / "mh-assets.json").read_text())["assets"]


def log(*a):
    print("[people]", *a, flush=True)


def community(name: str) -> Path:
    folder = CACHE / "community" / name
    folder.mkdir(parents=True, exist_ok=True)
    for url in COMMUNITY[name]["files"]:
        local = folder / url.rsplit("/", 1)[1]
        if not local.exists():
            log("downloading", name, local.name)
            with urllib.request.urlopen(urllib.parse.quote(url, safe=":/"), timeout=120) as r:
                local.write_bytes(r.read())
    for alias, real in COMMUNITY[name].get("alias", {}).items():
        if not (folder / alias).exists():
            (folder / alias).write_bytes((folder / real).read_bytes())
    return next(folder.glob("*.mhclo"))


def data(sub: str) -> Path:
    if sub.startswith("community:"):
        return community(sub[len("community:"):])
    for root in (LocationService.get_user_data(), LocationService.get_mpfb_data()):
        p = Path(root) / sub
        if p.exists():
            return p
    raise SystemExit(f"MakeHuman asset missing: {sub}")


def mhmat(path: Path) -> dict:
    out = {}
    for line in path.read_text(errors="ignore").splitlines():
        parts = line.strip().split(None, 1)
        if len(parts) == 2 and not parts[0].startswith("#"):
            out[parts[0]] = parts[1]
    return out


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)


def _img(path: Path):
    return bpy.data.images.load(str(path), check_existing=True)


def material(name, tex: Path, kind="cloth", tint=None, ao: Path | None = None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.85 if kind != "skin" else 0.55
    it = nt.nodes.new("ShaderNodeTexImage")
    it.image = _img(tex)
    col = it.outputs["Color"]
    if tint:
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        nt.links.new(col, mix.inputs[6])
        mix.inputs[7].default_value = (*tint, 1)
        col = mix.outputs[2]
    if ao and ao.exists():
        ai = nt.nodes.new("ShaderNodeTexImage")
        ai.image = _img(ao)
        ai.image.colorspace_settings.name = "Non-Color"
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 1.0
        nt.links.new(col, mul.inputs[6])
        nt.links.new(ai.outputs["Color"], mul.inputs[7])
        col = mul.outputs[2]
    nt.links.new(col, bsdf.inputs["Base Color"])
    if kind == "cutout":
        nt.links.new(it.outputs["Alpha"], bsdf.inputs["Alpha"])
        m.blend_method = "CLIP" if hasattr(m, "blend_method") else None
    m["region"] = ""
    return m


def hexrgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def make_person(spec: dict):
    """spec: gender, age, weight, muscle, height, race{}, skin, hair, hairColour,
    eyes, clothes[] (MPFB or community names, each with a region), seed.
    Returns (rig, {obj: region}) where region is skin|top|bottom|hair."""
    reset()
    macro = TargetService.get_default_macro_info_dict()
    for k in ("gender", "age", "weight", "muscle", "height", "proportions"):
        if k in spec:
            macro[k] = float(spec[k])
    if "race" in spec:
        macro["race"] = dict(spec["race"])
    human = HumanService.create_human(macro_detail_dict=macro, scale=0.1)
    TargetService.bake_targets(human)
    HumanService.add_builtin_rig(human, "game_engine")
    rig = human.parent
    regions = {human: "skin"}
    items = [("eyes", f"eyes/{spec.get('eyesMesh', 'low-poly')}/{spec.get('eyesMesh', 'low-poly')}.mhclo", "Eyes", "skin"),
             ("eyebrows", "eyebrows/eyebrow001/eyebrow001.mhclo", "Eyebrows", "skin"),
             ("eyelashes", "eyelashes/eyelashes01/eyelashes01.mhclo", "Eyelashes", "skin")]
    if spec.get("hair"):
        h = spec["hair"]
        items.append(("hair", f"community:{h}" if h in COMMUNITY else f"hair/{h}/{h}.mhclo", "Hair", "hair"))
    for c, reg in spec.get("clothes", []):
        items.append((f"clothes:{c}", f"community:{c}" if c in COMMUNITY else f"clothes/{c}/{c}.mhclo", "Clothes", reg))
    objs = {}
    for role, path, kind, reg in items:
        before = set(bpy.data.objects)
        HumanService.add_mhclo_asset(str(data(path)), human, asset_type=kind, subdiv_levels=0, material_type="MAKESKIN")
        new = [o for o in bpy.data.objects if o not in before and o.type == "MESH"][0]
        new["mh_asset"] = path
        objs[role] = new
        regions[new] = reg
    # materials
    skin_dir = data(f"skins/{spec['skin']}")
    sk = mhmat(next(skin_dir.glob("*.mhmat")))
    human.data.materials.clear()
    human.data.materials.append(material("skin", skin_dir / sk["diffuseTexture"], "skin"))
    for role, o in objs.items():
        folder = data(o["mh_asset"]).parent
        if role == "eyes":
            mat = material("eyes", data(f"eyes/materials/{spec.get('eyes', 'brown')}_eye.png"), "skin")
        else:
            m = mhmat(next(folder.glob("*.mhmat")))
            kind = "cutout" if role in ("eyebrows", "eyelashes", "hair") else "cloth"
            tint = hexrgb(spec["hairColour"]) if role == "hair" and spec.get("hairColour") else None
            ao = folder / m["aomapTexture"] if "aomapTexture" in m else None
            mat = material(role, folder / m["diffuseTexture"], kind, tint, ao)
        o.data.materials.clear()
        o.data.materials.append(mat)
    # keep what's under a garment under it (MakeHuman fits each on its own)
    part = lambda r: COMMUNITY.get(r[8:], {}).get("part") if r.startswith("clothes:") else None
    tops = [o for r, o in objs.items() if part(r) == "top"]
    bottoms = [o for r, o in objs.items() if part(r) == "bottom"]
    coats = [o for r, o in objs.items() if part(r) == "coat"]
    for t in tops:
        for b in bottoms:
            tuck(t, b)
    for c in coats:
        for u in tops + bottoms:
            tuck_under_coat(c, u)
    for o in tops + bottoms + coats:
        tuck(o, human, gap=0.004, below=True)
    # skin wholly inside trousers can only poke through them once posed
    for b in bottoms:
        drop_inside(human, b)
    return rig, regions


def drop_inside(body, garment, margin=0.03):
    """Delete body vertices enclosed by a garment, away from its open edges."""
    import bmesh
    from mathutils.bvhtree import BVHTree
    gw = [garment.matrix_world @ v.co for v in garment.data.vertices]
    tree = BVHTree.FromPolygons(gw, [tuple(p.vertices) for p in garment.data.polygons])
    lo = min(p.z for p in gw) + margin
    hi = max(p.z for p in gw) - margin
    bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
    gone = []
    for v in bm.verts:
        p = body.matrix_world @ v.co
        if not (lo < p.z < hi):
            continue
        hits = 0
        for d in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0)):
            if tree.ray_cast(p, Vector(d), 0.25)[0] is not None:
                hits += 1
        if hits == 4:
            gone.append(v)
    bmesh.ops.delete(bm, geom=gone, context="VERTS")
    bm.to_mesh(body.data); bm.free(); body.data.update()
    log(f"{len(gone)} skin vertices inside {garment.name} dropped")


# tuck and tuck_under_coat: adapted from On the Record art/people/makehuman.py (8 Dec 2026)
def tuck(top, under, gap=0.008, below=False):
    from mathutils.bvhtree import BVHTree
    tw = [top.matrix_world @ v.co for v in top.data.vertices]
    tree = BVHTree.FromPolygons(tw, [tuple(p.vertices) for p in top.data.polygons])
    hem = min(p.z for p in tw)
    centre = sum(tw, Vector()) / len(tw)
    inv = under.matrix_world.inverted()
    nm = under.matrix_world.to_3x3().inverted().transposed()
    for v in under.data.vertices:
        p = under.matrix_world @ v.co
        if not below and p.z < hem - 0.01:
            continue
        n = (nm @ v.normal).normalized()
        if not below:
            out = Vector((p.x - centre.x, p.y - centre.y, 0))
            if n.dot(out) < 0:
                n = -n
        hit = tree.ray_cast(p + n * 0.001, -n, 0.05)
        if hit[0] is None:
            hit = tree.ray_cast(p, n, gap)
        if hit[0] is None:
            continue
        v.co += inv.to_3x3() @ ((hit[0] - n * gap) - p)


def tuck_under_coat(coat, under, gap=0.008, reach=0.06):
    from mathutils.bvhtree import BVHTree
    cw = [coat.matrix_world @ v.co for v in coat.data.vertices]
    tree = BVHTree.FromPolygons(cw, [tuple(p.vertices) for p in coat.data.polygons])
    inv = under.matrix_world.inverted()
    for v in under.data.vertices:
        p = under.matrix_world @ v.co
        hit, normal, _, dist = tree.find_nearest(p, reach)
        if hit is None:
            continue
        if (p - hit).dot(normal) > -gap:
            v.co += inv.to_3x3() @ ((hit - normal * gap) - p)


# --- posing ---------------------------------------------------------------
def aim(rig, bone: str, direction, roll_up=None):
    """Point a bone (its head to tail) along a world direction."""
    bpy.context.view_layer.update()
    pb = rig.pose.bones[bone]
    mw = rig.matrix_world
    head = mw @ pb.head
    tail = mw @ pb.tail
    cur = (tail - head).normalized()
    want = Vector(direction).normalized()
    q = cur.rotation_difference(want)
    M = mw.inverted() @ Matrix.Translation(head) @ q.to_matrix().to_4x4() @ Matrix.Translation(-head) @ mw @ pb.matrix
    pb.matrix = M
    bpy.context.view_layer.update()


def turn(rig, bone: str, axis, angle):
    """Rotate a bone about a world axis through its head."""
    bpy.context.view_layer.update()
    pb = rig.pose.bones[bone]
    mw = rig.matrix_world
    head = mw @ pb.head
    q = Quaternion(Vector(axis).normalized(), angle)
    pb.matrix = mw.inverted() @ Matrix.Translation(head) @ q.to_matrix().to_4x4() @ Matrix.Translation(-head) @ mw @ pb.matrix
    bpy.context.view_layer.update()


def move(rig, bone: str, delta):
    bpy.context.view_layer.update()
    pb = rig.pose.bones[bone]
    mw = rig.matrix_world
    pb.matrix = mw.inverted() @ Matrix.Translation(Vector(delta)) @ mw @ pb.matrix
    bpy.context.view_layer.update()


def rest(rig):
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()
    bpy.context.view_layer.update()


def head_pos(rig):
    bpy.context.view_layer.update()
    return rig.matrix_world @ rig.pose.bones["head"].head
