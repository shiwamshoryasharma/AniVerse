import type { ReactNode } from 'react';
import { useSeasonalVisuals } from '../lib/seasonal';

/**
 * Anime-style VFX loader: the AniVerse mascot pops on a burst of speed lines
 * inside spinning energy rings, with sparkles and a manga sound-effect word.
 * Everything is CSS-driven (see premium.css); reduced motion shows it static.
 * The `cat-loader` / `cat-stage` class names are kept as stable test hooks.
 */
const LINES = Array.from({ length: 16 }, (_, index) => index);
const SPARKS = ['✦', '✧', '✦', '✧', '✦'];

export function AnimeLoader({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) {
  const seasonal = useSeasonalVisuals();
  return (
    <div className="cat-loader av-loader" role="status" aria-live="polite">
      {seasonal ? <div className="festival-buffer" aria-hidden><div className="festival-orbit" /><img className="festival-buffer-lamp" src="./festival-lamp.svg" alt="" /><img className="festival-buffer-pumpkin" src="./festival-pumpkin.svg" alt="" /><span className="festival-buffer-star">✦</span></div> :
        <div className="cat-stage av-stage" aria-hidden>
          <div className="av-burst">{LINES.map(index => <i key={index} style={{ '--i': index } as React.CSSProperties} />)}</div>
          <div className="av-rings"><i /><i /><i /></div>
          <img className="av-mascot" src="./aniverse-mark.png" alt="" draggable={false} />
          {SPARKS.map((spark, index) => <span key={index} className={'av-spark s' + (index + 1)}>{spark}</span>)}
        </div>}
      {!seasonal && <div className="av-sfx" aria-hidden>ゴゴゴ</div>}
      <strong className="cat-label">{label}</strong>
      {hint && <span className="cat-hint">{hint}</span>}
      {!seasonal && <div className="av-progress" aria-hidden><i /></div>}
      {children}
    </div>
  );
}
