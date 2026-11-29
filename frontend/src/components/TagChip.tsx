import type { CSSProperties } from 'react';
import { cx } from '../lib/format';
import { tagHue } from '../lib/tags';

export { tagHue };

/** A coloured genre/tag pill. The colour is a CSS hue so every theme can tune lightness and glow. */
export function TagChip({ name, className }: { name: string; className?: string }) {
  return <span className={cx('chip tag', className)} style={{ '--tag-h': tagHue(name) } as CSSProperties}>{name}</span>;
}
