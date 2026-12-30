# Shapes the ten cars in Blender from the Khronos "Car Concept" model (CC BY 4.0) and saves one .glb for each.
# Usage: blender -b -P scripts/cars.py -- <CarConcept.glb> <out folder> [car id ...]
import bpy, sys, os, re, math
from mathutils import Vector

src, out, *only = sys.argv[sys.argv.index("--") + 1:]
out = os.path.abspath(out)
SKIP = re.compile(r"Wiper|Pedal|Emblem|License|SteeringHandle|SteeringDash|Floormat|InteriorFloor$|HoodInterior|Cylinder|DoorR0[3-6]|DoorL0[3-6]|Axles|Engine")

# In Blender the car points along +Y after import, x across, z up. Heights are in metres.
# roof: roof height; tail: height added behind the cabin; nose: height added at the bonnet; cab: how far the roof runs back;
# long, wide: overall size; arch: how much the sides bulge at the wheels; ride: ground clearance
CARS = {
    "semut":    dict(long=.80, wide=.82, roof=1.50, nose=.13, tail=.20, cab=.55, arch=.00, ride=.05, wheel=.90, kit=["hatch"]),
    "tupai":    dict(long=.86, wide=.86, roof=1.42, nose=.10, tail=.16, cab=.45, arch=.02, ride=.03, wheel=.95, kit=["hatch", "lip"]),
    "belalang": dict(long=.90, wide=.91, roof=1.45, nose=.12, tail=.15, cab=.42, arch=.06, ride=.09, wheel=1.0, kit=["rally", "scoop", "hatch"]),
    "ribut":    dict(long=.97, wide=.90, roof=1.29, nose=.05, tail=.05, cab=.05, arch=.05, ride=.00, wheel=1.0, kit=["wing", "lip"]),
    "taring":   dict(long=1.05, wide=.92, roof=1.40, nose=.09, tail=.10, cab=.35, arch=.04, ride=.02, wheel=1.0, kit=["duck", "scoop"]),
    "helang":   dict(long=1.08, wide=.96, roof=1.32, nose=.13, tail=.08, cab=.10, arch=.05, ride=.02, wheel=1.04, kit=["duck", "bulge", "lip"]),
    "todak":    dict(long=1.02, wide=.95, roof=1.24, nose=.03, tail=.04, cab=-.05, arch=.04, ride=.00, wheel=1.02, kit=["duck", "fin"]),
    "harimau":  dict(long=1.07, wide=1.0, roof=1.27, nose=.06, tail=.05, cab=.08, arch=.07, ride=.00, wheel=1.05, kit=["gt", "lip", "fin"]),
    "naga":     dict(long=1.03, wide=1.0, roof=1.16, nose=.00, tail=.00, cab=.00, arch=.03, ride=-.01, wheel=1.03, kit=["split", "fin"]),
    "garuda":   dict(long=1.09, wide=1.03, roof=1.10, nose=-.03, tail=.02, cab=-.05, arch=.08, ride=-.02, wheel=1.06, kit=["gt", "split", "fin", "spine"]),
}
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(max(0, min(1, (x - a) / (b - a))))
FRONT, REAR = 1.314, -1.486

def shape(v, c):
    """Moves one point of the original body to where it belongs on this car."""
    x, y, z = v
    # lengthen the roof backwards for hatchbacks and saloons
    y2 = y - c["cab"] * smooth(.80, 1.10, z) * smooth(.9, -.6, y) * (1 - smooth(-1.5, -2.0, y) * .4)
    lift = c["nose"] * smooth(.35, .72, z) * smooth(.5, 1.5, y) * (1 - .55 * smooth(1.7, 2.35, y))
    lift += c["tail"] * smooth(.45, .85, z) * smooth(.1, -1.2, y)
    glass = smooth(.80, 1.13, z) * smooth(1.6, .7, y) * smooth(-2.0, -1.0, y)
    lift += (c["roof"] - 1.15) * glass
    side = 1 if x > 0 else -1
    near = max(math.exp(-((y - FRONT) / .42) ** 2), math.exp(-((y - REAR) / .46) ** 2))
    x += side * c["arch"] * near * smooth(.75, 1.05, abs(x)) * smooth(.1, .4, z) * (1 - smooth(.75, 1.0, z))
    # taller cars have more upright sides
    x *= 1 + (c["roof"] - 1.15) * .28 * smooth(.85, 1.15, z)
    return Vector((x * c["wide"], y2 * c["long"], z + lift + c["ride"]))

def material(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)

