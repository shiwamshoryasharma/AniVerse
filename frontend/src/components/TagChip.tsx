import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { cx } from '../lib/format';
import { tagHue } from '../lib/tags';

/** A coloured genre or tag pill that opens Browse with that filter. The colour is a CSS hue so every theme can tune lightness and glow. */
export function TagChip({ name, kind = 'genres', className, go }: { name: string; kind?: 'genres' | 'tags'; className?: string; go?: (path: string) => void }) {
  const navigate = useNavigate();
  return <button type="button" className={cx('chip tag', className)} style={{ '--tag-h': tagHue(name) } as CSSProperties} title={'Browse ' + name}
    onClick={event => { event.stopPropagation(); (go ?? navigate)(`/browse?${kind}=${encodeURIComponent(name)}`); }}>{name}</button>;
}
