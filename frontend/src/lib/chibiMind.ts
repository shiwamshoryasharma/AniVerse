/* The chibi's mind, kept apart from the drawing so it can be tested. It runs on this PC only: a few feelings that
   rise and fade, a scored choice of what to do next, and a memory of which activities you react well to. */

export type Act = 'idle' | 'walk' | 'run' | 'wave' | 'cheer' | 'dance' | 'sit' | 'work' | 'read' | 'sleep' | 'stretch' | 'think' | 'shy' | 'giggle' | 'pout' | 'stomp' | 'sulk' | 'flinch' | 'held' | 'fall' | 'dizzy';
export interface Look { x: number; y: number; open: number; smile: number; anger: number; sad: number; blush: number; wide: number; mouth: number; gape: number; wink: number; eyes: 'normal' | 'star' | 'spiral' }
export type Touch = 'boop' | 'tickle' | 'feet' | 'pat' | 'grab' | 'drop' | 'crash' | 'call';
export type Mood = 'happy' | 'calm' | 'annoyed' | 'angry' | 'sad' | 'sleepy' | 'dizzy';
export interface Plan { act: Act; seconds: number; say?: string; mark?: string; go?: 'near' | 'away' | 'wander' | 'home' }
export interface Scene { hour: number; idle: number; path: string; pointer: boolean }
type Habit = 'wander' | 'chase' | 'wave' | 'dance' | 'sit' | 'work' | 'read' | 'sleep' | 'stretch' | 'think' | 'cheer';
type Reply = [act: Act, say: string, mark?: string];

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
/** What she may do by herself, for how long, and what she might say while doing it. */
const HABITS: Record<Habit, { act: Act; seconds: [number, number]; says: string[]; mark?: string; go?: Plan['go'] }> = {
  wander: { act: 'walk', seconds: [3, 7], says: ['', '', 'Just looking around~'], go: 'wander' },
  chase: { act: 'run', seconds: [2, 4], says: ['Wait for me!', 'I’ll catch that cursor!', ''], go: 'near' },
  wave: { act: 'wave', seconds: [2, 3], says: ['Hi hi!', 'Over here!', 'Hey, you!'], mark: '♪' },
  dance: { act: 'dance', seconds: [5, 9], says: ['♪ La la la~', 'This opening is a banger!', ''], mark: '♫' },
  sit: { act: 'sit', seconds: [6, 12], says: ['', 'Phew.', ''] },
  work: { act: 'work', seconds: [9, 16], says: ['Tidying the episode list…', 'Debugging my own hair physics…', 'Almost done!', ''], mark: '…' },
  read: { act: 'read', seconds: [8, 15], says: ['The manga was better. Maybe.', 'No spoilers, please!', ''] },
  sleep: { act: 'sleep', seconds: [14, 30], says: ['Zzz…', '', 'Five more episodes…'], mark: 'z' },
  stretch: { act: 'stretch', seconds: [3, 5], says: ['Mmm— stretch!', ''] },
  think: { act: 'think', seconds: [3, 6], says: ['What should we watch next?', 'Hmm…', 'Try #isekai in the search box!'], mark: '?' },
  cheer: { act: 'cheer', seconds: [2, 3], says: ['Let’s go!', 'You can do it!'], mark: '✦' },
};
const REPLIES: Record<string, Reply[]> = {
  boop: [['giggle', 'Hehe, that’s my nose!'], ['flinch', 'Eep!', '!'], ['wave', 'Hello to you too!', '♪'], ['think', 'Yes? What is it?', '?'], ['shy', 'Y-you surprised me…', '♡'], ['cheer', 'Yay, attention!', '✦']],
  tickle: [['giggle', 'Ahaha, stop it!'], ['flinch', 'That tickles!', '!'], ['shy', 'H-hey!', '♡'], ['dance', 'Okay, okay, I’ll dance!', '♫']],
  feet: [['stomp', 'Mind the trainers!', '!'], ['flinch', 'Whoa, careful!', '!'], ['cheer', 'Nice shoes, right?', '✦']],
  pat: [['shy', 'Ehehe… more, please.', '♡'], ['giggle', 'Head pats are the best!', '♡'], ['cheer', 'Fully charged!', '✦'], ['sit', 'So cosy…', '♪']],
  annoyed: [['pout', 'Hmph.'], ['pout', 'That’s enough poking.'], ['flinch', 'Hey! Quit it!', '!'], ['stomp', 'I’m warning you…', '!']],
  angry: [['stomp', 'STOP. POKING. ME!', '#'], ['stomp', 'Grrr!', '#'], ['pout', 'I’m not talking to you.', '#'], ['sulk', 'Leave me alone…', '#']],
  calming: [['pout', '…Fine. Keep going.'], ['sulk', 'I’m still a bit mad.'], ['shy', '…Okay, maybe I forgive you.', '♡']],
  woken: [['stretch', 'Huh? I’m awake!', '!'], ['pout', 'I was dreaming about season two…'], ['flinch', 'Wha—!', '!']],
  grab: [['held', 'Whoa, I can fly!'], ['held', 'Put me dooown!', '!'], ['held', 'Wheee!', '♪']],
  drop: [['cheer', 'Perfect landing!', '✦'], ['idle', 'Thanks for the lift.'], ['giggle', 'Again, again!', '♪']],
  crash: [['dizzy', 'Everything is spinning…', '✦'], ['dizzy', 'Ow ow ow…', '✦'], ['dizzy', 'So many stars…', '✦']],
  call: [['wave', 'You called?', '♪'], ['cheer', 'Reporting for duty!', '✦'], ['think', 'Need a recommendation?', '?']],
};
const ROOMS: [RegExp, string[]][] = [
  [/^\/browse/, ['So many filters, so little time!', 'Try score:>80 up there.']], [/^\/library/, ['That backlog, though…', 'Pick one. I dare you.']],
  [/^\/schedule/, ['New episodes soon!', 'Is it airing yet?']], [/^\/settings/, ['Ooh, buttons!', 'Try the Neo-Tokyo theme!']], [/^\/anime\//, ['This one looks good!', 'Shall we watch it?']],
];

export function createMind(saved: string | null, random: () => number = Math.random) {
  let kept: { bond?: number; taste?: Record<string, number> } = {};
  try { kept = JSON.parse(saved ?? '{}') ?? {}; } catch { /* A damaged note starts a fresh friendship. */ }
  const number = (value: unknown, fallback: number, low: number, high: number) => typeof value === 'number' && Number.isFinite(value) ? clamp(value, low, high) : fallback;
  const feel = { joy: 0.6, anger: 0, energy: 0.85, bond: number(kept.bond, 0.3, 0, 1) };
  const names = Object.keys(HABITS) as Habit[], recent: string[] = [];
  const taste = Object.fromEntries(names.map(name => [name, number(kept.taste?.[name], 1, 0.4, 2)])) as Record<Habit, number>;
  let doing: Habit | null = null, asleep = false, daze = 0, room = '';

  /** Picks something she has not said or done lately. */
  function fresh<T>(options: T[], key: (item: T) => string): T {
    const open = options.filter(item => !recent.includes(key(item))), from = open.length ? open : options, pick = from[Math.floor(random() * from.length) % from.length];
    recent.push(key(pick)); if (recent.length > 9) recent.shift(); return pick;
  }
  const reply = (kind: string, seconds = 2.6): Plan => { const [act, say, mark] = fresh(REPLIES[kind], item => item[1]); return { act, say, mark, seconds }; };
  const mood = (): Mood => daze > 0 ? 'dizzy' : feel.anger > 0.66 ? 'angry' : feel.anger > 0.36 ? 'annoyed' : asleep || feel.energy < 0.2 ? 'sleepy' : feel.joy < 0.28 ? 'sad' : feel.joy > 0.62 ? 'happy' : 'calm';

  return {
    feel, mood,
    /** Feelings drift back to normal; resting restores energy. */
    tick(seconds: number) {
      feel.anger = clamp(feel.anger - seconds * 0.012); feel.joy += (0.5 + feel.bond * 0.15 - feel.joy) * Math.min(1, seconds * 0.008);
      feel.energy = clamp(feel.energy + seconds * (asleep ? 0.02 : doing === 'sit' || doing === 'read' ? 0.003 : -0.0022)); daze = Math.max(0, daze - seconds);
    },
    /** Reacts to being touched, and learns from it. */
    touch(kind: Touch): Plan {
      const waking = asleep, liked = kind === 'pat' || kind === 'call'; asleep = false;
      if (doing) taste[doing] = clamp(taste[doing] + (liked ? 0.12 : kind === 'crash' ? -0.12 : 0.02), 0.4, 2);
      doing = null;
      if (kind === 'grab') return { ...reply('grab'), seconds: 1e6 };
      if (kind === 'crash') { daze = 3.4; feel.anger = clamp(feel.anger + 0.16); feel.joy = clamp(feel.joy - 0.15); feel.bond = clamp(feel.bond - 0.01); return reply('crash', 3.4); }
      if (kind === 'drop') { feel.joy = clamp(feel.joy + 0.05); return feel.anger > 0.66 ? reply('angry') : reply('drop'); }
      if (liked) {
        const cross = feel.anger > 0.36; feel.anger = clamp(feel.anger - 0.22); feel.joy = clamp(feel.joy + 0.16); feel.bond = clamp(feel.bond + 0.015);
        return cross ? reply('calming') : reply(kind);
      }
      feel.anger = clamp(feel.anger + (kind === 'feet' ? 0.15 : 0.12)); feel.joy = clamp(feel.joy + (feel.anger < 0.36 ? 0.05 : -0.1));
      return feel.anger > 0.66 ? reply('angry', 3.4) : feel.anger > 0.36 ? reply('annoyed') : waking ? reply('woken') : reply(kind);
    },
    /** Chooses what to do next by scoring every habit against her feelings, the time and what you are doing. */
    next(scene: Scene): Plan {
      asleep = false; doing = null; const night = scene.hour >= 23 || scene.hour < 6, now = mood();
      if (now === 'angry') return { act: fresh<Act>(['stomp', 'pout', 'sulk'], String), seconds: 4, mark: '#', go: random() < 0.4 ? 'away' : undefined };
      if (now === 'annoyed' && random() < 0.6) return { act: 'pout', seconds: 4 };
      if (now === 'sad' && random() < 0.6) return { act: 'sulk', seconds: 6, say: fresh(['…', 'Nobody pats me…', 'Lonely…'], String) };
      const tired = 1 - feel.energy, quiet = clamp(scene.idle / 90);
      const score: Record<Habit, number> = {
        wander: 0.7 + feel.energy * 0.4, chase: scene.pointer && scene.idle < 4 ? feel.joy * feel.energy * 0.9 : 0, wave: 0.25 + feel.bond * 0.4 - quiet * 0.2, dance: feel.joy * feel.energy * 0.9, sit: 0.4 + tired * 0.5,
        work: 0.65, read: 0.5 + quiet * 0.3, sleep: tired * 1.5 + quiet * 0.8 + (night ? 0.7 : 0) - 0.5, stretch: 0.2 + quiet * 0.2, think: 0.4, cheer: feel.joy * 0.35,
      };
      const ranked = names.map(name => ({ name, value: Math.max(0, score[name]) * taste[name] * (recent.includes('do ' + name) ? 0.35 : 1) * (0.55 + random() * 0.9) })).sort((x, y) => y.value - x.value);
      doing = ranked[0].name; recent.push('do ' + doing); if (recent.length > 9) recent.shift(); asleep = doing === 'sleep';
      const habit = HABITS[doing], [low, high] = habit.seconds, tip = ROOMS.find(([path]) => path.test(scene.path));
      let say = random() < 0.55 ? fresh(habit.says, String) : '';
      if (tip && room !== scene.path && !asleep) { room = scene.path; say = fresh(tip[1], String); }
      return { act: habit.act, seconds: low + random() * (high - low), say, mark: habit.mark, go: habit.go };
    },
    /** The face for the current feelings and activity. */
    look(act: Act, talking: boolean): Omit<Look, 'x' | 'y'> {
      const now = mood(), face = { open: 1, smile: 0, anger: 0, sad: 0, blush: feel.bond * 0.15, wide: 0, mouth: 0.6, gape: talking ? 0.45 : 0, wink: 0, eyes: 'normal' as Look['eyes'] };
      if (now === 'happy') Object.assign(face, { mouth: 1, blush: 0.25 + feel.bond * 0.2 });
      if (now === 'sad') Object.assign(face, { sad: 0.8, mouth: -0.5 });
      if (now === 'sleepy') Object.assign(face, { open: 0.55, mouth: 0.1 });
      if (now === 'annoyed') Object.assign(face, { anger: 0.55, mouth: -0.45, open: 0.8 });
      if (now === 'angry') Object.assign(face, { anger: 1, mouth: -0.5, blush: 0.6, open: 0.9 });
      const own: Partial<Record<Act, Partial<typeof face>>> = {
        wave: { mouth: 1, gape: 0.85, wink: 1 }, cheer: { mouth: 1, gape: 1, eyes: 'star' }, dance: { open: 0, smile: 1, mouth: 1, gape: 0.7 }, giggle: { open: 0, smile: 1, mouth: 1, gape: 0.8, blush: 0.6 }, shy: { blush: 0.95, mouth: 0.4, gape: 0, sad: 0.2 },
        sleep: { open: 0, smile: 0, mouth: 0.2, gape: 0.12, anger: 0 }, flinch: { wide: 1, gape: 0.6, mouth: 0 }, held: { wide: 0.7, gape: 0.8, mouth: now === 'happy' ? 1 : 0 }, fall: { wide: 1, gape: 1, mouth: 0 }, dizzy: { eyes: 'spiral', mouth: -0.8, gape: 0 },
        stomp: { anger: 1, gape: 0.7, mouth: 0, blush: 0.6 }, pout: { mouth: -0.4, gape: 0, blush: 0.4 }, sulk: { sad: Math.max(face.sad, 0.5), mouth: -0.5, gape: 0 }, run: { mouth: 1, gape: 0.8 }, stretch: { open: 0, gape: 0.7, mouth: 0.2 }, work: { mouth: 0.3 },
      };
      return { ...face, ...own[act] };
    },
    save: () => JSON.stringify({ bond: feel.bond, taste }),
  };
}
