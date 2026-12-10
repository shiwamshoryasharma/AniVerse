import { Copy, Radio, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { call, errorText, onEvent } from '../lib/bridge';
import { startWebsiteMirror } from '../lib/websiteMirror';

type Source = { url: string } | { webContentsId: number };
type Attempt = { id?: string; stopCapture?: () => void };
type Adapter = { address: string; name: string };

function release(attempt: Attempt | null) {
  attempt?.stopCapture?.();
  if (attempt?.id) void call('vlc.stop', { id: attempt.id }).catch(() => undefined);
}

export function VlcStream({ source }: { source: Source }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef<Attempt | null>(null);
  const [adapters, setAdapters] = useState<Adapter[] | null>(null);
  const [address, setAddress] = useState('');
  const [url, setUrl] = useState('');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const stop = () => {
    const current = attempt.current;
    attempt.current = null;
    release(current);
    setStarting(false); setUrl(''); setCopied(false);
  };
  useEffect(() => () => {
    release(attempt.current);
    attempt.current = null;
  }, []);
  useEffect(() => onEvent('player.captureEnded', ({ ticket }) => {
    if (attempt.current?.id !== ticket) return;
    stop();
    setError('The source player closed or capture ended.');
  }), []);
  useEffect(() => onEvent('privacy.changed', ({ incognito }) => { if (incognito) stop(); }), []);

  const open = async () => {
    dialog.current?.showModal();
    if (attempt.current) return;
    setError(''); setAdapters(null);
    try {
      const choices = await call('vlc.adapters');
      setAdapters(choices);
      setAddress(value => choices.find(choice => choice.address === value)?.address ?? choices[0]?.address ?? '');
    } catch (err) { setError(errorText(err)); }
  };

  const start = async () => {
    if (!address || attempt.current) return;
    const current: Attempt = {};
    attempt.current = current;
    setError(''); setStarting(true);
    try {
      if ('webContentsId' in source) {
        const { ticket } = await call('vlc.prepare', { webContentsId: source.webContentsId, address });
        current.id = ticket;
        if (attempt.current !== current) { release(current); return; }
        current.stopCapture = await startWebsiteMirror(ticket, true, message => {
          if (attempt.current === current) { stop(); setError(message); }
        }, true);
        if (attempt.current !== current) { release(current); return; }
        await call('vlc.play', { ticket });
        const stream = await call('vlc.ready', { ticket });
        if (attempt.current === current) setUrl(stream.url);
      } else {
        const stream = await call('vlc.openFile', { url: source.url, address });
        current.id = stream.id;
        if (attempt.current === current) setUrl(stream.url);
        else release(current);
      }
    } catch (err) {
      if (attempt.current === current) { stop(); setError(errorText(err)); }
    } finally {
      if (attempt.current === current) setStarting(false);
    }
  };

  return <>
    <button className="btn sm" onClick={() => void open()}><Radio size={16} />{url ? 'VLC stream active' : 'Stream to VLC'}</button>
    <dialog ref={dialog} className="episode-cast-dialog" aria-label="Stream to VLC">
      <header>
        <h2>Stream to VLC</h2>
        <button className="icon-btn" aria-label="Close VLC settings" onClick={() => dialog.current?.close()}><X size={18} /></button>
      </header>
      <div className="stack">
        <p>{'webContentsId' in source ? 'Restarts the episode and shares the source player and its audio. Keep AniVerse on this episode while VLC is connected.' : 'Shares the opened video file. VLC can seek independently.'}</p>
        <label className="stack">Network adapter
          <select className="input" value={address} disabled={starting || !!url} onChange={event => setAddress(event.target.value)}>
            <option value="" disabled>{adapters ? 'Choose a network adapter' : 'Checking networks…'}</option>
            {adapters?.map(adapter => <option key={adapter.address} value={adapter.address}>{adapter.name} · {adapter.address}</option>)}
          </select>
        </label>
        {adapters?.length === 0 && <p className="faint">Connect this computer to a private IPv4 network, then reopen this dialog.</p>}
        {url && <>
          <p>In VLC on the receiving device, choose <strong>Media → Open Network Stream</strong> and paste this address. Anyone on this network with the link can watch.</p>
          <div className="row wrap">
            <input className="input grow" aria-label="VLC network stream address" value={url} readOnly onFocus={event => event.target.select()} />
            <button className="btn" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), err => setError(errorText(err)))}>
              <Copy size={15} />{copied ? 'Copied' : 'Copy address'}
            </button>
          </div>
        </>}
        {error && <p role="alert" className="err">{error}</p>}
        {starting && <p role="status">Preparing the VLC stream…</p>}
        <div className="row">{starting || url
          ? <button className="btn" onClick={stop}>Stop stream</button>
          : <button className="btn primary" disabled={!address} onClick={() => void start()}>Start stream</button>}</div>
      </div>
    </dialog>
  </>;
}
