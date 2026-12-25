import type { Act, Look } from './chibiMind';

/* How her body is held during each activity. Joints get plain angles first (forward kinematics); hands and feet that must
   touch something get a target, and chibi3d bends the limb to reach it (inverse kinematics).
   Units are model units: she is 3.5 tall, +x is her left, +y is up and +z is where she faces. */

export type V3 = [number, number, number];
/** Where a wrist or ankle must be, which way the elbow or knee points, and how the palm or sole lies. */
export interface Reach { at: V3; pole: V3; aim?: V3; palm?: V3; pitch?: number; yaw?: number; pull?: number }
/** A thing in the scene: at a place, in a hand (0 left, 1 right) or on a bone. */
export interface Held { name: string; at?: V3; turn?: V3; hand?: 0 | 1; bone?: string; size?: number }
export interface Pose { turn: Record<string, V3>; rise: number; push: number; hands: (Reach | null)[]; feet: (Reach | null)[]; curl: number[][]; twist: number[]; props: Held[] }
/** walked: distance covered, in units, along the way she faces (or up, when climbing). */
export interface Motion { time: number; walked: number; speed: number; look: Look }

const TAU = Math.PI * 2, clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v)), ease = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t, part = (v: number) => v - Math.floor(v), chance = (n: number) => part(Math.sin(n * 91.7) * 4375.5);
const out = (side: number) => side ? -1 : 1, name = (side: number) => side ? 'R' : 'L';
/** Ankle height when a sole is flat on the floor, the hand's length from wrist to grip, and one ladder rung to the next. */
export const ANKLE = 0.27, GRIP = 0.15, RUNG = 0.42;
const RELAXED = [0.14, 0.2, 0.26, 0.34, 0.16], FIST = [1, 1, 1, 1, 0.75], POINT = [0, 0.95, 1, 1, 0.7], FLAT = [0.02, 0.02, 0.02, 0.04, 0];

/** One foot of a walk or run: planted while the body passes over it, then lifted and swung ahead, heel first and toes last. */
export function step(walked: number, side: number, length: number, planted: number, lift: number) {
  const phase = part(walked / length + side / 2), reach = length * planted;
  if (phase < planted) {
    const u = phase / planted, off = ease((u - 0.62) / 0.38), strike = 1 - ease(u / 0.16);
    return { z: reach * (0.5 - u), y: off * 0.13, pitch: off * 0.72 - strike * 0.34, toe: -off * 0.62, down: true };
  }
  const v = (phase - planted) / (1 - planted), swing = ease(v);
  return { z: reach * (swing - 0.5), y: mix(0.13, 0.03, v) + Math.sin(v * Math.PI) * lift, pitch: mix(0.72, -0.34, ease(v * 1.15)), toe: mix(-0.62, 0, ease(v * 2)), down: false };
}
/** One hand or foot on a ladder: it holds its rung while the body rises past it, then lets go and takes the rung after next. */
export function rungHold(climbed: number, phase: number, top: number) {
  const at = part(climbed / (RUNG * 2) + phase), held = 0.62;
  if (at < held) return { y: top - at * RUNG * 2, away: 0 };
  const v = (at - held) / (1 - held); return { y: mix(top - held * RUNG * 2, top, ease(v)), away: Math.sin(v * Math.PI) };
}

