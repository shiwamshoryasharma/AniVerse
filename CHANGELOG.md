# Changelog

AniVerse also includes this history in **Settings → Changelog**, with release highlights shown after updates.

## 2.9.1 Windows · 2026-12-25

- Quantum Audio: 8D headphone sound no longer rotates. Each pitch range is placed where it is in the mix (front, left, right), and quiet or echoing sound moves away.
- 3D companion rebuilt: fine hair strands, headphones over the hair, five-finger hands, new shoes, and limbs that reach what they touch.
- Seven forms with their own clothes, habits and voice; her temper drifts on simulated time and she changes by herself.
- She walks, climbs, flies, rides, sits on cards, and knocks on, pushes or swings from page elements without clicking them.
- She can explore the desktop in a click-through window. A native helper reports window edges only; the switch is in Interface themes.

[Windows release notes](docs/releases/2.9.1.md)

## 2.9.0 Windows · 2026-12-24

- 3D chibi companion with her own moods, habits, physics and memory. She runs locally and can be switched off.
- Tabs, a start menu, and Back and Forward that return to the same scroll position.
- Browse by genre or tag, search filters, and instant results from titles already loaded.
- Four new themes and three interface styles; more card and click effects.
- Quantum Audio: 8D surround for headphones with light, crisp bass.
- Faster first start; the player and source connections are prepared ahead of time.
- Move comment and video-title handling, list sync decisions and the watch planner into Rust.
- Update Electron, electron-updater, electron-builder and Rust dependencies for security fixes.

[Windows release notes](docs/releases/2.9.0.md)

## 2.8.0 Windows · 2026-12-12

- Holiday theme: snow settles in capped drifts on the bottom edge and on card and button tops, with a frosted window frame.
- New Year theme: fireworks, firecracker strings, lightning and spring petals on one low-resolution layer.
- Quantum Audio: 8D orbiting ambience with centred dialogue and a presence lift for headphones.
- Clean poster cards (single border, hover and focus ring on the poster) and readable badges.
- Lighter Anime4K start for 1440p+ targets, capped to the display; better episode forecast cadence.
- Remove the AniVerse2 migration option and the source Download button; dependency security updates.

## 2.7.1 Windows · 2026-12-10

- Keep page sections at a stable height so the page no longer jumps down while you scroll up.

[Windows release notes](docs/releases/2.7.1.md)

## 2.7.0 Windows · 2026-12-10

- Use confirmed broadcast dates and recent airing intervals for episode forecasts.
- Move AniList metadata mapping, title ranking, source document parsing and route planning into Rust.
- Fix switching series from a focused source player and keep private source requests and verification in their own sessions.

[Windows release notes](docs/releases/2.7.0.md)

## 2.6.0 Windows · 2026-12-10

- Stream selected website playback and local video files to VLC on the same private IPv4 network.
- Add Holiday and New Year themes with automatic dates and manual controls in Settings.
- Improve responsive alignment across the desktop layouts and reduce the memory used by interaction effects.
- Improve For You recommendations using recent viewing, related titles and genre affinity.

[Windows release notes](docs/releases/2.6.0.md)

## 2.5.1 Windows · 2026-11-29

- Fix: the window content could shift up (top bar cut off, window buttons over the page) because the animated background let the window scroll. The shell is now clipped and a regression test guards it.
- Lower memory and GPU use: posters and thumbnails use the smaller AniList sizes, the VFX canvas is released when idle (and capped at 1.5x), the animated background pauses while the window is hidden or a video page is open, the top bar and sidebar no longer blur the moving background, and rails below the fold are skipped until needed.
- Download from source: a protected (encrypted) stream now gets a plain explanation, and AniVerse tries your other sources for the same episode in the background, reusing your chosen save location, until one provides a downloadable copy.

[Windows release notes](docs/releases/2.5.1.md)

## 2.5.0 Windows · 2026-11-29

- New AniVerse mascot and logo in the title bar, app icon and loader.
- Premium themes: glass bars, aurora depth, glowing cards, springy floating menus and colour-coded genre tags on every palette.
- Anime-style VFX on buttons, navigation and theme cards (speed wedges, smoke, shock rings, sparkles and manga lettering). Reduce motion turns them off.
- Search suggestions show a detail pane (rating, genres, studio, synopsis, Watch/Details) for the highlighted title.
- New VFX loading screen replaces the running cat.
- Redesigned Settings: grouped sections, a search box that filters settings (press `/`), and section headers.
- Details page: tags moved beside the synopsis and the facts column stays in view, so the page no longer leaves empty space.
- Quantum Audio now upmixes stereo/mono to a 7.1 bed, virtualizes it for headphones and adds a 4D-style bass impact, without lowering the volume.
- Fix: Download from source finds playlists and segments that the page's resource-timing buffer no longer reports.
- Security: Electron 44.11.6, electron-updater 6.8.11, Ghostery adblocker 2.20.3, node-html-parser 9.0.7 and hls.js 1.7.4.