def solid(name, mat, points, thick=.03, bevel=.012, smooth_it=True):
    """A smooth-edged panel through a grid of points."""
    rows, cols = len(points), len(points[0]); me = bpy.data.meshes.new(name)
    me.from_pydata([p for r in points for p in r], [], [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.materials.append(material(mat))
    if smooth_it: m = o.modifiers.new("s", "SUBSURF"); m.levels = 1
    m = o.modifiers.new("t", "SOLIDIFY"); m.thickness = thick; m.offset = 0
    m = o.modifiers.new("b", "BEVEL"); m.width = bevel; m.segments = 2; m.limit_method = "ANGLE"
    for p in me.polygons: p.use_smooth = True
    return o

def kit(c, top):
    """Wings, lips and scoops. `top(x, y)` finds the body's surface."""
    W, L = c["wide"], c["long"]; made = []; tail = -1.93 * L
    def arc(y0, y1, w, h, n=9, droop=.03): return [[(w * (j / (n - 1) * 2 - 1), y, h(j / (n - 1) * 2 - 1, i) - droop * (j / (n - 1) * 2 - 1) ** 4) for j in range(n)] for i, y in enumerate((y0, (y0 + y1) / 2, y1))]
    for k in c["kit"]:
        if k in ("wing", "gt", "rally"):
            deck = top(0, tail + .28); hi = deck + dict(wing=.24, gt=.34, rally=.2)[k]; w = W * dict(wing=.86, gt=.98, rally=.72)[k]; y = tail + (.30 if k != "rally" else .22); d = dict(wing=.26, gt=.34, rally=.24)[k]
            made.append(solid("wing", "second", arc(y + d / 2, y - d / 2, w, lambda u, i: hi + (.0, .012, .05)[i]), .028))
            for s in (-1, 1):
                made.append(solid("plate", "paint" if k == "gt" else "second", [[(s * w, y + d * .62, hi - .1), (s * w, y + d * .62, hi + .09)], [(s * w, y - d * .6, hi - .1), (s * w, y - d * .6, hi + .13)]], .018, .006, False))
                made.append(solid("strut", "second", [[(s * w * .55, y + .07, deck - .06), (s * w * .55, y + .05, hi)], [(s * w * .55, y - .07, deck - .06), (s * w * .55, y - .05, hi)]], .02, .005, False))
            if k == "gt" : pass
        if k == "duck":
            made.append(solid("duck", "paint", [[(W * .8 * (j / 4 - 1), tail + .30 - .04 * abs(j / 4 - 1) ** 2, top(W * .7 * (j / 4 - 1), tail + .30) - .01) for j in range(9)], [(W * .8 * (j / 4 - 1), tail + .10, top(W * .7 * (j / 4 - 1), tail + .14) + .04) for j in range(9)], [(W * .8 * (j / 4 - 1), tail + .0, top(W * .7 * (j / 4 - 1), tail + .14) + .1) for j in range(9)]], .03))
        if k == "hatch":
            y = -1.16 * L - c["cab"] * .55; z = top(0, y + .05) - .035; made.append(solid("roofwing", "paint", [[(W * .58 * (j / 4 - 1), y + .12, top(W * .52 * (j / 4 - 1), y + .14) + .01) for j in range(9)], [(W * .6 * (j / 4 - 1), y - .08, z + .025) for j in range(9)], [(W * .6 * (j / 4 - 1), y - .24, z + .02) for j in range(9)]], .035))
        if k in ("lip", "split"):
            reach = .05 if k == "lip" else .13; made.append(solid("lip", "second", [[(W * 1.02 * (j / 5 - 1), (2.36 - .42 * abs(j / 5 - 1) ** 2.4) * L + r, .115 + c["ride"]) for j in range(11)] for r in (-.35, 0, reach)], .022))
        if k == "scoop":
            z = top(0, 1.8 * L); made.append(solid("scoop", "paint", [[(.30 * (j / 3 - 1), y, top(.3 * (j / 3 - 1), y) + h * (1 - abs(j / 3 - 1) ** 4)) for j in range(7)] for y, h in ((1.62 * L, .0), (1.74 * L, .05), (1.92 * L, .07))], .02)); made.append(solid("mouth", "dark", [[(-.24, 1.915 * L, top(0, 1.92 * L)), (.24, 1.915 * L, top(0, 1.92 * L))], [(-.21, 1.92 * L, top(0, 1.92 * L) + .052), (.21, 1.92 * L, top(0, 1.92 * L) + .052)]], .01, .002, False))
        if k == "bulge":
            made.append(solid("bulge", "paint", [[(.42 * (j / 4 - 1), y, top(.42 * (j / 4 - 1), y) + h * (1 - abs(j / 4 - 1) ** 3)) for j in range(9)] for y, h in ((1.6 * L, .0), (1.72 * L, .035), (1.95 * L, .04), (2.12 * L, .0))], .015))
        if k == "fin":
            for s in (-3, -1, 1, 3): made.append(solid("fin", "second", [[(s * .19 * W, tail + .32, .10 + c["ride"]), (s * .19 * W, tail + .30, .26 + c["ride"])], [(s * .19 * W, tail - .06, .13 + c["ride"]), (s * .19 * W, tail - .04, .30 + c["ride"])]], .016, .004, False))
        if k == "spine":
            made.append(solid("spine", "second", [[(0, y, top(0, y) - .03), (0, y - .05, top(0, y) + h)] for y, h in ((-.35 * L, .0), (-.9 * L, .09), (-1.5 * L, .2), (-1.8 * L, .24))], .014, .004, False))
    return made

def build(name, c):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
    for o in list(bpy.data.objects):
        if o.type != "MESH": continue
        if SKIP.search(o.name): bpy.data.objects.remove(o); continue
        o.data = o.data.copy()
    bpy.context.view_layer.update(); wheels = {}
    for o in bpy.data.objects:
        if re.match(r"^Wheel(Front|Rear)[LR]$", o.name): wheels[o.name] = o.matrix_world.translation.copy()
    shown = [o for o in bpy.data.objects if o.type == "MESH"]
    # the front of the imported model faces the same way as its wheels' names say
    flip = -1 if wheels["WheelFrontL"].y < 0 else 1
    for o in shown:
        hub, p = None, o
        while p: hub = wheels.get(p.name, hub); p = p.parent
        world = o.matrix_world.copy()
        for v in o.data.vertices:
            q = world @ v.co; q.x *= flip; q.y *= flip
            if hub:
                h = Vector((hub.x * flip, hub.y * flip, hub.z)); r = c["wheel"]; d = q - h
                q = Vector(((1.095 * c["wide"] + c["arch"] * .8 - .14 * r) * (1 if h.x > 0 else -1) + d.x * r, h.y * c["long"] + d.y * r, .384 * r - .02 + d.z * r))
            else: q = shape(q, c)
            v.co = q
        o["hub"] = "" if hub is None else next(k for k, w in wheels.items() if w == hub)
    for o in shown: o.parent = None; o.matrix_world.identity(); o.data.update()
    bpy.context.view_layer.update(); body = [o for o in shown if not o["hub"] and re.search(r"Body(Hood$|Roof|Rear|Pillars|Panels|Windshield$|Rearwindow)", o.name)]; dg = bpy.context.evaluated_depsgraph_get()
    from mathutils.bvhtree import BVHTree
    trees = [BVHTree.FromObject(o, dg) for o in body]
    def top(x, y):
        best = None
        for t in trees:
            h = t.ray_cast(Vector((x, y, 3)), Vector((0, 0, -1)))[0]
            if h and (best is None or h.z > best): best = h.z
        return .8 if best is None else best
    for o in kit(c, top): o["hub"] = ""
    for o in bpy.data.objects: o.select_set(o.type == "MESH")
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + ".glb"), export_apply=True, use_selection=True, export_extras=True, export_yup=True, export_texcoords=False, export_materials="EXPORT", export_image_format="NONE")

