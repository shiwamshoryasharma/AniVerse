"""Builds the 3D chibi companion (mesh, colours, bones) and exports frontend/src/assets/chibi.glb.
Run: blender -b --factory-startup -P scripts/make-chibi.py    Review sheet: node scripts/review-chibi.mjs

Brief
  Purpose     real-time companion for the app: Three.js at 30-60 fps on integrated graphics, also opens in Blender.
  Parts       Core (head, neck, hands), Headset, Ears, seven outfits, props named Prop_*, and guide rows from which the app grows the hair strands.
  Material    toon shader on corner colours, one draw call plus its outline per part; no texture files. It is made of overlapping
              shells, so it is not a print file: printing needs the shells merged first (no printer, supports or hardware).
  Size        3.5 units tall (1 unit = 34 mm gives a 120 mm figure), measured from the A-pose reference sheet:
              floor 0, trainers .43, stocking tops .91 and 1.01, skirt 1.12-1.34, ribbed hem 1.47, shoulders 1.95, chin 2.09, band 3.17.
  Pose        neutral A-pose, arms 44 degrees down, legs apart, nothing touching, so every limb bends cleanly.
  Blocks      (Casual) head and hair / ears and bows / hoodie and sleeves / skirt / legs / trainers; seams sit under the hood,
              the ribbed hem, the cuffs, the belt and the stocking tops.
  Limits      see CHECKS below; the export stops if one fails.

Z is up and she faces -Y. The corner colour's alpha tells the toon shader what a surface is: HAIR, CLOTH, SKIN or GLOW.
Hair carries UVs too: U is the strand's number plus the position across it, V the distance from its band of light. On skin V holds the shadow cast by the hair."""
import bmesh, bpy, json, math, os, random
from mathutils import Matrix, Vector as V, kdtree
from mathutils.bvhtree import BVHTree

HAIR, CLOTH, SKIN, GLOW = .2, .4, .7, 1.
silver, lilac, tip, black, dark = (.905, .875, .985, HAIR), (.8, .755, .955, HAIR), (.1, .68, 1., HAIR), (.185, .175, .265, CLOTH), (.1, .095, .16, CLOTH)
lavender = (.77, .73, .95, CLOTH)
white, cyan, blue, skin = (.9, .88, 1., CLOTH), (.05, .82, 1., GLOW), (.1, .42, .98, GLOW), (1., .865, .8, SKIN)
CHIN = 2.09  # height of the chin; everything on the head is measured from it
CHECKS = {'triangles': 70000, 'limb gap': .02}
bones, groups, guides, group = {}, {}, [], 'Core'

def mix(a, b, t): return tuple(x + (y - x) * t for x, y in zip(a, b))
def smooth(a, b, x): t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def at(points, t):
    """Catmull-Rom through tuples of any length, t in 0..1."""
    k = min(len(points) - 2, int(t * (len(points) - 1))); f = t * (len(points) - 1) - k
    p = [points[max(0, min(len(points) - 1, k + i))] for i in (-1, 0, 1, 2)]
    return [.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3) for a, b, c, d in zip(*p)]

def bone(name, head, tail, parent=None): bones[name] = (V(head), V(tail), parent)
def chain(names, blend=.35):
    """Weights along a chain of bones, softly blended around each joint."""
    def weigh(p):
        best = min(((p - (a + (b - a) * max(0, min(1, (p - a).dot(b - a) / (b - a).length_squared)))).length, i) for i, (a, b, _) in enumerate(bones[n] for n in names))[1]
        a, b, _ = bones[names[best]]; t = (p - a).dot(b - a) / (b - a).length_squared
        if t < blend and best: w = .5 + .5 * max(0, t) / blend; return {names[best]: w, names[best - 1]: 1 - w}
        if t > 1 - blend and best < len(names) - 1: w = .5 + .5 * max(0, 1 - t) / blend; return {names[best]: w, names[best + 1]: 1 - w}
        return {names[best]: 1}
    return weigh
def only(name): return lambda p: {name: 1}

def grid(rows, colour, weigh, closed=True, caps=(True, True), uv=None):
    """Skin a grid of points; colour(row, column) gives each corner's colour."""
    mesh = bpy.data.meshes.new('part'); bm = bmesh.new(); layer = bm.loops.layers.float_color.new('Color'); chart = bm.loops.layers.uv.new('UVMap')
    verts = [[bm.verts.new(p) for p in row] for row in rows]; n = len(rows[0])
    for r in range(len(rows) - 1):
        for c in range(n if closed else n - 1):
            d = (c + 1) % n; face = bm.faces.new((verts[r][c], verts[r][d], verts[r + 1][d], verts[r + 1][c])); shades = colour(r, c)
            if not isinstance(shades[0], tuple): shades = (shades, shades)
            for loop, shade in zip(face.loops, (shades[0], shades[0], shades[1], shades[1])): loop[layer] = shade
            for loop, spot in zip(face.loops, ((r, c), (r, c + 1), (r + 1, c + 1), (r + 1, c))): loop[chart].uv = uv(*spot) if uv else (0, 9)
    for end, row in ((0, 0), (1, -1)):
        if closed and caps[end]:
            centre = bm.verts.new(sum((v.co for v in verts[row]), V()) / n); shade = colour(0 if end == 0 else len(rows) - 2, 0); shade = shade[-end] if isinstance(shade[0], tuple) else shade
            for c in range(n):
                for loop in bm.faces.new((verts[row][c], verts[row][(c + 1) % n], centre)).loops: loop[layer] = shade
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces: face.smooth = True
    bm.to_mesh(mesh); bm.free(); return add(mesh, weigh)
def add(mesh, weigh):
    thing = bpy.data.objects.new('part', mesh); bpy.context.collection.objects.link(thing)
    for v in mesh.vertices:
        for name, w in weigh(v.co).items(): (thing.vertex_groups.get(name) or thing.vertex_groups.new(name=name)).add([v.index], w, 'REPLACE')
    groups.setdefault(group, []).append(thing); return thing

def fuse(build, weigh, colour, voxel, target):
    """Melts overlapping shapes into one clean skin with soft webbing, then trims it to about `target` triangles."""
    first = len(groups.setdefault(group, [])); build(); things = groups[group][first:]; del groups[group][first:]
    bpy.ops.object.select_all(action='DESELECT')
    for thing in things: thing.vertex_groups.clear(); thing.select_set(True)
    whole = things[0]; bpy.context.view_layer.objects.active = whole; bpy.ops.object.join()
    melt = whole.modifiers.new('melt', 'REMESH'); melt.mode = 'VOXEL'; melt.voxel_size = voxel; soft = whole.modifiers.new('soft', 'SMOOTH'); soft.factor = .5; soft.iterations = 3
    def ready(): return whole.evaluated_get(bpy.context.evaluated_depsgraph_get())
    trim = whole.modifiers.new('trim', 'DECIMATE'); size = sum(len(p.vertices) - 2 for p in ready().data.polygons); trim.ratio = min(1, target / size)
    mesh = bpy.data.meshes.new_from_object(ready()); bpy.data.objects.remove(whole)
    for name in [a.name for a in mesh.color_attributes]: mesh.color_attributes.remove(mesh.color_attributes[name])
    while mesh.uv_layers: mesh.uv_layers.remove(mesh.uv_layers[0])
    paint, chart = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'), mesh.uv_layers.new(name='UVMap')
    for loop in mesh.loops: paint.data[loop.index].color = colour; chart.data[loop.index].uv = (0, 9)
    for face in mesh.polygons: face.use_smooth = True
    return add(mesh, weigh)

