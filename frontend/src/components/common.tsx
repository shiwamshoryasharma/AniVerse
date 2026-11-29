import { AlertTriangle, RotateCw, SearchX } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { SourceInfo } from '../../../app/shared/types';
import { errorText, isAniVerse2 } from '../lib/bridge';
import {useSeasonalVisuals} from '../lib/seasonal';
import { cx } from '../lib/format';

export function Logo({ size = 26 }: { size?: number }) {
  const seasonal=useSeasonalVisuals();
  if (isAniVerse2) return <img src="./aniverse2-mark.png" width={size} height={size} alt="" aria-hidden />;
  if(seasonal)return <img className="seasonal-logo" src="./festival-icon.svg" width={size} height={size} alt="" aria-hidden/>;
  return <img className="brand-mark" src="./aniverse-mark.png" width={size} height={size} alt="" aria-hidden draggable={false} />;
}

export function Spinner({ size }: { size?: 'sm' | 'lg' }) {
  return <span className={cx('spinner', size)} role="progressbar" aria-label="Loading" />;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="state">
      <Spinner size="lg" />
      <span className="muted">{label}</span>
    </div>
  );
}

export function ErrorState({ error, onRetry, title = 'Something went wrong' }: { error: unknown; onRetry?: () => void; title?: string }) {
  return (
    <div className="state">
      <AlertTriangle size={30} />
      <h3>{title}</h3>
      <p>{errorText(error)}</p>
      {onRetry && (
        <button className="btn" onClick={onRetry}>
          <RotateCw size={14} /> Retry
        </button>
      )}
    </div>
  );
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="state">
      {icon ?? <SearchX size={30} />}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={cx('switch', on && 'on')} onClick={() => onChange(!on)} />;
}

/** Site favicon loaded from the source's own origin, with a lettered fallback. */
export function SourceIcon({ source, size = 14 }: { source: Pick<SourceInfo, 'host' | 'kind' | 'name'>; size?: number }) {
  const [failed, setFailed] = useState(false);
  const host = source.kind === 'youtube' ? 'www.youtube.com' : source.host;
  if (failed) {
    return (
      <span className="favicon-fallback" style={{ width: size, height: size }}>
        {source.name.replace(/^@/, '')[0]?.toUpperCase()}
      </span>
    );
  }
  return <img src={`https://${host}/favicon.ico`} width={size} height={size} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} style={{ borderRadius: 3 }} />;
}

export function Modal({ title, children, onClose, actions }: { title: string; children: ReactNode; onClose: () => void; actions?: ReactNode }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal card" role="dialog" aria-modal aria-label={title}>
        <h3>{title}</h3>
        {children}
        {actions && <div className="row" style={{ justifyContent: 'flex-end' }}>{actions}</div>}
      </div>
    </div>
  );
}
