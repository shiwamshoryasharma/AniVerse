# AniVerse 2.6.0 QA

## Fixed

| ID | Reproduction and cause | Result |
| --- | --- | --- |
| AV-260-01 | Open a sequel whose provider labels the season with a trailing number or an alternate title. Fuzzy matches could admit the parent, and a catalogue or a conflicting heading could pass episode navigation. | Added title and link season checks and catalogue rejection. Isolated browser fixtures cover bare suffixes, explicit conflicts, Japanese markers, mixed parts, and named arcs. |
| AV-260-02 | A provider search or catalogue appears in the Watch player area during navigation or after a redirect. The Electron webview ignored its suspended state, and Watch could display completed navigation without a verified episode. | Watch hides unresolved catalogue pages, retains user-initiated website browsing, and shows source recovery on catalogue redirects. |
| AV-260-04 | On narrow desktop windows, the search field overlaps the brand. Hovering cards and rail arrows cuts off their raised edges. | The header reserves brand width. Interactive sections release paint containment, and scrolling rails allow room for raised cards and arrow controls. |
| AV-260-05 | Holiday theme has its palette but no falling snow. | Added a single animated CSS layer. Reduced motion keeps the scene static, and playback hides the layer. |

## Open verification

- AV-260-03 tracks the reported VLC cutoff and start position on the original source and receiving device. [VLC bug report](vlc.md)

## Verification

- Typecheck, lint and production build passed. The lint and Rust build emitted existing warnings in unchanged code.
- Both complete Vitest passes passed 405 tests. The native media worker passed 32 Rust tests.
- The desktop QA matrix covered 12 routes at 1024 and 1440 pixels across Classic, Studio, Cinema, Dock and Atlas. It also checked seasonal controls, reduced motion, hover, local-file range streaming, stream revocation and effects allocation.
- The source and VLC regressions used neutral fixtures. The VLC receiver ran on the same Windows machine via its selected LAN adapter. A physical second-device link and the provider shown in the original report remain unverified.

# AniVerse 2.8.0 QA

| ID | Reproduction and cause | Result |
| --- | --- | --- |
| AV-280-01 | Home, Latest episodes (Modern Windows layouts): each poster card showed a second rounded frame and fill around poster and caption, so the caption touched the frame edge and the keyboard focus box surrounded both. The AniVerse2 appearance rules applied card background and radius to `.mcard`. | Fixed. `.mcard` is frameless; the border, hover ring and focus ring sit on the poster. The QA run asserts the card has no fill, shadow, radius or outline. |
| AV-280-02 | Accent badges (EP 12, EP 11 soon) on posters used a see-through tint and were unreadable over bright or busy artwork. | Fixed. Badges on posters have a solid dark backing and a hairline ring. |
| AV-280-03 | Removing the source download hooks made `manageGuest` read `source.partition` on sources that have none (popup-policy test failed). | Fixed with an optional check before the first release build. |
| AV-280-04 | The earlier Holiday snow was one animated CSS layer that never touched element edges. | Replaced by one low-resolution canvas. The QA run waits until snow forms a drift on the bottom edge and checks that reduced motion keeps the layer. |
| AV-260-03 | VLC cutoff and start position on the original source and a second LAN device. | Still open. VLC is not installed on this PC, so only the local-file stream check (HTTP 206 range, revoked on leaving) ran. |

Not covered: real second-device VLC playback, audio by ear (8D orbit is verified by a DSP test of ear balance, not listening), live provider playback and the installer update path.

# AniVerse 2.9.0 QA

| ID | Reproduction and cause | Result |
| --- | --- | --- |
| AV-290-01 | Back stayed disabled after opening pages: React Compiler cached the history position. | Fixed. The position is read per navigation and the 2.9.0 run checks Back and Forward. |
| AV-290-02 | Words such as `constructor:` in search matched built-in object properties. | Fixed with own-property checks and a unit test. |
| AV-290-03 | Switching pages was slower with the companion on screen. | She loads when the app is idle and pauses while a page opens. |
| AV-290-04 | The 2.6.0 matrix waited for the companion's canvas instead of the effects canvas. | Test selector corrected. |
| AV-290-05 | aniverse-electron-search-browser, aniverse-electron-appearance, website-mirror and fonts fail with the same messages in a clean 2.8.0 build. | Not regressions; still open. |

Not covered: audio by ear, live provider playback, second-device casting and the installer update path.

# AniVerse 2.9.1 QA

| ID | Reproduction and cause | Result |
| --- | --- | --- |
| AV-291-01 | 8D headphone sound felt as if it rotated: two slow orbits moved the ambience around the head. | Orbits removed. Each pitch range is placed by its own direction in the mix; four DSP tests check that nothing circles, each range keeps its side, and quiet sound moves away. |
| AV-291-02 | The right gauntlet and wrist wraps of two outfits were built on the left arm and followed the right one. | Fixed in the model script by mirroring the sleeve. |
| AV-291-03 | After a page change she could stand over buttons (theme tiles, About). | She picks spots where her body covers no button, link or field, and steps aside within two seconds. Checked for a minute each in Dock, Atlas and Studio: nothing covered while she rests. |
| AV-291-04 | When a page or scroll removed her seat she thanked you for the lift, as if you had dropped her. | Falls that you did not cause have their own reaction. |
| AV-291-05 | electron-media-transfer ("The active media selection is invalid"), security (seasonal logo expected out of season) and player-focus (one Anime4K size check with a neutral clip) fail. The first fails the same way with the released 2.9.0 helper; the code behind the other two is unchanged since 2.9.0. The four suites of AV-290-05 still fail too. | Not regressions; still open. |

Not covered: audio by ear, live provider playback, second-device casting, the installer update path (`test/e2e/updater.mjs` installs and uninstalls AniVerse for the current user, so it must not run on a PC where the app is in use), and more than one monitor.
