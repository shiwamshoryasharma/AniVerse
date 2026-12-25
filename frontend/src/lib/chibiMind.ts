/* The chibi's mind, kept apart from the drawing so it can be tested. It runs on this PC only, in three layers:
   quick feelings that a touch can change at once, needs that build up until she does something about them, and a
   slow temper that drifts on simulated time and decides which of her seven forms she wears. */
import type { Way } from './chibiWorld';

export type Act = 'idle' | 'walk' | 'run' | 'wave' | 'cheer' | 'dance' | 'sit' | 'work' | 'read' | 'sleep' | 'stretch' | 'think' | 'shy' | 'giggle' | 'pout' | 'stomp' | 'sulk' | 'flinch' | 'held' | 'fall' | 'dizzy' | 'sneak' | 'push' | 'climb' | 'hang' | 'jump' | 'land' | 'perch' | 'phone' | 'drink' | 'ball' | 'bike' | 'drive' | 'fly' | 'broom' | 'float' | 'cast' | 'slash' | 'kata' | 'check' | 'poke' | 'shift';
export const OUTFITS = ['casual', 'hacker', 'mage', 'sword', 'doctor', 'witch', 'martial'] as const;
export type Outfit = typeof OUTFITS[number];
export interface Look { x: number; y: number; open: number; smile: number; anger: number; sad: number; blush: number; wide: number; mouth: number; gape: number; wink: number; eyes: 'normal' | 'star' | 'spiral' }
export type Touch = 'boop' | 'tickle' | 'feet' | 'pat' | 'grab' | 'drop' | 'crash' | 'call';
export type Mood = 'happy' | 'excited' | 'calm' | 'lonely' | 'annoyed' | 'angry' | 'sad' | 'sleepy' | 'dizzy';
/** Where a plan takes her: a spot, or something on the screen to sit on, look at, knock on, push or swing from. */
export type Go = 'near' | 'away' | 'wander' | 'home' | 'perch' | 'visit' | 'knock' | 'push' | 'hang' | 'out';
export interface Plan { act: Act; seconds: number; say?: string; mark?: string; go?: Go; way?: Way; wear?: Outfit }
export interface Scene { hour: number; idle: number; path: string; pointer: boolean; places?: number; outside?: boolean; roam?: boolean }
type Need = 'rest' | 'thirst' | 'play' | 'wonder' | 'company' | 'craft';
type Reply = [act: Act, say: string, mark?: string];
interface Habit { act: Act; seconds: [number, number]; says: string[]; mark?: string; go?: Go; way?: Way; meets: Need; base: number; only?: Outfit[]; lively?: boolean; place?: boolean; inside?: boolean }

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
/** Simulated seconds per real second, the shortest stay in one temper (simulated hours), and how clearly another must lead. */
const PACE = 30, STAY = 4, LEAD = 0.12;
/** How fast each need grows, per real minute. */
const NEEDS: Record<Need, number> = { rest: 0.05, thirst: 0.05, play: 0.09, wonder: 0.1, company: 0.07, craft: 0.08 };
/** What she may do by herself, for how long, what it is good for, and what she might say while doing it. */
const HABITS = {
  wander: { act: 'idle', seconds: [2, 4], says: ['', '', 'Just looking around~'], go: 'wander', meets: 'wonder', base: 0.35 },
  sneak: { act: 'giggle', seconds: [1.5, 2.5], says: ['Sneaky, sneaky…', 'You saw nothing.'], go: 'near', way: 'sneak', meets: 'play', base: 0.05, lively: true },
  chase: { act: 'cheer', seconds: [1.5, 2.5], says: ['Wait for me!', 'I’ll catch that cursor!', ''], go: 'near', way: 'run', meets: 'play', base: 0.3, lively: true },
  bike: { act: 'stretch', seconds: [2, 3], says: ['Ring ring! Coming through!', 'Wind in my hair~'], go: 'wander', way: 'bike', meets: 'play', base: 0.2, lively: true },
  drive: { act: 'wave', seconds: [1.5, 3], says: ['Vroom vroom!', 'Seat belt on. Safety first!'], go: 'wander', way: 'drive', meets: 'play', base: 0.15, lively: true },
  jetpack: { act: 'perch', seconds: [6, 12], says: ['Three, two, one… lift-off!', 'I believe I can fly!'], go: 'perch', way: 'fly', meets: 'wonder', base: 0.15, lively: true, place: true },
  broom: { act: 'perch', seconds: [6, 12], says: ['Broom, up!', 'Best view in town.'], go: 'perch', way: 'broom', meets: 'wonder', base: 0.5, only: ['witch'], place: true },
  perch: { act: 'perch', seconds: [9, 20], says: ['Nice view from up here.', '', 'This spot is mine now.'], go: 'perch', meets: 'rest', base: 0.3, place: true },
  visit: { act: 'think', seconds: [4, 7], says: [''], go: 'visit', meets: 'wonder', base: 0.4, place: true },
  knock: { act: 'poke', seconds: [2, 3.2], says: ['Knock knock!', 'Hello? Anyone in there?', 'What does this do?'], go: 'knock', meets: 'company', base: 0.2, place: true, inside: true },
  shove: { act: 'push', seconds: [2, 3.5], says: ['Hnnngh… heavy!', 'This would look better over there.'], go: 'push', meets: 'play', base: 0.15, lively: true, place: true, inside: true },
  swing: { act: 'hang', seconds: [3, 5], says: ['Look, no feet!', 'Hang in there!'], go: 'hang', meets: 'play', base: 0.15, lively: true, place: true },
  wave: { act: 'wave', seconds: [2, 3], says: ['Hi hi!', 'Over here!', 'Hey, you!'], mark: '♪', meets: 'company', base: 0.2 },
  dance: { act: 'dance', seconds: [6, 11], says: ['♪ La la la~', 'This opening is a banger!', ''], mark: '♫', meets: 'play', base: 0.3, lively: true },
  ball: { act: 'ball', seconds: [6, 11], says: ['Keep it up, keep it up!', 'Eleven… twelve… thirteen!'], meets: 'play', base: 0.25, lively: true },
  sit: { act: 'sit', seconds: [6, 12], says: ['', 'Phew.', ''], meets: 'rest', base: 0.2 },
  drink: { act: 'drink', seconds: [6, 9], says: ['Ahh, mango!', 'Hydration is important, you know.', 'Slurp~'], meets: 'thirst', base: 0 },
  phone: { act: 'phone', seconds: [7, 13], says: ['Checking the release calendar…', 'Ooh, a new trailer!', 'Ninety-nine notifications?!'], meets: 'company', base: 0.15 },
  work: { act: 'work', seconds: [10, 18], says: ['Tidying the episode list…', 'Debugging my own hair physics…', 'Almost done!', ''], mark: '…', meets: 'craft', base: 0.25 },
  read: { act: 'read', seconds: [9, 16], says: ['The manga was better. Maybe.', 'No spoilers, please!', ''], meets: 'craft', base: 0.2 },
  magic: { act: 'cast', seconds: [6, 10], says: ['Stars, gather here!', 'A little light for you.'], mark: '✦', meets: 'craft', base: 0.6, only: ['mage', 'witch'] },
  fence: { act: 'slash', seconds: [6, 10], says: ['A hundred cuts a day.', 'Steady blade, steady heart.'], meets: 'craft', base: 0.6, only: ['sword'], lively: true },
  train: { act: 'kata', seconds: [6, 10], says: ['Hah! Hah! Kick!', 'Breathe in… strike!'], meets: 'craft', base: 0.6, only: ['martial'], lively: true },
  rounds: { act: 'check', seconds: [6, 10], says: ['Heart rate of the app: excellent.', 'Let me see your chart…'], meets: 'craft', base: 0.6, only: ['doctor'] },
  sleep: { act: 'sleep', seconds: [16, 34], says: ['Zzz…', '', 'Five more episodes…'], mark: 'z', meets: 'rest', base: 0 },
  stretch: { act: 'stretch', seconds: [3, 5], says: ['Mmm— stretch!', ''], meets: 'rest', base: 0.15 },
  think: { act: 'think', seconds: [3, 6], says: ['What should we watch next?', 'Hmm…', 'Try #isekai in the search box!'], mark: '?', meets: 'wonder', base: 0.1 },
  explore: { act: 'cheer', seconds: [1, 1.5], says: ['I’m going outside! Back soon!', 'Time to explore your desktop!'], go: 'out', meets: 'wonder', base: 0.05, lively: true },
} satisfies Record<string, Habit>;
type Name = keyof typeof HABITS;
/** Each temper: what she likes doing, when in the day it comes easily, and how she speaks. {t} is the title of what she is looking at. */
const TEMPER: Record<Outfit, { likes: Partial<Record<Name, number>>; hours: [from: number, to: number]; hello: string; about: string[]; voice: Partial<Record<Touch | 'annoyed' | 'angry' | 'muse', Reply[]>> }> = {
  casual: { likes: { dance: 1.4, phone: 1.4, wave: 1.3, ball: 1.3 }, hours: [15, 20], hello: 'Back to my comfy hoodie!', about: ['“{t}”? Good taste!', 'We should watch “{t}” together.', 'Everyone keeps talking about “{t}”.'],
    voice: { boop: [['giggle', 'Boop received!'], ['cheer', 'High five instead?', '✦']], pat: [['shy', 'You always know when I need that.', '♡']], muse: [['idle', 'I like it when you’re here.', '♡'], ['idle', 'Snacks, blanket, episode one. Perfect.'], ['think', 'Do you skip openings? Be honest.', '?']] } },
  hacker: { likes: { work: 2.2, phone: 1.3, sneak: 1.6, drink: 1.3, dance: 0.6 }, hours: [21, 3], hello: 'Hoodie up. Terminal open.', about: ['Scanning “{t}”… it’s clean.', '“{t}” has a great soundtrack for coding.'],
    voice: { boop: [['work', 'Ping received. Latency: cute.'], ['think', 'Unexpected input: nose.', '?']], pat: [['shy', 'Morale patched successfully.', '♡']], annoyed: [['pout', 'Rate limit exceeded.', '!']], angry: [['stomp', 'Access. DENIED.', '#'], ['stomp', 'I’m revoking your boop permissions!', '#']], muse: [['work', 'It works, and I know why. A rare day.'], ['think', 'One more bug, then sleep. Probably.'], ['idle', 'The night is quiet. I like that.']] } },
  mage: { likes: { magic: 1.8, read: 1.8, visit: 1.4, think: 1.3 }, hours: [18, 23], hello: 'By starlight, a new robe!', about: ['The stars whisper of “{t}”.', '“{t}”… I sense a strong story in it.'],
    voice: { boop: [['cast', 'A nose spell? Clever.', '✦'], ['think', 'Curious. Do that again?', '?']], pat: [['shy', 'My mana is full again.', '♡']], annoyed: [['pout', 'Careful. I’m holding a staff.']], angry: [['cast', 'You have angered the arcane!', '#']], muse: [['read', 'Every story is a small spell.'], ['cast', 'I made this light for you.', '✦'], ['think', 'Do you ever wonder who drew the first star?', '?']] } },
  sword: { likes: { fence: 1.8, wander: 1.3, bike: 1.3, perch: 1.2 }, hours: [8, 13], hello: 'My blade is yours today.', about: ['“{t}”. A worthy quest.', 'I would guard “{t}” with my life.'],
    voice: { boop: [['flinch', 'You got past my guard!', '!'], ['cheer', 'Well struck!', '✦']], pat: [['shy', 'A knight does not blush. …Much.', '♡']], annoyed: [['pout', 'I warn you only once.']], angry: [['slash', 'Draw your cursor!', '#'], ['stomp', 'You have no honour!', '#']], muse: [['idle', 'I’ll stand watch. Enjoy your episode.'], ['slash', 'Courage is doing it with shaky hands.'], ['idle', 'You can lean on me, you know.', '♡']] } },
  doctor: { likes: { rounds: 1.8, drink: 1.4, wave: 1.2, knock: 1.3 }, hours: [9, 17], hello: 'The doctor is in.', about: ['I prescribe two episodes of “{t}”.', '“{t}”: good for the heart.'],
    voice: { boop: [['check', 'Reflexes: normal.'], ['giggle', 'That’s my job, silly!']], pat: [['shy', 'Best medicine there is.', '♡']], crash: [['dizzy', 'Physician… heal… thyself…', '✦']], annoyed: [['pout', 'Side effects may include pouting.']], angry: [['stomp', 'Diagnosis: you are ANNOYING!', '#']], muse: [['check', 'Have you had some water today?'], ['idle', 'Rest your eyes for a moment. For me?', '♡'], ['check', 'Long day? You did well.']] } },
  witch: { likes: { magic: 1.4, broom: 1.8, sneak: 1.8, shove: 1.6, sleep: 0.7 }, hours: [22, 4], hello: 'Hee hee. Hat on, trouble on.', about: ['I put a little hex on “{t}”. A nice one.', '“{t}”? Deliciously spooky.'],
    voice: { boop: [['giggle', 'Now your cursor is cursed!'], ['cast', 'Bubble, bubble, boop!', '✦']], pat: [['shy', 'Mind the hat… no, keep going.', '♡']], annoyed: [['pout', 'I know a frog spell. Just saying.']], angry: [['cast', 'RIBBIT is your future!', '#'], ['stomp', 'A thousand tiny curses!', '#']], muse: [['giggle', 'I hid something in your library. Kidding!'], ['cast', 'Eye of newt, and a pinch of plot twist…'], ['idle', 'The moon says stay up. I say one more.']] } },
  martial: { likes: { train: 1.8, stretch: 1.6, swing: 1.6, ball: 1.4, sit: 0.7 }, hours: [5, 10], hello: 'Belt tied. Mind clear.', about: ['“{t}”. The fight scenes teach well.', 'I trained for “{t}” my whole life.'],
    voice: { boop: [['kata', 'Good form! Now watch mine.'], ['flinch', 'Fast hands!', '!']], pat: [['shy', 'Even a master needs a pat.', '♡']], annoyed: [['pout', 'Patience… patience…']], angry: [['kata', 'You asked for a duel!', '#'], ['stomp', 'Hyaaa!', '#']], muse: [['stretch', 'Stretch with me. Shoulders down.'], ['kata', 'Small steps, every day.'], ['sit', 'Breathe in. Breathe out. Better?']] } },
};
const REPLIES: Record<string, Reply[]> = {
  boop: [['giggle', 'Hehe, that’s my nose!'], ['flinch', 'Eep!', '!'], ['wave', 'Hello to you too!', '♪'], ['think', 'Yes? What is it?', '?'], ['shy', 'Y-you surprised me…', '♡'], ['cheer', 'Yay, attention!', '✦']],
  tickle: [['giggle', 'Ahaha, stop it!'], ['flinch', 'That tickles!', '!'], ['shy', 'H-hey!', '♡'], ['dance', 'Okay, okay, I’ll dance!', '♫']],
  feet: [['stomp', 'Mind the shoes!', '!'], ['flinch', 'Whoa, careful!', '!'], ['cheer', 'Nice shoes, right?', '✦']],
  pat: [['shy', 'Ehehe… more, please.', '♡'], ['giggle', 'Head pats are the best!', '♡'], ['cheer', 'Fully charged!', '✦'], ['sit', 'So cosy…', '♪']],
  annoyed: [['pout', 'Hmph.'], ['pout', 'That’s enough poking.'], ['flinch', 'Hey! Quit it!', '!'], ['stomp', 'I’m warning you…', '!']],
  angry: [['stomp', 'STOP. POKING. ME!', '#'], ['stomp', 'Grrr!', '#'], ['pout', 'I’m not talking to you.', '#'], ['sulk', 'Leave me alone…', '#']],
  calming: [['pout', '…Fine. Keep going.'], ['sulk', 'I’m still a bit mad.'], ['shy', '…Okay, maybe I forgive you.', '♡'], ['pout', 'You’re lucky I like you.']],
  woken: [['stretch', 'Huh? I’m awake!', '!'], ['pout', 'I was dreaming about season two…'], ['flinch', 'Wha—!', '!']],
  grab: [['held', 'Whoa, I can fly!'], ['held', 'Put me dooown!', '!'], ['held', 'Wheee!', '♪']],
  drop: [['cheer', 'Perfect landing!', '✦'], ['idle', 'Thanks for the lift.'], ['giggle', 'Again, again!', '♪']],
  crash: [['dizzy', 'Everything is spinning…', '✦'], ['dizzy', 'Ow ow ow…', '✦'], ['dizzy', 'So many stars…', '✦']],
  call: [['wave', 'You called?', '♪'], ['cheer', 'Reporting for duty!', '✦'], ['think', 'Need a recommendation?', '?']],
};
const LONELY = ['Nobody pats me…', 'Did you forget me?', '…I’ll just wait here.'], FOND = ['I’m glad it’s you.', 'You’re my favourite.', 'Don’t tell the others, but you’re the best.'], AGAIN = ['Again? ', 'Hehe, you can’t stop! ', 'Still going? '];
const ROOMS: [RegExp, string[]][] = [
  [/^\/browse/, ['So many filters, so little time!', 'Try score:>80 up there.']], [/^\/library/, ['That backlog, though…', 'Pick one. I dare you.']],
  [/^\/schedule/, ['New episodes soon!', 'Is it airing yet?']], [/^\/settings/, ['Ooh, buttons!', 'Try the Neo-Tokyo theme!']], [/^\/anime\//, ['This one looks good!', 'Shall we watch it?']],
];

export function createMind(saved: string | null, random: () => number = Math.random, today = Date.now()) {
  let kept: { bond?: number; taste?: Record<string, number>; levels?: Record<string, number>; wear?: string; stay?: number; seen?: number } = {};
  try { kept = JSON.parse(saved ?? '{}') ?? {}; } catch { /* A damaged note starts a fresh friendship. */ }
  const number = (value: unknown, fallback: number, low: number, high: number) => typeof value === 'number' && Number.isFinite(value) ? clamp(value, low, high) : fallback;
  const feel = { joy: 0.6, anger: 0, energy: 0.85, bond: number(kept.bond, 0.3, 0, 1) }, away = (today - number(kept.seen, today, 0, today)) / 3600e3;
  const names = Object.keys(HABITS) as Name[], recent: string[] = [], needs = Object.fromEntries(Object.keys(NEEDS).map(name => [name, random() * 0.5])) as Record<Need, number>;
  const taste = Object.fromEntries(names.map(name => [name, number(kept.taste?.[name], 1, 0.4, 2)])) as Record<Name, number>;
  const levels = Object.fromEntries(OUTFITS.map(name => [name, number(kept.levels?.[name], name === 'casual' ? 0.6 : 0.4, 0, 1)])) as Record<Outfit, number>;
  let wear: Outfit = OUTFITS.find(name => name === kept.wear) ?? 'casual', stay = number(kept.stay, 0, 0, 99) + away * 3600 / 60 / 60, hour = new Date(today).getHours(), waited = 0;
  let doing: Name | null = null, asleep = false, daze = 0, room = '', alone = 0, streak = 0, last = '', pats = 0;

  /** Picks something she has not said or done lately. */
  function fresh<T>(options: T[], key: (item: T) => string): T {
    const open = options.filter(item => !recent.includes(key(item))), from = open.length ? open : options, pick = from[Math.floor(random() * from.length) % from.length];
    recent.push(key(pick)); if (recent.length > 14) recent.shift(); return pick;
  }
  const speak = (options: Reply[], seconds: number): Plan => { const [act, say, mark] = fresh(options, item => item[1]); return { act, say, mark, seconds }; };
  /** An answer in the voice of the form she wears; it knows when you keep doing the same thing, and warms with your bond. */
  const reply = (kind: string, seconds = 2.8): Plan => {
    const own = TEMPER[wear].voice[kind as Touch] ?? [], plan = speak([...REPLIES[kind], ...own, ...own], seconds); streak = last === kind ? streak + 1 : 1; last = kind;
    if (kind === 'pat' && pats === 10) plan.say = 'That’s ten pats today. I counted.'; else if (streak > 3 && (kind === 'tickle' || kind === 'pat')) plan.say = fresh(AGAIN, String) + plan.say; else if (kind === 'pat' && feel.bond > 0.6 && random() < 0.25) plan.say = fresh(FOND, String);
    return plan;
  };
  const mood = (): Mood => daze > 0 ? 'dizzy' : feel.anger > 0.66 ? 'angry' : feel.anger > 0.36 ? 'annoyed' : asleep || feel.energy < 0.2 ? 'sleepy' : feel.joy < 0.28 ? 'sad' : alone > 900 && feel.joy < 0.62 ? 'lonely' : feel.joy > 0.86 && feel.energy > 0.4 ? 'excited' : feel.joy > 0.62 ? 'happy' : 'calm';
  const stir = (name: Outfit, amount: number) => { levels[name] = clamp(levels[name] + amount); };
  /** Lets the slow temper drift by some simulated hours: towards what suits the time of day, with a little chance. */
  function drift(hours: number) {
    stay += hours; for (const name of OUTFITS) { const [from, to] = TEMPER[name].hours, fits = from < to ? hour >= from && hour < to : hour >= from || hour < to; levels[name] = clamp(levels[name] + ((fits ? 0.56 : 0.4) - levels[name]) * (1 - Math.exp(-hours / 5)) + (random() - 0.5) * 0.34 * Math.sqrt(hours)); }
  }

  return {
    feel, mood, needs, levels, wearing: () => wear,
    /** Feelings drift back to normal, needs grow, resting restores energy. */
    tick(seconds: number) {
      feel.anger = clamp(feel.anger - seconds * 0.012); feel.joy += (0.5 + feel.bond * 0.15 - feel.joy) * Math.min(1, seconds * 0.008); alone += seconds;
      feel.energy = clamp(feel.energy + seconds * (asleep ? 0.02 : doing && HABITS[doing].meets === 'rest' ? 0.004 : -0.0014)); daze = Math.max(0, daze - seconds);
      for (const name in NEEDS) needs[name as Need] = clamp(needs[name as Need] + NEEDS[name as Need] * seconds / 60);
      waited += seconds; if (waited >= 2) { drift(waited * PACE / 3600); waited = 0; }
    },
    /** Reacts to being touched, and learns from it. */
    touch(kind: Touch): Plan {
      const waking = asleep, liked = kind === 'pat' || kind === 'call'; asleep = false; alone = 0; needs.company *= 0.4;
      if (doing) taste[doing] = clamp(taste[doing] + (liked ? 0.12 : kind === 'crash' ? -0.12 : 0.02), 0.4, 2);
      doing = null; stir(kind === 'pat' ? 'doctor' : kind === 'tickle' ? 'witch' : kind === 'crash' ? 'martial' : kind === 'call' ? 'casual' : 'sword', 0.01);
      if (kind === 'grab') return { ...reply('grab'), seconds: 1e6 };
      if (kind === 'crash') { daze = 3.4; feel.anger = clamp(feel.anger + 0.16); feel.joy = clamp(feel.joy - 0.15); feel.bond = clamp(feel.bond - 0.01); return reply('crash', 3.4); }
      if (kind === 'drop') { feel.joy = clamp(feel.joy + 0.05); return feel.anger > 0.66 ? reply('angry') : reply('drop'); }
      if (liked) {
        const cross = feel.anger > 0.36; if (kind === 'pat') pats += 1; feel.anger = clamp(feel.anger - 0.22); feel.joy = clamp(feel.joy + 0.16); feel.bond = clamp(feel.bond + 0.015);
        return cross ? reply('calming') : reply(kind);
      }
      feel.anger = clamp(feel.anger + (kind === 'feet' ? 0.15 : 0.12)); feel.joy = clamp(feel.joy + (feel.anger < 0.36 ? 0.05 : -0.1));
      return feel.anger > 0.66 ? reply('angry', 3.4) : feel.anger > 0.36 ? reply('annoyed') : waking ? reply('woken') : reply(kind);
    },
    /** The first thing she does when you meet again. */
    greet(): Plan {
      const time = hour < 5 ? 'Still up?' : hour < 12 ? 'Good morning!' : hour < 18 ? 'Good afternoon!' : 'Good evening!';
      return away > 72 ? { act: 'cheer', seconds: 3, say: feel.bond > 0.5 ? `You’re back! ${Math.round(away / 24)} days! I missed you…` : 'Oh! You came back!', mark: '♡' } : away > 5 ? { act: 'wave', seconds: 3, say: `${time} I waited for you.`, mark: '♪' } : { act: 'wave', seconds: 2.4, say: away > 0.5 ? 'Welcome back!' : time, mark: '♪' };
    },
    /** What she says about something on the screen. */
    remark: (title: string) => fresh(TEMPER[wear].about, String).replace('{t}', title.length > 42 ? title.slice(0, 40).trimEnd() + '…' : title),
    /** Chooses what to do next by weighing every habit against her feelings, needs, form, the time and what you are doing. */
    next(scene: Scene): Plan {
      asleep = false; doing = null; hour = scene.hour; const night = hour >= 23 || hour < 6, now = mood();
      if (now === 'angry') return random() < 0.4 ? { ...speak(TEMPER[wear].voice.angry ?? REPLIES.angry, 4), say: undefined } : { act: fresh<Act>(['stomp', 'pout', 'sulk'], String), seconds: 4, mark: '#', go: random() < 0.4 ? 'away' : undefined, way: 'run' };
      if (now === 'annoyed' && random() < 0.6) return { act: 'pout', seconds: 4 };
      if ((now === 'sad' || now === 'lonely') && random() < 0.5) return { act: fresh<Act>(['sulk', 'sit', 'perch'], String), seconds: 6, say: fresh(LONELY, String), go: scene.places && random() < 0.5 ? 'perch' : undefined };
      const lead = OUTFITS.reduce((best, name) => levels[name] > levels[best] ? name : best, wear);
      if (stay >= STAY && lead !== wear && levels[lead] > levels[wear] + LEAD) { wear = lead; stay = 0; needs.craft = 0.7; return { act: 'shift', seconds: 1.5, wear, say: TEMPER[wear].hello, mark: '✦' }; }
      if (scene.outside && random() < 0.1) return { act: 'idle', seconds: 1, say: 'Home sweet app!', go: 'home' };
      const tired = 1 - feel.energy, quiet = clamp(scene.idle / 90);
      const ranked = names.filter(name => { const h: Habit = HABITS[name]; return (!h.only || h.only.includes(wear)) && (!h.place || scene.places) && !(h.inside && scene.outside) && (name !== 'explore' || scene.roam) && (name !== 'chase' && name !== 'sneak' || scene.pointer && scene.idle < 4); }).map(name => {
        const h: Habit = HABITS[name], want = name === 'sleep' ? tired * 1.5 + quiet * 0.8 + (night ? 0.7 : 0) - 0.5 : h.base + needs[h.meets] + (h.lively ? (feel.joy + feel.energy - 1.2) * 0.6 : 0) + (name === 'wave' ? feel.bond * 0.3 - quiet * 0.2 : name === 'read' ? quiet * 0.3 : 0);
        return { name, value: Math.max(0, want) * taste[name] * (TEMPER[wear].likes[name] ?? 1) * (recent.includes('do ' + name) ? 0.3 : 1) * (0.55 + random() * 0.9) };
      }).sort((x, y) => y.value - x.value);
      doing = ranked[0].name; recent.push('do ' + doing); if (recent.length > 14) recent.shift(); asleep = doing === 'sleep'; const habit: Habit = HABITS[doing]; needs[habit.meets] *= 0.25;
      const [low, high] = habit.seconds, tip = ROOMS.find(([path]) => path.test(scene.path)), muse = TEMPER[wear].voice.muse!; let say = habit.go === 'visit' ? '' : random() < 0.55 ? fresh(habit.says, String) : '';
      if (tip && room !== scene.path && !asleep) { room = scene.path; say = fresh(tip[1], String); }
      else if (!say && !habit.go && !asleep && random() < 0.3) return speak(muse, low + random() * (high - low));
      return { act: habit.act, seconds: low + random() * (high - low), say, mark: habit.mark, go: habit.go, way: habit.way };
    },
    /** The face for the current feelings and activity. */
    look(act: Act, talking: boolean): Omit<Look, 'x' | 'y'> {
      const now = mood(), face = { open: 1, smile: 0, anger: 0, sad: 0, blush: feel.bond * 0.15, wide: 0, mouth: 0.6, gape: talking ? 0.45 : 0, wink: 0, eyes: 'normal' as Look['eyes'] };
      if (now === 'happy') Object.assign(face, { mouth: 1, blush: 0.25 + feel.bond * 0.2 });
      if (now === 'excited') Object.assign(face, { mouth: 1, blush: 0.35 + feel.bond * 0.2, eyes: 'star', gape: Math.max(face.gape, 0.3) });
      if (now === 'sad') Object.assign(face, { sad: 0.8, mouth: -0.5 });
      if (now === 'lonely') Object.assign(face, { sad: 0.45, mouth: -0.2 });
      if (now === 'sleepy') Object.assign(face, { open: 0.55, mouth: 0.1 });
      if (now === 'annoyed') Object.assign(face, { anger: 0.55, mouth: -0.45, open: 0.8 });
      if (now === 'angry') Object.assign(face, { anger: 1, mouth: -0.5, blush: 0.6, open: 0.9 });
      const own: Partial<Record<Act, Partial<typeof face>>> = {
        wave: { mouth: 1, gape: 0.85, wink: 1 }, cheer: { mouth: 1, gape: 1, eyes: 'star' }, dance: { open: 0, smile: 1, mouth: 1, gape: 0.7 }, giggle: { open: 0, smile: 1, mouth: 1, gape: 0.8, blush: 0.6 }, shy: { blush: 0.95, mouth: 0.4, gape: 0, sad: 0.2 },
        sleep: { open: 0, smile: 0, mouth: 0.2, gape: 0.12, anger: 0 }, flinch: { wide: 1, gape: 0.6, mouth: 0 }, held: { wide: 0.7, gape: 0.8, mouth: now === 'happy' ? 1 : 0 }, fall: { wide: 1, gape: 1, mouth: 0 }, dizzy: { eyes: 'spiral', mouth: -0.8, gape: 0 },
        stomp: { anger: 1, gape: 0.7, mouth: 0, blush: 0.6 }, pout: { mouth: -0.4, gape: 0, blush: 0.4 }, sulk: { sad: Math.max(face.sad, 0.5), mouth: -0.5, gape: 0 }, run: { mouth: 1, gape: 0.8 }, stretch: { open: 0, gape: 0.7, mouth: 0.2 }, work: { mouth: 0.3 },
        jump: { wide: 0.4, gape: 0.6, mouth: 1 }, fly: { mouth: 1, gape: 0.8, eyes: 'star' }, broom: { mouth: 1, gape: 0.4 }, float: { mouth: 0.8, gape: 0.3 }, bike: { mouth: 1, gape: 0.4 }, drive: { mouth: 1, gape: 0.5 }, ball: { mouth: 0.8 }, drink: { open: 0.8, mouth: 0.6, blush: 0.4 }, push: { open: 0.35, anger: 0.35, mouth: -0.3, blush: 0.5 },
        hang: { wide: 0.4, gape: 0.5 }, climb: { mouth: 0.4 }, sneak: { mouth: 0.9, open: 0.75 }, slash: { anger: 0.45, mouth: 0.1, gape: 0.35 }, kata: { anger: 0.45, mouth: 0.1, gape: 0.5 }, cast: { mouth: 0.9, eyes: now === 'angry' ? 'normal' : 'star' }, check: { mouth: 0.5 }, shift: { open: 0, smile: 1, mouth: 1 },
      };
      return { ...face, ...own[act] };
    },
    save: () => JSON.stringify({ bond: feel.bond, taste, levels, wear, stay, seen: Date.now() }),
  };
}
