"""Builds the 3D chibi companion (mesh, colours, bones) and exports frontend/src/assets/chibi.glb.
Run: blender -b --factory-startup -P scripts/make-chibi.py    Review sheet: node scripts/review-chibi.mjs

Brief
  Purpose     real-time companion for the app: Three.js at 30-60 fps on integrated graphics, also opens in Blender.
  Material    toon shader on corner colours, one draw call plus its outline; no texture files. It is made of overlapping
              shells, so it is not a print file: printing needs the shells merged first (no printer, supports or hardware).
  Size        3.5 units tall (1 unit = 34 mm gives a 120 mm figure), measured from the A-pose reference sheet:
              floor 0, trainers .43, stocking tops .91 and 1.01, skirt 1.12-1.34, ribbed hem 1.47, shoulders 1.95, chin 2.09, band 3.17.
  Pose        neutral A-pose, arms 44 degrees down, legs apart, nothing touching, so every limb bends cleanly.
  Blocks      head and hair / ears and bows / hoodie and sleeves / skirt / legs / trainers; seams sit under the hood,
              the ribbed hem, the cuffs, the belt and the stocking tops.
  Limits      see CHECKS below; the export stops if one fails.

Z is up and she faces -Y. The corner colour's alpha tells the toon shader what a surface is: HAIR, CLOTH, SKIN or GLOW.
Hair carries UVs too: U is the strand's number plus the position across it, V the distance from its band of light. On skin V holds the shadow cast by the hair."""
import bmesh, bpy, math, os
from mathutils import Matrix, Vector as V, kdtree
from mathutils.bvhtree import BVHTree

HAIR, CLOTH, SKIN, GLOW = .2, .4, .7, 1.
silver, lilac, tip, black, dark = (.935, .91, 1., HAIR), (.8, .755, .955, HAIR), (.1, .68, 1., HAIR), (.185, .175, .265, CLOTH), (.1, .095, .16, CLOTH)
lavender = (.77, .73, .95, CLOTH)
white, cyan, blue, skin = (.9, .88, 1., CLOTH), (.05, .82, 1., GLOW), (.1, .42, .98, GLOW), (1., .865, .8, SKIN)
CHIN = 2.09  # height of the chin; everything on the head is measured from it
CHECKS = {'triangles': 90000, 'limb gap': .02, 'thinnest limb': .024}
bones, parts, strands = {}, [], []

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
    parts.append(thing); return thing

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

# ---------------------------------------------------------------- bones
bone('hips', (0, 0, 1.25), (0, 0, 1.45)); bone('spine', (0, 0, 1.45), (0, 0, 1.98), 'hips'); bone('head', (0, 0, CHIN - .04), (0, 0, CHIN + .5), 'spine')
for s, x in (('L', 1), ('R', -1)):
    bone('arm' + s, (.21 * x, 0, 1.915), (.49 * x, 0, 1.655), 'spine'); bone('fore' + s, (.49 * x, 0, 1.655), (.765 * x, -.02, 1.4), 'arm' + s); bone('hand' + s, (.765 * x, -.02, 1.4), (.97 * x, -.03, 1.27), 'fore' + s)
    bone('leg' + s, (.175 * x, 0, 1.25), (.2 * x, -.01, .78), 'hips'); bone('shin' + s, (.2 * x, -.01, .78), (.235 * x, .02, .3), 'leg' + s); bone('foot' + s, (.235 * x, .02, .3), (.24 * x, -.2, .06), 'shin' + s)
    bone('ribbon%s0' % s, (.64 * x, .07, CHIN + .56), (.86 * x, .1, CHIN + .47), 'head'); bone('ribbon%s1' % s, (.86 * x, .1, CHIN + .47), (1.08 * x, .12, CHIN + .26), 'ribbon%s0' % s)
for name, spot in (('L', [(.42, .26), (.8, -.06), (1.0, -.32), (1.03, -.54), (.88, -.74)]), ('C', [(0, .3), (0, -.02), (0, -.3), (0, -.56), (0, -.8)]), ('R', [(-.42, .26), (-.8, -.06), (-1.0, -.32), (-1.03, -.54), (-.88, -.74)])):
    for i in range(4): bone('hair%s%d' % (name, i), (spot[i][0], .34, CHIN + spot[i][1]), (spot[i + 1][0], .34, CHIN + spot[i + 1][1]), 'hair%s%d' % (name, i - 1) if i else 'head')
