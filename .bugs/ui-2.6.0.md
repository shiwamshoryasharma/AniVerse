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
