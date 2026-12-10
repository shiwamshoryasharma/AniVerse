"""Read real decoded frame counters from the installed VLC 3 runtime."""

import ctypes as c
import json
import os
from pathlib import Path
import sys
import time


class MediaStats(c.Structure):
    _fields_ = [
        ("read_bytes", c.c_int), ("input_bitrate", c.c_float),
        ("demux_read_bytes", c.c_int), ("demux_bitrate", c.c_float),
        ("corrupted", c.c_int), ("discontinuity", c.c_int),
        ("decoded_video", c.c_int), ("decoded_audio", c.c_int),
        ("displayed_pictures", c.c_int), ("lost_pictures", c.c_int),
        ("played_audio_buffers", c.c_int), ("lost_audio_buffers", c.c_int),
        ("sent_packets", c.c_int), ("sent_bytes", c.c_int), ("send_bitrate", c.c_float),
    ]


library = Path(sys.argv[1]).resolve()
dll_directory = os.add_dll_directory(str(library))
vlc = c.CDLL(str(library / "libvlc.dll"))


def api(name, result, *arguments):
    function = getattr(vlc, "libvlc_" + name)
    function.restype = result
    function.argtypes = arguments
    return function


ptr = c.c_void_p
get_version = api("get_version", c.c_char_p)
version = get_version().decode()
assert version.startswith("3."), "This fixture expects the VLC 3 stats ABI"
args = [b"--ignore-config", b"--stats", b"--vout=vdummy", b"--aout=adummy", b"--avcodec-hw=none"]
instance = api("new", ptr, c.c_int, c.POINTER(c.c_char_p))(len(args), (c.c_char_p * len(args))(*args))
assert instance, "VLC could not initialize"
media = player = None
try:
    media = api("media_new_location", ptr, ptr, c.c_char_p)(instance, sys.argv[2].encode())
    assert media
    player = api("media_player_new_from_media", ptr, ptr)(media)
    assert player
    assert api("media_player_play", c.c_int, ptr)(player) == 0
    get_time = api("media_player_get_time", c.c_int64, ptr)
    get_stats = api("media_get_stats", c.c_int, ptr, c.POINTER(MediaStats))
    stats = MediaStats()
    minimum = float(sys.argv[3]) if len(sys.argv) > 3 else 1
    deadline = time.monotonic() + minimum + 15
    while time.monotonic() < deadline:
        position = get_time(player)
        if get_stats(media, c.byref(stats)) and position >= minimum * 1000 and min(stats.decoded_audio, stats.decoded_video) > 10:
            print(json.dumps({"version": version, "positionMs": position,
                              "videoFrames": stats.decoded_video, "audioFrames": stats.decoded_audio}))
            break
        time.sleep(0.2)
    else:
        raise RuntimeError(f"VLC received no advancing audio/video ({stats.decoded_video} video, {stats.decoded_audio} audio)")
finally:
    if player:
        api("media_player_stop", None, ptr)(player)
        api("media_player_release", None, ptr)(player)
    if media:
        api("media_release", None, ptr)(media)
    api("release", None, ptr)(instance)
