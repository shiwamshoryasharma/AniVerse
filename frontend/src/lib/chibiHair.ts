import { BufferAttribute, BufferGeometry, DoubleSide, InterleavedBuffer, InterleavedBufferAttribute, ShaderMaterial, SkinnedMesh, type Matrix4, type Skeleton } from 'three';

/* Grows her hair: thousands of thin strands along the guide rows that scripts/make-chibi.py saves for every lock.
   Each strand is a ribbon that always faces the camera, lit along its own direction as real hair is. */

/** A row of a lock: centre, sideways, outwards (three numbers each), half width, thickness, two bones, the first one's weight, colour. */
type Guides = { bones: string[]; locks: { width: number; both: boolean; rows: number[][] }[] };

const SHADER = {
  vertexShader: `attribute vec4 tint, along; attribute vec2 rib; varying vec3 paint, n, eye, way; varying vec2 spot; uniform float ink, pixel;
#include <common>
#include <skinning_pars_vertex>
void main() {
  vec3 objectNormal = normal, objectTangent = along.xyz;
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  mat4 skin = bindMatrixInverse * (skinWeight.x * boneMatX + skinWeight.y * boneMatY) * bindMatrix;
  vec4 seen = modelViewMatrix * vec4(transformed, 1.); eye = -seen.xyz;
  n = normalize(normalMatrix * mat3(skin) * objectNormal); way = normalize(normalMatrix * mat3(skin) * objectTangent);
  float least = pixel * eye.z, reach = max(abs(rib.x), least * .55) + ink * least;
  seen.xyz += normalize(cross(way, eye)) * sign(rib.x) * reach; if (ink > 0.) seen.z -= .034;
  paint = tint.rgb; spot = vec2(along.w, rib.y); gl_Position = projectionMatrix * seen;
}`,
  fragmentShader: `varying vec3 paint, n, eye, way; varying vec2 spot; uniform float ink;
void main() {
  if (ink > 0.) { gl_FragColor = vec4(mix(vec3(.2, .17, .36), paint * .4, .35), 1.); return; }
  vec3 N = normalize(n), T = normalize(way), E = normalize(eye), L = normalize(vec3(-.42, .72, .62)), H = normalize(L + E); float odd = spot.x, deep = spot.y;
  float light = dot(N, L) + (odd - .5) * .34; vec3 c = paint * mix(vec3(.74, .69, .94), vec3(1.), smoothstep(-.02, .2, light)) * mix(vec3(.86, .82, .98), vec3(1.), smoothstep(-.6, -.35, light));
  c *= mix(vec3(.7, .65, .9), vec3(1.), deep);
  float shift = dot(normalize(T + N * (.12 + (odd - .5) * .22)), H), ring = pow(max(0., 1. - shift * shift), 90.), glow = pow(max(0., 1. - dot(normalize(T - N * .1), H) * dot(normalize(T - N * .1), H)), 14.);
  c = mix(c, vec3(1.), ring * .85 * smoothstep(.0, .3, light) * deep) + vec3(.05, .05, .08) * glow * deep;
  c += vec3(.1, .18, .3) * smoothstep(.66, .84, 1. - max(0., dot(N, E))) * smoothstep(.1, .5, N.x * .7 + N.y * .5);
  gl_FragColor = vec4(c, 1.);
}`,
};
const strandInk = (ink: number) => new ShaderMaterial({ ...SHADER, side: DoubleSide, uniforms: { ink: { value: ink }, pixel: { value: 0.001 } } });

/** Strands per unit of lock width, and how thick one is. */
const DENSITY = 330, THICK = 0.0085;