bone('ahoge0', (.03, 0, CHIN + 1.0), (.2, 0, CHIN + 1.18), 'head'); bone('ahoge1', (.2, 0, CHIN + 1.18), (-.08, 0, CHIN + 1.38), 'ahoge0')

# ---------------------------------------------------------------- head: rings of (height, half width, front, back)
SKULL = [(0, .07, -.32, -.22), (.018, .17, -.365, -.12), (.055, .275, -.405, -.02), (.12, .375, -.43, .13), (.22, .45, -.445, .27), (.36, .485, -.45, .37), (.5, .485, -.445, .42), (.64, .465, -.425, .425), (.77, .41, -.37, .375), (.87, .31, -.275, .285), (.93, .19, -.17, .175), (.955, .05, -.045, .045)]
def ring(z):
    z = max(0, min(.955, z)); k = next(i for i in range(len(SKULL) - 1) if z <= SKULL[i + 1][0]); return at(SKULL, (k + (z - SKULL[k][0]) / (SKULL[k + 1][0] - SKULL[k][0])) / (len(SKULL) - 1))
def skull(z, a, grow=0):
    """Point on the head at height z and angle a (0 = face, pi = back), pushed outwards by grow."""
    _, w, front, back = ring(z); mid = (front + back) / 2; s, c = math.sin(a), math.cos(a); e = .9
    p = V((w * math.copysign(abs(s) ** e, s), mid - (back - front) / 2 * math.copysign(abs(c) ** e, c), z)); out = p - V((0, 0, .47)); return p + out.normalized() * grow + V((0, 0, CHIN))
head = grid([[skull(.955 * (1 - math.cos(math.pi * r / 54)) / 2, 2 * math.pi * c / 80) for c in range(80)] for r in range(55)], lambda *_: skin, only('head'))
tube([(0, .02, 1.88, .1, .09), (0, .01, 1.98, .07, .07), (0, 0, CHIN + .1, .07, .07)], lambda *_: skin, only('head'), n=6)

middle = V((0, 0, CHIN + .47))
def lens(a): c, s = math.cos(a), math.sin(a); return math.copysign(abs(c) ** 1.15, c), (s if s > 0 else s * .45)
def lock(points, width, thick, weigh=only('head'), colour=None, normal=None, n=20, peak=.35, sides=10, glint=0, taper=1.7):
    """One strand of hair: narrow root, full middle, sharp tip."""
    def size(t): return (.45 + .55 * smooth(0, peak, t)) * (1 - max(0, (t - peak) / (1 - peak)) ** taper)
    path = [(*at(points, i / (n - 1)), width / 2 * size(i / (n - 1)), thick * (.35 + .65 * size(i / (n - 1)))) for i in range(n)]
    path[-1] = (*path[-1][:3], .001, .001)
    def tint(t): return mix(colour(t) if colour else silver, lilac, .6 * (1 - smooth(.02, .3, t)) if glint else 0)
    number = len(strands); strands.append(number)
    return tube(path, lambda t, c: (tint(t), tint(min(1, t + 1 / (n - 1)))), weigh, n=n, sides=sides, normal=normal or (lambda p: p - middle), shape=lens, uv=lambda r, c: (number + min(.999, c / sides), r / (n - 1) - glint if glint else 9))

# Scalp under the strands, open around the face.
def edge(a): return .66 - .3 * smooth(.75, 1.35, abs(a)) - .32 * smooth(1.5, 2.4, abs(a))
grid([[skull(edge(a) + (.955 - edge(a)) * math.sin(math.pi / 2 * r / 18), a, .045) for a in [(-1 + 2 * c / 56) * math.pi for c in range(56)]] for r in range(19)], lambda *_: silver, only('head'), caps=(False, True))
crown = tuple(V((0, -.03, CHIN + .985)))
def fringe(path, width, thick=.05, lift=.08, glint=.43, peak=.52):
    """path: (height, angle) pairs from the parting down to the tip."""
    lock([crown, *[tuple(skull(z, a, lift - (.022 if i == len(path) - 1 else 0) - (.02 if i == 0 else 0))) for i, (z, a) in enumerate(path)]], width, thick, peak=peak, glint=glint, taper=1.25)