[Windows release notes](docs/releases/2.5.0.md)

## 2.4.1 Windows · 2026-11-23

- Recognize selected SUB/DUB controls and provider grids on supported watch-page layouts.
- Refresh late-loading server controls and use the original episode control on single-page layouts.
- Keep download actions out of the playback server menu.

[Windows release notes](docs/releases/2.4.1.md)

## 2.4.0 Windows · 2026-11-23

- Identify direct MP4/WebM, finite clear HLS and static clear fragmented-MP4 DASH from the open episode's actual media responses, including signed and extensionless URLs.
- Keep observed authentication context in native code, replayed only to the exact request the browser used it for.
- Follow the Watch quality limit; keep separate audio, compatible WebVTT subtitles, FFmpeg remuxing, progress and validated direct-file resume.
- Reject protected content and live manifests.

[Windows release notes](docs/releases/2.4.0.md)

## 2.3.5 Windows (Electron) · 2026-11-22

- Keep the selected video valid while the native Save As dialog is open, despite rolling audio/subtitle observations or small metadata corrections.
- Continue rejecting real episode, document, frame, video-element, source or privacy changes.
- Suggest series/season/episode filenames from Watch metadata, preserving valid Unicode and sanitizing Windows filename characters.

[Windows release notes](docs/releases/2.3.5.md)
## 2.3.4 Windows (Electron) · 2026-11-22

- Stop a download when the selected HLS playlist or a declared variant is protected or invalid, rather than falling back to older captured media.
- Keep direct player playlists bound to their own video renditions when unrelated requests remain in the page history.

[Windows release notes](docs/releases/2.3.4.md)

## 2.3.3 Windows (Electron) · 2026-11-22

- Save supported clear on-demand HLS videos whose media segments use misleading image filenames or MIME types.
- Match the playing video quality and audio through verified playlist membership and video duration.
- Include the current or declared default accessible WebVTT subtitles as selectable MP4 captions.
- Keep observed playback parameters in memory, cancel when the playing scope changes, preserve existing files and clean temporary data.

[Windows release notes](docs/releases/2.3.3.md)

## 2.3.2 Windows (Electron) · 2026-11-22

- Restore your saved desktop theme when AniVerse starts, before visiting Settings.
- Apply custom header, page, button and other interface colours on Home after restarting.

[Windows release notes](docs/releases/2.3.2.md)

## 2.3.1 Windows (Electron) · 2026-11-22

- Restore history-based search recommendations and reuse local catalogue data.
- Keep Quantum Audio active during normal player interaction and improve headphone surround cues.
- Bundle the video helper’s Windows runtime and convert supported direct video formats to MP4.

[Windows release notes](docs/releases/2.3.1.md)

## 2.3.0 Windows (Electron) · 2026-11-22

- Add the AniVerse2 appearance, search, blocking report, graphics and player tools to the Electron edition.
- Add Quantum Audio and MP4 Save As with clear HLS remuxing.
- Keep the existing AniVerse profile and signed Electron updater.

[Windows release notes](docs/releases/2.3.0.md) · [Feature comparison](docs/ANIVERSE-FEATURE-PARITY.md)

## 2.2.4 Windows — 2026-11-20

- Add **Update AniVerse to AniVerse2** in Settings → About → Updates.
- Verify the separate AniVerse2 release and installer before starting the migration handoff.

[Windows release notes](docs/releases/2.2.4.md)

## 2.2.3 Windows — 2026-11-18

- Open an enabled redirect destination in its own session from Sources and Watch.
- Restore SUB/DUB switching in player-only mode, including sites with separate audio server rows and hard-sub options.

[Windows release notes](docs/releases/2.2.3.md)

## 2.2.2 Windows — 2026-11-18

- Reopen a redirected episode using an enabled destination's own browser session.
- Choose the optional Midnight theme in Settings → Interface layouts.
- Right-click a supported public source video or link and choose **Save MP4 as…**.
- Skip playback sampling during automatic navigation and prevent overlapping probes.

[Windows release notes](docs/releases/2.2.2.md)

## 2.2.1 Windows — 2026-11-03

