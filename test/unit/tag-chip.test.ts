import { describe, expect, it } from 'vitest';
import { tagHue } from '../../frontend/src/lib/tags';

describe('genre tag colours', () => {
  it('uses fixed hues for known genres, ignoring case', () => {
    expect(tagHue('Action')).toBe(8);
    expect(tagHue('slice of life')).toBe(104);
  });
  it('gives unknown tags a stable hue inside the colour wheel', () => {
    expect(tagHue('Time Skip')).toBe(tagHue('Time Skip'));
    for (const name of ['Time Skip', 'Isekai', 'Cyberpunk', '']) expect(tagHue(name)).toBeGreaterThanOrEqual(0), expect(tagHue(name)).toBeLessThan(360);
  });
});