for path, width, *more in [
    ([(.88, -.75), (.7, -1.08), (.44, -1.2), (.1, -.92)], .33, .05, .07), ([(.88, 1.0), (.7, 1.16), (.44, 1.22), (.1, .92)], .33, .05, .07),
    ([(.88, -.45), (.72, -.74), (.52, -.92), (.27, -.86)], .31, .052, .09), ([(.88, .75), (.72, .86), (.52, .98), (.26, .9)], .3, .052, .09),
    ([(.88, -.2), (.75, -.42), (.6, -.52), (.42, -.42)], .3, .052, .105), ([(.88, .42), (.75, .54), (.6, .6), (.41, .46)], .3, .052, .105),
    ([(.88, .02), (.75, -.1), (.56, -.14), (.3, .06)], .29, .056, .12), ([(.88, .16), (.76, .22), (.58, .24), (.36, .06)], .2, .04, .135),
    ([(.88, -.06), (.76, -.03), (.62, .0), (.46, -.02)], .22, .045, .11), ([(.86, -.12), (.74, -.26), (.58, -.3), (.36, -.12)], .14, .032, .14), ([(.86, -.3), (.72, -.58), (.56, -.7), (.38, -.66)], .11, .028, .14), ([(.86, .62), (.72, .74), (.56, .8), (.37, .7)], .11, .028, .14),
    ([(.84, -.95), (.66, -1.06), (.42, -1.06), (.16, -.8)], .11, .028, .125), ([(.84, 1.0), (.66, 1.1), (.42, 1.08), (.15, .8)], .11, .028, .125)]:
    fringe(path, width, *more)
# Blue streak on the middle strand.
lock([tuple(skull(.84, -.12, .09)), tuple(skull(.7, -.12, .168)), tuple(skull(.56, -.02, .19)), tuple(skull(.45, .16, .185)), tuple(skull(.4, .34, .165))], .034, .01, colour=lambda t: (.05, .8, 1., HAIR), peak=.45, n=14)
for x in (-1, 1):
    side = lambda *p: [(q[0] * x, q[1], CHIN + q[2]) for q in p]
    root = tuple(skull(.76, 1.3 * x, .055)); fade = lambda k: lambda t: mix(silver, tip, k * smooth(.62, 1, t))
    # Two strands curl in under the cheek, one lies over the earphone, one flicks out.
    lock([root, *side((.52, -.22, .44), (.5, -.3, .2), (.4, -.36, .02), (.2, -.38, -.045))], .24, .055, peak=.5, normal=(x, -.9, 0), glint=.3)
    lock([root, *side((.55, -.15, .42), (.56, -.24, .14), (.5, -.29, -.03), (.36, -.33, -.1))], .2, .05, peak=.5, normal=(x, -.7, 0), glint=.3)
    lock([root, *side((.57, -.14, .4), (.585, -.2, .16), (.55, -.24, -.01), (.45, -.28, -.1))], .13, .036, peak=.5, normal=(x, -.5, 0), glint=.3)
    lock([root, *side((.55, -.18, .56), (.62, -.2, .43), (.7, -.2, .4))], .13, .034, peak=.45, normal=(x * .5, -1, 0), glint=.3)
# Back of the head, then the long hair: it fans out to the hips and every tip curls in.
for i in range(9):
    a = math.pi * (.62 + .76 * i / 8)
    lock([crown, tuple(skull(.86, a, .03)), tuple(skull(.62, a, .04)), tuple(skull(.34, a, .03)), tuple(skull(.12, a, .01))], .36, .05, peak=.55, glint=.36)
def ends(t): return mix(silver, tip, smooth(.46, .9, t))
for layer, (count, spread, reach, width, thick) in enumerate([(7, .98, 1., .27, .075), (8, .84, .92, .26, .075), (7, .62, 1.06, .25, .07), (8, 1.06, .86, .11, .035), (6, .9, 1.07, .12, .035)]):
    for i in range(count):
        u = (-1 + 2 * i / (count - 1)) * spread; o = 1 if u > 0 else -1; w = abs(u); name = 'R' if u < -.3 else 'L' if u > .3 else 'C'; a = math.pi - u * 1.2; low = reach * (.84 - .16 * w) * (1 - .07 * ((i + layer) % 3)); y = .36 - .16 * w + .035 * (layer % 3); bend = .05 * (1 if (i + layer) % 2 else -1)
        lock([crown, tuple(skull(.8, a, .085)), tuple(skull(.42, a, .125)), (.76 * u, y, CHIN - .02), (.98 * u + bend * o, y - .02, CHIN - low * .4), (1.06 * u - bend * .4 * o, y - .01, CHIN - low * .7), (1.0 * u - bend * .5 * o, y, CHIN - low * .93), (.84 * u - .09 * o, y - .02, CHIN - low)], width, thick, chain(['hair%s%d' % (name, k) for k in range(4)]), ends, normal=lambda p: V((p.x * .5, 1, .05)), n=19, peak=.5, glint=.22, taper=1.6)