- Comfortable Watch History with persisted Grid/List layouts, date groups, title/source search, progress and exact-episode Resume.
- Individual removal and confirmed Clear history preserve list entries, favourites and episode progress.
- Source navigation ignores hidden/offscreen search widgets while retaining rendered episode controls and original media.
- Android is a separate tablet edition with independent versioning; Windows features and 4K enhancement remain intact.

[Windows release notes](docs/releases/2.2.1.md)

## Android 0.1.0 — 2026-11-03

- Kotlin host and shared React design, with touch navigation and landscape-only Android 15+ tablet support.
- Isolated URL Sources table, discovery/library/history, native encrypted AniList/MAL token verification and manual sync.
- App-private Local watch, SRT/WebVTT, resume, touch gestures, touch lock and supported picture in picture.
- Direct-file Downloads queue with progress/speed/ETA, pause/resume, safe restart, retry/cancel and saved-file management.
- Origin-restricted native messages, no website native bridge, restricted permissions/TLS and cancellable bounded imports.
- Desktop 4K enhancement, casting, source-backed DUB/SUB catalogues and Windows Workspace tools are outside Android 0.1.0.

[Android release notes](docs/releases/android-0.1.0.md) · [Android setup and limits](docs/ANDROID.md)

## 2.2.0 — 2026-11-03

- **Learned source navigation:** reuse successful source controls and episode-list steps across series/restarts, with changed-layout fallback and private-mode exclusions.
- **Checkbox filters:** searchable multi-select genres, themes/tags and formats, including Isekai and harem themes; selected counts, Clear all, route persistence and reset.
- **Less redundant work:** remove unused ALL-grid requests during DUB/SUB browsing and measured navigation waits while retaining animations and playback features.
- **Safer input handling:** require matching OAuth state, bound source metadata bodies, and validate/limit direct Cast parsing, framing and incomplete-message time.

[Full 2.2.0 release notes](docs/releases/2.2.0.md)

## 2.1.1 — 2026-10-31

- 🔊 **Explore audio selector:** All audio, DUB + SUB and inclusive SUB inside the main filter panel, synchronized with the button row, reload and Reset filters.
- 🏷️ **Hover audio badges:** coloured SUB/DUB tags on shared anime previews, public-source confirmation for unviewed titles and distinct unavailable/unverified states.
- 🎬 **Clear episode totals:** unverified AniList episode counts use an episode icon rather than implying dubbed availability.
- 🔒 **Private lookups:** permanently private titles do not trigger automatic searches in persistent website sessions.

[Full 2.1.1 release notes](docs/releases/2.1.1.md)

## 2.1.0 — 2026-10-31

- 🔊 **Correct DUB/SUB rules:** DUB includes series with both options even when dubbed episodes lag; SUB includes mixed and sub-only series.
- 🌐 **Live source catalogues:** Home and Browse use the selected source’s public cards, actual SUB/DUB counts, audio controls and pagination. No watched-title hints are required.
- ⚡ **Reliable category switching:** rapid filter changes keep the final requested result.
- 🔒 **Isolated browsing:** bounded, muted source sessions preserve privacy and existing normal/4K playback.

This replaces 2.0.2’s session-observation catalogue filter. ALL retains AniList discovery. Unreadable source layouts have Retry/Open source actions.

[Full 2.1.0 release notes](docs/releases/2.1.0.md)

## 2.0.2 — 2026-10-31

- 🔎 Resolve named arcs and alternate English/romaji/Japanese titles even when only another metadata alias contains the season number. Explicitly different seasons and parts/cours remain separate; ordinal, shorthand, Roman and Japanese numeric markers are normalized.
- 🎬 Episode cards can use the source's actual per-episode artwork, including lazy-loaded images and opaque episode links. Images are read-only, bounded grants fetched through the original isolated source session. No stream extraction or replacement is added.
- 🔊 Add **ALL | DUB | SUB** to the episode list, home Latest Episodes and Browse. Only explicit source badges confirm language availability. Latest Episodes checks the specific episode, not merely an earlier dubbed episode of the same series.
- 🔒 Artwork grants expire/revoke with their source owner, do not expose source cookies, use origin-only referrers and do not persist image bytes. Spoiler Shield hides future artwork. Availability hints are session-local, excluded from sync, filtered by enabled sources and removed for private titles.

Home/Browse language filtering covers availability observed from source pages during this app session. AniList's catalogue does not provide reliable dub status; unknown titles remain in ALL. A source without per-episode images keeps the existing metadata artwork or neutral placeholder.

## 2.0.1 — 2026-10-30

