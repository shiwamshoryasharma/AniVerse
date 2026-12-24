/** Title and URL parsing the renderer or an injected page script needs; video matching is in native/web-parser/src/text.rs. */

export function normalizeTitle(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extracts an episode number from a site URL such as `/watch/x?ep=5` or `/x-episode-5`. */
export function episodeFromUrl(url: string): number | null {
  try {
    const u = new URL(url);
    for (const key of ['ep', 'episode', 'e']) {
      const v = u.searchParams.get(key);
      if (v && /^\d{1,4}$/.test(v)) return Number(v);
    }
    const m = u.pathname.match(/(?:episode|ep)[-_/]?(\d{1,4})(?:\/|$|-|\.)/i);
    if (m) return Number(m[1]);
    // `/watch/<id>/<n>` — the episode number as the last path segment of a watch page.
    const w = u.pathname.match(/\/watch\/[^/]+\/(\d{1,4})\/?$/i);
    return w ? Number(w[1]) : null;
  } catch {
    return null;
  }
}

/** Catalogue routes never count as confirmed episode playback. */
export function isSourceCatalogueUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const route = url.pathname + '/' + url.hash.replace(/^#/, '').split('?')[0];
    return /(?:^|\/)(?:search|browse|catalogue|catalog|filter|schedule|az-list|a-z-list)(?:\/|$)/i.test(route) ||
      (url.pathname === '/' && (url.searchParams.has('q') || url.searchParams.has('search')));
  } catch { return false; }
}

/** Self-contained because the rendered-page navigator serializes it into an isolated world.
 * Season and part/cour are separate axes; an omitted number is unknown, not Season 1.
 */
export function seriesMarkers(value: string): {title:string;season:number|null;part:number|null} {
  let title=value.normalize('NFKC'),season:number|null=null,part:number|null=null;
  const romans=['','i','ii','iii','iv','v','vi','vii','viii','ix','x','xi','xii','xiii','xiv','xv','xvi','xvii','xviii','xix','xx'];
  const number='(\\d{1,2}|[ivx]{1,4})';
  const read=(kind:'season'|'part',pattern:RegExp)=>{
    title=title.replace(pattern,(match,raw:string)=>{
      const n=/^\d+$/.test(raw)?Number(raw):romans.indexOf(raw.toLowerCase());
      if(n<1||n>99)return match;
      if(kind==='season')season=n;else part=n;
      return ' ';
    });
  };
  read('season',new RegExp('\\bseason[\\s_-]*'+number+'\\b','gi'));
  read('season',/\b(\d{1,2})(?:st|nd|rd|th)\s+season\b/gi);
  read('season',/\bS(\d{1,2})(?:\s*E\d{1,4})?\b/gi);
  read('season',/(?:第\s*)?(\d{1,2})\s*期/g);
  read('season',/(?:시즌|ซีซั่น)\s*(\d{1,2})\b/g);
  read('part',new RegExp('\\b(?:part|cour)\\s*'+number+'\\b','gi'));
  read('part',/\b(\d{1,2})(?:st|nd|rd|th)\s+(?:part|cour)\b/gi);
  read('part',/(?:第\s*)?(\d{1,2})\s*クール/g);
  return {title:title.replace(/\s+/g,' ').trim(),season,part};
}