lock([(.04, -.04, CHIN + .95), (.15, -.02, CHIN + 1.05), (.2, 0, CHIN + 1.2), (.1, 0, CHIN + 1.35), (-.08, 0, CHIN + 1.375), (-.24, 0, CHIN + 1.27), (-.27, 0, CHIN + 1.15), (-.2, 0, CHIN + 1.09)], .21, .055, chain(['ahoge0', 'ahoge1']), lambda t: mix(silver, tip, smooth(.5, .95, t)), glint=.34, normal=(0, -1, 0), n=34, peak=.5)

# ---------------------------------------------------------------- headphones, ears and ribbons
arc = [(math.cos(a) * .6, .0, CHIN + .42 + math.sin(a) * .645, .068, .036) for a in [math.pi * k / 24 for k in range(25)]]
tube(arc, lambda t, c: lavender if .08 < t % .9 < .1 else (.45, .42, .62, CLOTH) if .5 < c else black, only('head'), n=49, normal=lambda p: p - V((0, .03, CHIN + .42)), shape=lambda a: (math.copysign(abs(math.cos(a)) ** .5, math.cos(a)), math.copysign(abs(math.sin(a)) ** .5, math.sin(a))))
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
    ear = Matrix.Translation((.545 * x, -.02, CHIN + .27)) @ Matrix.Rotation(-.62 * x, 4, 'Z'); place = ear @ Matrix.Rotation(math.pi / 2 * x, 4, 'Y')
    lathe([(-.03, .15, dark), (0, .19, dark), (.03, .205, black), (.08, .215, black), (.115, .21, cyan), (.13, .19, cyan), (.135, .165, black), (.12, .15, black), (.125, .08, black), (.125, .02, black)], place, only('head'))
    facing = ear @ Matrix.Translation((.132 * x, 0, 0)) @ Matrix(((0, 0, x), (x, 0, 0), (0, 1, 0))).to_4x4() @ Matrix.Scale(.088, 4)
    strokes(LOGO, facing, only('head'), white[:3] + (GLOW,), lift=.002)
    p = lambda a, y, z: (a * x, y, CHIN + z)
    stripe = lambda t, c: mix(blue, cyan, smooth(-.5, .45, t)) if abs(c - .25) < .05 or abs(c - .75) < .05 else black
    tube([(*p(.4, .02, .84), .2, .07), (*p(.44, .02, .91), .215, .095), (*p(.52, .02, 1.0), .175, .09), (*p(.6, .02, 1.09), .1, .065), (*p(.64, .02, 1.135), .045, .035), (*p(.647, .02, 1.143), .001, .001)], stripe, only('head'), n=24, sides=28)
    across = lambda t, c: cyan if .7 < t < .8 else blue if t < .1 else black
    tube([(*p(.6, .06, .6), .045, .04), (*p(.67, .07, .635), .11, .065), (*p(.77, .08, .69), .145, .08), (*p(.86, .08, .745), .12, .065), (*p(.915, .08, .775), .055, .035), (*p(.922, .08, .78), .001, .001)], across, only('head'), n=26, sides=24)
    tube([(*p(.7 + .1 * math.sin(a), .07 - .085 * math.cos(a), .61 - .02 * math.sin(a) - .02 * math.cos(a)), .022, .016) for a in [2 * math.pi * k / 16 for k in range(17)]], lambda *_: cyan, only('head'), n=26, sides=8, normal=(0, 0, 1))
    ball(p(.625, .05, .585), (.05, .05, .05), blue, only('head'))
    tube([(*p(.62, .07, .56), .05, .024), (*p(.74, .09, .52), .1, .026), (*p(.87, .1, .47), .125, .026), (*p(1.0, .11, .38), .1, .024), (*p(1.085, .12, .24), .02, .014)], lambda t, c: (mix(blue, cyan, smooth(0, .7, t)),) * 2, chain(['ribbon%s0' % s, 'ribbon%s1' % s]), n=22, normal=(0, -1, .25))