export function growHair(guides: Guides, skeleton: Skeleton, bind: Matrix4) {
  let seed = 7; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, bone = guides.bones.map(name => skeleton.bones.findIndex(item => item.name === name));
  const counts = guides.locks.map(lock => Math.round(24 + lock.width * DENSITY)), points = guides.locks.reduce((sum, lock, i) => sum + counts[i] * lock.rows.length, 0);
  // Per corner: position, then side of the ribbon and depth in the lock (floats); normal, direction, colour, bones and weights are packed in bytes.
  const place = new Float32Array(points * 2 * 5), bytes = new Int8Array(points * 2 * 8), paint = new Uint8Array(points * 2 * 12), faces: number[] = [];
  let corner = 0;
  for (const [index, { width, both, rows }] of guides.locks.entries()) {
    const last = rows.length - 1, tufts = Math.max(1, Math.round(width / 0.08)), tuft = Array.from({ length: tufts }, () => ({ end: 0.86 + random() * 0.14, tone: random(), lean: (random() - 0.5) * 0.6 }));
    for (let strand = 0; strand < counts[index]; strand++) {
      const across = (strand + random()) / counts[index] * 2 - 1, own = Math.min(tufts - 1, Math.floor((across + 1) / 2 * tufts)), { end, tone, lean } = tuft[own], stray = random() < 0.035 ? 1 : 0;
      const gather = (own + 0.5) / tufts * 2 - 1 + lean / tufts, edge = Math.abs(across - gather) * tufts, face = both && strand % 5 < 2 ? -1 : 1, depth = random() ** 1.7, length = Math.min(1, end - edge * 0.07 - random() * 0.05 + stray * 0.05), odd = random(), wave = random() * 6.3, wild = (random() - 0.5) * 2 * (0.004 + stray * 0.03);
      const shine = 0.93 + tone * 0.08 + (odd - 0.5) * 0.08 - 0.2 * Math.min(1, edge) ** 5, spots: number[][] = [];
      for (let r = 0; r <= last; r++) {
        const t = r / last * length, at = Math.min(last - 1, Math.floor(t * last)), f = t * last - at, row = rows[at].map((value, k) => k === 11 || k === 12 ? value : value + (rows[at + 1][k] - value) * f);
        const close = Math.min(1, Math.max(0, (t - 0.3) / 0.6)) ** 1.4 * 0.96, x = across + (gather - across) * close, arch = Math.sqrt(Math.max(0, 1 - x * x)), wide = Math.max(row[9], width * 0.12 * (t > 0.5 ? 1 : 0)), high = Math.max(row[10], 0.004);
        const out = face * high * (arch * (1 - depth * 0.75) + 0.12) * (face < 0 ? 0.6 : 1) + wild * t, lift = (arch + 0.25) * face, drift = x * wide + Math.sin(t * 7 + wave) * 0.006 * t * (1 - close) + wild * t;
        spots.push([row[0] + row[3] * drift + row[6] * out, row[1] + row[4] * drift + row[7] * out, row[2] + row[5] * drift + row[8] * out, row[6] * lift + row[3] * x * 0.9, row[7] * lift + row[4] * x * 0.9, row[8] * lift + row[5] * x * 0.9, row[11], row[12], row[13], row[14], row[15], row[16]]);
      }
      for (let r = 0; r <= last; r++) {
        const p = spots[r], before = spots[Math.max(0, r - 1)], after = spots[Math.min(last, r + 1)], way = [after[0] - before[0], after[1] - before[1], after[2] - before[2]], long = Math.hypot(way[0], way[1], way[2]) || 1, up = Math.hypot(p[3], p[4], p[5]) || 1;
        const thick = THICK * (stray ? 0.6 : 0.8 + odd * 0.4) * (1 - 0.75 * (r / last) ** 3), root = 0.86 + 0.14 * Math.min(1, r / 2.5);
        for (const side of [-1, 1]) {
          place.set([p[0], p[1], p[2], side * thick, 1 - depth * 0.8], corner * 5);
          bytes.set([p[3] / up * 127, p[4] / up * 127, p[5] / up * 127, 0, way[0] / long * 127, way[1] / long * 127, way[2] / long * 127, odd * 127], corner * 8);
          paint.set([p[9] * 255 * shine * root, p[10] * 255 * shine * root, p[11] * 255 * Math.min(1, shine * root + 0.03), 255, bone[p[6]], bone[p[7]], 0, 0, p[8] * 255, (1 - p[8]) * 255, 0, 0], corner * 12); corner++;
        }
        if (r < last) faces.push(corner - 2, corner - 1, corner, corner, corner - 1, corner + 1);
      }
    }
  }
  const shape = new BufferGeometry(), floats = new InterleavedBuffer(place, 5), small = new InterleavedBuffer(bytes, 8), flat = new InterleavedBuffer(paint, 12), part = (buffer: InterleavedBuffer, size: number, from: number, scaled = false) => new InterleavedBufferAttribute(buffer, size, from, scaled);
  shape.setAttribute('position', part(floats, 3, 0)); shape.setAttribute('rib', part(floats, 2, 3)); shape.setAttribute('normal', part(small, 3, 0, true)); shape.setAttribute('along', part(small, 4, 4, true));
  shape.setAttribute('tint', part(flat, 4, 0, true)); shape.setAttribute('skinIndex', part(flat, 4, 4)); shape.setAttribute('skinWeight', part(flat, 4, 8, true)); shape.setIndex(new BufferAttribute(new Uint32Array(faces), 1));
  const materials = [strandInk(0), strandInk(1.1)], hair = materials.map(material => { const mesh = new SkinnedMesh(shape, material); mesh.bind(skeleton, bind); mesh.frustumCulled = false; return mesh; });
  return { hair, strands: counts.reduce((sum, n) => sum + n, 0), /** World size of one pixel at distance 1, so a strand is never thinner than the screen can show. */ focus(pixel: number) { for (const material of materials) material.uniforms.pixel.value = pixel; }, dispose() { shape.dispose(); for (const material of materials) material.dispose(); } };
}
