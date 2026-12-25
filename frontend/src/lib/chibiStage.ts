import type { Ledge, World } from './chibiWorld';

/** The place she lives in: its size and platforms, and the page elements behind them when there are any. */
export interface Stage {
  world: World; outside: boolean;
  /** Where the app's own window is, when she is outside and can see it. */
  home?(): Omit<Ledge, 'id'> | undefined;
  scan(): void; refresh(used: (string | null)[]): void; element(id: string | null): HTMLElement | undefined;
  /** Whether she would stand there without covering a button or a field. */
  free(x: number, y: number): boolean;
}

const PLACES = '.mcard, .card, .hero, .settings-group, .start-tile, .source-group, .av2-theme-option, .workspace-banner, .list-row, .now-line';
/** Her room inside the window: cards, tiles and panels are the platforms. Nothing is ever clicked, only measured. */
export function indoors(room: HTMLElement): Stage {
  const world: World = { left: 0, right: innerWidth, top: 0, bottom: innerHeight, ledges: [] }, known = new Map<string, HTMLElement>(), names = new WeakMap<Element, string>(); let count = 0;
  const fits = (box: DOMRect) => box.width >= 110 && box.height >= 40 && box.top >= world.top + 150 && box.top <= world.bottom - 56;
  return {
    world, outside: false, element: id => known.get(id ?? ''), free: (x, y) => [-38, 0, 38].every(side => [16, 60, 110, 160].every(high => !document.elementsFromPoint(x + side, y - high).some(item => !item.closest('.mascot') && item.closest('button, a, input, select, textarea, [role="tab"]')))),
    scan() {
      const space = room.getBoundingClientRect(); Object.assign(world, { left: space.left, right: space.right, top: space.top, bottom: space.bottom, ledges: [] }); known.clear();
      if (document.querySelector('[aria-modal="true"], dialog[open]')) return; // a dialog covers the page
      for (const item of document.querySelectorAll<HTMLElement>(PLACES)) {
        const box = item.getBoundingClientRect(); if (!fits(box) || box.left > world.right - 60 || box.right < world.left + 60) continue;
        const seen = document.elementFromPoint(Math.min(world.right - 4, Math.max(world.left + 4, (box.left + box.right) / 2)), box.top + 8); if (!seen || !item.contains(seen) && !seen.closest('.mascot')) continue; // hidden, or scrolled out of its shelf
        const id = names.get(item) ?? `e${++count}`; names.set(item, id); known.set(id, item); world.ledges.push({ id, left: box.left, right: box.right, top: box.top, bottom: box.bottom });
      }
    },
    refresh(used) {
      const space = room.getBoundingClientRect(); world.left = space.left; world.right = space.right; world.top = space.top; world.bottom = space.bottom;
      for (const id of used) { const item = known.get(id ?? ''), at = world.ledges.findIndex(ledge => ledge.id === id); if (!item || at < 0) continue; const box = item.getBoundingClientRect(); if (!item.isConnected || !box.width || box.top > world.bottom || box.top < world.top + 60) world.ledges.splice(at, 1); else Object.assign(world.ledges[at], { left: box.left, right: box.right, top: box.top, bottom: box.bottom }); }
    },
  };
}
