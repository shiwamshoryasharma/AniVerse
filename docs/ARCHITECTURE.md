# AniVerse architecture

## Layers

```
┌──────────────── renderer (frontend/, sandboxed, contextIsolation) ────────────────┐
│ React pages ─ TanStack Query hooks ─ lib/bridge.call()  ◄── events (sources,       │
│ <webview partition="persist:src-<id>"> for sites / YouTube embeds   cloudflare,    │
│ VideoPlayer (hls.js / dash.js / native)                              sync, adblock)│
└───────────────────────────────▲───────────────────────────────────────────────────┘
                                │ preload: window.aniverse.invoke(method, input)
┌───────────────────────────────┴──── main (electron/) ─────────────────────────────┐
│ ipc.ts      one channel, zod schema per method, trusted-sender check              │
│ main.ts     composition root + handlers                                            │
│ sessions.ts per-source partitions: UA, permissions, downloads, webview guard,     │
│             popup/redirect policy, Cloudflare title watch, SiteFetcher            │
│ adblock.ts  Ghostery engine wired into each partition (+ config/filters.txt)      │
│ cloudflare.ts real-browser verification window in the source's session            │
│ oauth.ts    sign-in transactions (system browser → aniverse:// deep link)         │
│ accounts.ts tokens, MAL refresh, reconnect · deepLink.ts aniverse:// registration │
│ media.ts    app:// (renderer), media:// (picked local files), <video> probe        │
└───────────────────────────────▲───────────────────────────────────────────────────┘
                                │ plain TypeScript, no Electron imports
┌───────────────────────────────┴──── core (app/core) ──────────────────────────────┐
│ config/sitesConfig  parse streaming-sites.txt                                      │
│ db/store            node:sqlite — progress, history, library, favourites, pins,  │
│                     overrides, accounts (encrypted), sync queue, http cache        │
│ metadata/anilist    GraphQL client (token bucket, cache, stale fallback)          │
│ sources/registry    SourceInfo from config + overrides; dispatch to adapters      │
│ sources/webParser   Rust WASM for source discovery and YouTube page/feed metadata  │
│ sources/youtube     channel → episodes (Data API or RSS) → official embed         │
│ comments            AniList threads (read/post), MAL topics, YouTube comments      │
│ sync/*              AniList & MAL providers, local-first queue with backoff        │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## Source adapters (Kotatsu-style)

`SourceAdapter` (`app/core/sources/types.ts`) has `capabilities()`, `match(source, entry, media, pinned)` and `streams(source, entry, ref)`. One adapter instance serves every source of its kind; per-source state lives in the registry and the store.

- **web** — `match` returns `mode: 'web'` with a page URL: a pinned page, the site's search for the title, or its homepage. The renderer opens it in the site's partition. No scraping of episodes or streams.
- **youtube** — `match` returns `mode: 'episodes'` built from channel uploads (season-aware title matching, `SxEy` preferred over absolute numbers). `streams` returns `{ type: 'youtube', videoId }`, played through the official embed with an app referrer.

To add a kind, implement the interface, register it in `electron/main.ts`, and extend `SourceKind` plus the URL classification in `sitesConfig.ts`.

## Metadata, search and broadcast timing

On Windows, the Rust web module maps AniList cards and details, scores and ranks normalized search aliases, and estimates episode dates. AniList requests still use the existing rate limiter and SQLite cache. A bounded supplemental schedule query supplies confirmed slots and recent broadcast intervals for airing titles. Missing schedule data uses the next broadcast and the weekly fallback. The renderer formats dates and retains the release fallback for older cards. The Android WebView renderer continues to use its existing portable metadata implementation.

## Source document parsing

The source registry and YouTube adapter pass bounded HTML and XML responses to the import-free Rust module in `native/web-parser`. It tokenizes HTML and reads OpenSearch/Atom XML, returning search templates or channel/video metadata. Each fetch remains in the existing source session. Static discovery keeps its OpenSearch, GET form and SearchAction precedence. Sources that render their search UI dynamically use the site navigator.

## Source fetching and sessions

The Rust web module selects source partitions, provides the metadata response size limit, classifies fetch outcomes and estimates whether a source is signed in. Chromium sends the request from its owning session and retains its normal login and clearance cookies. The Rust sign-in estimate receives cookie names, HTTP-only flags and expiration times. The UI receives only the cookie count and the estimate.

Persistent website partition names and the shared YouTube partition stay compatible with existing profiles. Incognito and private titles use issued memory-only partitions. A private-title YouTube metadata lookup uses a scoped lease when incognito is off. Verification jobs are keyed by source and Chromium session. Releasing a private lease revokes access and cancels its fetches and verification before clearing browser storage and cache.

## Site navigator (website sources)

The Rust module in `native/web-parser` builds search queries, reads catalogue and episode routes, and chooses current, cached or derived episode links. Electron's `siteNavigator.ts` owns the browser and session, applying these decisions through isolated DOM scripts in `sitePage.ts`:

1. Learned page for the episode (`site_links` table) → load it; or derive it from a sibling episode URL (`?ep=N`, `/ep-N`, `-episode-N`, `/watch/<id>/N`).
2. Otherwise release player focus and find the series from a pinned/learned title page, a recipe/discovered URL, or the site's own search box (button → modal → type → Enter). Dynamic search from a focused player restarts at the configured source home in the same session. Candidates are scored against all titles with season awareness; the landed page's heading is verified.
3. Find episode N on the title page (data attributes, URL patterns, "EP N" badges) or its "Watch now" page, then open it.
4. Re-apply the remembered SUB/DUB + server preference, isolate the player (focus CSS), unmute, and click the player once if nothing is playing.

The renderer only sees a loader and status lines; the site's URL bar is hidden. Optional per-site hints live in `config/site-recipes.json` (search URL, selectors, `cacheLinks`). `test/e2e/site-survey.mjs` measures every configured site.

## 3D companion

`scripts/make-chibi.py` builds the body, seven outfits, the props and the guide curves of the hair in Blender and exports `frontend/src/assets/chibi.glb`; its checks (triangle budget per outfit, separated limbs, weights) stop a bad export. `scripts/review-chibi.mjs` renders a review sheet of silhouettes, views, parts, poses and outfits.

| File in `frontend/src` | Job |
| --- | --- |
| `lib/chibiMind.ts` | Quick feelings, needs that build up, and a slow temper on simulated time that picks her form. Chooses plans and words. |
| `lib/chibiWorld.ts` | Her body in a world of platforms: route planning (walk, hop, ladder, jetpack, umbrella), gravity, throws. |
| `lib/chibiPose.ts` | Joint angles, finger curls, props, and targets for hands and feet in every activity. |
| `lib/chibi3d.ts`, `lib/chibiHair.ts` | Drawing with three.js: two-bone inverse kinematics, springs, outfits, the painted face, and hair grown from the guide curves. |
| `lib/chibiStage.ts` | Measures the page: cards and panels are the platforms. It never clicks. |
| `components/Chibi.tsx`, `components/Mascot.tsx` | Connects the parts to the pointer and the speech bubble; `Mascot` mounts her in the app. |

On the desktop the same `Chibi` runs in `companion.html`, a see-through window that ignores the mouse except on her (`electron/companion.ts`). Its preload offers three validated messages and no app access. `aniverse-media-transfer.exe window-edges` reports the uncovered top edges of visible windows as rectangles, without titles, and stops when she comes home. Her memory is one `localStorage` entry and nothing is sent online.

## Casting

`electron/cast/` implements a minimal CASTV2 sender (TLS + protobuf framing), mDNS discovery (`_googlecast._tcp`) and a session service. The Default Media Receiver consumes native media URLs or a token-protected LAN HLS stream. Local files can be cast directly or processed with embedded Anime4K/FFmpeg. `PlayerCapture` brokers single-use grants for an owned source webContents; `WebsiteMirror` consumes its TV-mirroring grant, including only that view’s audio; renderer MediaRecorder chunks pass through validated ordered/bounded IPC into the embedded encoder. Standard mirroring uses H.264 1080p; optional Anime4K uses HEVC 4K. This does not extract website stream URLs or capture the desktop. Navigation/exit/stop revoke the grant and stop encoder/server work.

## Watch flow

1. `WatchPage` loads AniList details, sources and the local library state.
2. Source choice: `?source=` → last source used for this title → first enabled source.
3. `sources.match` → web page URL or episode list; `sources.streams` → stream for the chosen episode.
4. Progress: the native player reports every ~10 s and on pause, seek and end. Webviews are probed every 3 s through `player.probe`, which reads the page's `<video>`, including cross-origin player frames.
5. `library.saveProgress` → `completedNow` at the threshold → local list progress → sync queue → AniList/MAL.

## Security model

- Renderer: `sandbox`, `contextIsolation`, no Node, CSP injected at build time, navigation locked to the app origin, `window.open` denied (http links open in the OS browser).
- IPC: a single channel; each method validated with zod; requests accepted only from the main window's top frame; errors returned as data.
- Webviews: `will-attach-webview` strips preloads/Node, forces sandbox + isolation, and allows only configured source partitions with an on-site URL. Guests: popups denied (same-site links reload in place), cross-site top-level navigations blocked except identity providers, downloads blocked, permissions limited to fullscreen/clipboard-write.
- Sessions: one persistent partition per website (YouTube channels share one). "Sign out & clear" wipes only that partition.
- Accounts: AniList / MyAnimeList sign-in happens in the system browser and returns through `aniverse://oauth/…`; the main process matches the link to a single-use, 10-minute transaction (random `state`, MAL PKCE). Client IDs are compiled in; no secrets ship. See [ACCOUNTS.md](ACCOUNTS.md).
- Secrets: tokens are encrypted with `safeStorage` (OS credential store) and bound to the profile's `profile.id` before reaching SQLite; without an OS store they live for the session only. The renderer never receives tokens.