export function pose(act: Act, { time: t, walked, speed, look }: Motion): Pose {
  const breathe = Math.sin(t * 2.2), turn: Record<string, V3> = {}, p: Pose = { turn, rise: 0, push: 0, hands: [null, null], feet: [null, null], curl: [[...RELAXED], [...RELAXED]], twist: [0.85, 0.85], props: [] };
  for (const hand of p.curl) hand.forEach((bend, k) => { hand[k] = bend + Math.sin(t * 1.3 + k * 0.8) * 0.04; });
  /** lift raises an arm sideways, swing brings it forward, bend closes the elbow. */
  const arm = (side: number, lift: number, swing = 0, bend = 0.25, twist = 0) => { const s = out(side); turn['arm' + name(side)] = [-swing, twist * s, lift * s]; turn['fore' + name(side)] = [-bend, -bend * 0.35 * s, 0]; };
  const leg = (side: number, swing = 0, bend = 0, wide = 0) => { const s = out(side); turn['leg' + name(side)] = [-swing, 0, wide * s]; turn['shin' + name(side)] = [bend, 0, 0]; turn['foot' + name(side)] = [clamp((swing - bend) * 0.4, -0.4, 1), 0, 0]; };
  const hand = (side: number, at: V3, pole: V3, more: Partial<Reach> = {}) => { p.hands[side] = { at, pole, ...more }; };
  const foot = (side: number, at: V3, more: Partial<Reach> = {}) => { p.feet[side] = { at, pole: [out(side) * 0.12, 0, 1], pitch: 0, ...more }; };
  /** Puts the palm, not the wrist, on a point. */
  const grab = (side: number, [x, y, z]: V3, aim: V3, palm: V3, pole: V3, curl = FIST) => { const long = Math.hypot(...aim); hand(side, [x - aim[0] / long * GRIP, y - aim[1] / long * GRIP, z - aim[2] / long * GRIP], pole, { aim, palm }); p.curl[side] = [...curl]; };
  const both = (pose: (side: number, s: number) => void) => { pose(0, 1); pose(1, -1); };
  const head = (x: number, y: number, z: number) => { const h = turn.head; turn.head = [h[0] + x, h[1] + y, h[2] + z]; };
  const stand = (wide = 0.23, z = 0) => both((side, s) => foot(side, [s * wide, ANKLE, z - 0.02], { yaw: s * 0.12 }));
  const sit = () => { p.rise = -1.06; both(side => { leg(side, 1.5, 0.1, 0.12); turn['foot' + name(side)] = [-0.1, 0, 0]; }); };
  /** Sitting on an edge, legs hanging down in front of it. */
  const perch = (swing: number) => { p.rise = -1.1; both(side => { const k = Math.sin(t * 2.3 + side * 2.4) * swing; leg(side, 1.42, 1.32 - k, 0.08); turn['foot' + name(side)] = [0.25 + k * 0.4, 0, 0]; }); };
  const gait = (length: number, planted: number, lift: number, lean: number, pump: number) => {
    const phase = walked / length * TAU, c = Math.sin(phase); p.rise = -0.055 - Math.cos(phase * 2) * 0.028;
    both((side, s) => { const f = step(walked, side, length, planted, lift); foot(side, [s * 0.17, ANKLE + f.y, f.z - 0.02], { pitch: f.pitch }); turn['toe' + name(side)] = [f.toe, 0, 0]; const swing = (side ? c : -c) * pump; arm(side, -0.46, swing, 0.42 + pump * 0.75 + Math.max(0, swing) * 0.35); });
    turn.spine = [lean, 0, c * 0.03]; turn.chest = [lean * 0.4, c * 0.13 * (pump + 0.5), 0]; turn.hips = [0, -c * 0.1, -c * 0.035]; head(-lean * 1.1, -c * 0.05, 0);
  };
  /** Fingers that hit keys one after another, never all together. */
  const typing = (side: number, rate: number) => { const beat = t * rate + side * 0.5, key = Math.floor(beat), down = Math.sin(part(beat) * Math.PI), which = Math.floor(chance(key + side * 17) * 4); p.curl[side] = [0.32, 0.34, 0.36, 0.4, 0.3].map((rest, k) => rest + (k === which ? down * 0.32 : 0)); return { x: (chance(key * 1.7 + side) - 0.5) * 0.07, y: -down * 0.012, z: (chance(key * 2.3 + side) - 0.5) * 0.05 }; };

  arm(0, -0.32 + breathe * 0.02, 0.05); arm(1, -0.32 + breathe * 0.02, 0.05); leg(0); leg(1);
  turn.spine = [breathe * 0.008, 0, 0]; turn.chest = [breathe * 0.012, 0, 0]; turn.head = [-look.y * 0.32, look.x * 0.6, Math.sin(t * 0.9) * 0.03];
  switch (act) {
    case 'walk': gait(0.98, 0.6, 0.1, 0.05, 0.42); break;
    case 'run': gait(2.1, 0.37, 0.42, 0.32, 1.25); p.curl = [[...FIST], [...FIST]]; p.rise += 0.05; break;
    case 'sneak': gait(0.62, 0.66, 0.16, 0.34, 0.1); p.rise -= 0.16; both((side, s) => { arm(side, -0.25, 1.05, 1.5); p.curl[side] = [0.5, 0.55, 0.6, 0.6, 0.3]; p.twist[side] = 0.2; head(0, s * 0.02, 0); }); break;
    case 'push': { gait(0.6, 0.66, 0.08, 0.3, 0); p.rise -= 0.1; const heave = Math.sin(walked / 0.6 * TAU * 2) * 0.02; both((side, s) => grab(side, [s * 0.2, 1.62, 0.62 + heave], [0, 1, 0.1], [0, 0, 1], [s, -0.7, -0.3], FLAT)); break; }
    case 'climb': {
      p.rise = -0.12; p.push = -0.04; const sway = Math.sin(walked / RUNG * Math.PI); turn.hips = [0, 0, sway * 0.05]; turn.chest = [0.06, sway * 0.09, 0]; head(-0.26, 0, 0);
      both((side, s) => { const h = rungHold(walked, side / 2, RUNG * 5), f = rungHold(walked, side / 2 + 0.5, RUNG); grab(side, [s * 0.17, h.y, 0.44 - h.away * 0.1], [0, 0.75, 0.6], [0, -0.6, 0.75], [s * 0.9, -0.8, -0.2], h.away > 0.25 ? [0.35, 0.35, 0.35, 0.4, 0.2] : FIST); foot(side, [s * 0.15, f.y + ANKLE + 0.02, 0.28 - f.away * 0.12], { pitch: f.away * 0.4, pole: [s * 0.45, 0.1, 1] }); });
      for (let k = -1; k < 9; k++) { const y = k * RUNG - part(walked / RUNG) * RUNG; p.props.push({ name: 'rung', at: [0, y, 0.46], size: ease((y + 0.55) / 0.5) * ease((3.35 - y) / 0.6) }); }
      break;
    }
    case 'hang': { const s2 = Math.sin(t * 3.1); both((side, s) => { grab(side, [s * 0.24, 2.52, 0.2], [0, 1, 0.12], [0, 0, 1], [s, 0.1, 0.4]); leg(side, 0.12 + s2 * 0.24 * s, 0.35 + s2 * 0.15 * s, 0.03); }); turn.hips = [s2 * 0.05, 0, s2 * 0.05]; turn.spine = [0, 0, -s2 * 0.04]; p.rise = 0.06; head(-0.3, 0, 0); break; }
    case 'jump': both((side, s) => { arm(side, 0.7, 0.35, 0.35); leg(side, side ? 0.2 : 0.95, side ? 0.75 : 1.25, 0.05); turn['toe' + name(side)] = [0.4, 0, 0]; head(0, s * 0.01, 0); }); turn.spine = [-0.08, 0, 0]; break;
    case 'land': { const deep = Math.exp(-speed * 4.2); p.rise = -0.52 * deep; stand(0.26); both(side => arm(side, -0.1 + deep * 0.35, -0.55 * deep, 0.5)); turn.spine = [0.5 * deep, 0, 0]; head(-0.34 * deep, 0, 0); break; }
    case 'wave': { const w = Math.sin(t * 10); stand(); hand(0, [0.66 + w * 0.09, 2.2, 0.26], [1, -0.8, -0.2], { aim: [w * 0.55, 1, 0.1], palm: [0, 0, 1] }); p.curl[0] = FLAT.map((v, k) => v + 0.05 * Math.sin(t * 10 + k * 0.5)); turn.chest = [0, 0.06, -0.05]; head(0, 0, 0.12); break; }
    case 'cheer': { const hop = Math.abs(Math.sin(t * 7)); p.rise = hop * 0.2 - 0.05; both((side, s) => { arm(side, 1.2 + hop * 0.15, 0, 0.1, -0.6); foot(side, [s * 0.23, ANKLE + hop * 0.17, -0.02], { pitch: hop * 0.5 }); p.curl[side] = [...FIST]; }); turn.spine = [-0.1, 0, 0]; break; }
    case 'dance': {
      const beat = t * 1.05 * TAU, b = Math.sin(beat), k = Math.sin(beat * 2); turn.hips = [0, b * 0.26, b * 0.12]; turn.spine = [0, -b * 0.18, -b * 0.1]; turn.chest = [0, -b * 0.16, -b * 0.07]; head(0, 0, b * 0.16); p.rise = -0.07 + Math.abs(b) * 0.05;
      both((side, s) => { arm(side, 0.35 + b * s * 0.75, 0.55, 1.05); foot(side, [s * 0.23 + b * 0.02, ANKLE + Math.max(0, b * s) * 0.17, Math.max(0, b * s) * 0.1], { pitch: Math.max(0, b * s) * 0.5 }); p.curl[side] = side ? [...POINT] : [0.05, 0.05, 0.8, 0.9, 0.5]; turn['hand' + name(side)] = [0, 0, k * 0.25 * s]; }); break;
    }
    case 'sit': sit(); turn.legL[0] -= Math.sin(t * 2.4) * 0.1; turn.legR[0] += Math.sin(t * 2.4) * 0.1; both((side, s) => { hand(side, [s * 0.36, 0.33, -0.2], [s, 0, -0.8], { aim: [s * 0.3, -0.35, -0.85], palm: [0, -1, 0.2] }); p.curl[side] = [...FLAT]; }); turn.spine = [-0.1, 0, 0]; head(0, 0, Math.sin(t * 1.5) * 0.08); break;
    case 'perch': perch(0.34); p.rise = 0; both((side, s) => { hand(side, [s * 0.38, 0.24, 0.05], [s, 0, -0.7], { aim: [s * 0.15, -0.35, 0.9], palm: [0, -1, 0] }); p.curl[side] = [0.5, 0.5, 0.5, 0.5, 0.2]; }); turn.spine = [0.05, 0, Math.sin(t * 1.3) * 0.05]; head(0.05, 0, Math.sin(t * 1.3) * 0.07); break;
    case 'work': sit(); p.props.push({ name: 'laptop', at: [0, 0.36, 0.62], turn: [0, Math.PI, 0] }); both((side, s) => { const k = typing(side, 7.5); hand(side, [s * 0.14 + k.x, 0.5 + k.y, 0.44 + k.z], [s, -0.35, -0.5], { aim: [-s * 0.12, -0.24, 1], palm: [0, -1, -0.15] }); }); turn.spine = [0.12, 0, 0]; head(0.24, Math.sin(t * 0.7) * 0.06, Math.sin(t * 1.2) * 0.04); break;
    case 'read': { sit(); const flip = Math.max(0, Math.sin(t * 0.8) - 0.92) * 12; p.props.push({ name: 'book', at: [0, 0.92, 0.6], turn: [0.55, Math.PI, 0] }); both((side, s) => { grab(side, [s * (0.26 - (side ? flip * 0.3 : 0)), 0.88, 0.6 + (side ? flip * 0.12 : 0)], [-s * 0.5, 0.55, 0.6], [-s * 0.4, 0.2, 0.9], [s, -0.7, -0.3], [0.4, 0.42, 0.45, 0.5, 0.05]); }); head(0.26, Math.sin(t * 0.8) * 0.1, 0); break; }
    case 'sleep': sit(); turn.spine = [0.14 + breathe * 0.02, 0, 0]; turn.chest = [0.1 + breathe * 0.025, 0, 0]; head(0.42 + Math.sin(t * 1.1) * 0.05, 0, 0.2); both((side, s) => { hand(side, [s * 0.12, 0.42, 0.42], [s, -0.2, -0.3], { aim: [-s * 0.8, -0.2, 0.5], palm: [0, -1, 0] }); p.curl[side] = [0.35, 0.4, 0.45, 0.5, 0.3]; }); break;
    case 'stretch': { const s1 = ease((Math.sin(t * 1.6) + 1) * 0.7); stand(); both(side => { arm(side, 1.45 * s1, 0.1, 0.1); p.curl[side] = FLAT.map(v => mix(0.8, v, s1)); }); turn.spine = [-0.16 * s1, 0, Math.sin(t * 1.6) * 0.08]; head(-0.2 * s1, 0, 0); p.rise = 0.02 * s1; break; }
    case 'think': stand(); hand(0, [0.1, 1.86, 0.42], [0.9, -0.8, 0], { aim: [-0.35, 0.75, 0.1], palm: [0, 0.2, -1] }); p.curl[0] = [0.1 + Math.max(0, Math.sin(t * 5)) * 0.25, 0.85, 0.9, 0.95, 0.35]; hand(1, [0.16, 1.55, 0.36], [-1, -0.5, 0.2], { aim: [1, 0.1, 0], palm: [0, 0, -1] }); head(-0.08, 0.16, 0.16); turn.hips = [0, 0, 0.05]; break;
    case 'shy': { const w = Math.sin(t * 4); stand(0.16); both((side, s) => { hand(side, [s * 0.09, 1.52 + w * 0.01, 0.42], [s, -0.6, -0.1], { aim: [-s * 0.55, 0.35, 0.5], palm: [-s * 0.6, -0.3, -0.6] }); p.curl[side] = [0.05 + Math.max(0, w * s) * 0.4, 0.9, 0.95, 1, 0.4]; }); turn.hips = [0, w * 0.13, 0]; head(0.16, 0.2, 0.14); break; }
    case 'giggle': { const j = Math.sin(t * 18); stand(); hand(0, [0.09, 1.95, 0.45], [0.9, -0.8, 0.1], { aim: [-0.75, 0.5, 0.1], palm: [-0.2, 0.1, -1] }); p.curl[0] = [0.3, 0.35, 0.4, 0.45, 0.2]; hand(1, [-0.05, 1.42, 0.34], [-1, -0.3, 0.1], { aim: [0.9, -0.1, 0.1], palm: [0, 0, -1] }); p.rise = Math.abs(j) * 0.012; turn.spine = [0.12, 0, j * 0.02]; head(0, 0, 0.12); break; }
    case 'pout': stand(); hand(0, [-0.08, 1.56, 0.36], [1, -0.4, 0.2], { aim: [-1, 0.12, -0.1], palm: [0, 0.2, -1] }); hand(1, [0.1, 1.62, 0.42], [-1, -0.4, 0.2], { aim: [1, 0.1, -0.1], palm: [0, 0.2, -1] }); turn.footR = [-Math.max(0, Math.sin(t * 7)) * 0.25, 0, 0]; head(-0.05, -0.55, -0.08); break;
    case 'stomp': { const s1 = Math.max(0, Math.sin(t * 9)); p.rise = -0.05; foot(1, [-0.22, ANKLE, -0.02]); foot(0, [0.22, ANKLE + s1 * 0.4, 0.12 * s1], { pitch: s1 * 0.4 }); both((side, s) => { arm(side, -0.4, -0.35, 0.5); p.curl[side] = [...FIST]; turn['hand' + name(side)] = [0, 0, s * 0.1]; }); turn.spine = [0.16, 0, Math.sin(t * 26) * 0.015]; head(0.05, 0, Math.sin(t * 26) * 0.03); break; }
    case 'sulk': sit(); both((side, s) => { foot(side, [s * 0.15, ANKLE, 0.42], { pole: [s * 0.1, 1, 0.4] }); hand(side, [s * -0.02, 0.62, 0.52], [s, -0.2, -0.1], { aim: [-s, 0.1, 0.1], palm: [0, 0, -1] }); }); turn.spine = [0.22, 0, 0]; head(0.3, 0, 0); break;
    case 'flinch': both((side, s) => { hand(side, [s * 0.26, 2.0, 0.42], [s, -0.5, -0.4], { aim: [s * 0.1, 1, 0], palm: [0, 0, 1] }); p.curl[side] = [...FLAT]; }); turn.spine = [-0.2, 0, 0]; foot(1, [-0.22, ANKLE, -0.1]); foot(0, [0.2, ANKLE + 0.3, 0.2], { pitch: -0.2 }); break;
    case 'held': both((side, s) => { arm(side, 0.75 + Math.sin(t * 9 + side) * 0.25, 0.1, 0.4); leg(side, Math.sin(t * 8 + side * 3) * 0.55, 0.6 + Math.cos(t * 8 + side * 3) * 0.25); p.curl[side] = [0.3, 0.3, 0.35, 0.4, 0.1].map((v, k) => v + Math.sin(t * 9 + k + s) * 0.15); }); break;
    case 'fall': both((side, s) => { const w = t * 15 + side * 2; arm(side, 1.0 + Math.sin(w) * 0.35, Math.cos(w) * 0.4, 0.3); leg(side, 0.35 + Math.sin(t * 9 + side * 3) * 0.45, 0.8, 0.2); p.curl[side] = [...FLAT]; head(0, s * 0.01, 0); }); break;
    case 'dizzy': sit(); turn.spine = [0.05, 0, Math.sin(t * 4) * 0.14]; turn.head = [Math.cos(t * 4) * 0.14, 0, Math.sin(t * 4) * 0.2]; both((side, s) => { hand(side, [s * 0.4, 0.24, -0.1], [s, 0.1, -0.6], { aim: [s * 0.3, -0.35, 0.8], palm: [0, -1, 0] }); }); break;
    case 'phone': { const swipe = Math.max(0, Math.sin(t * 2.6)); stand(); grab(1, [-0.12, 1.62, 0.46], [0.42, 0.8, 0.2], [0.2, 0.2, -1], [-1, -0.8, 0.1], [0.62, 0.64, 0.66, 0.7, 0.3]); p.props.push({ name: 'phone', hand: 1, at: [0.03, 0.05, 0.03], turn: [0.5, Math.PI, 0] }); hand(0, [0.13, 1.56 + swipe * 0.03, 0.36], [1, -0.7, 0], { aim: [-0.75, 0.55, 0.4], palm: [0, -0.4, 0.9] }); p.curl[0] = [0.08 + swipe * 0.12, 0.85, 0.95, 1, 0.5]; head(0.24, -0.06, 0.05); break; }
    case 'drink': { const sip = ease(Math.sin(t * 1.15) * 1.6 + 0.4), y = mix(1.5, 1.93, sip); stand(); grab(0, [mix(0.24, 0.05, sip), y, mix(0.5, 0.56, sip)], [-0.8, 0.12, 0.55], [-0.5, 0, -0.85], [1, -0.8, 0], [0.6, 0.62, 0.64, 0.68, 0.45]); p.props.push({ name: 'juice', hand: 0, at: [-0.03, 0.03, 0.02], turn: [-sip * 0.12, 0, 0] }); hand(1, [-0.3, 1.33, 0.12], [-1, 0, -0.3], { aim: [0.7, -0.4, 0.4], palm: [0.5, 0, -0.8] }); head(-sip * 0.05 + 0.04, 0, -0.04); break; }
    case 'ball': { // keep-ups: the ball flies freely, the foot under it rises to meet it
      const beat = t * 1.35, u = part(beat), kick = Math.floor(beat) % 2, near = Math.max(1 - u * 5, u * 5 - 4), high = 4 * u * (1 - u), next = u > 0.5 ? 1 - kick : kick, x = mix(out(kick), out(1 - kick), ease(u)) * 0.16;
      p.props.push({ name: 'ball', at: [x, 0.72 + high * 1.15, 0.58], turn: [-t * 5, 0, t * 2] }); p.rise = -0.06; both((side, s) => { const up = side === next ? ease(near) : 0; foot(side, [s * mix(0.21, 0.16, up), ANKLE + up * 0.3, mix(-0.02, 0.34, up)], { pitch: -up * 0.25 }); arm(side, 0.25 + up * 0.1, side === next ? -0.3 : 0.25, 0.5); }); turn.hips = [0, 0, (next ? 1 : -1) * near * 0.06]; head(0.26 - high * 0.45, 0, 0); break;
    }
    case 'bike': {
      const spin = walked / 0.345 * 0.62; p.rise = -0.17; p.push = -0.02; turn.spine = [0.3, 0, 0]; turn.chest = [0.12, 0, 0]; head(-0.34, 0, 0); p.props.push({ name: 'bike', at: [0, 0, 0.2] }, { name: 'crank', at: [0, 0.35, 0.16], turn: [spin, 0, 0] }, { name: 'wheel', at: [0, 0.345, 0.82], turn: [walked / 0.345, 0, 0] }, { name: 'wheel', at: [0, 0.345, -0.38], turn: [walked / 0.345, 0, 0] });
      both((side, s) => { const a = spin + (side ? Math.PI : 0), y = 0.35 + Math.cos(a) * 0.135, z = 0.16 + Math.sin(a) * 0.135; foot(side, [s * 0.15, y + ANKLE - 0.02, z - 0.1], { pitch: 0.12 + Math.sin(a) * 0.2 }); grab(side, [s * 0.27, 1.13, 0.5], [-s * 0.1, -0.35, 0.9], [0, -1, -0.2], [s, -0.5, -0.4]); }); break;
    }
    case 'drive': {
      const steer = Math.sin(t * 0.9) * 0.35 + look.x * 0.2, bump = Math.sin(walked * 9) * 0.008; p.rise = -0.62 + bump; turn.spine = [-0.06, 0, 0]; both((side, s) => foot(side, [s * 0.16, 0.5, 0.6], { pole: [s, -0.3, 0], pitch: -0.7 })); p.props.push({ name: 'car', at: [0, bump, 0.2] }, { name: 'steer', at: [0, 1.02, 0.42], turn: [Math.PI / 2 - 1.05, 0, 0] });
      for (const [x, z] of [[0.55, 0.92], [-0.55, 0.92], [0.55, -0.48], [-0.55, -0.48]]) p.props.push({ name: 'tyre', at: [x, 0.25, z], turn: [walked / 0.25, 0, 0] });
      both((side, s) => { const a = steer + (side ? Math.PI - 0.35 : 0.35); grab(side, [Math.cos(a) * 0.15, 1.02 + Math.sin(a) * 0.12, 0.42 + Math.sin(a) * 0.08], [-s * 0.25, 0.35, 0.8], [0, -0.7, 0.6], [s, -0.6, -0.2]); }); head(0, steer * 0.25, 0); break;
    }
    case 'fly': { const flick = 0.75 + 0.25 * Math.sin(t * 47) + speed * 0.12; p.rise = Math.sin(t * 2.1) * 0.05; turn.spine = [0.12 + Math.min(0.5, speed * 0.12), 0, 0]; head(-0.1 - Math.min(0.4, speed * 0.1), 0, 0); both((side, s) => { arm(side, 0.35 + Math.sin(t * 3 + side) * 0.12, -0.25, 0.35); leg(side, -0.12 + Math.sin(t * 2.6 + side * 2) * 0.2, 0.55 + Math.sin(t * 2.6 + side * 2 + 1) * 0.15, 0.06); turn['foot' + name(side)] = [0.45, 0, 0]; p.props.push({ name: 'flame', bone: 'chest', at: [s * 0.155, 1.37, -0.37], size: flick }); }); p.props.push({ name: 'jetpack', bone: 'chest' }); break; }
    case 'broom': { const bob = Math.sin(t * 2.3) * 0.05; p.rise = bob; turn.spine = [0.34, 0, 0]; head(-0.36, 0, 0); p.props.push({ name: 'broom', at: [0, 1.06 + bob, 0.12], turn: [-0.08, 0, 0] }); both((side, s) => { leg(side, 0.62, 1.35, 0.14); turn['foot' + name(side)] = [0.5, 0, 0]; grab(side, [s * 0.02, 1.15 + bob, 0.72 - side * 0.17], [-s * 0.75, -0.55, 0.35], [-s * 0.3, -0.9, 0], [s, -0.4, 0], [0.9, 0.9, 0.95, 1, 0.8]); }); break; }
    case 'float': grab(1, [-0.16, 2.35, 0.25], [0.15, 1, 0.1], [1, 0, 0], [-1, -0.2, 0.2]); p.props.push({ name: 'umbrella', hand: 1, at: [0.12, 0.5, 0], turn: [Math.sin(t * 1.8) * 0.06, 0, Math.sin(t * 1.5) * 0.08] }); arm(0, 0.35 + Math.sin(t * 2) * 0.1, 0, 0.4); both(side => { leg(side, 0.15 + Math.sin(t * 2.2 + side * 2.5) * 0.2, 0.5, 0.04); turn['foot' + name(side)] = [0.4, 0, 0]; }); turn.spine = [0, 0, Math.sin(t * 1.5) * 0.06]; break;
    case 'cast': { const swell = Math.sin(t * 2.4); stand(0.26); grab(1, [-0.5, 1.5, 0.3], [0.4, 0.1, 0.9], [0.9, 0, -0.3], [-1, -0.6, -0.2]); p.props.push({ name: 'staff', hand: 1, at: [0, 0.1, 0], turn: [0.06, 0, 0.1 + swell * 0.03] }, { name: 'orb', at: [0.36, 1.92 + swell * 0.05, 0.55], turn: [t * 1.4, t * 2.1, 0], size: 1 + swell * 0.12 }); hand(0, [0.36, 1.6 + swell * 0.03, 0.42], [1, -0.8, 0], { aim: [0, 0.25, 0.8], palm: [0, 1, 0] }); p.curl[0] = [0.2, 0.22, 0.24, 0.28, 0.1].map((v, k) => v + Math.sin(t * 5 + k) * 0.08); head(0, 0.18, 0.06); break; }
    case 'slash': { // guard, wind up, cut down across the body, recover
      const u = part(t * 0.72), wind = ease(u / 0.35), cut = ease((u - 0.38) / 0.13), back = ease((u - 0.68) / 0.32), a = wind * (1 - cut), b = cut * (1 - back), x = -0.2 - a * 0.28 + b * 0.55, y = 1.5 + a * 0.68 - b * 0.35, z = 0.5 - a * 0.38 + b * 0.05;
      p.rise = -0.1 - b * 0.1; foot(0, [0.25, ANKLE, 0.12 + b * 0.18]); foot(1, [-0.27, ANKLE, -0.2], { yaw: -0.6 }); turn.chest = [b * 0.2, -a * 0.45 + b * 0.5, 0]; turn.hips = [0, -a * 0.15 + b * 0.25, 0]; grab(1, [x, y, z], [0.2 + a * 0.2, 0.2 + a * 0.5, 0.9], [0.7, 0, 0.4], [-1, -0.4, -0.3]);
      p.props.push({ name: 'sword', hand: 1, turn: [0.5 - a * 1.7 + b * 1.35, 0, 0.35 + a * 0.35 - b * 1.6] }); hand(0, [mix(0.42, 0.55, b), 1.5, mix(0.25, -0.05, b)], [1, -0.3, -0.3], { aim: [0.5, 0.2, 0.7], palm: [0, -1, 0] }); head(0.02, 0.1 + a * 0.15, 0); break;
    }
    case 'kata': { // two punches from the hip, then a high front kick
      const u = part(t * 0.5) * 4, stage = Math.floor(u), v = u - stage, hit = ease(v / 0.22) * (1 - ease((v - 0.55) / 0.35)); p.rise = -0.15; turn.chest = [0, 0, 0]; both((side, s) => { const go = stage === side ? hit : 0; grab(side, [s * mix(0.27, 0.07, go), mix(1.42, 1.78, go), mix(0.12, 0.72, go)], [0, 0.05, 1], go > 0.5 ? [0, -1, 0] : [0, 1, 0], [s, -0.3, -0.7]); foot(side, [s * 0.26, ANKLE, side ? -0.18 : 0.16], { yaw: s * 0.35 }); });
      if (stage < 2) turn.chest = [0, (stage ? 1 : -1) * hit * 0.4, 0]; else if (stage === 2) { foot(1, [mix(-0.26, -0.08, hit), ANKLE + hit * 1.05, mix(-0.18, 0.72, hit)], { pitch: -hit * 1.1 }); turn.spine = [-hit * 0.25, 0, 0]; p.rise = -0.15 + hit * 0.08; } break;
    }
    case 'check': { const w = Math.sin(t * 9) * 0.02; stand(); grab(0, [0.16, 1.5, 0.5], [-0.7, 0.35, 0.4], [-0.2, 0.7, -0.6], [1, -0.8, 0], [0.7, 0.7, 0.72, 0.75, 0.2]); p.props.push({ name: 'clipboard', at: [0.02, 1.58, 0.56], turn: [0.75, Math.PI, 0.06] }); hand(1, [-0.13 + w, 1.68 + w * 0.4, 0.36], [-1, -0.6, 0], { aim: [0.5, -0.2, 0.75], palm: [0.3, -0.8, 0] }); p.curl[1] = [0.55, 0.62, 0.75, 0.85, 0.55]; head(0.26, -0.03, 0.04); break; }
    case 'poke': { const jab = Math.max(0, Math.sin(t * 6)); stand(); hand(0, [0.14, 1.78, 0.38 + jab * 0.1], [1, -0.7, -0.2], { aim: [-0.05, 0.12, 1], palm: [-0.3, -1, 0] }); p.curl[0] = [...POINT]; hand(1, [-0.3, 1.33, 0.1], [-1, 0, -0.3], { aim: [0.7, -0.4, 0.4], palm: [0.5, 0, -0.8] }); turn.spine = [0.1 + jab * 0.05, 0, 0]; head(0.02, 0, 0.1); break; }
    case 'shift': { const swell = Math.sin(clamp(speed) * Math.PI); p.rise = swell * 0.32; both((side, s) => { arm(side, 0.45 + swell * 0.6, 0.1, 0.2); foot(side, [s * mix(0.2, 0.1, swell), ANKLE + swell * 0.3, -0.02 - side * swell * 0.12], { pitch: swell * 0.75 }); p.curl[side] = [...FLAT]; }); turn.spine = [-0.12 * swell, 0, 0]; head(-0.15 * swell, 0, 0); break; }
    default: { const s1 = Math.sin(t * 1.1); turn.hips = [0, 0, s1 * 0.03]; turn.spine = [breathe * 0.012, 0, -s1 * 0.045]; both((side, s) => foot(side, [s * 0.22, ANKLE, -0.02], { yaw: s * 0.1 })); }
  }
  return p;
}