- 🛡️ **Embedded Rust policy:** bounded, import-free WebAssembly checks source URLs, local-network destinations, source navigation and app asset identity.
- 🔒 **Software hardening:** exact trusted origins, own-property RPC dispatch, input/call budgets, app CSP and strict read-only media grants.
- 📦 **Production safeguards:** disable Node environment/inspector entry points; validate ASAR integrity and load only the signed application bundle.
- 🪔 **Temporary branding:** vector logo, running-window icon and lamp/pumpkin buffer; standard branding and the cat return in January, with reduced motion respected.
- 🎬 **Preserve playback:** normal/4K media, original controls and navigation remain; disposed iframe lifecycle handling is fixed.

[Full 2.0.1 release notes](docs/releases/2.0.1.md) · [Security scope](docs/SECURITY-ARCHITECTURE.md)

## 1.5.8 — 2026-10-30

- 🪔 **Diwali × Halloween:** restrained violet/ivory/amber dark palette, automatic through December with previous colours restored in January; early opt-out and later manual selection.
- 🎬 **Episode index:** thumbnail cards, active/watched indicators, search and grid/list controls with Spoiler Shield preserved.
- 🔎 **Search and recovery:** English, romaji and Japanese aliases, broader nearby word results, and bounded fallback across enabled TXT sources when content is missing.
- 🔒 **Private viewing:** temporary incognito and persistent private-title rules, memory-only website sessions, no new playback records or future sync, and private-title exclusion from new backups.
- 🖼️ **Player geometry:** correct cropped/offset videos, embedded player documents and Anime4K overlay alignment.
- 🚫 **Ad-blocker update:** deny same-site popups, protect top-frame redirects, inject cosmetic rules into the requesting frame, refresh filters automatically and expose Update filters.

- 🔍 **Clear interface:** removed remaining backdrop blur from dialogs, release highlights, menus and navigation overlays.
- 🖥️ **Stable Windows UI:** software window composition avoids the GPU presentation path while preserving available GPU video decoding, WebGL filtering and sender encoding.
- ⚙️ **Rendering choice:** Settings → Graphics & GPU offers device-local Stable / Accelerated UI modes, with explicit restart status.
- 🧪 **Regression coverage:** repeated resizes, fractional display scales, real GPU WebGL, video-codec availability and mode persistence across restarts.

[Full 1.5.8 release notes](docs/releases/1.5.8.md)

## 1.5.7 — 2026-10-29

- 📺 **Chrome casting:** uses installed Google Chrome’s native receiver discovery and tab-casting transport with an isolated companion window.
- 🔍 **Sharp UI:** removes cast backdrop blur; opening a cast chooser keeps AniVerse’s zoom, viewport and pixel ratio unchanged.
- 🧭 **Clear choices:** Windows Miracast is optional and separate; duplicate Chrome receiver names use an explicit native-menu choice.
- 🛑 **Cleanup:** cancelled native starts do not connect later; owned Chrome and media resources close when casting stops.
- 🎞️ **Sender processing:** existing embedded 4K HEVC input works in the companion. Chrome negotiates TV output resolution; 4K tab output is not guaranteed.

[Full 1.5.7 release notes](docs/releases/1.5.7.md)

## 1.5.6 — 2026-10-29

- 📺 **TV compatibility:** Windows Miracast chooser in both casting menus, with clear screen-sharing and 4K mode guidance.
- ✨ **Upscaling recovery:** GPU processing of selected-site capture when direct video pixel access fails, including cross-origin frames.
- 🖌️ **Line effects:** repaired Darken/Thin shader compilation across native and website video.
- ⏱️ **Playback timing:** bounded GPU work, lighter processing and original-picture fallback prevent delayed filtered-frame queues.
- 🔎 **Google Cast discovery:** cross-packet records, missing-record queries, interface scanning and network-error handling.

[Full 1.5.6 release notes](docs/releases/1.5.6.md) · [Recovery steps](docs/TROUBLESHOOTING-CAST-UPSCALE.md)

## 1.5.3 — 2026-10-29

- 🧩 **Layouts:** Classic, Studio and Cinema change navigation and episode placement.
- 📺 **Casting:** visible Cast to TV action, selected website video/audio mirroring, optional sender-side Anime4K 4K.
- ✨ **Discovery:** automatic update highlights, coloured feature cards and in-app release history.
- 🔒 **Capture:** single-use, owned-view grants; no desktop, camera or microphone capture.

[Full 1.5.3 release notes](docs/releases/1.5.3.md)

## 1.5.2 — 2026-10-29

- Anime4K presets and embedded local-video 4K casting.
- Google Drive app-data import/export using personal OAuth JSON and a stable backup format.
- Saved visual styles and distinct Settings icons.

[Full 1.5.2 release notes](docs/releases/1.5.2.md)
