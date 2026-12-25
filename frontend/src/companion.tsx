import { createRoot } from 'react-dom/client';
import type { CompanionWord, DesktopView } from '../../app/shared/companion';
import { Chibi } from './components/Chibi';
import type { Stage } from './lib/chibiStage';
import type { World } from './lib/chibiWorld';

/* The companion's desktop window: the same character as in the app, with other windows as her platforms. */
declare global { interface Window { companion: { onView(listener: (view: DesktopView) => void): void; say(word: CompanionWord): void } } }

if (location.search.includes('motion=reduce')) document.documentElement.dataset.motion = 'reduce';
const world: World = { left: 0, right: innerWidth, top: 0, bottom: innerHeight, ledges: [] };
let home: DesktopView['home'];
const desktop = (): Stage => ({ world, outside: true, home: () => home, scan() { /* The app reports every change by itself. */ }, refresh() { /* As above. */ }, element: () => undefined, free: () => true });
let shown = false;
window.companion.onView(view => {
  Object.assign(world, { right: view.width, bottom: view.height, ledges: view.ledges }); home = view.home;
  if (shown) return; shown = true;
  createRoot(document.getElementById('root')!).render(<Chibi stage={desktop} path="/desktop" arrival={view.at} leave={at => window.companion.say({ type: 'home', at })} hover={over => window.companion.say({ type: 'hover', over })} />);
});
window.companion.say({ type: 'ready' });
