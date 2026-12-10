import { Clapperboard, FolderOpen, Link2 } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { ErrorState } from '../components/common';
import { DownloadMp4Button } from '../components/DownloadMp4Button';
import { VlcStream } from '../components/VlcStream';
import { useEffect, useState } from 'react';
import { call, errorText, isAniVerse2 } from '../lib/bridge';
import { detectStreamType } from '../lib/format';
import { useSettings, useUpdateSettings } from '../lib/queries';
import { useToast } from '../lib/useToast';
import { useCollectionPlayback } from '../lib/collectionPlayback';
import { VideoPlayer, type PlayerSource } from '../player/VideoPlayer';

export function PlayerPage() {
  const settings = useSettings();
  const updateSettings = useUpdateSettings();
  const toast = useToast();
  const [search] = useSearchParams();
  const localId = Number(search.get('local')) || null;
  const local = useCollectionPlayback(localId);
  const [input, setInput] = useState('');
  const [subs, setSubs] = useState('');
  const [current, setCurrent] = useState<{ source: PlayerSource; title: string } | null>(null);

  const localUrl = current?.source.url.startsWith('https://localmedia.localhost/') ? current.source.url : null;
  useEffect(() => {
    if (!localUrl) return;
    return () => void window.aniverse?.releasePlayerFile?.(localUrl).catch(() => undefined);
  }, [localUrl]);

  const playUrl = () => {
    const url = input.trim();
    if (!/^https?:\/\//i.test(url)) {
      toast.push({ level: 'warn', message: 'Enter an http(s) link to an HLS (.m3u8), DASH (.mpd) or MP4/WebM stream.' });
      return;
    }
    const subtitles = /^https?:\/\/.+\.vtt(\?.*)?$/i.test(subs.trim()) ? [{ label: 'Subtitles', lang: 'en', url: subs.trim() }] : [];
    setCurrent({ source: { type: detectStreamType(url), url, subtitles }, title: url.split('/').pop()?.split('?')[0] || url });
  };

  const openFile = async () => {
    try {
      const file = await call('player.openFile');
      if (file) setCurrent({ source: { type: detectStreamType(file.name), url: file.url, subtitles: [] }, title: file.name });
    } catch (err) {
      toast.push({ level: 'error', message: errorText(err) });
    }
  };

  const playing = current ?? (local.data ? {source:{type:'mp4' as const,url:local.data.url,subtitles:[]},title:local.data.name} : null);
  return (
    <div className="page">
      <h1 className="page-title">Player</h1>
      <p className="page-sub">Play a direct HLS, DASH or MP4/WebM stream you have the rights to, or a video file from this computer.</p>
      <div className="card card-pad stack" style={{ marginBottom: 16 }}>
        <div className="row wrap player-inputs">
          <Link2 size={16} className="faint" />
          <input className="input grow" placeholder="https://example.com/stream/master.m3u8" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && playUrl()} aria-label="Stream URL" />
          <input className="input player-subtitle-input" placeholder="Optional .vtt subtitles URL" value={subs} onChange={(e) => setSubs(e.target.value)} aria-label="Subtitles URL" />
          <button className="btn primary" onClick={playUrl}>
            Play
          </button>
          <button className="btn" onClick={() => void openFile()}>
            <FolderOpen size={15} /> Open file
          </button>
          <DownloadMp4Button url={input.trim()} />
          {!isAniVerse2 && playing?.source.url.startsWith('media://local/') && <VlcStream key={playing.source.url} source={{ url: playing.source.url }} />}
        </div>
        <span className="faint" style={{ fontSize: 'var(--fs-xs)' }}>
          Shortcuts: Space/K play · J/L ±{settings.player.seekStep}s · ←/→ ±5s · ↑/↓ volume · F fullscreen · M mute · S skip {settings.player.skipStep}s · &lt; &gt; speed · 0–9 jump
        </span>
      </div>
      <div className="screen">
        {local.error && !current ? <ErrorState error={local.error} onRetry={()=>void local.refetch()}/> : playing ? (
          <VideoPlayer
            key={playing.source.url}
            source={playing.source}
            title={playing.title}
            prefs={settings.player}
            onVolume={(volume) => updateSettings.mutate({ player: { volume } })}
          />
        ) : (
          <div className="state" style={{ height: '100%' }}>
            <Clapperboard size={34} />
            <h3>Nothing playing</h3>
            <p>Paste a stream link above or open a local file.</p>
          </div>
        )}
      </div>
    </div>
  );
}
