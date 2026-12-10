# VLC streaming durability and start position

**Status:** Open for verification with the reported source and a second LAN device.

## Reported behavior

From a playing source episode, select **Stream to VLC** and start a share. The stream stopped after about 10 seconds with AniVerse’s encoder-backlog error. The receiver could also start partway into the episode.

## Changes in 2.6.0

- The source player pauses and seeks to zero before capture begins.
- VLC capture uses a 720p profile and a compiled Rust server. The server sends a growing MPEG-TS file from byte zero for each receiver, including late connections.
- Leaving the episode or stopping the share revokes the address.

## Verified

VLC 3.0.23 on the sender PC decoded video and audio through 30.15 seconds after connecting at least 16 seconds after a neutral source fixture started. The receiver got the same initial bytes as an early connection. This check used the selected LAN interface on the sender PC.

## Still to verify

Repeat with the originally reported source and VLC on the other device. Start the share while the episode is already several minutes in, wait 15 seconds before connecting, then confirm playback starts at the opening and continues beyond the reported cutoff. Record the elapsed playback time and the AniVerse or VLC error if it stops. Omit the temporary stream address from shared reports.
