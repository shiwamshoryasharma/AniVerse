(() => {
  // Keep late playlists and segments visible; the default buffer holds only ~250 entries.
  try { performance.setResourceTimingBufferSize(1500); } catch { /* Optional. */ }
  const visible = node => node.clientWidth >= 160 && node.clientHeight >= 90 &&
    (node.checkVisibility?.({ checkOpacity:true, checkVisibilityCSS:true }) ?? !!node.getClientRects().length);
  const mark = document.querySelector('[data-aniverse-media]');
  if (mark instanceof HTMLIFrameElement && visible(mark)) return { frame:true };
  const videos = [...document.querySelectorAll('video')].filter(video => visible(video) &&
    video.readyState >= 2 && video.videoWidth && Number.isFinite(video.duration) && video.duration > 0);
  if (videos.length !== 1 || (mark && videos[0] !== mark)) return null;
  const video = videos[0], media = video.currentSrc;
  if (!media || media.length > 4096 || video.mediaKeys || video.srcObject) return null;
  // This state lives only in the native-owned isolated world.
  const state = globalThis.__avDownloadNodes ??= { document: crypto.randomUUID(), nodes: new WeakMap(), next: 0 };
  if (!state.nodes.has(video)) state.nodes.set(video, ++state.next);
  const identity = state.document + ':' + state.nodes.get(video);
  const plain = name => {
    try {
      const url = new URL(name);
      if (/^https?:$/.test(url.protocol) && !url.hash && !url.username && !url.password && url.href.length <= 4096) return url.href;
    } catch { /* Invalid references are not download candidates. */ }
    return null;
  };
  const direct = plain(media);
  if (!media.startsWith('blob:') && !direct) return null;

  // These are observations, not an ordered media list. Native code must find an
  // exact member of a finite manifest before transferring any media fragments.
  const entries = performance.getEntriesByType('resource').slice(-256).filter(entry =>
    ['video', 'fetch', 'xmlhttprequest'].includes(entry.initiatorType));
  const resources = [], playlists = [], observations = [];
  const manifest = /\.(?:m3u8|mpd)$/i;
  const add = (list, value, limit) => { if (value && list.length < limit && !list.includes(value)) list.push(value); };
  if (direct && manifest.test(new URL(direct).pathname)) add(playlists, direct, 8);
  for (let index = entries.length - 1; index >= 0; index--) {
    const url = plain(entries[index].name);
    if (!url) continue;
    add(resources, url, 192);
    if (manifest.test(new URL(url).pathname)) add(playlists, url, 8);
    else add(observations, url, 32);
  }
  if (!direct && !resources.length) return null;
  let subtitle;
  const selected = [...(video.textTracks ?? [])].find(track => track.mode === 'showing' && ['subtitles','captions'].includes(track.kind));
  if (selected) {
    const element = [...video.querySelectorAll('track')].find(track => track.track === selected);
    const url = element && plain(element.src);
    subtitle = { ...(url ? { url } : {}), ...(selected.language ? { language:selected.language.slice(0,64) } : {}),
      ...(selected.label ? { label:selected.label.slice(0,128) } : {}) };
  }
  return { identity, media, url:direct ?? playlists[0], playlists, observations, resources,
    expectedDuration:video.duration, ...(subtitle ? { subtitle } : {}) };
})()