def picture(name):
    """A studio picture, only for checking the shape."""
    s = bpy.context.scene; s.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in [e.identifier for e in type(s.render).bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE_NEXT"
    s.render.resolution_x, s.render.resolution_y = 640, 340; colours = dict(paint=(.55, .03, .03, 1), second=(.02, .02, .025, 1))
    for m in bpy.data.materials:
        m.use_nodes = True; b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if b and (m.name in colours or m.name.startswith("Paint")): col = colours["paint" if m.name == "paint" or "Paint 1" in m.name else "second"]; [m.node_tree.links.remove(l) for l in list(b.inputs["Base Color"].links)]; b.inputs["Base Color"].default_value = col; b.inputs["Roughness"].default_value = .3
        if m.name.startswith("Glass") and b: b.inputs["Base Color"].default_value = (.01, .01, .015, 1); b.inputs["Transmission Weight"].default_value = 0
    w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.7, .78, .9, 1)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 3; sun.rotation_euler = (.7, .3, .4); s.collection.objects.link(sun)
    bpy.ops.mesh.primitive_plane_add(size=60); cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); s.collection.objects.link(cam); s.camera = cam; cam.data.lens = 52
    for tag, at in (("a", (4.6, 5.6, 1.9)), ("b", (-4.4, -5.8, 2.0))):
        cam.location = at; cam.rotation_euler = (Vector((0, 0, .58)) - cam.location).to_track_quat("-Z", "Y").to_euler(); s.render.filepath = os.path.join(out, f"{name}_{tag}.png"); bpy.ops.render.render(write_still=True)

for name, c in CARS.items():
    if only and name not in only: continue
    build(name, c); picture(name); print("MADE", name)