cross = skull(.6, .78, .175); aim = (cross - middle).normalized(); u = V((0, 0, 1)).cross(aim).normalized(); v = aim.cross(u)
for angle, shade in ((2.75, black), (1.05, blue)):
    d = u * math.cos(angle) + v * math.sin(angle); tube([(*(cross - d * .1), .026, .018), (*(cross + d * .1), .026, .018)], lambda *_: shade, only('head'), n=3, sides=8, normal=aim)

# ---------------------------------------------------------------- hoodie, skirt and arms
trunk = chain(['hips', 'spine'], .5)
def rib(t, c): return (dark, (.2, .19, .29, CLOTH))[int(c * 40) % 2]
# A bloused body over a ribbed hem, an open hood with a lilac trim, a front pocket and thick cords.
torso = tube([(0, 0, 1.45, .28, .22), (0, 0, 1.465, .315, .245), (0, 0, 1.51, .335, .262), (0, 0, 1.57, .325, .255), (0, 0, 1.66, .275, .222), (0, 0, 1.76, .238, .196), (0, 0, 1.86, .225, .18), (0, 0, 1.94, .19, .155), (0, .01, 2.0, .11, .1)], lambda t, c: black, trunk, n=40, sides=44, normal=(0, -1, 0))
tube([(0, 0, 1.335, .285, .228), (0, 0, 1.345, .305, .243), (0, 0, 1.41, .308, .245), (0, 0, 1.465, .29, .232)], lambda t, c: dark if .1 < t < .16 else black, trunk, n=12, sides=44, normal=(0, -1, 0))
folded = [(math.sin(a) * (.2 + .05 * math.sin(a / 2)), .03 - math.cos(a) * (.2 if math.cos(a) > 0 else .17), 1.915 + .1 * math.sin(a / 2) ** .8 - .035 * max(0, math.cos(a)) ** 3) for a in [.2 + (2 * math.pi - .4) * k / 28 for k in range(29)]]
outward = lambda p: V((p.x, p.y - .03, 0)).normalized() + V((0, 0, .5))
full = [math.sin((.2 + 5.88 * k / 28) / 2) for k in range(29)]
tube([(*p, .05 + .055 * full[k], .035 + .045 * full[k]) for k, p in enumerate(folded)], lambda t, c: black, only('spine'), n=52, sides=20, normal=outward)
tube([(p[0], p[1], p[2] + .04 + .05 * full[k], .022, .022) for k, p in enumerate(folded)], lambda *_: lavender, only('spine'), n=52, sides=10, normal=outward)
tube([(0, .17, 2.0, .14, .05), (0, .26, 1.92, .19, .075), (0, .29, 1.8, .13, .065), (0, .26, 1.7, .012, .015)], lambda t, c: black, only('spine'), n=16, normal=(0, 1, .2))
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
PLEATS, STEPS = 18, 8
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
def slab(place, size, colour, weigh):
    """A small box with softened corners."""
    return grid([[place @ V((math.copysign(abs(math.cos(a)) ** .35, math.cos(a)) * size[0] * k, math.copysign(abs(math.sin(a)) ** .35, math.sin(a)) * size[1] * k, z * size[2])) for a in [2 * math.pi * (c + .5) / 20 for c in range(20)]] for z, k in ((-1, .9), (-.7, 1), (.7, 1), (1, .88), (1, .02))], lambda *_: colour, weigh)
