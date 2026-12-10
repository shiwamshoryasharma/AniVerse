export type ChangeKind = 'added' | 'improved' | 'fixed';
export type ChangeIcon = 'layout' | 'cast' | 'sparkles' | 'cloud' | 'history' | 'shield' | 'fix';
export interface ReleaseNote {
  version: string; date: string; title: string; summary: string;
  items: { kind: ChangeKind; icon: ChangeIcon; title: string; description: string; action?: { label: string; path: string } }[];
}
export const RELEASES: ReleaseNote[] = [
  {version:'2.7.1',date:'2026-12-10',title:'Stable scrolling',
   summary:'Keep your place when scrolling past sections on the Home page.',
   items:[
    {kind:'fixed',icon:'fix',title:'Keep your scroll position',description:'Off-screen sections keep their full height so opening them cannot push the page back down while you scroll up.'},
   ]},
  {version:'2.7.0',date:'2026-12-10',title:'More accurate episode dates and source navigation',
   summary:'Use confirmed broadcast times when available and improve source switching, metadata and search.',
   items:[
    {kind:'improved',icon:'history',title:'Episode air dates',description:'Confirmed AniList broadcast times take priority. Later episode estimates use the observed release interval when there is enough schedule history.'},
    {kind:'improved',icon:'sparkles',title:'Native metadata and search',description:'Rust maps AniList metadata and ranks results using exact, partial and typo-tolerant title matches, including alternate title scripts.'},
    {kind:'fixed',icon:'fix',title:'Switch series while watching',description:'AniVerse restores the source search controls before switching series and focuses the requested episode when it opens.'},
    {kind:'fixed',icon:'shield',title:'Keep private source work with its session',description:'Private source requests and verification stay in their own sessions and end when those sessions are cleared.'},
   ]},
  {version:'2.6.0',date:'2026-12-10',title:'VLC streaming, seasonal themes and better recommendations',
   summary:'Share a video with VLC on your network, choose a seasonal theme and get more relevant search suggestions.',
   items:[
    {kind:'added',icon:'cast',title:'Stream to VLC',description:'Share a local video or the selected source player. Open the network address in VLC on another device connected to the same private IPv4 network.',action:{label:'Open Player',path:'/player'}},
    {kind:'added',icon:'sparkles',title:'Holiday and New Year themes',description:'The Holiday theme runs December 1–26. The New Year theme runs January 1–15. Set either theme to Automatic, On or Off.',action:{label:'Open Interface themes',path:'/settings/themes'}},
    {kind:'improved',icon:'layout',title:'Better alignment and lighter effects',description:'Headings and controls wrap within their sections. New slash effects use the existing interaction canvas, which has a fixed pixel budget and releases when idle.'},
    {kind:'improved',icon:'sparkles',title:'More relevant For You suggestions',description:'Recommendations combine recent viewing, related titles and genre matches while excluding watched and private titles.'},
   ]},
  {version:'2.5.1',date:'2026-11-29',title:'Window fix, lighter on memory, smarter downloads',
   summary:'Fixes the shifted window, trims memory use and makes Download switch to another source when one cannot be saved.',
   items:[
    {kind:'fixed',icon:'fix',title:'Window no longer shifts up',description:'The top bar could be cut off and the window buttons could overlap the page because the animated background let the whole window scroll. The window now stays fixed.'},
    {kind:'improved',icon:'layout',title:'Lower memory and GPU use',description:'Posters and thumbnails load at the size they are shown, the VFX canvas is freed when idle, the animated background pauses while the window is hidden or a video page is open, and rails below the fold are skipped until they scroll into view. Animations and VFX look the same.'},
    {kind:'fixed',icon:'cast',title:'Download switches to another source',description:'Some sources encrypt their video so only their own player can play it. AniVerse now says so plainly and, in the background, tries your other sources for the same episode until one provides a downloadable copy. It uses the save location you already chose.'},
   ]},
  {version:'2.5.0',date:'2026-11-29',title:'A premium, anime-style AniVerse',
   summary:'New logo, vivid themes with anime VFX, a redesigned Settings page, true 7.1 Quantum Audio and a security update.',
   items:[
    {kind:'added',icon:'sparkles',title:'New AniVerse mascot and logo',description:'The new chibi mascot appears in the title bar, the app icon and the loader.'},
    {kind:'added',icon:'sparkles',title:'Anime VFX',description:'Buttons squash and burst with speed wedges, smoke and manga lettering. Sound-effect VFX respect Reduce motion.'},
    {kind:'improved',icon:'layout',title:'Premium themes and floating menus',description:'Every palette gets glass bars, aurora depth, glowing cards and springy floating menus. Genre tags and hover cards are colour-coded.',action:{label:'Pick a theme',path:'/settings/themes'}},
    {kind:'improved',icon:'layout',title:'Search shows details as you browse',description:'Highlight a suggestion to see its rating, genres, studio and synopsis, with Watch and Details buttons.'},
    {kind:'added',icon:'sparkles',title:'New VFX loading screen',description:'The player loader is now an animated mascot with energy rings and speed lines.'},
    {kind:'improved',icon:'layout',title:'Settings are easier to use',description:'Grouped sections, a search box (press / to focus it) that filters settings, and a header for each section.',action:{label:'Open Settings',path:'/settings'}},
    {kind:'fixed',icon:'cast',title:'Quantum Audio is a real 7.1 effect',description:'Stereo and mono audio is upmixed to a 7.1 bed with centre, side and rear ambience, then virtualized for headphones. A 4D-style bass impact adds punch, and the level no longer drops when the effect is on. This is a headphone virtualizer, not a Dolby-licensed decoder.'},
    {kind:'fixed',icon:'fix',title:'Download from source',description:'Late-loading playlists and segments are now found even when the page stops recording requests, so more episodes can be saved.'},
    {kind:'fixed',icon:'shield',title:'Security update',description:'Electron 44.11.6 with the latest Chromium security fixes, plus updated updater, ad-block, HTML parser and HLS components.'},
   ]},
  {version:'2.4.1',date:'2026-11-23',title:'Pick the right audio and server',
   summary:'SUB/DUB and server selection works on more watch-page layouts.',
   items:[
    {kind:'fixed',icon:'fix',title:'Recognize selected SUB/DUB and server controls',description:'Selected SUB/DUB controls and provider grids are detected on supported watch-page layouts. Late-loading server controls are refreshed, and single-page layouts use the original episode control.'},
    {kind:'fixed',icon:'layout',title:'Keep downloads out of the server menu',description:'Download actions no longer appear in the playback server menu.'},
   ]},
  {version:'2.4.0',date:'2026-11-23',title:'Save more of what is playing',
   summary:'Downloads follow the open episode\'s actual media responses.',
   items:[
    {kind:'improved',icon:'cast',title:'Identify the playing media',description:'Direct MP4 and WebM, finite clear HLS and static clear fragmented-MP4 DASH are recognized from the open episode\'s responses, including signed and extensionless URLs. Protected content and live manifests are rejected.'},
    {kind:'improved',icon:'shield',title:'Keep credentials in native code',description:'Observed authentication context stays in the native downloader and is replayed only to the exact request the browser used it for.'},
    {kind:'improved',icon:'fix',title:'Quality limit, audio and subtitles',description:'Adaptive downloads follow the Watch quality limit and keep separate audio and compatible WebVTT subtitles, with FFmpeg remuxing, progress and validated direct-file resume.'},
   ]},
  {version:'2.3.5',date:'2026-11-22',title:'Save the same episode reliably',
   summary:'Save As stays bound to the playing video while its audio and subtitle requests continue.',
   items:[
    {kind:'fixed',icon:'fix',title:'Keep normal playback valid during Save As',description:'New audio playlists, captions and small duration corrections no longer look like a different video. A real episode, frame or playback-source change still cancels the download.'},
    {kind:'improved',icon:'layout',title:'Organize saved episodes',description:'Watch downloads suggest a Windows-safe series name followed by the season and episode, such as Series Name - S02E07.mp4. Valid Unicode names are preserved.'},
   ]},
  {version:'2.3.4',date:'2026-11-22',title:'Keep downloads tied to the selected playlist',
   summary:'A protected or invalid playing playlist stops the download instead of selecting older captured media.',
   items:[
    {kind:'fixed',icon:'shield',title:'Stop after a protected or invalid playlist',description:'The selected HLS root and its declared video variants must validate before media is downloaded. An older clear playlist cannot replace a failed selected playlist.'},
    {kind:'fixed',icon:'fix',title:'Preserve the direct player source',description:'A direct playing playlist can use only its own video rendition tree, even when the page still contains observations from earlier playback.'},
   ]},
  {version:'2.3.3',date:'2026-11-22',title:'Save the playing video, audio and captions',
   summary:'More supported clear on-demand HLS downloads, with the playing rendition and accessible WebVTT subtitles.',
   items:[
    {kind:'fixed',icon:'cast',title:'Recognize media behind misleading filenames',description:'Manifest-listed TS and fragmented MP4 segments can be saved even when their names or MIME types suggest PNG or WebP. Actual images and unsupported protected streams are rejected.'},
    {kind:'improved',icon:'fix',title:'Match the playing quality and audio',description:'Download selection checks recent playback observations, playlist membership and video duration. Separate audio is combined into the MP4 while existing files remain protected.',action:{label:'Open Player settings',path:'/settings/player'}},
    {kind:'added',icon:'layout',title:'Keep accessible WebVTT captions',description:'The current subtitle track, or a declared default when available, becomes selectable MP4 captions. Clear complete on-demand streams are required; live, encrypted and byte-range HLS remain unsupported.'},
   ]},
  {version:'2.3.2',date:'2026-11-22',title:'Your selected colours, from startup',
   summary:'The Electron app restores your saved theme and custom interface colours when it opens.',
   items:[
    {kind:'fixed',icon:'layout',title:'Restore your selected desktop theme',description:'Home uses your saved palette on startup without requiring a visit to Settings.',action:{label:'Open Interface themes',path:'/settings/themes'}},
    {kind:'fixed',icon:'sparkles',title:'Keep custom interface colours after restarting',description:'Saved colours for the header, pages, buttons and other interface layers are applied when AniVerse opens.'},
   ]},
  {version:'2.3.1',date:'2026-11-22',title:'Better suggestions, sound and video downloads',
   summary:'Search learns from your existing profile. Quantum Audio keeps playing as you interact with the player, and Save MP4 handles more sources.',
   items:[
    {kind:'fixed',icon:'fix',title:'Find more shows you might like',description:'Search uses recent watch history and continue-watching progress. Watched titles stay in regular search and are excluded from suggestions.',action:{label:'Browse anime',path:'/browse'}},
    {kind:'improved',icon:'sparkles',title:'Quantum Audio headphone surround',description:'The Rust audio effect keeps dialogue centred and gives compatible surround tracks more distinct front, side and rear placement.'},
    {kind:'fixed',icon:'cast',title:'Save more videos as MP4',description:'The bundled downloader runs on a clean Windows install and converts supported formats including direct TS and WebM.',action:{label:'Open Player settings',path:'/settings/player'}},
   ]},
  {version:'2.3.0',date:'2026-11-22',title:'AniVerse 2 features on Electron',
   summary:'The Windows Electron edition gains the latest themes, search, playback tools and graphics controls.',
   items:[
    {kind:'added',icon:'layout',title:'Personalize your workspace',description:'Choose five layouts, a floating navigation rail and independent interface colours.',action:{label:'Open Interface themes',path:'/settings/themes'}},
    {kind:'added',icon:'sparkles',title:'Discover shows that fit your taste',description:'Click Search to see recommendations based on local watch history. Completed shows remain searchable.',action:{label:'Browse anime',path:'/browse'}},
    {kind:'added',icon:'cast',title:'Quantum Audio and Download MP4',description:'Access spatial audio and Save As below supported players. Clear HLS downloads are remuxed to MP4.',action:{label:'Open Player settings',path:'/settings/player'}},
    {kind:'improved',icon:'shield',title:'See what the blocker stopped',description:'Filter activity by source and rule type, then review blocked requests, redirects and popups.',action:{label:'Open Privacy & blocking',path:'/settings/privacy'}},
   ]},
  {version:'2.2.5',date:'2026-11-21',title:'Move to AniVerse2 when you choose',
   summary:'Windows checks the signed AniVerse2 release even when GitHub limits release-list requests.',
   items:[
    {kind:'fixed',icon:'shield',title:'Find the signed AniVerse2 setup',description:'The AniVerse2 button falls back to the signed Windows release manifest when GitHub rate-limits the release list.',action:{label:'Open Updates',path:'/settings/about'}},
    {kind:'improved',icon:'layout',title:'Keep AniVerse available',description:'AniVerse2 copies your saved profile into its own installation. AniVerse stays installed until you choose to remove it.'},
   ]},
  {version:'2.2.4',date:'2026-11-20',title:'Prepare to move to AniVerse2',
   summary:'The final Windows Electron release adds the signed AniVerse2 migration option.',
   items:[
    {kind:'added',icon:'shield',title:'Update AniVerse to AniVerse2',description:'Check for the separately signed AniVerse2 release in Settings → About. The migration uses your current AniVerse profile and source configuration.',action:{label:'Open Updates',path:'/settings/about'}},
   ]},
  {version:'2.2.3',date:'2026-11-18',title:'Keep watching after a source redirects',
   summary:'Windows source handoffs and SUB/DUB controls work together in player-only mode.',
   items:[
    {kind:'fixed',icon:'fix',title:'Open the configured destination',description:'Sources and Watch switch to an enabled destination in its own browser session when the original site redirects.'},
    {kind:'fixed',icon:'fix',title:'Switch between SUB and DUB',description:'Watch finds the site’s original audio controls, including grouped server rows, and confirms the selection while keeping player-only mode.'},
   ]},
  {version:'2.2.2',date:'2026-11-18',title:'Clearer source recovery and a new Windows theme',
   summary:'Windows source recovery, an optional Midnight theme and direct MP4 saving.',
   items:[
    {kind:'fixed',icon:'fix',title:'Recover from source redirects',description:'Watch retries on an enabled destination in its own website session. A blocked redirect can no longer be reported as a successful episode load.'},
    {kind:'added',icon:'layout',title:'Midnight theme',description:'Choose navy surfaces and mint controls in Interface layouts.',action:{label:'Open Interface layouts',path:'/settings/themes'}},
    {kind:'added',icon:'sparkles',title:'Save a direct source MP4',description:'Right-click a supported public MP4 video or link. Choose the default folder in Settings → Player.',action:{label:'Choose download folder',path:'/settings/player'}},
    {kind:'improved',icon:'shield',title:'Less background work while loading',description:'Watch skips playback probes during automatic navigation and waits for each sample to complete before starting another.'},
   ]},
  {version:'2.2.1',date:'2026-11-03',title:'Your watch history, with room to breathe.',
   summary:'A clearer Windows watch history with comfortable Grid and List layouts.',
   items:[
    {kind:'improved',icon:'history',title:'Find where you left off',description:'Watch history has new poster cards, date groups, source names, watched progress and exact-episode Resume actions.',action:{label:'Open history',path:'/history'}},
    {kind:'added',icon:'layout',title:'Grid or List, your choice',description:'Switch between a visual grid and a comfortable list. Search anime titles or sources; your layout is remembered on this device.'},
    {kind:'fixed',icon:'fix',title:'Use the visible website search',description:'Ignore hidden or offscreen search widgets when finding a series. Episode controls and the original player remain available.'},
    {kind:'improved',icon:'shield',title:'Clear records with confidence',description:'Remove one history item or confirm clearing history. Your library, favourites and episode progress remain available.'},
   ]},

  { version: '2.2.0', date: '2026-11-03', title: 'Learn the source. Find your next series faster.',
    summary: 'Reusable source navigation, checkbox filters and safer source/device handling.',
    items: [
      { kind: 'added', icon: 'history', title: 'Remember how each source works', description: 'Successful searches teach AniVerse the source’s search controls, result links and episode-list steps. Other series reuse that method; changed layouts fall back to normal discovery. Learning stays on this device and is excluded from private viewing.' },
      { kind: 'added', icon: 'layout', title: 'Combine filters with checkboxes', description: 'Select multiple genres, themes/tags and formats without closing the menu. Search themes such as Isekai and harem categories, clear selections, reload saved filters or reset everything.', action: { label: 'Browse anime', path: '/browse' } },
      { kind: 'improved', icon: 'sparkles', title: 'Less waiting, same watching features', description: 'Skip unnecessary navigation delays and unused ALL-catalogue requests while browsing DUB/SUB. Existing animations, source players, late controls and normal/4K playback remain available.' },
      { kind: 'fixed', icon: 'shield', title: 'Stronger account and input boundaries', description: 'Sign-in callbacks require their transaction state. Source metadata and direct Cast messages have explicit work, size and completion limits, with controlled failure instead of unbounded processing.' },
    ] },

  {version:'2.1.1',date:'2026-10-31',title:'Audio filters where you expect them.',
   summary:'Explore audio controls and clear SUB/DUB tags on anime previews.',
   items:[
    {kind:'added',icon:'layout',title:'Explore audio dropdown',description:'Choose All audio, DUB + SUB or inclusive SUB inside the main filter panel. The dropdown and button row stay synchronized across reloads and Reset filters.',action:{label:'Explore anime',path:'/browse'}},
    {kind:'added',icon:'sparkles',title:'SUB and DUB on hover cards',description:'Shared anime previews show coloured source-confirmed tags. Catalogue cards use their actual counts; unviewed titles can be checked through the source’s public search. Unavailable and unverified remain distinct.'},
    {kind:'fixed',icon:'fix',title:'Episode totals are not dub counts',description:'AniList episode totals now use an episode icon. A microphone is shown for actual source DUB counts, so a total cannot be mistaken for a dubbed release.'},
    {kind:'improved',icon:'shield',title:'Keep automatic checks private',description:'Audio lookups use the isolated source browser without starting playback. Permanently private titles skip automatic persistent-session searches; use incognito to check them privately.'},
   ]},

  {version:'2.1.0',date:'2026-10-31',title:'DUB and SUB, straight from your source.',
   summary:'Live source catalogues that work before you watch anything.',
   items:[
    {kind:'fixed',icon:'fix',title:'DUB includes series with both audio options',description:'A series with SUB 12 and DUB 11 belongs in DUB, even while its newest dub is still coming. SUB includes mixed-language and sub-only series.'},
    {kind:'improved',icon:'layout',title:'Browse real source catalogues',description:'Home and Browse read the selected website’s public cards and audio controls. Choose your source, see its actual SUB/DUB counts and turn its pages without opening titles first.',action:{label:'Browse anime',path:'/browse'}},
    {kind:'fixed',icon:'sparkles',title:'Switch filters reliably',description:'Rapid DUB/SUB changes preserve the final requested category. Catalogue failures offer Retry and Open source instead of claiming there are no dubbed titles.'},
    {kind:'improved',icon:'shield',title:'Private, isolated catalogue reads',description:'A bounded, muted source browser uses the correct isolated session. Browsing the catalogue does not add watched-title hints, history or sync records.'},
   ]},

  {version:'2.0.2',date:'2026-10-31',title:'Find the right arc. See the episode.',
   summary:'Generic series matching, actual episode stills and source-confirmed audio filters.',
   items:[
    {kind:'fixed',icon:'fix',title:'Named arcs and seasons resolve correctly',description:'A source can use an arc name while AniList uses a Season 2 alias. Missing numbers remain unknown; explicit seasons, parts and cours stay separate across English, romaji and Japanese titles.'},
    {kind:'added',icon:'layout',title:'Actual episode thumbnails',description:'Episode cards use the selected source’s per-episode stills when available, including lazy-loaded images. Spoiler Shield keeps future artwork hidden.'},
    {kind:'added',icon:'sparkles',title:'ALL · DUB · SUB',description:'Filter the episode list, Latest Episodes and Browse using explicit source badges observed this session. Unknown audio stays in ALL; the latest episode needs its own confirmed badge.',action:{label:'Browse anime',path:'/browse'}},
    {kind:'fixed',icon:'fix',title:'Reliable artwork after revisiting',description:'Cached SPA pages can render their episode list late. Bounded metadata refreshes fill the cards without reloading video, and a successful replacement image becomes visible after an earlier failure.'},
    {kind:'improved',icon:'shield',title:'Keep source sessions and private viewing intact',description:'Read-only image grants use the original isolated source session. Cookies stay there; private titles do not enter the session-only catalogue audio index.'},
   ]},


  {version:'2.0.1',date:'2026-10-30',title:'Stronger boundaries. A festive loading space.',
   summary:'Embedded Rust URL policy, software security controls and temporary Diwali × Halloween branding.',
   items:[
    {kind:'added',icon:'shield',title:'Embedded Rust source protection',description:'An import-free WebAssembly policy checks source URLs, navigation identity and local-network address access. It runs inside the app and remains active when ad blocking is off.'},
    {kind:'improved',icon:'shield',title:'Software and package hardening',description:'Strict trusted app-origin checks, bounded RPC inputs and active requests, an app content policy, and production controls against Node environment/inspector entry points. These reduce specific risks; they do not make every website or device safe.'},
    {kind:'added',icon:'sparkles',title:'Diwali × Halloween logo and icons',description:'A temporary lamp-gold, pumpkin-orange and violet mark appears in the app and running-window icon. It reverts on January 1, 2027, and follows an early palette opt-out. Installer and permanent shortcut branding stay standard.',action:{label:'Theme settings',path:'/settings/themes'}},
    {kind:'added',icon:'layout',title:'A temporary festive buffer',description:'A soft lamp-and-pumpkin loading animation replaces the cat through December. Reduced motion is respected; the cat automatically returns in January.'},
   ]},

  { version: '1.5.8', date: '2026-10-30', title: 'A calmer watch space. More ways to find your anime.',
    summary: 'Episode cards, broader search, automatic source recovery, private playback and a temporary Diwali × Halloween palette.',
    items: [
      { kind:'added',icon:'sparkles',title:'Diwali × Halloween, through December',description:'A dark midnight-violet palette with warm ivory text and amber highlights. Applied with this update until December 31, 2026, then your previous palette returns. Switch away earlier or select it manually later.',action:{label:'Theme settings',path:'/settings/themes'} },
      { kind:'improved',icon:'layout',title:'A clearer episode index',description:'Thumbnail cards, episode numbers, watched states and a distinct active episode. Search and list/grid choices remain; Spoiler Shield still hides future episode artwork and titles.' },
      { kind:'improved',icon:'fix',title:'Broader search and source recovery',description:'Discover nearby English, romaji and Japanese title matches. Missing episodes automatically try the other enabled TXT sources once, with a retry action when all are exhausted.' },
      { kind:'added',icon:'shield',title:'Incognito and private titles',description:'Use the header for a temporary session or Keep private for a title. New history, progress, insights, learned links and account sync are skipped. Private titles are excluded from new app-data backups. Existing remote records are not deleted.' },
      { kind:'fixed',icon:'sparkles',title:'Uncropped normal and 4K playback',description:'Repair inner video dimensions and offsets in focused players and embedded documents. Anime4K overlays follow transformed player containers while the source video and audio continue.' },
      { kind:'improved',icon:'shield',title:'Stronger popup protection and fresh filters',description:'Block same-site popups and off-site top-frame redirects. Cosmetic filters apply to the correct iframe. Lists refresh after 24 hours; Update filters is available in Privacy settings.',action:{label:'Privacy settings',path:'/settings/privacy'} },
      { kind: 'fixed', icon: 'layout', title: 'No whole-interface blur', description: 'Release highlights, dialogs, navigation overlays and menus now dim or cover their background without applying blur to the app.' },
      { kind: 'fixed', icon: 'shield', title: 'Stable Windows composition', description: 'The Windows interface now uses a software compositor to avoid driver presentation issues affecting text and buttons. This does not disable all hardware acceleration.' },
      { kind: 'improved', icon: 'sparkles', title: 'Keep GPU video processing', description: 'GPU video decoding, Anime4K WebGL and sender encoding remain available where supported. Graphics settings offers Stable or Accelerated UI; changes apply after restarting and stay on this device.', action: { label: 'Graphics settings', path: '/settings/graphics' } },
    ] },
  { version: '1.5.7', date: '2026-10-29', title: 'Cast with Chrome. Keep AniVerse sharp.',
    summary: 'Use Google Chrome’s TV discovery and tab casting when AniVerse’s direct receiver connection fails.',
    items: [
      { kind: 'added', icon: 'cast', title: 'Chrome-backed TV casting', description: 'Choose Cast to TV → Find TVs with Chrome. An isolated Chrome window receives the selected player and uses Chrome’s own TV discovery and tab-casting transport. Chrome must be installed.' },
      { kind: 'fixed', icon: 'layout', title: 'Sharp casting controls', description: 'Removed cast-dialog backdrop blur, kept the native chooser inside the player and prevented overlapping player menus. Opening the chooser does not change app zoom or Windows display mode.' },
      { kind: 'improved', icon: 'shield', title: 'Separate screen projection', description: 'Windows Miracast is an optional, clearly labelled route. Chrome casting shares the selected player rather than the Windows desktop; normal browser profile data is not copied.' },
      { kind: 'fixed', icon: 'fix', title: 'Reliable stop and receiver choices', description: 'Cancelled starts no longer reconnect later. Duplicate TV names require an explicit choice in Chrome’s Cast menu. Closing or leaving the companion stops the owned connection.' },
    ] },
  { version: '1.5.6', date: '2026-10-29', title: 'Casting, upscaling and playback timing fixes.',
    summary: 'Find Windows wireless displays, restore line effects and keep filtered video from falling behind playback.',
    items: [
      { kind: 'fixed', icon: 'cast', title: 'Windows wireless display support', description: 'Open the Windows Miracast chooser from either cast menu for TVs shown by Windows + K. Screen sharing and Google Cast have clearly separate controls.', action: { label: 'Choose an episode', path: '/library' } },
      { kind: 'fixed', icon: 'sparkles', title: 'Compatibility upscaling for website players', description: 'If direct Anime4K fails, choose Use compatibility upscaling. It processes a capture of the selected site view on your GPU while keeping source audio and controls. Protected video may still refuse capture.', action: { label: 'Player settings', path: '/settings/player' } },
      { kind: 'fixed', icon: 'fix', title: 'Darken and Thin shaders repaired', description: 'Corrected line-effect shader code that failed to compile under WebGL 1 and could stop upscaling across native and website sources.' },
      { kind: 'fixed', icon: 'history', title: 'Scaling keeps up with playback', description: 'Filtered frames no longer build a delayed GPU queue. Slow rendering switches to lighter processing, then the original picture if needed, while the original audio and media clock continue.' },
      { kind: 'improved', icon: 'fix', title: 'More reliable Google Cast discovery', description: 'Discovery scans active IPv4 interfaces, combines device records received in separate packets and resolves missing addresses instead of assigning unrelated devices.' },
    ] },
  { version: '1.5.3', date: '2026-10-29', title: 'A new layout. A visible way to cast.',
    summary: 'Choose how AniVerse is organised, cast from the episode page, and discover changes right here.',
    items: [
      { kind: 'improved', icon: 'layout', title: 'Three different interface layouts', description: 'Classic keeps the original rail. Studio adds a permanent navigation workspace. Cinema moves navigation to the top and episodes below a wide player.', action: { label: 'Choose your layout', path: '/settings/themes' } },
      { kind: 'fixed', icon: 'cast', title: 'Cast to TV on the episode page', description: 'A labelled TV button is visible above the player. Native videos cast directly; website episodes can mirror their player view and audio.', action: { label: 'Choose an episode', path: '/library' } },
      { kind: 'added', icon: 'history', title: 'What’s new, inside AniVerse', description: 'Release highlights appear after an update. Open the full, colour-coded changelog from the header or Settings at any time.', action: { label: 'View changelog', path: '/settings/changelog' } },
      { kind: 'improved', icon: 'shield', title: 'Casting stays on your device', description: 'Website mirroring captures the selected site view, not your desktop. Embedded FFmpeg prepares the TV stream; stop casting or leave the episode to end capture.' },
    ] },
  { version: '1.5.2', date: '2026-10-29', title: 'Anime4K and portable backups', summary: 'GPU video filtering, embedded 4K casting and Google Drive app-data backup.',
    items: [
      { kind: 'added', icon: 'sparkles', title: 'Anime4K upscaling', description: 'Six restoration/denoise presets with optional darken/thin line effects.', action: { label: 'Player settings', path: '/settings/player' } },
      { kind: 'added', icon: 'cloud', title: 'Google Drive import and export', description: 'Use your own Desktop OAuth JSON. The fixed AniVerse Sync folder and versioned backup format stay compatible across releases.', action: { label: 'Set up Drive', path: '/settings/drive' } },
      { kind: 'added', icon: 'cast', title: 'Embedded 4K processing', description: 'FFmpeg and FFprobe ship with AniVerse. Opened local videos can be processed on the sender into a 4K HEVC TV stream.' },
    ] },
  { version: '1.0.0', date: '2026-10-26', title: 'Your episode workspace', summary: 'Local tools for keeping track of what you watch.',
    items: [
      { kind: 'added', icon: 'history', title: 'Scenes, plans and local collection', description: 'Save scene notes, plan your week and match your own video files.', action: { label: 'Open workspace', path: '/workspace' } },
      { kind: 'added', icon: 'shield', title: 'Spoiler Shield and Subtitle Studio', description: 'Reveal app spoilers deliberately and customise captions in the native player.' },
    ] },
];
export const CURRENT_RELEASE = RELEASES[0]!;
export interface ChangelogState { version: string; seen: string | null; unread: boolean }