## Accounts & sync

`SyncService` (`app/core/sync/syncService.ts`) queues one "entry" job per title per service (pushes AniVerse's current status/progress/score at send time, or removes it) plus favourite jobs, with exponential backoff. `AccountManager` (`electron/accounts.ts`) supplies tokens: MAL refresh a day before expiry or after a rejection (single-flight), AniList re-sign-in after a year; a confirmed rejection marks the account "reconnect needed" and keeps its queue. Two-way mode pulls both lists and runs `reconcile()` per title: newest edit wins, superseded local pushes are dropped, winners propagate to the other service, local removals are tombstoned (`library_tombstones`) and sent, and titles missing on a service are re-added only if changed since that service's last sync.
- Cloudflare: challenges run in a real Chromium window that shares the source's session. Nothing clicks, solves or spoofs; interactive checks are shown to the user.

## Self-update

`electron/updater.ts` wraps electron-updater with the GitHub Releases feed from `electron-builder.yml`. It checks at start-up and every 6 hours, downloads differentially using blockmaps, and installs silently on restart or quit. Only installed, signed Windows builds update. Every download must pass `electron/updateSignature.ts`: an intact Authenticode signature from a certificate pinned in `config/signing.json`. State reaches the UI as `update.status` events. Details: [UPDATES.md](UPDATES.md).

## Notable constraints

- AniList rate limit is ~30 req/min: token bucket (burst 12, 28/min) + SQLite response cache + stale fallback when offline.
- AniList mishandles some `null` arguments (`id_not_in`, `format_in` → HTTP 500; `countryOfOrigin` → empty), so browse queries declare only the filters that are set.
- Ghostery's Electron helper registers global IPC per session; AniVerse wires the engine per partition itself and applies `filters.txt` with `updateFromDiff`.