# The belt hangs lower on her right hip, with a big buckle and a loose strap.
tube([(math.sin(a) * .325, -math.cos(a) * .262, 1.385 + .028 * math.sin(a), .034, .016) for a in [2 * math.pi * k / 24 for k in range(25)]], lambda *_: dark, only('hips'), n=44, sides=8, normal=lambda p: V((p.x, p.y, 0)))
buckle = Matrix.Translation((-.17, -.237, 1.372)) @ Matrix.Rotation(-.42, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Rotation(-.1, 4, 'Z')
for size, place, shade in (((.03, .058, .02), (-.075, 0, 0), blue), ((.03, .058, .02), (.075, 0, 0), cyan), ((.09, .016, .017), (0, .034, 0), blue), ((.09, .016, .017), (0, -.034, 0), blue), ((.018, .05, .013), (-.15, 0, -.012), cyan)): slab(buckle @ Matrix.Translation(place), size, shade, only('hips'))
tube([(-.17, -.262, 1.34, .03, .012), (-.18, -.3, 1.26, .032, .012), (-.187, -.342, 1.17, .034, .012), (-.19, -.355, 1.135, .034, .012)], lambda *_: lavender, only('hips'), n=8, sides=8)

for s, x in (('L', 1), ('R', -1)):
    arm, leg = chain(['arm' + s, 'fore' + s]), chain(['leg' + s, 'shin' + s], .3)
    along = V((.555, -.02, -.515)).normalized(); along.x *= x
    def sleeve(t, c):
        if .6 < t < .7: return cyan
        return lavender if t < .57 and (abs(c - .33) < .03 or abs(c - .2) < .03) else dark if .795 < t < .815 else black
    tube([(.13 * x, 0, 1.955, .08, .08), (.21 * x, 0, 1.905, .112, .108), (.33 * x, 0, 1.8, .115, .11), (.45 * x, 0, 1.692, .118, .112), (.545 * x, -.005, 1.603, .13, .124), (.63 * x, -.012, 1.524, .136, .128), (.685 * x, -.016, 1.472, .105, .1), (.7 * x, -.018, 1.458, .092, .088), (.765 * x, -.02, 1.398, .09, .086), (.757 * x, -.02, 1.405, .06, .06)], sleeve, arm, n=50, sides=30, normal=(0, -.35, 1))
    # An open hand: palm, four fingers held together and a thumb.
    wrist = V((.745 * x, -.02, 1.415)); side_on = V((-.68 * x, -.05, -.73)).normalized(); hold = only('hand' + s)
    tube([(*wrist, .05, .045), (*(wrist + along * .08), .058, .042), (*(wrist + along * .16), .066, .036), (*(wrist + along * .19), .05, .03)], lambda *_: skin, hold, n=10, sides=16, normal=along.cross(side_on))
    for k in range(4):
        root = wrist + along * .16 + side_on * (.048 - .032 * k); reach = along * (.105 + .02 * math.sin((k + .6) * .9)) + side_on * (.014 - .009 * k)
        tube([(*root, .02, .02), (*(root + reach * .6), .0195, .0195), (*(root + reach * .95), .015, .015), (*(root + reach), .004, .004)], lambda *_: skin, hold, n=8, sides=10)
    root = wrist + along * .07 + side_on * .045; reach = along * .085 + side_on * .07
    tube([(*root, .024, .024), (*(root + reach * .6), .022, .022), (*(root + reach * .95), .016, .016), (*(root + reach), .004, .004)], lambda *_: skin, hold, n=8, sides=10)
    top = .214 if x > 0 else .323
    def stocking(t, c): return skin if t < top else dark if t < top + .025 else black
    thigh = tube([(.165 * x, 0, 1.27, .14, .15), (.18 * x, 0, 1.12, .145, .15), (.19 * x, -.004, .98, .138, .142), (.198 * x, -.01, .86, .118, .122), (.205 * x, -.014, .76, .108, .112), (.215 * x, .008, .64, .112, .12), (.226 * x, .016, .5, .1, .108), (.234 * x, .02, .4, .085, .092), (.236 * x, .02, .3, .082, .09)], stocking, leg, n=60, sides=28, normal=(0, -1, 0))
    strokes([([(.2 * x, .845 - .013 * k) for k in range(5)], tuple(.04 * (1 - k / 4) + .001 for k in range(5)))], Matrix.Translation((0, -.4, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X'), leg, (.3, .85, .95, GLOW), onto=thigh, lift=.012)
    if x < 0:
        tube([(.187 * x + math.sin(a) * .139, -math.cos(a) * .143, 1.02, .026, .013) for a in [2 * math.pi * k / 20 for k in range(21)]], lambda *_: dark, only('leg' + s), n=30, sides=8, normal=lambda p, x=x: V((p.x - .187 * x, p.y, 0)))
        pouch = Matrix.Translation((.215 * x, -.154, 1.02)) @ Matrix.Rotation(-.2, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X')
        slab(pouch, (.038, .05, .022), blue, only('leg' + s)); slab(pouch @ Matrix.Translation((0, 0, .017)), (.013, .02, .008), (.06, .2, .62, CLOTH), only('leg' + s))
    # High-top trainers: stacked footprints, thick sole first.
    def foot(z, grow, front=1., rise=0., back=1.):
        out = []
        for k in range(32):
            a = 2 * math.pi * k / 32; toe = -math.cos(a); y = toe * (.235 * front if toe < 0 else .13 * back); w = .128 * (1.06 if toe < 0 else .96)
            out.append(V((.24 * x + math.copysign(abs(math.sin(a)) ** .78, math.sin(a)) * w * grow, y * grow - .02, z + rise * max(0, -toe))))
        return out
    lift = [(0, .95, 1, .012), (.004, 1.04, 1, .012), (.026, 1.1, 1, .01), (.03, 1.1, 1, .01), (.08, 1.11, 1, .008), (.094, 1.05, 1, .006), (.125, 1.04, 1, .004), (.16, 1.0, .97, 0), (.19, .95, .9, -.006), (.215, .92, .78, -.008), (.25, .9, .66, -.004), (.3, .88, .58, 0), (.345, .9, .56, 0), (.35, .97, .57, 0), (.41, .98, .58, 0), (.42, .88, .55, 0), (.4, .74, .5, 0)]
    def shoe(r, c): toe = c < 6 or c > 25; return cyan if r < 2 else white if r < 5 else dark if r == 5 else white if toe and r < 9 else white if 13 <= r else black
    grid([foot(*row) for row in lift], shoe, lambda p, s=s: {'foot' + s: 1} if p.z < .28 else {'foot' + s: .5, 'shin' + s: .5})
    boot = parts[-1]
    tube([(.24 * x, -.17, .2, .042, .014), (.24 * x, -.155, .3, .05, .016), (.24 * x, -.165, .4, .056, .016), (.24 * x, -.17, .45, .05, .014), (.24 * x, -.17, .457, .004, .004)], lambda *_: white, only('foot' + s), n=12, normal=(0, -1, .1))
    strokes([(ELLIPSE, .08), ([(-.62, -.8), (.08, .9)], .15), ([(.02, .9), (.58, -.8)], .15)], Matrix.Translation((.6 * x, .0, .235)) @ Matrix(((0, 0, x), (x, 0, 0), (0, 1, 0))).to_4x4() @ Matrix.Scale(.048, 4), only('foot' + s), (.4, .92, 1., GLOW), onto=boot, lift=.004)
    for k in range(4):
        y, z, w = -.232 + .02 * k, .195 + .04 * k, .062 - .002 * k; tube([(.24 * x - w, y + .035, z - .012, .013, .011), (.24 * x, y, z, .013, .011), (.24 * x + w, y + .035, z - .012, .013, .011)], lambda *_: white, only('foot' + s), n=8, sides=8)

# ---------------------------------------------------------------- join, bind and export
bpy.ops.object.select_all(action='DESELECT')
for thing in list(bpy.data.objects):
    if thing not in parts: bpy.data.objects.remove(thing)
for thing in parts: thing.select_set(True)
bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); body = bpy.context.view_layer.objects.active; body.name = body.data.name = 'Chibi'

# Bake soft contact shadows into the colours: under the fringe, chin, hood, skirt and between strands.
tree, rays, golden = BVHTree.FromPolygons([v.co for v in body.data.vertices], [p.vertices for p in body.data.polygons]), 28, math.pi * (3 - 5 ** .5)
sky = [V((math.cos(golden * k) * math.sqrt(1 - (1 - (k + .5) / rays) ** 2), math.sin(golden * k) * math.sqrt(1 - (1 - (k + .5) / rays) ** 2), 1 - (k + .5) / rays)) for k in range(rays)]
dim, tone = [], {}
for loop in body.data.loops: tone[loop.vertex_index] = body.data.color_attributes['Color'].data[loop.index].color[3]
for v in body.data.vertices:
    n = v.normal; turn = V((0, 0, 1)).rotation_difference(n); start = v.co + n * .012; shut = 0
    for d in sky:
        d = turn @ d; hit = tree.ray_cast(start, d, .32)
        if hit[0]: shut += 1 - hit[3] / .32
    shade = 0
    if .6 < tone[v.index] < .8:
        for k in range(20): aim = V((-.28 + .16 * math.cos(golden * k) * (k / 20) ** .5, -.62, .95 + .16 * math.sin(golden * k) * (k / 20) ** .5)).normalized(); shade += v.co.z > CHIN + .2 and tree.ray_cast(start, aim, .2)[0] is not None
    dim.append((min(1, shut / rays * 1.9), shade / 20))
colours, chart = body.data.color_attributes['Color'], body.data.uv_layers['UVMap']
for loop in body.data.loops:
    r, g, b, a = colours.data[loop.index].color; shut, cast = dim[loop.vertex_index]; kind = 'skin' if .6 < a < .8 else 'hair' if a < .3 else 'cloth'
    k = min(1, shut * {'skin': .45, 'hair': .6, 'cloth': .9}[kind]); low = {'skin': (.98, .76, .76), 'hair': (.68, .62, .92), 'cloth': (.42, .42, .62)}[kind]
    if a < .9: colours.data[loop.index].color = (r * (1 - k + k * low[0]), g * (1 - k + k * low[1]), b * (1 - k + k * low[2]), a)
    if kind == 'skin': chart.data[loop.index].uv = (0, cast)
packed = body.data.color_attributes.new('Paint', 'BYTE_COLOR', 'CORNER'); values = [0.] * (4 * len(body.data.loops)); body.data.color_attributes['Color'].data.foreach_get('color', values); packed.data.foreach_set('color', values)
body.data.color_attributes.remove(body.data.color_attributes['Color'])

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
for thing in (body, sheet):
    thing.parent = rig; thing.modifiers.new('Rig', 'ARMATURE').object = rig
    thing.data.materials.clear(); thing.data.materials.append(bpy.data.materials.new(thing.name))
body.data.attributes.active_color = body.data.color_attributes['Paint']
target = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'frontend', 'src', 'assets', 'chibi.glb')
mesh = body.data; names = [g.name for g in body.vertex_groups]; owner = [names[max(v.groups, key=lambda g: g.weight).group] for v in mesh.vertices]
def cloud(test): return [v for v, name in zip(mesh.vertices, owner) if test(name)]
def gap(a, b):
    find = kdtree.KDTree(len(b)); [find.insert(v.co, i) for i, v in enumerate(b)]; find.balance(); return min(find.find(v.co)[2] for v in a)
def thickness(some):
    found = sorted(hit[3] for v in some if (hit := solid.ray_cast(v.co - v.normal * .002, -v.normal, .5))[0]); return found[len(found) // 2]
solid = BVHTree.FromPolygons([v.co for v in mesh.vertices], [p.vertices for p in mesh.polygons]); triangles = sum(len(p.vertices) - 2 for p in mesh.polygons)
trunk_points = cloud(lambda n: n in ('hips', 'spine')); results = {
    'triangles': triangles <= CHECKS['triangles'], 'feet on the floor': abs(min(v.co.z for v in mesh.vertices)) < .01,
    'arms clear of the body': gap(cloud(lambda n: n[:4] in ('hand',)), trunk_points) > CHECKS['limb gap'],
    'legs apart': gap(cloud(lambda n: n in ('shinL', 'footL')), cloud(lambda n: n in ('shinR', 'footR'))) > CHECKS['limb gap'],
    'thick ribbons': thickness(cloud(lambda n: n.startswith('ribbon'))) > CHECKS['thinnest limb'], 'thick limbs': thickness(cloud(lambda n: n[:3] in ('arm', 'for', 'leg', 'shi'))) > CHECKS['thinnest limb'],
    'every point weighted': all(0 < len(v.groups) <= 4 and abs(sum(g.weight for g in v.groups) - 1) < .01 for v in mesh.vertices),
    'balanced left and right': abs(max(v.co.x for v in mesh.vertices) + min(v.co.x for v in mesh.vertices)) < .05,
}
print('typical thickness: ribbons %.3f, limbs %.3f' % (thickness(cloud(lambda n: n.startswith('ribbon'))), thickness(cloud(lambda n: n[:3] in ('arm', 'for', 'leg', 'shi')))))
for name, good in results.items(): print('check:', 'ok  ' if good else 'FAIL', name)
print('size: %.2f x %.2f x %.2f units, %d triangles' % (*body.dimensions, triangles))
if not all(results.values()): raise SystemExit('The model failed its checks; nothing was exported.')
bpy.ops.export_scene.gltf(filepath=target, export_format='GLB', export_animations=False, export_yup=True, export_vertex_color='ACTIVE', export_all_influences=False, export_materials='PLACEHOLDER', export_texcoords=True)
print('chibi:', len(body.data.polygons), 'faces,', len(body.data.vertices), 'points,', os.path.getsize(target) // 1024, 'KB')