def frames(points, n, normal):
    path = [V(at(points, i / (n - 1))[:3]) for i in range(n)]; out = []
    for i, p in enumerate(path):
        t = (path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized(); up = normal(p) if callable(normal) else V(normal)
        up = (up - t * up.dot(t)).normalized(); out.append((p, t.cross(up), up))
    return out
def tube(points, colour, weigh, n=18, sides=18, normal=(0, -1, .01), shape=None, uv=None):
    """points: (x, y, z, radius across, radius deep). colour(t, column 0..1)."""
    shape = shape or (lambda a: (math.cos(a), math.sin(a))); rows = []
    for i, (p, side, up) in enumerate(frames(points, n, normal)):
        *_, rx, ry = at(points, i / (n - 1)); rows.append([p + side * shape(2 * math.pi * c / sides)[0] * max(.0008, rx) + up * shape(2 * math.pi * c / sides)[1] * max(.0008, ry) for c in range(sides)])
    return grid(rows, lambda r, c: colour(r / (n - 1), (c + .5) / sides), weigh, uv=uv)
def ball(centre, r, colour, weigh, turn=None):
    centre, turn = V(centre), turn or Matrix(); rows = [[centre + turn @ V((r[0] * math.sin(a) * math.cos(b), r[1] * math.sin(a) * math.sin(b), r[2] * math.cos(a))) for b in [2 * math.pi * k / 20 for k in range(20)]] for a in [math.pi * (k + .3) / 14.6 for k in range(15)]]
    return grid(rows, lambda *_: colour, weigh)

def slab(place, size, colour, weigh):
    """A small box with softened corners."""
    return grid([[place @ V((math.copysign(abs(math.cos(a)) ** .35, math.cos(a)) * size[0] * k, math.copysign(abs(math.sin(a)) ** .35, math.sin(a)) * size[1] * k, z * size[2])) for a in [2 * math.pi * (c + .5) / 20 for c in range(20)]] for z, k in ((-1, .9), (-.7, 1), (.7, 1), (1, .88), (1, .02))], lambda *_: colour, weigh)

# ---------------------------------------------------------------- bones
bone('hips', (0, 0, 1.25), (0, 0, 1.45)); bone('spine', (0, 0, 1.45), (0, 0, 1.72), 'hips'); bone('chest', (0, 0, 1.72), (0, 0, 1.98), 'spine'); bone('head', (0, 0, CHIN - .04), (0, 0, CHIN + .5), 'chest')
HANDS = {}
for s, x in (('L', 1), ('R', -1)):
    bone('arm' + s, (.21 * x, 0, 1.915), (.49 * x, 0, 1.655), 'chest'); bone('fore' + s, (.49 * x, 0, 1.655), (.765 * x, -.02, 1.4), 'arm' + s); bone('hand' + s, (.765 * x, -.02, 1.4), (.9 * x, -.025, 1.28), 'fore' + s)
    bone('leg' + s, (.175 * x, 0, 1.25), (.2 * x, -.01, .78), 'hips'); bone('shin' + s, (.2 * x, -.01, .78), (.228 * x, .02, .27), 'leg' + s); bone('foot' + s, (.228 * x, .02, .27), (.236 * x, -.2, .06), 'shin' + s); bone('toe' + s, (.236 * x, -.2, .06), (.24 * x, -.38, .05), 'foot' + s)
    bone('ribbon%s0' % s, (.67 * x, .07, CHIN + .57), (.89 * x, .1, CHIN + .48), 'head'); bone('ribbon%s1' % s, (.89 * x, .1, CHIN + .48), (1.11 * x, .12, CHIN + .27), 'ribbon%s0' % s)
    along = V((.555, -.02, -.515)).normalized(); along.x *= x; wide = V((-.68 * x, -.05, -.73)).normalized(); wrist = V((.745 * x, -.02, 1.415)); HANDS[s] = (wrist, along, wide, [])
    for k in range(5):
        fan = (k - 1.5) * -.055; root, reach = (wrist + along * .058 + wide * .044, along * .084 + wide * .07) if k == 4 else (wrist + along * (.165 - .006 * abs(k - 1.2)) + wide * (.047 - .031 * k), (along + wide * fan) * (.152, .172, .16, .128)[k])
        HANDS[s][3].append((root, reach)); name = 'finger%s%d' % (s, k); bone(name + '0', root, root + reach * .5, 'hand' + s); bone(name + '1', root + reach * .5, root + reach, name + '0')
for name, x in (('L', .24), ('C', 0), ('R', -.24)): bone('coat%s0' % name, (x, .2, 1.34), (x * 1.3, .27, 1.0), 'hips'); bone('coat%s1' % name, (x * 1.3, .27, 1.0), (x * 1.5, .3, .6), 'coat%s0' % name)
for name, spot in (('L', [(.42, .26), (.8, -.06), (1.0, -.32), (1.03, -.54), (.88, -.74)]), ('C', [(0, .3), (0, -.02), (0, -.3), (0, -.56), (0, -.8)]), ('R', [(-.42, .26), (-.8, -.06), (-1.0, -.32), (-1.03, -.54), (-.88, -.74)])):
    for i in range(4): bone('hair%s%d' % (name, i), (spot[i][0], .34, CHIN + spot[i][1]), (spot[i + 1][0], .34, CHIN + spot[i + 1][1]), 'hair%s%d' % (name, i - 1) if i else 'head')
bone('ahoge0', (.03, 0, CHIN + 1.0), (.2, 0, CHIN + 1.18), 'head'); bone('ahoge1', (.2, 0, CHIN + 1.18), (-.08, 0, CHIN + 1.38), 'ahoge0')

# ---------------------------------------------------------------- head: rings of (height, half width, front, back)
SKULL = [(0, .07, -.31, -.22), (.018, .155, -.355, -.13), (.055, .24, -.397, -.03), (.12, .33, -.43, .12), (.21, .412, -.448, .26), (.32, .463, -.453, .36), (.44, .485, -.45, .415), (.56, .482, -.44, .43), (.67, .455, -.415, .415), (.78, .4, -.36, .37), (.87, .31, -.275, .285), (.93, .19, -.17, .175), (.955, .05, -.045, .045)]
def ring(z):
    z = max(0, min(.955, z)); k = next(i for i in range(len(SKULL) - 1) if z <= SKULL[i + 1][0]); return at(SKULL, (k + (z - SKULL[k][0]) / (SKULL[k + 1][0] - SKULL[k][0])) / (len(SKULL) - 1))
def skull(z, a, grow=0):
    """Point on the head at height z and angle a (0 = face, pi = back), pushed outwards by grow."""
    _, w, front, back = ring(z); mid = (front + back) / 2; s, c = math.sin(a), math.cos(a); e = .95
    p = V((w * math.copysign(abs(s) ** e, s), mid - (back - front) / 2 * math.copysign(abs(c) ** e, c), z)); out = p - V((0, 0, .47)); return p + out.normalized() * grow + V((0, 0, CHIN))
head = grid([[skull(.955 * (1 - math.cos(math.pi * r / 44)) / 2, 2 * math.pi * c / 64) for c in range(64)] for r in range(45)], lambda *_: skin, only('head'))
tube([(0, .02, 1.88, .1, .09), (0, .01, 1.98, .07, .07), (0, 0, CHIN + .1, .07, .07)], lambda *_: skin, only('head'), n=6)

middle = V((0, 0, CHIN + .47))
def lens(a): c, s = math.cos(a), math.sin(a); return math.copysign(abs(c) ** 1.15, c), (s if s > 0 else s * .45)
def lock(points, width, thick, weigh=only('head'), colour=None, normal=None, n=12, peak=.35, taper=1.7, under=True, both=False):
    """One bundle of hair. The app grows fine strands along the rows saved here; the mesh is only the shaded body underneath."""
    def size(t): return (.45 + .55 * smooth(0, peak, t)) * (1 - max(0, (t - peak) / (1 - peak)) ** taper)
    colour, normal = colour or (lambda t: silver), normal or (lambda p: p - middle); path = [(*at(points, i / (n - 1)), width / 2 * size(i / (n - 1)), thick * (.35 + .65 * size(i / (n - 1)))) for i in range(n)]; rows = []
    for i, (p, side, up) in enumerate(frames(path, n, normal)):
        w = sorted(weigh(p).items(), key=lambda pair: -pair[1])[:2]; w += [(w[0][0], 0)] * (2 - len(w)); names = list(bones)
        rows.append([round(v, 4) for v in (*[c for v in (p, side, up) for c in (v.x, v.z, -v.y)], path[i][3], path[i][4], names.index(w[0][0]), names.index(w[1][0]), w[0][1], *colour(i / (n - 1))[:3])])
    guides.append({'width': width, 'both': both, 'rows': rows})
    if under: tube([(*p[:3], max(.001, p[3] * .8), max(.001, p[4] * .55)) for p in path[:-1 - n // 7]] + [(*path[-1 - n // 7][:3], .001, .001)], lambda t, c: mix(mix(colour(t), lilac, .75), (.45, .4, .66, HAIR), .25), weigh, n=max(6, n * 2 // 3), sides=5, normal=normal, shape=lens)

# Scalp under the strands, open around the face.
def edge(a): return .66 - .3 * smooth(.75, 1.35, abs(a)) - .32 * smooth(1.5, 2.4, abs(a))
grid([[skull(edge(a) + (.955 - edge(a)) * math.sin(math.pi / 2 * r / 14), a, .035) for a in [(-1 + 2 * c / 48) * math.pi for c in range(48)]] for r in range(15)], lambda *_: mix(lilac, (.45, .4, .66, HAIR), .3), only('head'), caps=(False, True))
def spot(x, z, lift):
    """Point on the front of the head, given as it is seen from the front."""
    w = ring(z)[1]; return skull(z, math.copysign(math.asin(min(1, abs(x) / w) ** (1 / .95)), x), lift)
def fall(path, width, thick=.05, lift=.08, peak=.5, taper=1.25, n=12, **more):
    """path: (x, z) pairs seen from the front, from the root down to the tip."""
    lock([tuple(spot(x, z, lift - (.03 if i == 0 else .015 if i == len(path) - 1 else 0))) for i, (x, z) in enumerate(path)], width, thick, peak=peak, taper=taper, n=n, **more)
crown = tuple(V((0, -.03, CHIN + .985)))
# The fringe, read from the reference sheet: a broad middle, a slim lock on each side of it, then sweeps that part over the brows.
fall([(0, .88), (-.02, .74), (-.005, .56), (.03, .285)], .36, .06, .125, .48)
fall([(-.03, .87), (-.12, .72), (-.145, .52), (-.06, .32)], .17, .045, .1); fall([(.03, .87), (.13, .72), (.15, .52), (.085, .31)], .14, .045, .105)
fall([(-.04, .88), (-.18, .79), (-.29, .63), (-.35, .51), (-.325, .4)], .29, .05, .1); fall([(.04, .88), (.18, .79), (.29, .63), (.36, .49), (.35, .35)], .29, .05, .1)
fall([(-.03, .87), (-.1, .77), (-.2, .62), (-.24, .47)], .13, .035, .085); fall([(.03, .87), (.1, .77), (.21, .62), (.26, .46)], .13, .035, .085)
# Blue streak, and the dark notch each side of the parting.
fall([(-.07, .82), (-.085, .7), (-.04, .55), (.05, .46), (.17, .425)], .04, .014, .178, .45, colour=lambda t: (.05, .75, 1., HAIR), under=False)
for x in (-1, 1): fall([(.01 * x, .85), (.085 * x, .875), (.16 * x, .83), (.215 * x, .75)], .045, .008, .105, .5, colour=lambda t: (.6, .55, .8, HAIR), under=False)
for x in (-1, 1):
    side = lambda *p: [(q[0] * x, q[1], CHIN + q[2]) for q in p]; fade = lambda t: mix(silver, tip, .5 * smooth(.75, 1, t))
    # Locks that frame the face and curl in under the cheek, in front of the earphones.
    fall([(.06 * x, .9), (.3 * x, .79), (.42 * x, .58), (.43 * x, .33), (.35 * x, .18), (.215 * x, .125)], .2, .05, .1, n=14)
    lock([tuple(spot(.08 * x, .92, .06)), tuple(spot(.36 * x, .78, .1)), *side((.505, -.24, .52), (.5, -.28, .26), (.465, -.31, .08), (.39, -.34, .0))], .2, .05, peak=.5, normal=(x, -.95, 0), n=14)
    lock([tuple(spot(.1 * x, .93, .06)), tuple(spot(.38 * x, .78, .09)), *side((.53, -.18, .52), (.535, -.22, .28), (.5, -.25, .1))], .12, .036, peak=.5, normal=(x, -.75, 0), n=13)
    lock([tuple(spot(.2 * x, .9, .08)), tuple(spot(.4 * x, .76, .1)), *side((.56, -.2, .57), (.63, -.21, .53 if x < 0 else .5))], .1, .03, peak=.45, normal=(x * .5, -1, 0), n=11)
    # Sweeps from the parting that lie in front of the headband.
    for a, b, c, d, w in ((.1, .3, .43, .5, .26), (.13, .36, .49, .54, .26), (.05, .2, .33, .42, .26)):
        fall([(.02 * x, .945), (a * x, .92), (b * x, .82), (c * x, .66), (d * x, .5)], w, .045, .07, .55, n=12)
# Back of the head, then the long hair: it fans out to the hips and every tip curls in.
for i in range(9):
    a = math.pi * (.56 + .88 * i / 8); lock([crown, tuple(skull(.88, a, .03)), tuple(skull(.62, a, .045)), tuple(skull(.34, a, .035)), tuple(skull(.12, a, .01))], .38, .05, peak=.55, n=11)
def ends(t): return mix(silver, tip, smooth(.46, .9, t))
for layer, (count, spread, reach, width, thick) in enumerate([(7, .98, 1., .27, .085), (8, .84, .92, .26, .085), (7, .62, 1.06, .25, .08), (8, 1.06, .86, .12, .04), (6, .9, 1.07, .13, .04)]):
    for i in range(count):
        u = (-1 + 2 * i / (count - 1)) * spread; o = 1 if u > 0 else -1; w = abs(u); name = 'R' if u < -.3 else 'L' if u > .3 else 'C'; a = math.pi - u * 1.2; low = reach * (.84 - .16 * w) * (1 - .07 * ((i + layer) % 3)); y = .36 - .16 * w + .035 * (layer % 3); bend = .05 * (1 if (i + layer) % 2 else -1)
        lock([crown, tuple(skull(.8, a, .085)), tuple(skull(.42, a, .125)), (.76 * u, y, CHIN - .02), (.98 * u + bend * o, y - .02, CHIN - low * .4), (1.06 * u - bend * .4 * o, y - .01, CHIN - low * .7), (1.0 * u - bend * .5 * o, y, CHIN - low * .93), (.84 * u - .09 * o, y - .02, CHIN - low)], width, thick, chain(['hair%s%d' % (name, k) for k in range(4)]), ends, normal=lambda p: V((p.x * .5, 1, .05)), n=21, peak=.5, taper=1.5, both=True)
lock([(.04, -.04, CHIN + .95), (.15, -.02, CHIN + 1.05), (.2, 0, CHIN + 1.2), (.1, 0, CHIN + 1.35), (-.08, 0, CHIN + 1.375), (-.24, 0, CHIN + 1.27), (-.27, 0, CHIN + 1.15), (-.2, 0, CHIN + 1.09)], .21, .055, chain(['ahoge0', 'ahoge1']), lambda t: mix(silver, tip, smooth(.5, .95, t)), normal=(0, -1, 0), n=22, peak=.5, both=True)

# ---------------------------------------------------------------- headphones, ears and ribbons
group = 'Headset'
arc = [(math.cos(a) * .645, .0, CHIN + .42 + math.sin(a) * .69, .075, .042) for a in [math.pi * k / 24 for k in range(25)]]
tube(arc, lambda t, c: (.3, .28, .42, CLOTH) if .5 < c else lavender if .05 < c < .12 or .38 < c < .45 else black, only('head'), n=49, sides=28, normal=lambda p: p - V((0, .03, CHIN + .42)), shape=lambda a: (math.copysign(abs(math.cos(a)) ** .5, math.cos(a)), math.copysign(abs(math.sin(a)) ** .5, math.sin(a))))
def lathe(profile, place, weigh, sides=36):
    return grid([[place @ V((r * math.cos(2 * math.pi * c / sides), r * math.sin(2 * math.pi * c / sides), h)) for c in range(sides)] for h, r, _ in profile], lambda r, c: profile[r][2], weigh)
def strokes(lines, place, weigh, colour=cyan, onto=None, lift=.006):
    """Flat marks laid on a surface: each line is (points, half width, or one half width per point)."""
    tree = BVHTree.FromObject(onto, bpy.context.evaluated_depsgraph_get()) if onto else None; n = (place.to_3x3() @ V((0, 0, 1))).normalized()
    for points, wide in lines:
        rows = []
        for i, p in enumerate(points):
            d = (V(points[min(len(points) - 1, i + 1)]) - V(points[max(0, i - 1)])).normalized(); row = []; w = wide[i] if isinstance(wide, tuple) else wide
            for s in (-1, 0, 1) if tree and (max(wide) if isinstance(wide, tuple) else wide) >= .02 else (-1, 1):
                q = place @ V((p[0] - d.y * w * s, p[1] + d.x * w * s, 0)); hit = tree.ray_cast(q + n * .5, -n)[0] if tree else None; row.append((hit or q) + n * lift)
            rows.append(row)
        thing = grid(rows, lambda *_: colour, weigh, closed=False)
        if thing.data.polygons and thing.data.polygons[0].normal.dot(n) < 0: thing.data.flip_normals()
ELLIPSE = [(math.cos(a) * 1.12, math.sin(a) * .36 + math.cos(a) * .2 - .12) for a in [2 * math.pi * k / 28 for k in range(29)]]
LOGO = [([(-.62, -.8), (.08, .9)], .13), ([(.02, .9), (.58, -.8)], .13), (ELLIPSE, .06)]
for s, x in (('L', 1), ('R', -1)):
    ear = Matrix.Translation((.6 * x, -.05, CHIN + .27)) @ Matrix.Rotation(-.62 * x, 4, 'Z'); place = ear @ Matrix.Rotation(math.pi / 2 * x, 4, 'Y')
    lathe([(-.1, .13, dark), (-.07, .19, dark), (-.02, .21, dark), (.0, .205, dark), (.02, .225, black), (.08, .238, black), (.118, .23, cyan), (.136, .208, cyan), (.142, .18, black), (.126, .165, black), (.132, .085, black), (.132, .02, black)], place, only('head'))
    facing = ear @ Matrix.Translation((.14 * x, 0, 0)) @ Matrix(((0, 0, x), (x, 0, 0), (0, 1, 0))).to_4x4() @ Matrix.Scale(.096, 4)
    strokes(LOGO, facing, only('head'), white[:3] + (GLOW,), lift=.002)
    slab(Matrix.Translation((.628 * x, 0, CHIN + .6)) @ Matrix.Rotation(.24 * x, 4, 'Y'), (.052, .086, .026), lavender, only('head'))
    p = lambda a, y, z: ((a + .035) * x, y, CHIN + z + .03)
    group = 'Ears'
    stripe = lambda t, c: mix(blue, cyan, smooth(-.5, .45, t)) if abs(c - .25) < .05 or abs(c - .75) < .05 else black
    tube([(*p(.4, .02, .84), .2, .07), (*p(.44, .02, .91), .215, .095), (*p(.52, .02, 1.0), .175, .09), (*p(.6, .02, 1.09), .1, .065), (*p(.64, .02, 1.135), .045, .035), (*p(.647, .02, 1.143), .001, .001)], stripe, only('head'), n=24, sides=28)
    group = 'Headset'
    across = lambda t, c: cyan if .7 < t < .8 else blue if t < .1 else black
    tube([(*p(.6, .06, .59), .045, .035), (*p(.67, .07, .625), .115, .05), (*p(.77, .08, .68), .15, .055), (*p(.87, .08, .75), .11, .045), (*p(.95, .08, .815), .045, .025), (*p(.985, .08, .845), .001, .001)], across, only('head'), n=26, sides=24)
    tube([(*p(.7 + .1 * math.sin(a), .07 - .085 * math.cos(a), .61 - .02 * math.sin(a) - .02 * math.cos(a)), .022, .016) for a in [2 * math.pi * k / 16 for k in range(17)]], lambda *_: cyan, only('head'), n=26, sides=8, normal=(0, 0, 1))
    ball(p(.625, .05, .585), (.05, .05, .05), blue, only('head'))
    tube([(*p(.62, .07, .56), .05, .024), (*p(.74, .09, .52), .1, .026), (*p(.87, .1, .47), .125, .026), (*p(1.0, .11, .38), .1, .024), (*p(1.085, .12, .24), .02, .014)], lambda t, c: (mix(blue, cyan, smooth(0, .7, t)),) * 2, chain(['ribbon%s0' % s, 'ribbon%s1' % s]), n=22, normal=(0, -1, .25))
group = 'Core'
cross = spot(.335, .6, .19); aim = (cross - middle).normalized(); u = V((0, 0, 1)).cross(aim).normalized(); v = aim.cross(u)
for angle, shade in ((2.75, black), (1.05, blue)):
    d = u * math.cos(angle) + v * math.sin(angle); tube([(*(cross - d * .1), .026, .018), (*(cross + d * .1), .026, .018)], lambda *_: shade, only('head'), n=3, sides=8, normal=aim)

# ---------------------------------------------------------------- hands: palm, four fingers and a thumb melted into one skin, two joints per finger, nails on the back
for s, (wrist, along, wide, fingers) in HANDS.items():
    back = V((0, -1, 0)); back = (back - along * back.dot(along)).normalized()
    def flesh():
        still = only('head'); tube([(*(wrist - along * .05), .044, .04), (*(wrist + along * .01), .043, .036), (*(wrist + along * .07), .06, .034), (*(wrist + along * .13), .065, .03), (*(wrist + along * .172), .058, .024), (*(wrist + along * .19), .04, .014)], lambda *_: skin, still, n=16, sides=20, normal=back)
        ball(wrist + along * .062 + wide * .034 - back * .012, (.034, .03, .034), skin, still)
        for k, (root, reach) in enumerate(fingers):
            fat = (.0185, .0195, .0185, .0165, .021)[k]; palm = back * -.007
            tube([(*(root - reach * .3), fat * .95, fat * .95), (*root, fat, fat), (*(root + reach * .28), fat * .93, fat * .93), (*(root + reach * .52 + palm * .5), fat * .96, fat * .95), (*(root + reach * .85 + palm), fat * .74, fat * .74), (*(root + reach * .97 + palm * 1.2), fat * .45, fat * .45), (*(root + reach + palm * 1.2), .003, .003)], lambda *_: skin, still, n=16, sides=12, normal=back)
    def grip(p, s=s, fingers=fingers):
        best = min(range(5), key=lambda k: (p - (fingers[k][0] + fingers[k][1] * max(0, min(1, (p - fingers[k][0]).dot(fingers[k][1]) / fingers[k][1].length_squared)))).length); root, reach = fingers[best]
        t = (p - root).dot(reach) / reach.length_squared; a, b = smooth(-.14, .16, t), smooth(.36, .64, t); name = 'finger%s%d' % (s, best)
        return {bone: w for bone, w in (('hand' + s, 1 - a), (name + '0', a * (1 - b)), (name + '1', a * b)) if w > .001}
    fuse(flesh, grip, skin, .0062, 2600)
    for k, (root, reach) in enumerate(fingers):
        fat = (.0185, .0195, .0185, .0165, .021)[k]; up = back if k < 4 else (back + wide * .5).normalized(); up = (up - reach * up.dot(reach) / reach.length_squared).normalized(); spot_on = root + reach * .85 - back * .007 + up * fat * .66
        tube([(*(spot_on - reach * .1), fat * .45, .003), (*(spot_on), fat * .56, .0045), (*(spot_on + reach * .1 - up * .002), fat * .4, .003)], lambda *_: (1., .8, .77, SKIN), only('finger%s%d1' % (s, k)), n=5, sides=8, normal=up)

# ---------------------------------------------------------------- trainers: thick sole with a lit toe, rubber toe cap, laced upper, tongue and padded collar
def print_of(x, z, wide, toe, heel, spring=0., n=40):
    """A foot's outline at height z: half width at the ball, then how far forwards (toe) and backwards (heel) it reaches."""
    out, middle, half = [], (toe + heel) / 2, (heel - toe) / 2; low = 1 - smooth(.2, .33, z)
    for k in range(n):
        a = 2 * math.pi * k / n; s, c = math.sin(a), math.cos(a); y = middle - math.copysign(abs(c) ** .92, c) * half; arch = math.exp(-((y - .02) / .1) ** 2) if spring else 0
        fat = wide * (1 + low * (.05 * max(0, c) - .2 * max(0, -c) - .07 * math.exp(-((y - .03) / .11) ** 2))) # broad ball, slim waist, narrow heel
        out.append(V((.228 * x + math.copysign(abs(s) ** .78, s) * fat + .016 * x * low * max(0, c), y, z + spring * max(0, c) ** 3 + .7 * spring * arch)))
    return out
def spread(first, x):
    """Widens the foot towards the floor."""
    for thing in groups[group][first:]:
        for v in thing.data.vertices: k = 1 - smooth(.16, .36, v.co.z); v.co.y *= 1 + .085 * k; v.co.x += (v.co.x - .228 * x) * .05 * k
navy, seam = (.12, .17, .42, CLOTH), (.72, .69, .9, CLOTH)
SHELL = [(.105, .158, -.375, .197), (.14, .156, -.352, .198), (.17, .15, -.312, .196), (.2, .143, -.262, .192), (.235, .135, -.212, .185), (.27, .128, -.168, .178), (.305, .124, -.138, .172), (.34, .122, -.12, .17), (.375, .123, -.116, .171), (.38, .113, -.105, .159), (.345, .1, -.09, .145)]
def trainer(s, x, upper=black, trim=white, lit=cyan, high=.0):
    n = 40; toe = lambda c: min(c, n - 1 - c); first = len(groups.setdefault(group, []))
    def ankle(p, s=s):
        up, tip = smooth(.27, .42, p.z) * .7, smooth(-.15, -.27, p.y) if p.z < .3 else 0
        return {bone: w for bone, w in (('foot' + s, 1 - up - tip), ('shin' + s, up), ('toe' + s, tip)) if w > .001}
    # Sole: dark tread with a raised arch, the lit window under the toes, then the white rubber wall.
    wall = [(0, .15, -.37, .19), (.006, .163, -.388, .203), (.022, .172, -.398, .21), (.038, .174, -.4, .212), (.044, .175, -.401, .213), (.05, .179, -.405, .217), (.1, .179, -.404, .216), (.112, .173, -.397, .21), (.118, .163, -.385, .2)]
    def rubber(r, c): return (lit if r in (1, 2) and toe(c) < 6 or r == 3 and toe(c) < 5 else navy) if r < 4 else trim
    grid([print_of(x, z, w, a, b, .02 if r < 5 else .012, n) for r, (z, w, a, b) in enumerate(wall)], rubber, ankle)
    for k in range(8): w = (.07, .095, .105, .1, .08, .07, .072, .07)[k]; strokes([([(-w, .335 - .07 * k), (w, .335 - .07 * k)], .018)], Matrix.Translation((.234 * x, 0, .012 if k in (0, 4, 5) else .004)) @ Matrix.Rotation(math.pi, 4, 'X'), ankle, lit, lift=.0005)
    # Upper: low over the toes, climbing the instep to the ankle, with a firm heel piece.
    boot = grid([print_of(x, z + high * smooth(.24, .37, z), w, a, b, 0, n) for z, w, a, b in SHELL], lambda r, c: dark if r > 7 or toe(c) < 5 and r > 2 else navy if toe(c) > 14 and r < 5 else upper, ankle, caps=(False, False))
    # Toe cap: a rounded rubber dome with a lip where it meets the sole.
    grid([[V((.242 * x + math.sin(a) * .162 * math.cos(b), -.2 - math.cos(a) * .19 * math.cos(b), .114 + .092 * math.sin(b))) for a in [-1.5 + 3 * c / 20 for c in range(21)]] for b in [math.pi / 2 * .94 * r / 8 for r in range(9)]], lambda *_: trim, ankle, closed=False)
    tube([(.242 * x + math.sin(a) * .164, -.2 - math.cos(a) * .192, .122 + .01 * math.cos(a), .008, .008) for a in [-1.55 + 3.1 * c / 14 for c in range(15)]], lambda *_: seam, ankle, n=22, sides=6, normal=(0, 0, 1))
    # Four fat laces wrap over the instep; the tongue stands up behind them.
    slope = lambda z: next(a + (b - a) * (z - p) / (q - p) for (p, _, a, _), (q, _, b, _) in zip(SHELL, SHELL[1:]) if p <= z <= q)
    for k in range(4):
        z = .212 + .036 * k; y = slope(z) - .008; w = .074 - .004 * k; middle = .236 * x; tube([(middle - w - .012, y + .036, z - .022, .012, .011), (middle - w * .74, y - .002, z - .003, .0155, .0135), (middle, y - .012, z + .008, .0165, .0145), (middle + w * .74, y - .002, z - .003, .0155, .0135), (middle + w + .012, y + .036, z - .022, .012, .011)], lambda *_: trim, ankle, n=14, sides=10, normal=(0, -1, .7))
    tube([(.234 * x, -.135, .315, .05, .014), (.233 * x, -.146, .345, .058, .018), (.232 * x, -.148, .38 + high, .062, .02), (.231 * x, -.154, .435 + high, .063, .02), (.231 * x, -.157, .458 + high, .05, .014), (.231 * x, -.156, .464 + high, .02, .005)], lambda *_: trim, ankle, n=16, sides=14, normal=(0, -1, .1), shape=lambda a: (math.copysign(abs(math.cos(a)) ** .6, math.cos(a)), math.sin(a)))
    # Padded collar, open at the front, with its dark lining, a pull tab, and a seam along the side.
    ring_at = lambda a, r, z: (.228 * x + math.sin(a) * (.122 + r), .027 - math.cos(a) * (.145 + r), z + high)
    arc = [.6 + (2 * math.pi - 1.2) * k / 16 for k in range(17)]; out = lambda p: V((p.x - .228 * x, p.y - .027, 0))
    tube([(*ring_at(a, .006, .378 - .012 * math.cos(a)), .043, .019) for a in arc], lambda *_: trim, ankle, n=30, sides=12, normal=out, shape=lambda a: (math.copysign(abs(math.cos(a)) ** .55, math.cos(a)), math.copysign(abs(math.sin(a)) ** .55, math.sin(a))))
    tube([(*ring_at(a, -.012, .418 - .012 * math.cos(a)), .012, .014) for a in arc], lambda *_: dark, ankle, n=30, sides=8, normal=out)
    tube([(.228 * x, .186, .29 + high, .016, .008), (.228 * x, .199, .36 + high, .021, .009), (.228 * x, .195, .425 + high, .018, .008)], lambda *_: lit, ankle, n=8, sides=8, normal=(0, 1, 0))
    face_on = Matrix.Translation((.228 * x + .5 * x * math.sin(1.25), -.02 - .5 * math.cos(1.25), .225)) @ Matrix.Rotation(1.25 * x, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X')
    strokes([(ELLIPSE, .09), ([(-.62, -.8), (.08, .9)], .17), ([(.02, .9), (.58, -.8)], .17)], face_on @ Matrix.Scale(.056, 4), ankle, (.4, .92, 1., GLOW), onto=boot, lift=.005)
    spread(first, x)

# ---------------------------------------------------------------- hoodie, skirt and arms
group = 'Casual'
trunk = chain(['hips', 'spine', 'chest'], .5)
def rib(t, c): return (dark, (.2, .19, .29, CLOTH))[int(c * 40) % 2]
# A bloused body over a ribbed hem, an open hood with a lilac trim, a front pocket and thick cords.
torso = tube([(0, 0, 1.45, .28, .22), (0, 0, 1.465, .315, .245), (0, 0, 1.51, .335, .262), (0, 0, 1.57, .325, .255), (0, 0, 1.66, .275, .222), (0, 0, 1.76, .238, .196), (0, 0, 1.86, .225, .18), (0, 0, 1.94, .19, .155), (0, .01, 2.0, .11, .1)], lambda t, c: black, trunk, n=32, sides=40, normal=(0, -1, 0))
tube([(0, 0, 1.335, .285, .228), (0, 0, 1.345, .305, .243), (0, 0, 1.41, .308, .245), (0, 0, 1.465, .29, .232)], lambda t, c: dark if .1 < t < .16 else black, trunk, n=12, sides=44, normal=(0, -1, 0))
folded = [(math.sin(a) * (.2 + .05 * math.sin(a / 2)), .03 - math.cos(a) * (.2 if math.cos(a) > 0 else .17), 1.915 + .1 * math.sin(a / 2) ** .8 - .035 * max(0, math.cos(a)) ** 3) for a in [.2 + (2 * math.pi - .4) * k / 28 for k in range(29)]]
outward = lambda p: V((p.x, p.y - .03, 0)).normalized() + V((0, 0, .5))
full = [math.sin((.2 + 5.88 * k / 28) / 2) for k in range(29)]
tube([(*p, .05 + .055 * full[k], .035 + .045 * full[k]) for k, p in enumerate(folded)], lambda t, c: black, only('chest'), n=52, sides=20, normal=outward)
tube([(p[0], p[1], p[2] + .04 + .05 * full[k], .022, .022) for k, p in enumerate(folded)], lambda *_: lavender, only('chest'), n=52, sides=10, normal=outward)
tube([(0, .17, 2.0, .14, .05), (0, .26, 1.92, .19, .075), (0, .29, 1.8, .13, .065), (0, .26, 1.7, .012, .015)], lambda t, c: black, only('chest'), n=16, normal=(0, 1, .2))
flat = Matrix.Translation((0, -.6, 1.7)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
def sheet_mark(corners, colour, lift=.006):
    """A four-cornered patch wrapped onto the hoodie."""
    a, b, c, d = map(V, corners); strokes([([tuple((a.lerp(d, k / 8) + b.lerp(c, k / 8)) / 2) for k in range(9)], tuple((b.lerp(c, k / 8) - a.lerp(d, k / 8)).length / 2 for k in range(9)))], flat, trunk, colour, onto=torso, lift=lift)
strokes([([(0, .285 - .015 * k) for k in range(8)], tuple(.075 * (1 - k / 7) + .001 for k in range(8)))], flat, trunk, skin, onto=torso, lift=.004)
strokes(LOGO, flat @ Matrix.Translation((0, .085, 0)) @ Matrix.Scale(.095, 4), trunk, (.4, .92, 1., GLOW), onto=torso)
strokes([([(-.115, -.05), (.115, -.05)], .006), ([(-.115, -.05), (-.15, -.12), (-.17, -.2)], .006), ([(.115, -.05), (.15, -.12), (.17, -.2)], .006)], flat, trunk, dark, onto=torso, lift=.008)
strokes([([(-.13 + .026 * k, -.175) for k in range(11)], .024)], flat, trunk, lavender, onto=torso)
for x in (-1, 1):
    strokes([([(.12 * x, -.068), (.145 * x, -.12), (.158 * x, -.185)], .016)], flat, trunk, dark, onto=torso, lift=.01); strokes([([(.129 * x, -.092), (.138 * x, -.112)], .007)], flat, trunk, blue, onto=torso, lift=.014)
    strokes([([(.2 * x + .018 * k * x, -.157 + .003 * k) for k in range(5)], .02)], flat, trunk, cyan, onto=torso)
    tube([(.115 * x, -.2, 1.915, .014, .014), (.145 * x, -.225, 1.86, .015, .015), (.158 * x, -.225, 1.78, .015, .015), (.16 * x, -.235, 1.7, .015, .015)], lambda *_: lavender, trunk, n=12, sides=8)
    tube([(.16 * x, -.236, 1.725, .018, .018), (.16 * x, -.238, 1.715, .029, .026), (.161 * x, -.25, 1.64, .029, .026), (.161 * x, -.251, 1.63, .014, .014)], lambda *_: cyan, trunk, n=10, sides=12)
# Knife pleats: each one rises towards its edge, then tucks under the next.
PLEATS, STEPS = 18, 7
def pleats():
    rows = []
    for r in range(19):
        t = r / 18; radius = .295 + .155 * t ** .8; row = []
        for c in range(PLEATS * STEPS):
            k = (c % STEPS) / STEPS; push = 1 + t ** .7 * (.1 * k / .86 if k < .86 else .1 * (1 - k) / .14) - .04 * t; a = 2 * math.pi * (c + (.55 if k > .8 else 0)) / (PLEATS * STEPS)
            row.append(V((math.sin(a) * radius * push, -math.cos(a) * radius * .86 * push, 1.36 - .243 * t)))
        rows.append(row)
    return rows + [[V((p.x * .965, p.y * .965, p.z + .012)) for p in rows[-1]]] + [[V((p.x * .93, p.y * .93, p.z + .004)) for p in row] for row in rows[-4::-4]]
def cloth(r, c):
    pleat, k = c // STEPS, c % STEPS
    if r > 18: return dark
    if r in (13, 14, 15): return cyan
    if pleat in (3, 14) and r < 13: return lavender if 1 <= k < 5 else black
    return dark if k == 7 else black
def sway(p):
    w = .45 * smooth(1.34, 1.14, p.z) * smooth(0, .2, abs(p.x)); return {'hips': 1 - w, 'legL' if p.x > 0 else 'legR': w}
grid(pleats(), cloth, sway, caps=(False, False))
ball((0, 0, 1.23), (.3, .235, .13), dark, only('hips'))
# The belt hangs lower on her right hip, with a big buckle and a loose strap.
tube([(math.sin(a) * .325, -math.cos(a) * .262, 1.385 + .028 * math.sin(a), .034, .016) for a in [2 * math.pi * k / 24 for k in range(25)]], lambda *_: dark, only('hips'), n=44, sides=8, normal=lambda p: V((p.x, p.y, 0)))
buckle = Matrix.Translation((-.17, -.237, 1.372)) @ Matrix.Rotation(-.42, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Rotation(-.1, 4, 'Z')
for size, place, shade in (((.03, .058, .02), (-.075, 0, 0), blue), ((.03, .058, .02), (.075, 0, 0), cyan), ((.09, .016, .017), (0, .034, 0), blue), ((.09, .016, .017), (0, -.034, 0), blue), ((.018, .05, .013), (-.15, 0, -.012), cyan)): slab(buckle @ Matrix.Translation(place), size, shade, only('hips'))
tube([(-.17, -.262, 1.34, .03, .012), (-.18, -.3, 1.26, .032, .012), (-.187, -.342, 1.17, .034, .012), (-.19, -.355, 1.135, .034, .012)], lambda *_: lavender, only('hips'), n=8, sides=8)

for s, x in (('L', 1), ('R', -1)):
    arm, leg = chain(['arm' + s, 'fore' + s]), chain(['leg' + s, 'shin' + s], .3)
    def sleeve(t, c):
        if .6 < t < .7: return cyan
        return lavender if t < .57 and (abs(c - .33) < .03 or abs(c - .2) < .03) else dark if .795 < t < .815 else black
    tube([(.13 * x, 0, 1.955, .08, .08), (.21 * x, 0, 1.905, .112, .108), (.33 * x, 0, 1.8, .115, .11), (.45 * x, 0, 1.692, .118, .112), (.545 * x, -.005, 1.603, .13, .124), (.63 * x, -.012, 1.524, .136, .128), (.685 * x, -.016, 1.472, .105, .1), (.7 * x, -.018, 1.458, .092, .088), (.765 * x, -.02, 1.398, .09, .086), (.757 * x, -.02, 1.405, .06, .06)], sleeve, arm, n=40, sides=24, normal=(0, -.35, 1))
    top = .214 if x > 0 else .323
    def stocking(t, c): return skin if t < top else dark if t < top + .025 else black
    thigh = tube([(.165 * x, 0, 1.27, .14, .15), (.18 * x, 0, 1.12, .145, .15), (.19 * x, -.004, .98, .138, .142), (.198 * x, -.01, .86, .118, .122), (.205 * x, -.014, .76, .108, .112), (.215 * x, .008, .64, .112, .12), (.224 * x, .02, .54, .11, .12), (.227 * x, .018, .44, .088, .096), (.228 * x, .016, .3, .08, .088)], stocking, leg, n=44, sides=24, normal=(0, -1, 0))
    strokes([([(.2 * x, .845 - .013 * k) for k in range(5)], tuple(.04 * (1 - k / 4) + .001 for k in range(5)))], Matrix.Translation((0, -.4, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), leg, (.3, .85, .95, GLOW), onto=thigh, lift=.012)
    if x < 0:
        tube([(.187 * x + math.sin(a) * .139, -math.cos(a) * .143, 1.02, .026, .013) for a in [2 * math.pi * k / 20 for k in range(21)]], lambda *_: dark, only('leg' + s), n=30, sides=8, normal=lambda p, x=x: V((p.x - .187 * x, p.y, 0)))
        pouch = Matrix.Translation((.215 * x, -.154, 1.02)) @ Matrix.Rotation(-.2, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X')
        slab(pouch, (.038, .05, .022), blue, only('leg' + s)); slab(pouch @ Matrix.Translation((0, 0, .017)), (.013, .02, .008), (.06, .2, .62, CLOTH), only('leg' + s))
    trainer(s, x)

# ---------------------------------------------------------------- the other outfits: same body, same bones, their own clothes
gold, steel = (.95, .74, .32, CLOTH), (.86, .88, .97, CLOTH)
def paint(*rgb): return (*rgb, CLOTH)
def boxy(k=.5): return lambda a: (math.copysign(abs(math.cos(a)) ** k, math.cos(a)), math.copysign(abs(math.sin(a)) ** k, math.sin(a)))
def hang(top=1.36, low=.95, most=.8, tails=True):
    """Cloth below the waist: the front follows the legs, the back swings on its own bones."""
    def weigh(p):
        w = most * smooth(top, low, p.z); back = smooth(.02, .16, p.y) if tails else 0; out = {'hips': 1 - w}; leg, side = ('legL', 'coatL') if p.x > 0 else ('legR', 'coatR'); knee = smooth(.86, .62, p.z); far = smooth(1.05, .85, p.z); middle = 1 - smooth(.04, .2, abs(p.x))
        if back < 1: out[leg] = w * (1 - back) * (1 - knee); out['shin' + leg[3]] = w * (1 - back) * knee
        for part, share in (('0', 1 - far), ('1', far)): out['coatC' + part] = w * back * middle * share; out[side + part] = w * back * (1 - middle) * share
        kept = sorted(((bone, v) for bone, v in out.items() if v > .01), key=lambda pair: -pair[1])[:4]; total = sum(v for _, v in kept); return {bone: v / total for bone, v in kept}
    return weigh
def drape(rings, paint, weigh, folds=0, deep=0., n=56, rows=18, gap=0., thick=.012, hem=None, slant=0.):
    """A hanging shell from (height, half width, half depth) rings; gap leaves the front open, folds ripple the lower edge."""
    def point(t, a, grow):
        z, rx, ry = at(rings, t); wave = 1 + deep * t * math.cos(folds * a) + grow; drop = (hem(a) if hem else 0) * t ** 3 + slant * math.cos(a) * t
        return V((math.sin(a) * rx * wave, -math.cos(a) * ry * wave, z + drop))
    span = [gap / 2 + (2 * math.pi - gap) * c / (n - 1 if gap else n) for c in range(n)]; outer = [[point(r / rows, a, 0) for a in span] for r in range(rows + 1)]
    inner = [[p * 1 - V((p.x, p.y, 0)).normalized() * thick + V((0, 0, .004)) for p in row] for row in (outer[-1], *outer[-4::-4])]
    return grid(outer + inner, lambda r, c: paint(min(1, r / rows), c / n), weigh, closed=not gap, caps=(False, False))
SLEEVE = [(.13, 0, 1.955, .08, .08), (.21, 0, 1.905, .1, .098), (.33, 0, 1.8, .094, .092), (.45, 0, 1.692, .09, .088), (.545, -.005, 1.603, .088, .086), (.63, -.012, 1.524, .084, .082), (.7, -.018, 1.458, .078, .075), (.765, -.02, 1.398, .076, .072), (.757, -.02, 1.405, .05, .05)]
def arm_tube(s, x, colour, points=SLEEVE, n=30, sides=20, scale=1.): return tube([(px * x, y, z, a * scale, b * scale) for px, y, z, a, b in points], colour, chain(['arm' + s, 'fore' + s]), n=n, sides=sides, normal=(0, -.35, 1))
def on_arm(x, t0, t1, grow, n=3): return [(*at([(p[0] * x, p[1], p[2]) for p in SLEEVE[:-1]], t0 + (t1 - t0) * k / (n - 1)), *grow[min(k, len(grow) - 1)]) for k in range(n)]
LEG = [(.165, 0, 1.27, .14, .15), (.18, 0, 1.12, .145, .15), (.19, -.004, .98, .138, .142), (.198, -.01, .86, .118, .122), (.205, -.014, .76, .108, .112), (.215, .008, .64, .112, .12), (.224, .02, .54, .11, .12), (.227, .018, .44, .088, .096), (.228, .016, .3, .08, .088)]
def leg_tube(s, x, colour, points=LEG, n=34, sides=22, grow=0.): return tube([(px * x, y, z, a + grow, b + grow) for px, y, z, a, b in points], colour, chain(['leg' + s, 'shin' + s], .3), n=n, sides=sides, normal=(0, -1, 0))
def torso_of(colour, grow=0.): return tube([(px, y, z, a + grow, b + grow) for px, y, z, a, b in ((0, 0, 1.33, .27, .215), (0, 0, 1.44, .252, .2), (0, 0, 1.56, .232, .186), (0, 0, 1.68, .234, .19), (0, 0, 1.79, .238, .196), (0, 0, 1.87, .225, .18), (0, 0, 1.94, .19, .155), (0, .01, 2.0, .11, .1))], colour, trunk, n=26, sides=40, normal=(0, -1, 0))
def round_waist(z, rx, ry, colour, wide=.03, deep=.014, weigh=None, dip=0.): return tube([(math.sin(a) * rx, -math.cos(a) * ry, z + dip * math.sin(a), wide, deep) for a in [2 * math.pi * k / 24 for k in range(25)]], lambda *_: colour, weigh or only('hips'), n=40, sides=8, normal=lambda p: V((p.x, p.y, 0)), shape=boxy(.6))
def shoe(s, x, upper, sole, high=None, trim=None, point=0.):
    """A plain shoe; with high it becomes a boot up to that height."""
    n = 32; first = len(groups[group]); tip = lambda p, s=s: {'toe' + s: smooth(-.15, -.27, p.y), 'foot' + s: 1 - smooth(-.15, -.27, p.y)} if p.z < .26 and -.15 > p.y > -.27 else {'toe' + s: 1} if p.z < .26 and p.y <= -.27 else {'foot' + s: 1 - smooth(.26, .42, p.z) * .7, 'shin' + s: smooth(.26, .42, p.z) * .7} if p.z > .26 else {'foot' + s: 1}
    grid([print_of(x, z, w, a - point * .3, b, .016, n) for z, w, a, b in ((0, .14, -.36, .19), (.008, .155, -.38, .203), (.03, .162, -.39, .208), (.056, .16, -.388, .206), (.062, .15, -.375, .2))], lambda *_: sole, tip)
    rows = [(.05, .15, -.374 - point * .3, .196), (.09, .15, -.366 - point * .3, .198), (.14, .145, -.335 - point * .2, .196), (.18, .138, -.28, .192), (.215, .13, -.22, .185), (.25, .122, -.165, .175), (.29, .113, -.115, .155), (.33, .1, -.088, .13)]
    made = grid([print_of(x, z, w, a, b, 0, n) for z, w, a, b in rows], lambda r, c: upper, tip, caps=(False, False))
    if point: tube([(.24 * x, -.37 - point * .3, .1, .05, .045), (.242 * x, -.44 - point * .4, .13, .03, .03), (.244 * x, -.47 - point * .5, .19, .018, .018), (.244 * x, -.44 - point * .5, .225, .004, .004)], lambda *_: upper, only('toe' + s), n=12, sides=10, normal=(1, 0, 0))
    spread(first, x)
    if high:
        t = next(k for k in range(1, 200) if at(LEG[::-1], k / 199)[2] >= high) / 199
        points = [at(LEG[::-1], t * k / 9) for k in range(10)]; tube([(px * x, y, z, a + .016 + .006 * k / 9, b + .016 + .006 * k / 9) for k, (px, y, z, a, b) in enumerate(points)] + [(points[-1][0] * x, points[-1][1], high - .01, points[-1][3] + .004, points[-1][4] + .004)], lambda t, c: (trim or upper) if t > .86 else upper, chain(['leg' + s, 'shin' + s], .3), n=24, sides=22, normal=(0, -1, 0))
    return made
def patch(points, wide, place, colour, onto, weigh=None, lift=.006): strokes([(points, wide)], place, weigh or trunk, colour, onto=onto, lift=lift)
def dome(centre, r, colour, weigh, turn=None, low=.55, rows=7, sides=16):
    """The upper part of a ball: shoulder plates, knee plates, bun covers."""
    centre, turn = V(centre), turn or Matrix(); shell = [[centre + turn @ V((r[0] * k * math.sin(a) * math.cos(b), r[1] * k * math.sin(a) * math.sin(b), r[2] * k * math.cos(a))) for b in [2 * math.pi * c / sides for c in range(sides)]] for a, k in [(math.pi * low * q / rows + .02, 1) for q in range(rows + 1)] + [(math.pi * low, .88)]]
    return grid(shell, lambda r, c: colour(r / rows) if callable(colour) else colour, weigh, caps=(True, False))
def star(centre, r, colour, weigh, aim, deep=.02, tips=5):
    aim = V(aim).normalized(); u = V((0, 0, 1)).cross(aim); u = u.normalized() if u.length > .01 else V((1, 0, 0)); v = aim.cross(u); centre = V(centre)
    ring_of = lambda k, d: [centre + aim * d + (u * math.sin(math.pi * c / tips) + v * math.cos(math.pi * c / tips)) * (r if c % 2 == 0 else r * .45) * k for c in range(tips * 2)]
    return grid([ring_of(1, -deep * .5), ring_of(1, deep * .3), ring_of(.15, deep)], lambda *_: colour, weigh)
SIDES = (('L', 1), ('R', -1))
head_on = only('head')

# Hacker: roomy tech jacket with a high collar, cargo trousers, a visor pushed up on the forehead.
group = 'Hacker'; coal, moss, ash = paint(.12, .14, .16), paint(.2, .25, .25), paint(.42, .47, .5)
jacket = tube([(0, 0, 1.36, .29, .23), (0, 0, 1.39, .33, .26), (0, 0, 1.47, .355, .28), (0, 0, 1.6, .33, .262), (0, 0, 1.74, .285, .232), (0, 0, 1.86, .245, .2), (0, 0, 1.94, .2, .165), (0, .01, 2.0, .13, .12)], lambda t, c: moss if t < .1 else coal, trunk, n=34, sides=40, normal=(0, -1, 0))
drape([(2.085, .19, .17), (2.03, .185, .165), (1.96, .205, .18), (1.9, .24, .205)], lambda t, c: cyan if .28 < t < .4 else moss, only('chest'), n=44, rows=10, gap=.5, thick=.03)
for path, wide, shade in (([(0, .27), (0, .1), (0, -.1), (0, -.28)], .012, cyan), ([(-.06, .12), (-.12, .06), (-.12, -.06), (-.18, -.12)], .008, cyan), ([(.06, .04), (.13, -.02), (.13, -.14)], .008, cyan), ([(-.2, .02), (-.17, .02)], .03, ash), ([(.09, .16), (.17, .16)], .032, moss)): patch([tuple(at(path, k / 14)) for k in range(15)], wide, flat, shade, jacket)
for x in (-1, 1): patch([(.1 * x + .016 * k * x, -.19 + .004 * k) for k in range(8)], .045, flat, moss, jacket)
for s, x in SIDES:
    arm_tube(s, x, lambda t, c: cyan if .5 < t < .535 or .585 < t < .61 else moss if t < .2 or t > .84 else cyan if abs(c - .27) < .03 and t < .5 else coal, scale=1.38, n=40)
    dome((.2 * x, -.005, 1.92), (.13, .125, .09), lambda t: cyan if t > .85 else ash, only('arm' + s), Matrix.Rotation(-.55 * -x, 4, 'Y'))
    wrist, along, wide, fingers = HANDS[s]; tube([(*(wrist - along * .03), .052, .048), (*(wrist + along * .07), .068, .043), (*(wrist + along * .15), .072, .037), (*(wrist + along * .155), .06, .026)], lambda t, c: cyan if t > .86 else coal, only('hand' + s), n=9, sides=18, normal=V((0, -1, 0)))
    trouser = leg_tube(s, x, lambda t, c: cyan if abs(c - (.0 if x > 0 else .5)) < .022 or abs(c - 1) < .022 and x > 0 else moss if t > .9 else coal, [(.165, 0, 1.36, .15, .17), (.18, 0, 1.2, .165, .175), (.195, 0, 1.0, .17, .175), (.205, 0, .8, .155, .165), (.215, .005, .62, .16, .17), (.224, .012, .5, .15, .162), (.227, .016, .43, .112, .122), (.227, .016, .4, .108, .118)], n=36, sides=26)
    slab(Matrix.Translation((.375 * x, .0, .96)) @ Matrix.Rotation(math.pi / 2 * x, 4, 'Y') @ Matrix.Rotation(-.03, 4, 'Z'), (.09, .075, .026), moss, only('leg' + s)); slab(Matrix.Translation((.4 * x, .0, 1.02)) @ Matrix.Rotation(math.pi / 2 * x, 4, 'Y'), (.026, .08, .012), ash, only('leg' + s))
    dome((.207 * x, -.12, .77), (.075, .06, .09), ash, only('shin' + s), Matrix.Rotation(math.pi / 2, 4, 'X'), low=.5)
    trainer(s, x, paint(.16, .2, .2), paint(.34, .38, .42))
round_waist(1.375, .325, .262, ash, .03); slab(Matrix.Translation((0, -.27, 1.375)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), (.05, .036, .02), cyan, only('hips'))
visor = [(*skull(.735 + .02 * abs(a), a, .165), .062, .02) for a in [-1.02 + 2.04 * k / 16 for k in range(17)]]; tube(visor, lambda t, c: cyan if c < .5 and .06 < t < .94 else coal, head_on, n=34, sides=12, normal=lambda p: p - middle, shape=boxy(.45))
tube([(*skull(.735 + .02 * abs(a), a, .18), .073, .012) for a in [-1.06 + 2.12 * k / 16 for k in range(17)]], lambda *_: coal, head_on, n=34, sides=10, normal=lambda p: p - middle, shape=boxy(.45))

# Mage: long robe open over a white dress, bell sleeves, a short cape with a gem, circlet and floating crystals.
group = 'Mage'; royal, pearl, sky_blue = paint(.17, .25, .62), paint(.93, .93, 1.), paint(.55, .7, .98)
dress = torso_of(lambda t, c: pearl)
drape([(1.42, .262, .21), (1.25, .33, .27), (.95, .4, .34), (.62, .46, .4)], lambda t, c: gold if .88 < t < .94 else pearl, hang(1.4, .9, .85), 10, .045)
drape([(1.44, .275, .222), (1.25, .355, .3), (.9, .47, .42), (.4, .56, .53)], lambda t, c: gold if .9 < t < .965 or c < .025 or c > .955 else royal, hang(1.4, .9, .8), 9, .06, gap=1.25, n=64, rows=24)
round_waist(1.415, .285, .232, gold, .034, .02); star((0, -.255, 1.415), .075, cyan, only('hips'), (0, -1, 0), .03, 4)
drape([(2.0, .125, .115), (1.95, .21, .185), (1.84, .33, .25), (1.68, .405, .31)], lambda t, c: gold if t > .87 else royal, lambda p: (lambda w: {'chest': 1 - w, 'arm' + ('L' if p.x > 0 else 'R'): w})(.55 * smooth(.14, .36, abs(p.x))), 12, .03, n=60, rows=14, thick=.02)
drape([(2.06, .175, .155), (2.0, .16, .14), (1.95, .18, .16)], lambda t, c: gold if t < .2 else pearl, only('chest'), n=36, rows=6, gap=.9, thick=.02)
star((0, -.235, 1.925), .07, gold, only('chest'), (0, -1, .25), .02, 8); ball((0, -.25, 1.925), (.034, .02, .034), cyan, only('chest'))
strokes([([(-.0, .12), (0, -.24)], .05)], flat, trunk, sky_blue, onto=dress); strokes(LOGO, flat @ Matrix.Translation((0, -.03, 0)) @ Matrix.Scale(.05, 4), trunk, gold, onto=dress, lift=.012)
for s, x in SIDES:
    arm_tube(s, x, lambda t, c: pearl, SLEEVE[:-1] + [(.757, -.02, 1.405, .05, .05)])
    arm_tube(s, x, lambda t, c: gold if .8 < t < .86 else royal, [(.13, 0, 1.95, .07, .07), (.22, 0, 1.9, .115, .112), (.36, 0, 1.775, .11, .108), (.48, .01, 1.665, .12, .125), (.58, .03, 1.56, .15, .165), (.665, .06, 1.455, .185, .205), (.672, .062, 1.446, .18, .2), (.64, .045, 1.48, .155, .17), (.56, .02, 1.57, .1, .11)], n=34, sides=28)
    leg_tube(s, x, lambda t, c: pearl); shoe(s, x, royal, gold, .62, gold)
tube([(*skull(.7 + .05 * math.cos(a * 1.4), a, .16), .016, .01) for a in [-1.5 + 3 * k / 18 for k in range(19)]], lambda *_: gold, head_on, n=40, sides=8, normal=lambda p: p - middle); star(skull(.77, 0, .185), .075, gold, head_on, (0, -1, .35), .025, 4); ball(skull(.77, 0, .205), (.026, .02, .034), cyan, head_on)
for a, r, z in ((-1.15, .98, 1.02), (1.15, .98, 1.02), (-1.75, 1.05, .55), (1.75, 1.05, .55), (0, .1, 1.42)):
    c = V((math.sin(a) * r, .12, CHIN + z)); grid([[c + V((math.cos(k * math.pi / 3) * w, math.sin(k * math.pi / 3) * w, h)) for k in range(6)] for h, w in ((-.1, .004), (.02, .042), (.1, .004))], lambda r, k: cyan if k % 2 else blue, head_on)

# Swordswoman: white and gold armour over a navy tunic, coat tails, thigh boots, winged hair clips, a sword at the hip.
group = 'Sword'; night, wine = paint(.16, .19, .42), paint(.72, .14, .24)
tunic = torso_of(lambda t, c: night)
plate = tube([(0, 0, 1.53, .255, .21), (0, 0, 1.55, .262, .218), (0, -.004, 1.64, .262, .226), (0, -.008, 1.75, .268, .236), (0, -.004, 1.84, .258, .222), (0, 0, 1.9, .222, .186), (0, 0, 1.935, .17, .142)], lambda t, c: gold if t < .1 or t > .86 else steel, only('chest'), n=22, sides=40, normal=(0, -1, 0))
patch([(0, .26 - .02 * k) for k in range(18)], .008, flat, gold, plate, only('chest')); strokes([([(-.17 + .017 * k, .0 - .11 * math.sin(math.pi * k / 20)) for k in range(21)], .009)], flat, only('chest'), gold, onto=plate); star((0, -.25, 1.78), .055, cyan, only('chest'), (0, -1, .1), .03, 4)
drape([(2.05, .165, .15), (1.98, .155, .135), (1.92, .2, .172)], lambda t, c: gold if t < .16 else steel, only('chest'), n=40, rows=6, thick=.02)
grid(pleats(), lambda r, c: dark if r > 18 else gold if r in (15, 16) else wine if (c // STEPS) % 3 == 1 else night, sway, caps=(False, False)); ball((0, 0, 1.23), (.3, .235, .13), night, only('hips'))
drape([(1.41, .305, .25), (1.2, .42, .37), (.9, .5, .46), (.56, .55, .54)], lambda t, c: gold if .9 < t < .96 or c < .03 or c > .945 else night, hang(1.38, 1.0, .95), 7, .05, gap=2.9, n=44, rows=20, hem=lambda a: -.1 * abs(math.cos(a / 2)))
round_waist(1.4, .312, .255, wine, .036, .02); star((0, -.275, 1.4), .062, gold, only('hips'), (0, -1, 0), .03, 4)
for s, x in SIDES:
    arm_tube(s, x, lambda t, c: night, scale=1.06)
    for k, (z, r) in enumerate(((1.9, .15), (1.84, .135))): dome((.24 * x + .05 * k * x, -.004, z), (r, r * .98, .105 - .01 * k), lambda t: gold if t > .84 else steel, only('arm' + s), Matrix.Rotation(.72 * x, 4, 'Y'), low=.52)
    tube(on_arm(x, .66, .985, ((.12, .116), (.1, .098), (.094, .09))), lambda t, c: gold if t < .12 or t > .9 else steel, only('fore' + s), n=12, sides=20, normal=(0, -.35, 1))
    wrist, along, wide, fingers = HANDS[s]; tube([(*(wrist - along * .03), .054, .05), (*(wrist + along * .07), .068, .043), (*(wrist + along * .16), .072, .036), (*(wrist + along * .165), .06, .026)], lambda *_: night, only('hand' + s), n=9, sides=18, normal=V((0, -1, 0))); dome(wrist + along * .1 + V((0, -.03, 0)), (.05, .055, .03), steel, only('hand' + s), Matrix.Rotation(math.pi / 2, 4, 'X'))
    leg_tube(s, x, lambda t, c: skin if t < .3 else night); shoe(s, x, steel, gold, .97, gold)
    dome((.206 * x, -.118, .79), (.085, .1, .07), lambda t: gold if t > .84 else steel, only('shin' + s), Matrix.Rotation(math.pi / 2, 4, 'X'), low=.5)
    slab(Matrix.Translation((.375 * x, -.0, 1.27)) @ Matrix.Rotation((math.pi / 2 - .26) * x, 4, 'Y'), (.12, .11, .018), steel, only('hips')); slab(Matrix.Translation((.392 * x, 0, 1.2)) @ Matrix.Rotation((math.pi / 2 - .26) * x, 4, 'Y'), (.022, .115, .02), gold, only('hips'))
    for k in range(4): a = .5 + .3 * k; tube([(.56 * x, -.02, CHIN + .66, .03, .02), ((.62 + .11 * math.sin(a) + .03 * k) * x, .03, CHIN + .72 + .12 * math.cos(a) + .02 * k, .052, .016), ((.68 + .27 * math.sin(a)) * x, .1, CHIN + .76 + .3 * math.cos(a), .004, .004)], lambda t, c: gold if t < .15 else steel, head_on, n=12, sides=10, normal=(0, -1, 0))
    ball((.565 * x, -.05, CHIN + .655), (.045, .035, .045), cyan, head_on)
tube([(.36, -.16, 1.43, .034, .022), (.4, .1, 1.24, .036, .022), (.44, .42, 1.0, .032, .02), (.46, .56, .9, .012, .01)], lambda t, c: gold if t < .1 or t > .85 else wine, only('hips'), n=16, sides=10, normal=(1, 0, 0)); tube([(.345, -.33, 1.55, .016, .016), (.355, -.2, 1.46, .018, .018)], lambda *_: night, only('hips'), n=4, sides=8, normal=(1, 0, 0)); tube([(.27, -.17, 1.42, .016, .016), (.44, -.2, 1.48, .016, .016)], lambda *_: gold, only('hips'), n=4, sides=8, normal=(0, 0, 1)); ball((.342, -.35, 1.565), (.026, .026, .026), gold, only('hips'))

# Doctor: white coat over a mint shirt, stethoscope, pencil skirt, a little cap with a cross.
group = 'Doctor'; coat_white, mint, plum = paint(.94, .95, 1.), paint(.55, .84, .86), paint(.24, .26, .42)
shirt = torso_of(lambda t, c: mint)
drape([(1.44, .262, .21), (1.3, .305, .25), (1.1, .3, .26), (.92, .275, .245)], lambda t, c: dark if t > .94 else plum, hang(1.3, .95, .75, False), n=44, rows=14)
round_waist(1.43, .268, .216, dark, .02, .012)
cloak = drape([(1.985, .15, .135), (1.93, .222, .19), (1.8, .285, .238), (1.6, .29, .245), (1.42, .3, .255), (1.1, .37, .33), (.72, .42, .4)], lambda t, c: coat_white if .02 < c < .96 else lavender, lambda p: trunk(p) if p.z > 1.4 else hang(1.4, 1.0, .75)(p), 7, .025, gap=.95, n=64, rows=30, thick=.018)
for x in (-1, 1):
    tube([(.06 * x, -.15, 1.99, .02, .012), (.115 * x, -.205, 1.9, .05, .012), (.125 * x, -.228, 1.78, .055, .012), (.105 * x, -.24, 1.64, .012, .01)], lambda *_: coat_white, only('chest'), n=12, sides=8, normal=(.35 * x, -1, 0))
    slab(Matrix.Translation((.262 * x, -.17, 1.3)) @ Matrix.Rotation(.95 * x, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X'), (.075, .06, .012), lavender, hang(1.4, 1.0, .6))
    tube([(.075 * x, -.02, 2.02, .016, .016), (.12 * x, -.17, 1.95, .016, .016), (.1 * x, -.25, 1.82, .016, .016), (.045 * x, -.262, 1.71, .016, .016), (0, -.258, 1.665, .016, .016)], lambda *_: dark, only('chest'), n=18, sides=8, normal=(0, -1, .3))
tube([(0, -.255, 1.67, .014, .014), (.012, -.262, 1.6, .014, .014), (.02, -.262, 1.545, .014, .014)], lambda *_: dark, only('chest'), n=6, sides=8); lathe([(-.012, .02, steel), (0, .038, steel), (.014, .038, steel), (.016, .028, cyan), (.018, .004, cyan)], Matrix.Translation((.022, -.262, 1.52)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), only('chest'), sides=18)
slab(Matrix.Translation((-.155, -.232, 1.72)) @ Matrix.Rotation(-.35, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X'), (.042, .055, .008), coat_white, only('chest')); slab(Matrix.Translation((-.157, -.244, 1.735)) @ Matrix.Rotation(-.35, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X'), (.03, .01, .004), blue, only('chest'))
tube([(0, -.13, 1.965, .025, .014), (0, -.205, 1.9, .03, .014), (0, -.222, 1.76, .04, .012), (0, -.215, 1.66, .003, .006)], lambda *_: plum, only('chest'), n=9, sides=8, normal=(0, -1, 0))
for s, x in SIDES:
    arm_tube(s, x, lambda t, c: lavender if .78 < t < .81 else coat_white, scale=1.16)
    leg_tube(s, x, lambda t, c: paint(.36, .33, .5)); shoe(s, x, coat_white, plum); tube([(.236 * x - .07, -.15, .235, .012, .012), (.236 * x, -.2, .255, .018, .014), (.236 * x + .07, -.15, .235, .012, .012)], lambda *_: cyan, only('foot' + s), n=8, sides=8, normal=(0, -1, .7))
cap_at = Matrix.Translation((-.16, -.12, CHIN + .985)) @ Matrix.Rotation(-.2, 4, 'Y') @ Matrix.Rotation(.3, 4, 'X')
lathe([(-.03, .2, coat_white), (0, .235, coat_white), (.04, .24, lavender), (.055, .24, coat_white), (.13, .255, coat_white), (.165, .23, coat_white), (.175, .1, coat_white), (.175, .01, coat_white)], cap_at @ Matrix.Diagonal((1, .82, 1, 1)), head_on, sides=32)
for size in ((.055, .018, .012), (.018, .055, .012)): slab(cap_at @ Matrix.Translation((0, -.204, .1)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), size, cyan, head_on)

# Witch: a tall bent hat, a ragged two-layer dress, striped stockings and curled boots.
group = 'Witch'; soot, violet, plum_red = paint(.17, .12, .27), paint(.46, .24, .76), paint(.3, .16, .48)
bodice = torso_of(lambda t, c: soot)
ragged = lambda teeth, deep: lambda a: -deep * abs(((a * teeth / math.pi) % 2) - 1)
drape([(1.43, .262, .21), (1.28, .36, .3), (1.1, .44, .38), (.98, .48, .42)], lambda t, c: plum_red if t < .8 else violet, hang(1.36, 1.0, .5), 9, .05, n=72, rows=14, hem=ragged(9, .12))
drape([(1.44, .27, .218), (1.3, .37, .31), (1.16, .43, .375), (1.1, .45, .4)], lambda t, c: soot, hang(1.36, 1.0, .5), 7, .05, n=70, rows=14, hem=ragged(7, .14))
round_waist(1.425, .278, .226, violet, .036, .02); slab(Matrix.Translation((0, -.245, 1.425)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), (.055, .045, .016), gold, only('hips')); slab(Matrix.Translation((0, -.262, 1.425)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), (.032, .024, .012), soot, only('hips'))
for k in range(4): strokes([([(-.05, .1 - .075 * k), (.05, .05 - .075 * k)], .007), ([(.05, .1 - .075 * k), (-.05, .05 - .075 * k)], .007)], flat, trunk, violet, onto=bodice, lift=.008)
drape([(2.02, .14, .125), (1.96, .2, .175), (1.86, .3, .235), (1.76, .35, .275)], lambda t, c: violet if t > .9 else plum_red, lambda p: (lambda w: {'chest': 1 - w, 'arm' + ('L' if p.x > 0 else 'R'): w})(.5 * smooth(.14, .34, abs(p.x))), 8, .03, n=64, rows=12, thick=.02, hem=ragged(8, .1)); ball((0, -.2, 1.95), (.042, .026, .042), cyan, only('chest')); tube([(.05 * math.sin(a), -.205 - .0 * a, 1.95 + .058 * math.cos(a), .009, .009) for a in [.6 + 5.1 * k / 12 for k in range(13)]], lambda *_: gold, only('chest'), n=16, sides=6, normal=(0, -1, 0))
for s, x in SIDES:
    arm_tube(s, x, lambda t, c: soot, scale=1.0); arm_tube(s, x, lambda t, c: violet if .74 < t < .8 else plum_red, [(.42, 0, 1.72, .085, .085), (.5, .005, 1.645, .11, .112), (.6, .025, 1.545, .145, .155), (.68, .05, 1.455, .17, .185), (.688, .052, 1.446, .165, .18), (.64, .035, 1.49, .13, .14), (.55, .01, 1.59, .09, .09)], n=24, sides=26)
    leg_tube(s, x, lambda t, c: (violet, soot)[int(t * 17) % 2] if t > .3 else skin, n=52); shoe(s, x, soot, violet, .5, violet, point=.18); slab(Matrix.Translation((.236 * x, -.215, .225)) @ Matrix.Rotation(.75, 4, 'X'), (.04, .035, .012), gold, only('foot' + s))
tilt = Matrix.Translation((0, .03, CHIN + .79)) @ Matrix.Rotation(-.2, 4, 'X') @ Matrix.Rotation(-.06, 4, 'Y'); hat = lambda p: tuple(tilt @ V(p))
brim = [[tilt @ V((math.sin(a) * r, -math.cos(a) * r * .94, h + (.05 * math.cos(2 * a) + .025 * math.sin(3 * a)) * ((r - .5) / .5 if r > .5 else 0))) for a in [2 * math.pi * c / 56 for c in range(56)]] for r, h in ((.6, .06), (.66, .03), (.8, .0), (.95, -.03), (1.04, -.045), (1.05, -.06), (1.03, -.07), (.8, -.03), (.62, .0))]
grid(brim, lambda r, c: violet if r in (3, 4, 5) else plum_red if r > 5 else soot, head_on, caps=(False, False))
crown_of = [(0, 0, .0, .635, .6), (0, 0, .1, .6, .565), (0, .01, .26, .5, .47), (.03, .03, .46, .37, .345), (.1, .05, .66, .25, .235), (.22, .06, .82, .165, .155), (.37, .05, .9, .1, .095), (.5, .03, .87, .045, .045), (.555, .02, .83, .004, .004)]
tube([(*hat(p[:3]), p[3], p[4]) for p in crown_of], lambda t, c: violet if .07 < t < .17 else soot, head_on, n=36, sides=36, normal=(0, -1, 0)); slab(tilt @ Matrix.Translation((0, -.565, .13)) @ Matrix.Rotation(math.pi / 2 - .28, 4, 'X'), (.09, .075, .02), gold, head_on); slab(tilt @ Matrix.Translation((0, -.588, .13)) @ Matrix.Rotation(math.pi / 2 - .28, 4, 'X'), (.055, .042, .014), soot, head_on); star(hat((.55, .02, .8)), .07, gold, head_on, (0, -1, 0), .03)

# Martial artist: a white jacket crossed over with red edges, a black belt, wide trousers, wrapped forearms and a headband.
group = 'Martial'; linen, scarlet, tape = paint(.95, .93, .94), paint(.86, .16, .2), paint(.86, .82, .84)
gi = torso_of(lambda t, c: linen, .02)
patch([(.0 + .0 * k, .3 - .012 * k) for k in range(12)], tuple(.07 * (1 - k / 11) + .001 for k in range(12)), flat, skin, gi, lift=.004)
for x, lift in ((1, .012), (-1, .02)): strokes([([(-.1 * x + (.02 + .012 * k) * x, .29 - .034 * k) for k in range(17 if x < 0 else 8)], .022)], flat, trunk, scarlet, onto=gi, lift=lift)
drape([(1.44, .29, .238), (1.34, .335, .28), (1.2, .375, .32), (1.1, .39, .335)], lambda t, c: scarlet if t > .88 else linen, hang(1.36, 1.0, .55, False), 6, .03, n=60, rows=12)
round_waist(1.425, .3, .25, dark, .042, .022); ball((0, -.275, 1.425), (.055, .035, .045), dark, only('hips'))
for x, low in ((1, 1.02), (-1, 1.08)): tube([(.02 * x, -.29, 1.41, .022, .012), (.075 * x, -.335, 1.28, .034, .012), (.1 * x, -.375, 1.14, .036, .012), (.11 * x, -.38, low, .036, .012)], lambda t, c: scarlet if t > .88 else dark, lambda p: (lambda w: {'hips': 1 - w, 'legL' if p.x > 0 else 'legR': w})(.7 * smooth(1.4, 1.1, p.z)), n=12, sides=8, normal=(0, -1, .1), shape=boxy(.6))
for s, x in SIDES:
    arm_tube(s, x, lambda t, c: skin, scale=.86); arm_tube(s, x, lambda t, c: scarlet if t > .8 else linen, [(.13, 0, 1.955, .09, .09), (.22, 0, 1.9, .13, .126), (.33, 0, 1.8, .138, .135), (.44, 0, 1.7, .148, .146), (.445, 0, 1.695, .142, .14), (.4, 0, 1.735, .11, .11)], n=22, sides=26)
    tube(on_arm(x, .62, 1.0, ((.085, .083), (.078, .076), (.07, .068)), 4), lambda t, c: tape if int(t * 11 + c) % 2 else linen, only('fore' + s), n=26, sides=16, normal=(0, -.35, 1))
    wrist, along, wide, fingers = HANDS[s]; tube([(*(wrist - along * .03), .05, .046), (*(wrist + along * .07), .066, .041), (*(wrist + along * .15), .07, .035), (*(wrist + along * .155), .058, .026)], lambda t, c: tape if int(t * 6 + c) % 2 else linen, only('hand' + s), n=12, sides=16, normal=V((0, -1, 0)))
    leg_tube(s, x, lambda t, c: linen, [(.165, 0, 1.36, .15, .17), (.18, 0, 1.2, .175, .185), (.195, 0, 1.0, .19, .2), (.205, 0, .8, .185, .195), (.215, .008, .62, .19, .2), (.224, .012, .5, .175, .185), (.227, .016, .42, .12, .13), (.227, .016, .4, .11, .12)], n=30, sides=28)
    tube([(.227 * x, .018, .44, .112, .12), (.228 * x, .017, .38, .104, .112), (.228 * x, .016, .3, .098, .106)], lambda t, c: scarlet if int(t * 6) % 2 else tape, only('shin' + s), n=14, sides=20, normal=(0, -1, 0)); shoe(s, x, dark, coat_white)
tube([(*skull(.7 - .1 * (1 - math.cos(a)) * .5, a, .148 if abs(a) < 1.3 else .13), .05, .012) for a in [-math.pi + 2 * math.pi * k / 30 for k in range(31)]], lambda *_: scarlet, head_on, n=50, sides=10, normal=lambda p: p - middle, shape=boxy(.5)); star(skull(.7, 0, .17), .06, gold, head_on, (0, -1, .2), .02, 8)
knot = skull(.6, math.pi, .16); ball(knot, (.06, .045, .05), scarlet, head_on)
for x in (-1, 1): tube([(knot.x, knot.y, knot.z, .03, .012), (.1 * x, knot.y + .1, knot.z - .16, .055, .012), (.2 * x, knot.y + .1, knot.z - .42, .06, .012), (.24 * x, knot.y + .05, knot.z - .72 + .06 * x, .05, .01)], lambda *_: scarlet, chain(['hairC%d' % k for k in range(3)]), n=16, sides=8, normal=(0, 1, 0), shape=boxy(.6))

# ---------------------------------------------------------------- things she uses, each around its own origin and facing -Y
free = lambda p: {}
def prop(name): global group; group = 'Prop_' + name
def spin(axis, turn): return Matrix.Rotation(turn, 4, axis)
def move(*p): return Matrix.Translation(p)
def rod(a, b, r, colour, sides=10, n=3): return tube([(*a, r, r), (*b, r, r)], lambda *_: colour, free, n=n, sides=sides, normal=(0, -1, .02) if abs(b[1] - a[1]) < abs(b[2] - a[2]) + abs(b[0] - a[0]) else (0, .02, 1))
def pipe(points, r, colour, n=20, sides=10, normal=(0, 0, 1)): return tube([(*p, r, r) for p in points], colour if callable(colour) else lambda *_: colour, free, n=n, sides=sides, normal=normal)
def hoop(r, thick, colour, place, wide=None, n=36, sides=10):
    rows = [[place @ V(((r + math.cos(b) * thick) * math.cos(a), (r + math.cos(b) * thick) * math.sin(a), math.sin(b) * (wide or thick))) for b in [2 * math.pi * k / sides for k in range(sides)]] for a in [2 * math.pi * c / n for c in range(n + 1)]]
    return grid(rows, lambda r, c: colour(r / n, c / sides) if callable(colour) else colour, free, caps=(False, False))
white_glow, red, ink_dark, amber = (.95, .97, 1., GLOW), paint(.92, .2, .28), paint(.07, .07, .11), paint(1., .62, .15)
prop('rung')
rod((-.3, 0, 0), (.3, 0, 0), .028, lavender); rod((-.24, 0, 0), (.24, 0, 0), .031, cyan)
for x in (-1, 1): tube([(.32 * x, 0, -.215, .034, .026), (.32 * x, 0, .215, .034, .026)], lambda *_: black, free, n=3, sides=10, shape=boxy(.5)); slab(move(.32 * x, -.024, 0) @ spin('X', math.pi / 2), (.01, .16, .006), cyan, free)
prop('phone')
slab(spin('X', math.pi / 2), (.085, .165, .016), pearl, free); slab(move(0, -.004, 0) @ spin('X', math.pi / 2), (.079, .158, .014), black, free); slab(move(0, -.0145, 0) @ spin('X', math.pi / 2), (.069, .143, .002), (.45, .8, 1., GLOW), free); slab(move(.035, .016, .105) @ spin('X', math.pi / 2), (.026, .034, .006), lavender, free)
for k in range(3): slab(move(-.02 + .012 * k, -.0172, .06 - .06 * k) @ spin('X', math.pi / 2), (.035, .018, .001), (white_glow, blue, cyan)[k], free)
prop('jetpack') # sits on her back, in body coordinates
for x in (-1, 1):
    c = .155 * x; lathe([(-.32, .05, dark), (-.3, .085, lavender), (-.25, .062, dark), (-.22, .1, black), (-.05, .115, black), (.0, .117, cyan), (.03, .117, cyan), (.05, .115, black), (.17, .11, black), (.24, .085, steel), (.3, .045, steel), (.325, .008, steel)], move(c, .37, 1.68), free, sides=22)
    pipe([(.1 * x, .22, 1.96), (.15 * x, .02, 2.03), (.17 * x, -.17, 1.94), (.17 * x, -.25, 1.78), (.2 * x, -.18, 1.6), (.22 * x, .05, 1.52), (.15 * x, .25, 1.54)], .022, dark, normal=(1, 0, 0)); slab(move(.172 * x, -.262, 1.8) @ spin('X', math.pi / 2), (.03, .035, .012), blue, free)
    tube([(c, .36, 1.62, .012, .03), (c + .13 * x, .4, 1.56, .012, .05), (c + .2 * x, .43, 1.46, .008, .03), (c + .21 * x, .43, 1.45, .001, .001)], lambda t, k: cyan if t > .7 else steel, free, n=8, sides=8, normal=(0, 0, 1))
slab(move(0, .29, 1.7) @ spin('X', math.pi / 2), (.11, .2, .05), steel, free); slab(move(0, .35, 1.76) @ spin('X', math.pi / 2), (.05, .05, .02), cyan, free)
prop('flame')
lathe([(0, .055, white_glow), (-.06, .085, (.75, .95, 1., GLOW)), (-.17, .078, cyan), (-.3, .045, blue), (-.44, .004, blue)], Matrix(), free, sides=14)
prop('laptop')
slab(move(0, 0, .012), (.31, .21, .014), lavender, free); slab(move(0, .02, .027), (.27, .13, .002), dark, free); slab(move(0, -.155, .027), (.08, .035, .001), steel, free)
for r in range(4):
    for c in range(11): slab(move(-.24 + .048 * c, .1 - .052 * r, .031), (.0195, .02, .004), cyan if (r, c) in ((1, 1), (1, 2), (0, 2), (2, 2)) else black, free)
lid = move(0, .205, .02) @ spin('X', math.pi / 2 - .3); slab(lid @ move(0, .2, 0), (.31, .2, .011), lavender, free); slab(lid @ move(0, .2, .0115), (.29, .18, .001), (.3, .62, .95, GLOW), free)
for k in range(5): slab(lid @ move(-.16 + .03 * (k % 3), .32 - .055 * k, .0135), (.09 - .012 * (k * 7 % 4), .012, .001), white_glow if k % 2 else cyan, free)
strokes(LOGO, lid @ move(0, .2, -.012) @ spin('Y', math.pi) @ Matrix.Scale(.085, 4), free, (.4, .92, 1., GLOW), lift=.002)
prop('ball')
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=.17); made = bpy.context.object; mesh = made.data.copy(); bpy.data.objects.remove(made); corners = [V(p).normalized() for k in (-1, 1) for m in (-1, 1) for p in ((0, k, m * 1.618), (k, m * 1.618, 0), (m * 1.618, 0, k))]
while mesh.uv_layers: mesh.uv_layers.remove(mesh.uv_layers[0])
shade, chart = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'), mesh.uv_layers.new(name='UVMap')
for face in mesh.polygons:
    face.use_smooth = True; near = sorted(((face.center.normalized() - c).length for c in corners)); tone = ink_dark if near[0] < .37 else (.62, .6, .74, CLOTH) if near[1] - near[0] < .055 else white
    for k in face.loop_indices: shade.data[k].color = tone; chart.data[k].uv = (0, 9)
add(mesh, free)
prop('juice')
lathe([(-.13, .052, amber), (-.128, .056, amber), (.03, .07, amber), (.035, .071, paint(1., .78, .3)), (.06, .073, white), (.09, .076, white), (.1, .08, white), (.112, .078, white), (.12, .05, white), (.122, .008, white)], Matrix(), free, sides=24); pipe([(.0, 0, .1), (.012, -.006, .2), (.02, -.03, .245), (.02, -.075, .265)], .0105, cyan, n=12, sides=8, normal=(1, 0, 0))
slab(move(0, -.0625, -.035) @ spin('X', math.pi / 2 - .09), (.032, .036, .004), white, free); ball((0, -.068, -.035), (.02, .006, .02), red, free)
prop('wheel') # axle along X
flat_on = spin('Y', math.pi / 2); hoop(.31, .034, ink_dark, flat_on, .036); hoop(.274, .012, cyan, flat_on, .02); lathe([(-.05, .02, steel), (-.03, .045, lavender), (.03, .045, lavender), (.05, .02, steel)], flat_on, free, sides=14)
for k in range(10): a = 2 * math.pi * k / 10; rod((0, .04 * math.cos(a), .04 * math.sin(a)), (0, .27 * math.cos(a + .25), .27 * math.sin(a + .25)), .0055, steel, 6, 2)
prop('bike') # wheels touch the floor at z 0, centres at y -.62 and .58
frame = blue; joint = {'crank': (0, .04, .35), 'seat': (0, .24, .8), 'neck': (0, -.44, .86), 'fork': (0, -.49, .72), 'front': (0, -.62, .345), 'back': (0, .58, .345)}
for a, b, r in (('crank', 'seat', .028), ('crank', 'fork', .034), ('seat', 'neck', .03)): rod(joint[a], joint[b], r, blue, 12)
rod(joint['fork'], (0, -.4, 1.02), .026, lavender, 12)
for x in (-1, 1): rod((.055 * x, -.505, .68), (.055 * x, -.62, .345), .016, lavender); rod((.055 * x, .22, .74), (.055 * x, .58, .345), .014, blue); rod((.055 * x, .06, .35), (.055 * x, .58, .345), .015, blue); pipe([(0, -.4, 1.03), (.12 * x, -.42, 1.07), (.23 * x, -.38, 1.1), (.27 * x, -.3, 1.1)], .017, steel); rod((.262 * x, -.34, 1.101), (.275 * x, -.25, 1.1), .026, black)
pipe([(0, .24, .8), (0, .25, .9)], .018, steel, n=3); tube([(0, .4, .93, .1, .03), (0, .33, .94, .115, .04), (0, .22, .925, .07, .035), (0, .1, .92, .035, .025), (0, .07, .915, .01, .01)], lambda *_: black, free, n=14, sides=14, normal=(0, 0, 1))
tube([(0, .58 + .375 * math.cos(a), .345 + .375 * math.sin(a), .04, .008) for a in [-.1 + 2.7 * k / 12 for k in range(13)]], lambda *_: lavender, free, n=22, sides=8, normal=lambda p: p - V((0, .58, .345)))
tube([(0, -.62, .8, .17, .1), (0, -.62, .83, .175, .105), (0, -.62, .98, .2, .125), (0, -.62, 1.0, .205, .13), (0, -.62, .97, .17, .1)], lambda t, c: cyan if .55 < t < .75 else (lavender if int(c * 24) % 2 else steel), free, n=12, sides=24, normal=(0, -1, 0)); ball((0, -.77, .86), (.05, .035, .05), white_glow, free); ball((0, .7, .72), (.03, .02, .03), red, free)
prop('crank')
for x in (-1, 1): rod((.04 * x, 0, 0), (.085 * x, 0, .13 * x), .013, steel); slab(move(.15 * x, 0, .135 * x), (.06, .04, .012), black, free)
lathe([(-.012, .05, steel), (0, .075, lavender), (.012, .05, steel)], flat_on @ move(0, 0, -.045), free, sides=20)
prop('car') # a tiny open two-seater, wheels at y -.72 and .68
hull = [(0, -1.12, .4, .3, .1), (0, -1.08, .42, .42, .16), (0, -.9, .46, .5, .21), (0, -.6, .5, .54, .245), (0, -.3, .53, .55, .27), (0, .1, .54, .56, .28), (0, .5, .54, .56, .28), (0, .8, .5, .53, .24), (0, 1.0, .46, .46, .18), (0, 1.06, .44, .34, .11)]
shell = tube(hull, lambda t, c: ink_dark if .6 < c < .9 else blue if .47 < c < .53 or c < .03 or c > .97 else royal if .5 < c else (pearl if abs(c - .25) < .035 else royal), free, n=40, sides=48, normal=(0, 0, 1), shape=boxy(.62))
hole = lambda k, z: [V((math.sin(a) * .4 * k, .2 - math.cos(a) * .37 * k, z)) for a in [2 * math.pi * c / 32 for c in range(32)]]; grid([hole(1.1, .8), hole(1.12, .83), hole(1.0, .845), hole(.95, .82), hole(.9, .826)], lambda r, c: dark if r < 3 else ink_dark, free, caps=(False, True))
tube([(math.sin(a) * .47, -.2 - math.cos(a) * .12 + .06, .82, .02, .02) for a in [-1.5 + 3 * k / 12 for k in range(13)]], lambda *_: steel, free, n=20, sides=8); pipe([(-.45, -.12, .82), (-.4, -.1, 1.02), (-.2, -.14, 1.08), (.2, -.14, 1.08), (.4, -.1, 1.02), (.45, -.12, .82)], .018, steel, n=30, normal=(0, -1, 0))
slab(move(0, .56, .96) @ spin('X', 1.35), (.27, .16, .055), lavender, free)
for x in (-1, 1):
    ball((.33 * x, -1.0, .54), (.085, .06, .085), white_glow, free); hoop(.09, .014, steel, move(.33 * x, -1.04, .54) @ spin('X', math.pi / 2)); ball((.34 * x, 1.03, .5), (.07, .03, .04), red, free); ball((.52 * x, -.18, .86), (.05, .035, .04), royal, free)
    for y in (-.72, .68): tube([(.55 * x, y + .3 * math.cos(a), .27 + .3 * math.sin(a), .075, .018) for a in [.0 + math.pi * k / 10 for k in range(11)]], lambda *_: cyan, free, n=18, sides=8, normal=lambda p, y=y: p - V((p.x, y, .27)))
    tube([(.2 * x, .8, .76, .03, .03), (.2 * x, .9, .92, .07, .035), (.24 * x, .92, 1.06, .004, .004)], lambda t, c: cyan if t > .5 else black, free, n=10, sides=10, normal=(0, -1, 0))
tube([(-.3, -1.13, .3, .03, .03), (0, -1.17, .3, .035, .035), (.3, -1.13, .3, .03, .03)], lambda *_: steel, free, n=10, sides=10); strokes(LOGO, move(0, -1.13, .44) @ spin('X', math.pi / 2) @ Matrix.Scale(.07, 4), free, white_glow, lift=.012)
prop('tyre')
hoop(.17, .07, ink_dark, flat_on, .085, n=30, sides=12); lathe([(-.09, .02, steel), (-.092, .11, lavender), (-.08, .125, cyan), (.08, .125, cyan), (.092, .11, lavender), (.09, .02, steel)], flat_on, free, sides=20)
for k in range(5): a = 2 * math.pi * k / 5; slab(move(0, .065 * math.cos(a), .065 * math.sin(a)) @ spin('X', a), (.098, .04, .012), steel, free)
prop('steer') # rim faces +Z
hoop(.15, .02, ink_dark, Matrix(), n=30); ball((0, 0, 0), (.04, .04, .02), blue, free)
for k in range(3): a = 2 * math.pi * k / 3 + math.pi / 2; rod((0, 0, 0), (.14 * math.cos(a), .14 * math.sin(a), 0), .012, steel, 6, 2)
prop('book')
for x in (-1, 1): slab(move(.135 * x, .012, 0) @ spin('Z', -.13 * x) @ spin('X', math.pi / 2), (.135, .18, .009), blue, free); slab(move(.13 * x, -.012, 0) @ spin('Z', -.13 * x) @ spin('X', math.pi / 2), (.122, .165, .016), white, free)
for x in (-1, 1):
    for k in range(6): slab(move(.13 * x, -.0295, .11 - .042 * k) @ spin('Z', -.13 * x) @ spin('X', math.pi / 2), (.085 - .02 * (k % 2), .006, .001), lavender, free)
strokes(LOGO, move(.135, .026, 0) @ spin('Z', -.13) @ spin('X', math.pi / 2) @ spin('Y', math.pi) @ Matrix.Scale(.07, 4), free, cyan, lift=.002)
prop('broom') # rides along -Y
wood, straw = paint(.5, .3, .2), paint(.88, .68, .36)
pipe([(0, -1.05, .05), (0, -.6, .0), (0, .1, .0), (0, .62, .0)], .026, wood, normal=(0, 0, 1)); lathe([(0, .035, violet), (.05, .06, violet), (.1, .06, violet)], move(0, .55, 0) @ spin('X', -math.pi / 2), free, sides=16)
for k in range(17): a, r = 2.4 * k, .012 * k ** .72 * 2.1; tube([(math.cos(a) * r * .4, .62, math.sin(a) * r * .4, .02, .02), (math.cos(a) * r * 1.35, .88, math.sin(a) * r * 1.2, .032, .032), (math.cos(a) * r * 1.1, 1.16, math.sin(a) * r, .022, .022), (math.cos(a) * r * .7, 1.28 - .02 * (k % 4), math.sin(a) * r * .6, .003, .003)], lambda t, c, k=k: straw if k % 3 else paint(.76, .54, .27), free, n=8, sides=6, normal=(0, 0, 1))
prop('staff') # held at the origin, upright
pipe([(0, 0, -1.02), (0, 0, .0), (0, 0, .82)], .026, wood, n=6, normal=(0, -1, 0))
for z in (-.98, -.12, .12, .72): lathe([(-.03, .03, gold), (0, .042, gold), (.03, .03, gold)], move(0, 0, z), free, sides=12)
for x in (-1, 1): tube([(0, 0, .8, .03, .03), (.13 * x, 0, .92, .035, .03), (.17 * x, 0, 1.08, .03, .024), (.09 * x, 0, 1.24, .004, .004)], lambda *_: gold, free, n=16, sides=10, normal=(0, -1, 0))
grid([[V((math.cos(k * math.pi / 3) * w, math.sin(k * math.pi / 3) * w, 1.05 + h)) for k in range(6)] for h, w in ((-.13, .004), (.02, .07), (.14, .004))], lambda r, k: cyan if k % 2 else blue, free)
prop('sword') # held at the origin, point up
rod((0, 0, -.13), (0, 0, .1), .022, night); ball((0, 0, -.15), (.034, .034, .034), gold, free); tube([(-.19, 0, .13, .012, .012), (-.1, 0, .115, .026, .024), (0, 0, .12, .036, .034), (.1, 0, .115, .026, .024), (.19, 0, .13, .012, .012)], lambda *_: gold, free, n=14, sides=10, normal=(0, 0, 1)); ball((0, -.03, .12), (.026, .02, .026), cyan, free)
grid([[V((-w, 0, z)), V((0, -.016 * k, z)), V((w, 0, z)), V((0, .016 * k, z))] for z, w, k in ((.14, .05, 1), (.2, .046, 1), (1.05, .042, 1), (1.16, .034, .8), (1.28, .002, .05))], lambda r, c: steel if c in (0, 3) else lavender, free); strokes([([(0, .2), (0, 1.0)], .007)], spin('X', math.pi / 2), free, cyan, lift=.018)
prop('clipboard')
slab(spin('X', math.pi / 2), (.14, .19, .01), wood, free); slab(move(0, -.012, -.01) @ spin('X', math.pi / 2), (.125, .165, .003), white, free); slab(move(0, -.018, .17) @ spin('X', math.pi / 2), (.05, .024, .012), steel, free); slab(move(-.075, -.0165, .1) @ spin('X', math.pi / 2), (.024, .008, .001), red, free); slab(move(-.075, -.0165, .1) @ spin('X', math.pi / 2), (.008, .024, .001), red, free)
for k in range(5): slab(move(.005 if k else .03, -.0165, .1 - .05 * k) @ spin('X', math.pi / 2), (.055 if not k else .09 - .02 * (k % 2), .006, .001), lavender, free)
prop('orb')
ball((0, 0, 0), (.1, .1, .1), cyan, free); hoop(.17, .009, white_glow, spin('X', .5)); hoop(.2, .007, blue, spin('X', -.6) @ spin('Y', .5)); ball((0, 0, 0), (.055, .055, .055), white_glow, free)
prop('umbrella') # held at the origin, canopy above
pipe([(0, 0, 1.0), (0, 0, .2), (0, 0, -.58), (.03, 0, -.65), (.075, 0, -.64), (.085, 0, -.59)], .013, steel, n=30, sides=8, normal=(0, -1, 0))
drape([(1.14, .012, .012), (1.11, .22, .22), (.99, .48, .48), (.8, .68, .68)], lambda t, c: cyan if t > .9 else royal if int(c * 8 + .5) % 2 else pearl, free, 8, .035, n=64, rows=12, thick=.03, hem=lambda a: -.05 * math.cos(8 * a)); rod((0, 0, 1.1), (0, 0, 1.2), .012, steel, 8)

# ---------------------------------------------------------------- join, bind and export
mine = {thing for things in groups.values() for thing in things}
for thing in list(bpy.data.objects):
    if thing not in mine: bpy.data.objects.remove(thing)
solids = {}
for name, things in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for thing in things: thing.select_set(True)
    bpy.context.view_layer.objects.active = things[0]
    if len(things) > 1: bpy.ops.object.join()
    solids[name] = things[0]; things[0].name = things[0].data.name = name
def tree_of(*names):
    """All the named meshes as one solid, for shadows and measurements."""
    points, faces = [], []
    for name in names: mesh = solids[name].data; base = len(points); points += [v.co for v in mesh.vertices]; faces += [[base + v for v in p.vertices] for p in mesh.polygons]
    return BVHTree.FromPolygons(points, faces)
OUTFITS = [name for name in solids if name[:5] != 'Prop_' and name not in ('Core', 'Headset', 'Ears')]

# Bake soft contact shadows into the colours: under the fringe, chin, hood, skirt and between strands.
rays, golden = 24, math.pi * (3 - 5 ** .5)
sky = [V((math.cos(golden * k) * math.sqrt(1 - (1 - (k + .5) / rays) ** 2), math.sin(golden * k) * math.sqrt(1 - (1 - (k + .5) / rays) ** 2), 1 - (k + .5) / rays)) for k in range(rays)]
def bake(mesh, tree):
    dim, tone = [], {}
    for loop in mesh.loops: tone[loop.vertex_index] = mesh.color_attributes['Color'].data[loop.index].color[3]
    for v in mesh.vertices:
        n = v.normal; turn = V((0, 0, 1)).rotation_difference(n); start = v.co + n * .012; shut = 0
        for d in sky:
            hit = tree.ray_cast(start, turn @ d, .32)
            if hit[0]: shut += 1 - hit[3] / .32
        shade = 0
        if .6 < tone[v.index] < .8 and v.co.z > CHIN + .2:
            for k in range(20): aim = V((-.28 + .16 * math.cos(golden * k) * (k / 20) ** .5, -.62, .95 + .16 * math.sin(golden * k) * (k / 20) ** .5)).normalized(); shade += tree.ray_cast(start, aim, .2)[0] is not None
        dim.append((min(1, shut / rays * 1.9), shade / 20))
    colours, chart = mesh.color_attributes['Color'], mesh.uv_layers['UVMap']
    for loop in mesh.loops:
        r, g, b, a = colours.data[loop.index].color; shut, cast = dim[loop.vertex_index]; kind = 'skin' if .6 < a < .8 else 'hair' if a < .3 else 'cloth'
        k = min(1, shut * {'skin': .45, 'hair': .6, 'cloth': .9}[kind]); low = {'skin': (.98, .76, .76), 'hair': (.68, .62, .92), 'cloth': (.42, .42, .62)}[kind]
        if a < .9: colours.data[loop.index].color = (r * (1 - k + k * low[0]), g * (1 - k + k * low[1]), b * (1 - k + k * low[2]), a)
        chart.data[loop.index].uv = (0, cast if kind == 'skin' else 9)
    packed = mesh.color_attributes.new('Paint', 'BYTE_COLOR', 'CORNER'); values = [0.] * (4 * len(mesh.loops)); mesh.color_attributes['Color'].data.foreach_get('color', values); packed.data.foreach_set('color', values)
    mesh.color_attributes.remove(mesh.color_attributes['Color']); mesh.attributes.active_color = mesh.color_attributes['Paint']
for name, thing in solids.items(): bake(thing.data, tree_of(*({'Core', name} if name[:5] != 'Prop_' else {name})))

# The face is a clear sheet over the front of the head; the app paints eyes, brows and mouth on it.
mesh = bpy.data.meshes.new('Face'); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap'); N, M = 28, 24
def front(x, z):
    """Depth of the face at x, z on the skull rings."""
    lo, hi = 0., math.pi / 2
    for _ in range(30): mid = (lo + hi) / 2; lo, hi = (mid, hi) if skull(z, mid).x < abs(x) else (lo, mid)
    return skull(z, lo).y
verts = [[bm.verts.new((x, front(x, z) - .006, CHIN + z)) for x in [-.4 + .8 * c / N for c in range(N + 1)]] for z in [.05 + .56 * r / M for r in range(M + 1)]]
for r in range(M):
    for c in range(N):
        face = bm.faces.new((verts[r][c], verts[r][c + 1], verts[r + 1][c + 1], verts[r + 1][c])); face.smooth = True
        for loop, (i, j) in zip(face.loops, ((c, r), (c + 1, r), (c + 1, r + 1), (c, r + 1))): loop[uv].uv = (i / N, j / M)
bm.to_mesh(mesh); bm.free(); sheet = bpy.data.objects.new('Face', mesh); bpy.context.collection.objects.link(sheet); sheet.vertex_groups.new(name='head').add(range(len(mesh.vertices)), 1, 'REPLACE')

rig = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig')); bpy.context.collection.objects.link(rig); bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
for name, (a, b, parent) in bones.items():
    made = rig.data.edit_bones.new(name); made.head, made.tail = a, b; made.roll = 0
    if parent: made.parent = rig.data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
for thing in (*solids.values(), sheet):
    if thing.name[:5] != 'Prop_': thing.parent = rig; thing.modifiers.new('Rig', 'ARMATURE').object = rig
    thing.data.materials.clear(); thing.data.materials.append(bpy.data.materials.new(thing.name))
rig['guides'] = json.dumps({'bones': list(bones), 'locks': guides}, separators=(',', ':'))
target = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'frontend', 'src', 'assets', 'chibi.glb')

# Every outfit is measured together with her head, hands and hair, the way she wears it.
failed = False
def gap(a, b):
    find = kdtree.KDTree(len(b)); [find.insert(v.co, i) for i, v in enumerate(b)]; find.balance(); return min((find.find(v.co)[2] for v in a), default=9)
for outfit in OUTFITS:
    worn = [solids[name] for name in ('Core', 'Headset', outfit)]; points = [(v, thing.vertex_groups[max(v.groups, key=lambda g: g.weight).group].name) for thing in worn for v in thing.data.vertices]
    def cloud(*starts): return [v for v, name in points if name.startswith(starts)]
    triangles = sum(len(p.vertices) - 2 for thing in worn for p in thing.data.polygons)
    results = {
        'triangles': triangles <= CHECKS['triangles'], 'feet on the floor': abs(min(v.co.z for v, _ in points)) < .01,
        'hands clear of the body': gap(cloud('hand', 'finger'), cloud('hips', 'spine', 'chest', 'coat')) > CHECKS['limb gap'], 'feet apart': gap(cloud('footL'), cloud('footR')) > CHECKS['limb gap'],
        'every point weighted': all(0 < len(v.groups) <= 4 and abs(sum(g.weight for g in v.groups) - 1) < .01 for v, _ in points), 'balanced left and right': abs(max(v.co.x for v, _ in points) + min(v.co.x for v, _ in points)) < .08}
    print('%-12s %6d triangles ' % (outfit, triangles), 'ok' if all(results.values()) else 'FAIL ' + ', '.join(name for name, good in results.items() if not good)); failed |= not all(results.values())
if failed: raise SystemExit('The model failed its checks; nothing was exported.')
bpy.ops.export_scene.gltf(filepath=target, export_format='GLB', export_animations=False, export_yup=True, export_vertex_color='ACTIVE', export_all_influences=False, export_materials='PLACEHOLDER', export_texcoords=True, export_extras=True)
print('chibi:', sum(len(thing.data.polygons) for thing in solids.values()), 'faces,', len(guides), 'locks of hair,', os.path.getsize(target) // 1024, 'KB')
